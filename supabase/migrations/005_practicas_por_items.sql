-- 005: Prácticas autónomas con planilla por ítems.
-- La docente define N ítems, cada uno con su puntaje máximo (ej. 1 /5, 2 /8, 3 /5, 4 /8, 5 /10 → /36),
-- y carga los puntos de cada alumno en cada ítem.
-- Nota de la práctica = puntos obtenidos ÷ puntos totales × 10, con 2 decimales (ej. 30/36 → 8,33).
-- Solo se calcula cuando el alumno tiene puntos en TODOS los ítems. Mínimo 1 (escala 1–10).
-- Esa nota va a assessment_scores y de ahí a la nota trimestral (migración 004).

create table public.assessment_items (
  id            uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  position      smallint not null check (position >= 1),
  name          text,
  max_points    numeric(6,2) not null check (max_points > 0),
  unique (assessment_id, position)
);

create table public.item_scores (
  item_id     uuid not null references public.assessment_items(id) on delete cascade,
  student_id  uuid not null references public.students(id),
  points      numeric(6,2) not null check (points >= 0),
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  primary key (item_id, student_id)
);
create index on public.item_scores (student_id);

create trigger stamp before insert or update on public.item_scores
  for each row execute function public.stamp_row();

create or replace function public.item_assessment(i uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select assessment_id from public.assessment_items where id = i
$$;
grant execute on function public.item_assessment(uuid) to authenticated;

-- Validaciones: puntos <= máximo del ítem, y alumno del mismo curso.
create or replace function public.check_item_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare mx numeric; c text;
begin
  select i.max_points, a.course_id into mx, c
  from public.assessment_items i join public.assessments a on a.id = i.assessment_id
  where i.id = new.item_id;
  if new.points > mx then
    raise exception 'El puntaje (%) supera el máximo del ítem (%)', new.points, mx;
  end if;
  if public.student_course(new.student_id) is distinct from c then
    raise exception 'El alumno no pertenece al curso de la evaluación';
  end if;
  return new;
end $$;
create trigger check_item before insert or update on public.item_scores
  for each row execute function public.check_item_score();

-- Nota de la práctica para un alumno (null si faltan ítems o no tiene ítems).
create or replace function public.practice_score(a uuid, st uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case when count(*) > 0 and count(s.points) = count(*)
              then greatest(1, round(sum(s.points) / sum(i.max_points) * 10, 2)) end
  from public.assessment_items i
  left join public.item_scores s on s.item_id = i.id and s.student_id = st
  where i.assessment_id = a
$$;

create or replace function public.has_items(a uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.assessment_items where assessment_id = a)
$$;

-- En una práctica por ítems la nota NO se escribe a mano: siempre se recalcula.
create or replace function public.force_practice_score() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.has_items(new.assessment_id) then
    new.score := public.practice_score(new.assessment_id, new.student_id);
  end if;
  return new;
end $$;
-- Corre antes de check_student / stamp (orden alfabético de triggers: "a_..." primero).
create trigger a_force_practice before insert or update on public.assessment_scores
  for each row execute function public.force_practice_score();

-- Recalcula la nota de práctica de un alumno (crea, actualiza o borra la fila).
create or replace function public.recalc_practice(a uuid, st uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  if not exists (select 1 from public.assessments where id = a) then return; end if;
  if not public.has_items(a) then return; end if;
  v := public.practice_score(a, st);
  if v is null then
    delete from public.assessment_scores where assessment_id = a and student_id = st and observation is null;
    update public.assessment_scores set score = null where assessment_id = a and student_id = st and score is not null;
  else
    insert into public.assessment_scores (assessment_id, student_id) values (a, st)
    on conflict (assessment_id, student_id) do update set score = excluded.score
    where public.assessment_scores.score is distinct from v;
  end if;
end $$;

create or replace function public.on_item_score_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  a := public.item_assessment(coalesce(new.item_id, old.item_id));
  if a is not null then
    perform public.recalc_practice(a, coalesce(new.student_id, old.student_id));
  end if;
  return null;
end $$;
create trigger recalc after insert or update or delete on public.item_scores
  for each row execute function public.on_item_score_change();

-- Cambian los ítems (se agrega, se borra o cambia el máximo) → recalcular a todo el curso.
create or replace function public.on_item_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare a uuid := coalesce(new.assessment_id, old.assessment_id); s record;
begin
  if not exists (select 1 from public.assessments where id = a) then return null; end if;  -- se borró la evaluación
  for s in select st.id from public.students st
           join public.assessments ass on ass.course_id = st.course_id where ass.id = a loop
    perform public.recalc_practice(a, s.id);
  end loop;
  -- Si se borró el último ítem, la evaluación deja de ser por ítems: se borran sus notas calculadas.
  if not public.has_items(a) then
    delete from public.assessment_scores where assessment_id = a and observation is null;
    update public.assessment_scores set score = null where assessment_id = a;
  end if;
  return null;
end $$;
create trigger recalc after insert or update of max_points or delete on public.assessment_items
  for each row execute function public.on_item_change();

-- Auditoría
create trigger audit after insert or update or delete on public.assessment_items for each row execute function public.audit();
create trigger audit after insert or update or delete on public.item_scores      for each row execute function public.audit();

-- Permisos
alter table public.assessment_items enable row level security;
alter table public.item_scores      enable row level security;

create policy items_select on public.assessment_items for select to authenticated
  using (public.can_view_course(public.assessment_course(assessment_id)));
create policy items_write on public.assessment_items for all to authenticated
  using (public.can_edit_course(public.assessment_course(assessment_id)))
  with check (public.can_edit_course(public.assessment_course(assessment_id)));

create policy iscores_select on public.item_scores for select to authenticated
  using (public.can_view_course(public.assessment_course(public.item_assessment(item_id))));
create policy iscores_write on public.item_scores for all to authenticated
  using (public.can_edit_course(public.assessment_course(public.item_assessment(item_id))))
  with check (public.can_edit_course(public.assessment_course(public.item_assessment(item_id))));

grant select, insert, update, delete on public.assessment_items, public.item_scores to authenticated;

-- No se puede bajar el máximo de un ítem por debajo de un puntaje ya cargado.
create or replace function public.check_item_max() returns trigger
language plpgsql security definer set search_path = public as $$
declare mx numeric;
begin
  select max(points) into mx from public.item_scores where item_id = new.id;
  if mx is not null and mx > new.max_points then
    raise exception 'Hay alumnos con % puntos en el ítem %; el máximo no puede ser menor', mx, new.position;
  end if;
  return new;
end $$;
create trigger check_max before update of max_points on public.assessment_items
  for each row execute function public.check_item_max();
