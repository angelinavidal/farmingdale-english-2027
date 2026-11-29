-- Farmingdale – English Assessment & Tracking System 2027
-- 011: Planificación diaria en esquema propio "planificacion" (misma base, mismo login).
-- BORRADOR: no aplicado en Supabase. Lee usuarios, roles y asignaciones de public (profiles, course_access).
-- Tras aplicar: exponer el esquema "planificacion" en Project Settings → API → Exposed schemas.

create schema if not exists planificacion;
grant usage on schema planificacion to authenticated;
revoke all on schema planificacion from anon;

-- Reglas:
--   · Semana = lunes a viernes de un curso. La docente la presenta con fecha límite:
--     miércoles de la semana anterior (lunes − 5 días). Una vez presentada, solo la devuelve Dirección.
--   · Día = un día hábil de la semana. Cada día tiene bloques de actividad en orden.
--   · Bloque = actividad con pasos, grupo opcional (texto libre, lo elige cada docente) y materiales.
--   · Rutina = lista de ítems por curso, la edita cada docente de su curso (no está atada a la semana).
--   · Materiales = links con preview. Pueden ser para imprimir o de uso en clase.
--   · Feriados: los carga Dirección. Un feriado bloquea el día completo.

-- ============================================================
-- Feriados (los carga Dirección; los ve cualquier usuario habilitado)
-- ============================================================
create table planificacion.plan_holidays (
  day          date primary key,
  description  text not null check (length(trim(description)) between 1 and 200),
  created_by   uuid references auth.users(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_by   uuid references auth.users(id) default auth.uid(),
  updated_at   timestamptz not null default now()
);

-- ============================================================
-- Rutina por curso (oración, clima, días, poema, repaso oral…)
-- ============================================================
create table planificacion.plan_routine_items (
  id          uuid primary key default gen_random_uuid(),
  course_id   text not null references public.courses(id),
  position    smallint not null check (position >= 1),
  text        text not null check (length(trim(text)) between 1 and 200),
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  unique (course_id, position)
);

-- ============================================================
-- Semana: lunes, estado y entrega
-- ============================================================
create table planificacion.plan_weeks (
  id             uuid primary key default gen_random_uuid(),
  course_id      text not null references public.courses(id),
  monday         date not null check (extract(isodow from monday) = 1),
  status         text not null default 'borrador'
                 check (status in ('borrador','presentada','aprobada','observada')),
  submitted_at   timestamptz,
  submitted_by   uuid references auth.users(id),
  late           boolean not null default false,   -- presentada después de la fecha límite
  reviewed_at    timestamptz,
  reviewed_by    uuid references auth.users(id),
  review_comment text check (length(review_comment) <= 1000),
  created_by     uuid references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_by     uuid references auth.users(id) default auth.uid(),
  updated_at     timestamptz not null default now(),
  unique (course_id, monday)
);

-- Fecha límite: miércoles de la semana anterior = lunes − 5 días.
create or replace function planificacion.plan_deadline(m date) returns date
language sql immutable as $$ select m - 5 $$;

-- ============================================================
-- Días de la semana (lunes a viernes)
-- ============================================================
create table planificacion.plan_days (
  id         uuid primary key default gen_random_uuid(),
  week_id    uuid not null references planificacion.plan_weeks(id) on delete cascade,
  day        date not null,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (week_id, day)
);

-- ============================================================
-- Bloques de actividad (en orden dentro del día)
-- ============================================================
create table planificacion.plan_blocks (
  id          uuid primary key default gen_random_uuid(),
  week_id     uuid not null references planificacion.plan_weeks(id) on delete cascade,
  day_id      uuid not null references planificacion.plan_days(id) on delete cascade,
  position    smallint not null check (position >= 1),
  title       text not null check (length(trim(title)) between 1 and 200),
  steps       text,
  grupo       text check (length(trim(grupo)) <= 60),   -- texto libre; null = todo el curso
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  unique (day_id, position)
);

-- ============================================================
-- Materiales: links con preview. Para imprimir o de uso en clase.
-- ============================================================
create table planificacion.plan_materials (
  id            uuid primary key default gen_random_uuid(),
  week_id       uuid not null references planificacion.plan_weeks(id) on delete cascade,
  block_id      uuid references planificacion.plan_blocks(id) on delete cascade,
  title         text not null check (length(trim(title)) between 1 and 200),
  para_imprimir boolean not null default true,
  url           text not null check (url ~ '^https://'),
  created_by    uuid references auth.users(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_by    uuid references auth.users(id) default auth.uid(),
  updated_at    timestamptz not null default now()
);

-- ============================================================
-- Funciones auxiliares para las políticas
-- ============================================================
create or replace function planificacion.plan_week_course(w uuid) returns text
language sql stable security definer set search_path = planificacion, public as $$
  select course_id from planificacion.plan_weeks where id = w
$$;

-- La semana se puede cambiar: Dirección siempre; la docente del curso mientras no esté presentada
-- (estados borrador u observada).
create or replace function planificacion.plan_week_open(w uuid) returns boolean
language sql stable security definer set search_path = planificacion, public as $$
  select public.is_direccion() or exists (
    select 1 from planificacion.plan_weeks pw
    where pw.id = w and pw.status in ('borrador','observada') and public.can_edit_course(pw.course_id))
$$;

-- ============================================================
-- Reglas de negocio en la base (no solo en la pantalla)
-- ============================================================

-- Semana: quién cambia el estado y qué campos
create or replace function planificacion.plan_week_guard() returns trigger
language plpgsql security definer set search_path = planificacion, public as $$
begin
  if extract(isodow from new.monday) <> 1 then
    raise exception 'La semana tiene que empezar un lunes.';
  end if;

  if tg_op = 'INSERT' then
    if not public.is_direccion() then new.status := 'borrador'; end if;
    new.submitted_at := null; new.submitted_by := null; new.late := false;
    new.reviewed_at := null; new.reviewed_by := null;
    if not public.is_direccion() then new.review_comment := null; end if;
  elsif not public.is_direccion() then
    if old.status in ('presentada','aprobada') then
      raise exception 'Esta semana ya está presentada. Pedile a Dirección que la devuelva para editarla.';
    end if;
    if new.status not in ('borrador','presentada') then
      raise exception 'Solo Dirección puede aprobar u observar una planificación.';
    end if;
    new.reviewed_at := old.reviewed_at; new.reviewed_by := old.reviewed_by;
    new.review_comment := old.review_comment;
  elsif new.status in ('aprobada','observada') and new.status is distinct from old.status then
    new.reviewed_at := now(); new.reviewed_by := auth.uid();
    if new.status = 'observada' and coalesce(trim(new.review_comment), '') = '' then
      raise exception 'Escribí un comentario para observar la planificación.';
    end if;
  end if;

  -- Presentación: sella la hora y marca si llegó fuera de término
  if new.status = 'presentada' and (tg_op = 'INSERT' or old.status is distinct from 'presentada') then
    new.submitted_at := now();
    new.submitted_by := auth.uid();
    new.late := (now() at time zone 'America/Argentina/Buenos_Aires')::date > planificacion.plan_deadline(new.monday);
  end if;
  return new;
end $$;

create trigger plan_week_guard before insert or update on planificacion.plan_weeks
  for each row execute function planificacion.plan_week_guard();

-- Día: lunes a viernes de su semana y nunca un feriado
create or replace function planificacion.plan_day_guard() returns trigger
language plpgsql security definer set search_path = planificacion, public as $$
declare w_monday date;
begin
  select monday into w_monday from planificacion.plan_weeks where id = new.week_id;
  if new.day < w_monday or new.day > w_monday + 4 then
    raise exception 'El día tiene que caer de lunes a viernes de su semana.';
  end if;
  if exists (select 1 from planificacion.plan_holidays h where h.day = new.day) then
    raise exception 'Ese día es feriado.';
  end if;
  return new;
end $$;

create trigger plan_day_guard before insert or update on planificacion.plan_days
  for each row execute function planificacion.plan_day_guard();

-- Feriado nuevo: no puede caer sobre un día que ya tiene bloques
create or replace function planificacion.plan_holiday_guard() returns trigger
language plpgsql security definer set search_path = planificacion, public as $$
begin
  if exists (select 1 from planificacion.plan_blocks b join planificacion.plan_days d on d.id = b.day_id where d.day = new.day) then
    raise exception 'Hay actividades planificadas ese día. Quitarlas antes de cargar el feriado.';
  end if;
  return new;
end $$;

create trigger plan_holiday_guard before insert or update on planificacion.plan_holidays
  for each row execute function planificacion.plan_holiday_guard();

-- Sellos de usuario/fecha (misma función que el resto del sistema)
create trigger stamp before insert or update on planificacion.plan_holidays
  for each row execute function public.stamp_row();
create trigger stamp before insert or update on planificacion.plan_routine_items
  for each row execute function public.stamp_row();
create trigger stamp before insert or update on planificacion.plan_weeks
  for each row execute function public.stamp_row();
create trigger stamp before insert or update on planificacion.plan_days
  for each row execute function public.stamp_row();
create trigger stamp before insert or update on planificacion.plan_blocks
  for each row execute function public.stamp_row();
create trigger stamp before insert or update on planificacion.plan_materials
  for each row execute function public.stamp_row();

-- ============================================================
-- Auditoría: misma función que 009, con las claves de las tablas nuevas
-- ============================================================
create or replace function public.audit() returns trigger
language plpgsql security definer set search_path = planificacion, public as $$
declare
  k jsonb;
  r jsonb := to_jsonb(coalesce(new, old));
begin
  k := case tg_table_name
    when 'assessments'       then jsonb_build_object('id', r->'id')
    when 'assessment_scores' then jsonb_build_object('assessment_id', r->'assessment_id', 'student_id', r->'student_id')
    when 'term_grades'       then jsonb_build_object('student_id', r->'student_id', 'subject_id', r->'subject_id', 'term', r->'term')
    when 'course_access'     then jsonb_build_object('user_id', r->'user_id', 'course_id', r->'course_id')
    when 'item_scores'       then jsonb_build_object('item_id', r->'item_id', 'student_id', r->'student_id')
    when 'report_marks'      then jsonb_build_object('student_id', r->'student_id', 'descriptor_id', r->'descriptor_id', 'term', r->'term')
    when 'report_comments'   then jsonb_build_object('student_id', r->'student_id', 'term', r->'term')
    when 'plan_holidays'     then jsonb_build_object('day', r->'day')
    else jsonb_build_object('id', r->'id') end;
  insert into public.audit_log (user_id, user_email, table_name, action, row_key, old_data, new_data)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()),
          tg_table_name, tg_op, k,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke execute on function public.audit() from anon, authenticated, public;

create trigger audit after insert or update or delete on planificacion.plan_holidays
  for each row execute function public.audit();
create trigger audit after insert or update or delete on planificacion.plan_routine_items
  for each row execute function public.audit();
create trigger audit after insert or update or delete on planificacion.plan_weeks
  for each row execute function public.audit();
create trigger audit after insert or update or delete on planificacion.plan_days
  for each row execute function public.audit();
create trigger audit after insert or update or delete on planificacion.plan_blocks
  for each row execute function public.audit();
create trigger audit after insert or update or delete on planificacion.plan_materials
  for each row execute function public.audit();

-- ============================================================
-- Row Level Security
-- ============================================================
alter table planificacion.plan_holidays      enable row level security;
alter table planificacion.plan_routine_items enable row level security;
alter table planificacion.plan_weeks         enable row level security;
alter table planificacion.plan_days          enable row level security;
alter table planificacion.plan_blocks        enable row level security;
alter table planificacion.plan_materials     enable row level security;

-- Feriados: todos los habilitados leen; solo Dirección escribe.
create policy plan_hol_select on planificacion.plan_holidays for select to authenticated
  using (public.my_role() is not null);
create policy plan_hol_write on planificacion.plan_holidays for all to authenticated
  using (public.is_direccion()) with check (public.is_direccion());

-- Rutina: se ve según el curso; la edita quien puede editar el curso.
create policy plan_rout_select on planificacion.plan_routine_items for select to authenticated
  using (public.can_view_course(course_id));
create policy plan_rout_write on planificacion.plan_routine_items for all to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));

