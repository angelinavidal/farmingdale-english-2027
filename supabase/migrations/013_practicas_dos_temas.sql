-- 013: Prácticas autónomas con Tema 1 y Tema 2 (pedido el 01/12/2026).
-- Cada tema tiene sus propios ítems y puntajes. A cada alumno se le asigna uno de los dos temas
-- y su nota sale de los ítems de SU tema (puntos ÷ total del tema × 10, mínimo 1, como en 005).
-- Si la práctica tiene los dos temas, el alumno sin tema asignado no tiene nota.
-- Las prácticas viejas (todos los ítems en el tema 1) siguen igual: el alumno sin tema cuenta como tema 1.

alter table public.assessment_items
  add column theme smallint not null default 1 check (theme in (1, 2));
alter table public.assessment_items drop constraint if exists assessment_items_assessment_id_position_key;
alter table public.assessment_items add constraint assessment_items_theme_position_key unique (assessment_id, theme, position);

alter table public.assessment_scores
  add column theme smallint check (theme in (1, 2));
comment on column public.assessment_scores.theme is 'Práctica autónoma: tema asignado al alumno (1 o 2).';

-- ¿La práctica tiene ítems en el tema 2?
create or replace function public.has_two_themes(a uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.assessment_items where assessment_id = a and theme = 2)
$$;

-- Nota de la práctica para un alumno con el tema dado (null si falta el tema o algún ítem de ese tema).
create or replace function public.practice_score(a uuid, st uuid, th smallint) returns numeric
language sql stable security definer set search_path = public as $$
  select case when count(*) > 0 and count(s.points) = count(*)
              then greatest(1, round(sum(s.points) / sum(i.max_points) * 10, 2)) end
  from public.assessment_items i
  left join public.item_scores s on s.item_id = i.id and s.student_id = st
  where i.assessment_id = a
    and i.theme = case when public.has_two_themes(a) then th else coalesce(th, 1) end
$$;
drop function if exists public.practice_score(uuid, uuid);

create or replace function public.force_practice_score() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.has_items(new.assessment_id) then
    new.score := public.practice_score(new.assessment_id, new.student_id, new.theme);
  end if;
  return new;
end $$;

create or replace function public.recalc_practice(a uuid, st uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v numeric; th smallint;
begin
  if not exists (select 1 from public.assessments where id = a) then return; end if;
  if not public.has_items(a) then return; end if;
  select theme into th from public.assessment_scores where assessment_id = a and student_id = st;
  v := public.practice_score(a, st, th);
  if v is null then
    delete from public.assessment_scores where assessment_id = a and student_id = st
      and observation is null and recovery_score is null and theme is null;
    update public.assessment_scores set score = null where assessment_id = a and student_id = st and score is not null;
  else
    insert into public.assessment_scores (assessment_id, student_id) values (a, st)
    on conflict (assessment_id, student_id) do update set score = excluded.score
    where public.assessment_scores.score is distinct from v;
  end if;
end $$;

-- Cambiar el tema de un ítem (de 1 a 2 o al revés) también recalcula al curso.
drop trigger if exists recalc on public.assessment_items;
create trigger recalc after insert or update of max_points, theme or delete on public.assessment_items
  for each row execute function public.on_item_change();