-- Semanas: se ven según el curso; la docente crea y edita mientras no esté presentada.
create policy plan_week_select on planificacion.plan_weeks for select to authenticated
  using (public.can_view_course(course_id));
create policy plan_week_insert on planificacion.plan_weeks for insert to authenticated
  with check (public.can_edit_course(course_id));
create policy plan_week_update on planificacion.plan_weeks for update to authenticated
  using (public.is_direccion() or (public.can_edit_course(course_id) and status in ('borrador','observada')))
  with check (public.can_edit_course(course_id));
create policy plan_week_delete on planificacion.plan_weeks for delete to authenticated
  using (public.is_direccion() or (public.can_edit_course(course_id) and status = 'borrador'));

-- Días, bloques y materiales: se ven según el curso de la semana; se escriben mientras la semana esté abierta.
create policy plan_day_select on planificacion.plan_days for select to authenticated
  using (public.can_view_course(planificacion.plan_week_course(week_id)));
create policy plan_day_write on planificacion.plan_days for all to authenticated
  using (planificacion.plan_week_open(week_id)) with check (planificacion.plan_week_open(week_id));

create policy plan_block_select on planificacion.plan_blocks for select to authenticated
  using (public.can_view_course(planificacion.plan_week_course(week_id)));
create policy plan_block_write on planificacion.plan_blocks for all to authenticated
  using (planificacion.plan_week_open(week_id)) with check (planificacion.plan_week_open(week_id));

create policy plan_mat_select on planificacion.plan_materials for select to authenticated
  using (public.can_view_course(planificacion.plan_week_course(week_id)));
create policy plan_mat_write on planificacion.plan_materials for all to authenticated
  using (planificacion.plan_week_open(week_id)) with check (planificacion.plan_week_open(week_id));

-- ============================================================
-- Permisos: sin acceso anónimo; funciones solo para usuarios con login
-- ============================================================
revoke all on planificacion.plan_holidays, planificacion.plan_routine_items, planificacion.plan_weeks,
  planificacion.plan_days, planificacion.plan_blocks, planificacion.plan_materials from anon;
grant select, insert, update, delete on planificacion.plan_holidays, planificacion.plan_routine_items, planificacion.plan_weeks,
  planificacion.plan_days, planificacion.plan_blocks, planificacion.plan_materials to authenticated;

revoke execute on function planificacion.plan_deadline(date), planificacion.plan_week_course(uuid),
  planificacion.plan_week_open(uuid), planificacion.plan_week_guard(), planificacion.plan_day_guard(),
  planificacion.plan_holiday_guard() from anon, public;
grant execute on function planificacion.plan_deadline(date), planificacion.plan_week_course(uuid),
  planificacion.plan_week_open(uuid) to authenticated;
