-- Farmingdale – English Assessment & Tracking System 2027
-- 011: Planificación (aplicación "Farmingdale Planning 2027") en esquema propio "planificacion".
-- Aplicada en Supabase el 29/11/2026. Misma base y mismo login; lee roles y asignaciones de public.
--
-- Después de aplicar:
--   1. Project Settings → API (Data API) → Exposed schemas: agregar "planificacion".
--   2. Storage → bucket "planificacion-adjuntos" → subir Planificacion/prototipo_privado/index.html
--      como app-privada/planificacion/index.html (solo Dirección puede escribir en app-privada/).
--
-- Reglas (decididas el 29/11/2026):
--   · Una planificación por GRADO: Junior 1 es una sola para J1A y J1B (lo mismo en cada grado).
--   · Edita y entrega: la docente con J1A o J1B asignado con permiso de edición, y Dirección.
--   · Ven: las docentes del grado, Dirección (ve y revisa todo) y Consulta (ve todo, sin editar).
--   · Unidad = tema de un grado con fecha de inicio y cantidad de semanas (1 a 30).
--   · Semana = planificación de lunes a viernes de una unidad (actividades por día). Se guarda como
--     documento (jsonb) tal como lo arma la aplicación. Entrega por día (azul) o semana completa (naranja).
--   · Fecha límite: miércoles de la semana anterior. Las horas de entrega las pone el servidor,
--     no la computadora de la docente, para que "a tiempo / tarde" sea confiable.
--   · Revisión (estado y comentario): solo Dirección.
--   · Horario anual por grado (4 períodos × 5 días × divisiones A y B): lo editan Dirección y las
--     docentes del grado.
--   · Adjuntos: solo JPG y PDF. En cada actividad la docente marca qué imágenes y PDF se imprimen y cuántas copias.
--   · Aprobación por día: Dirección aprueba días sueltos o la semana completa. Si la docente cambia un día
--     aprobado, ese día pierde la aprobación.
--   · Rol "impresion": ve solo la lista de impresión (lo marcado de los días aprobados), abre los archivos
--     y los marca como impresos. No ve Evaluaciones ni el resto de la planificación.

-- Rol nuevo: Impresión
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('direccion','docente','consulta','impresion'));

create schema if not exists planificacion;
revoke all on schema planificacion from anon, public;
grant usage on schema planificacion to authenticated;

-- ============================================================
-- Permisos por grado
-- ============================================================
-- Ve el grado: Dirección, Consulta (todo) o una docente activa con algún curso de ese grado.
create or replace function planificacion.can_view_grade(g smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() or coalesce(public.my_role() = 'consulta', false) or exists (
    select 1 from public.course_access a
    join public.courses c on c.id = a.course_id
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and c.level = g and p.active and p.role = 'docente')
$$;

-- Edita el grado: Dirección o una docente activa con un curso de ese grado y permiso de edición.
create or replace function planificacion.can_edit_grade(g smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() or exists (
    select 1 from public.course_access a
    join public.courses c on c.id = a.course_id
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and c.level = g and a.can_edit and p.active and p.role = 'docente')
$$;

-- ============================================================
-- Unidades
-- ============================================================
create table planificacion.units (
  id          uuid primary key default gen_random_uuid(),   -- la aplicación genera el id
  grade       smallint not null check (grade between 1 and 6),
  title       text not null check (length(trim(title)) between 1 and 200),
  weeks       smallint not null check (weeks between 1 and 30),
  start_date  date,
  objectives  text check (length(objectives) <= 5000),
  contents    text check (length(contents) <= 5000),
  created_by  uuid references auth.users(id),
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id),
  updated_at  timestamptz not null default now()
);

create or replace function planificacion.unit_grade(u uuid) returns smallint
language sql stable security definer set search_path = planificacion as $$
  select grade from planificacion.units where id = u
$$;

-- Una unidad no cambia de grado; no se puede achicar por debajo de semanas ya planificadas.
create or replace function planificacion.unit_guard() returns trigger
language plpgsql security definer set search_path = planificacion as $$
begin
  if tg_op = 'UPDATE' and new.grade <> old.grade then
    raise exception 'Una unidad no puede cambiar de grado.';
  end if;
  if tg_op = 'UPDATE' and new.weeks < old.weeks and exists (
      select 1 from planificacion.week_plans w where w.unit_id = new.id and w.week > new.weeks) then
    raise exception 'Hay semanas planificadas después de la semana %.', new.weeks;
  end if;
  return new;
end $$;

-- ============================================================
-- Planificación semanal (documento de la aplicación)
-- ============================================================
create table planificacion.week_plans (
  id             uuid primary key default gen_random_uuid(),
  unit_id        uuid not null references planificacion.units(id) on delete cascade,
  week           smallint not null check (week between 1 and 30),
  data           jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 1000000),
  version        integer not null default 1,      -- para no pisar cambios de otra docente del grado
  review_status  text not null default 'Draft'
                 check (review_status in ('Draft','Under review','Changes requested','Approved')),
  review_comment text check (length(review_comment) <= 2000),
  reviewed_by    uuid references auth.users(id),
  reviewed_at    timestamptz,
  approved_days  smallint[] not null default '{}'   -- días aprobados por Dirección (0 = lunes … 4 = viernes)
                 check (approved_days <@ '{0,1,2,3,4}'::smallint[]),
  created_by     uuid references auth.users(id),
  created_at     timestamptz not null default now(),
  updated_by     uuid references auth.users(id),
  updated_at     timestamptz not null default now(),
  unique (unit_id, week)
);
create index week_plans_unit on planificacion.week_plans (unit_id);

-- Hora del servidor en el mismo formato que usa la aplicación (ISO, UTC).
create or replace function planificacion.now_iso() returns jsonb
language sql stable set search_path = planificacion, public as $$
  select to_jsonb(to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
$$;

-- Si el campo de entrega cambió y no está vacío, se reemplaza por la hora del servidor.
create or replace function planificacion.server_stamp(n jsonb, o jsonb, p text[]) returns jsonb
language sql stable set search_path = planificacion, public as $$
  select case when n #>> p is not null and n #>> p is distinct from o #>> p
              then jsonb_set(n, p, planificacion.now_iso()) else n end
$$;

-- Registros nuevos de un historial de entregas: su hora también la pone el servidor.
create or replace function planificacion.server_stamp_history(n jsonb, o jsonb, p text[]) returns jsonb
language plpgsql stable set search_path = planificacion, public as $$
declare
  len int := coalesce(jsonb_array_length(case when jsonb_typeof(n #> p) = 'array' then n #> p end), 0);
  old_len int := coalesce(jsonb_array_length(case when jsonb_typeof(o #> p) = 'array' then o #> p end), 0);
begin
  for i in old_len .. len - 1 loop
    if jsonb_typeof(n #> (p || i::text)) = 'object' then
      n := jsonb_set(n, p || array[i::text, 'at'], planificacion.now_iso());
    end if;
  end loop;
  return n;
end $$;

create or replace function planificacion.week_plan_guard() returns trigger
language plpgsql security definer set search_path = planificacion, public as $$
declare
  u planificacion.units;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
begin
  select * into u from planificacion.units where id = new.unit_id;
  if new.week > u.weeks then
    raise exception 'La unidad tiene % semanas.', u.weeks;
  end if;
  if tg_op = 'UPDATE' and (new.unit_id <> old.unit_id or new.week <> old.week) then
    raise exception 'Una semana no puede cambiar de unidad ni de número.';
  end if;

  -- Revisión: solo Dirección. A las docentes se les conserva lo que había.
  if not public.is_direccion() then
    if tg_op = 'INSERT' then
      new.review_status := 'Draft'; new.review_comment := null;
      new.reviewed_by := null; new.reviewed_at := null; new.approved_days := '{}';
    else
      new.review_status := old.review_status; new.review_comment := old.review_comment;
      new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
      new.approved_days := old.approved_days;
    end if;
  else
    if tg_op = 'INSERT' or new.review_status is distinct from old.review_status
       or new.review_comment is distinct from old.review_comment
       or new.approved_days is distinct from old.approved_days then
      new.reviewed_by := auth.uid(); new.reviewed_at := now();
    end if;
    -- Aprobar la semana aprueba los cinco días.
    if new.review_status = 'Approved' and (tg_op = 'INSERT' or old.review_status is distinct from 'Approved') then
      new.approved_days := '{0,1,2,3,4}';
    end if;
    new.approved_days := array(select distinct x from unnest(new.approved_days) x order by x);
  end if;

  -- Versión: sube solo cuando cambia el contenido.
  if tg_op = 'INSERT' then new.version := 1;
  elsif new.data is distinct from old.data then new.version := old.version + 1;
  else new.version := old.version;
  end if;

  -- Horas de entrega del servidor (por día, semana completa y su historial).
  new.data := planificacion.server_stamp(new.data, o, array['weeklySubmittedAt']);
  new.data := planificacion.server_stamp(new.data, o, array['completedByDailyAt']);
  new.data := planificacion.server_stamp(new.data, o, array['submitted']);
  new.data := planificacion.server_stamp_history(new.data, o, array['weeklySubmissionHistory']);
  if jsonb_typeof(new.data -> 'days') = 'array' then
    for i in 0 .. jsonb_array_length(new.data -> 'days') - 1 loop
      new.data := planificacion.server_stamp(new.data, o, array['days', i::text, 'submittedAt']);
      new.data := planificacion.server_stamp_history(new.data, o, array['days', i::text, 'submissionHistory']);
    end loop;
  end if;

  -- Si la docente cambia un día aprobado, ese día deja de estar aprobado (Impresión ya no lo ve).
  if tg_op = 'UPDATE' and not public.is_direccion() then
    new.approved_days := array(select x from unnest(new.approved_days) x
                               where new.data -> 'days' -> x::int is not distinct from old.data -> 'days' -> x::int
                               order by x);
  end if;
  return new;
end $$;

-- ============================================================
-- Impresión: materiales marcados de los días aprobados
-- ============================================================
-- En cada actividad (data.days[d].activities[a]) la docente guarda "print": { "<archivo>": copias }.
-- Cuenta solo si el archivo sigue en la actividad (imagen en el texto o PDF adjunto).
create table planificacion.print_jobs (
  week_plan_id uuid not null references planificacion.week_plans(id) on delete cascade,
  path         text not null check (length(path) <= 500),
  copies       smallint not null check (copies between 1 and 500),
  printed_at   timestamptz not null default now(),
  printed_by   uuid references auth.users(id),
  primary key (week_plan_id, path)
);

create or replace function planificacion.plan_grade(w uuid) returns smallint
language sql stable security definer set search_path = planificacion as $$
  select u.grade from planificacion.week_plans p join planificacion.units u on u.id = p.unit_id where p.id = w
$$;

-- Quién y cuándo lo pone el servidor.
create or replace function planificacion.print_job_guard() returns trigger
language plpgsql security definer set search_path = planificacion, public as $$
begin
  new.printed_by := auth.uid();
  new.printed_at := now();
  return new;
end $$;

-- Lista de impresión: Impresión y Dirección. Para cualquier otro rol devuelve vacío.
create or replace function planificacion.print_queue()
returns table (week_plan_id uuid, grade smallint, unit_title text, week smallint, day smallint, day_date date,
               activity text, activity_no int, kind text, path text, name text, copies int,
               printed_at timestamptz, printed_by text)
language sql stable security definer set search_path = planificacion, public as $$
  select w.id, u.grade, u.title, w.week, d.i, u.start_date + (w.week - 1) * 7 + d.i,
         coalesce(nullif(trim(a.act ->> 'title'), ''), nullif(a.act ->> 'type', ''), 'Activity'), a.n::int,
         case when p.key ~* '\.pdf$' then 'pdf' else 'image' end, p.key,
         coalesce((select f ->> 'name' from jsonb_array_elements(
                     case when jsonb_typeof(a.act -> 'files') = 'array' then a.act -> 'files' else '[]' end) f
                   where f ->> 'path' = p.key limit 1), 'Image'),
         p.value::int, j.printed_at, pr.email
  from planificacion.week_plans w
  join planificacion.units u on u.id = w.unit_id
  cross join lateral unnest(w.approved_days) d(i)
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(w.data -> 'days' -> d.i::int -> 'activities') = 'array'
         then w.data -> 'days' -> d.i::int -> 'activities' else '[]' end) with ordinality a(act, n)
  cross join lateral jsonb_each_text(
    case when jsonb_typeof(a.act -> 'print') = 'object' then a.act -> 'print' else '{}' end) p
  left join planificacion.print_jobs j on j.week_plan_id = w.id and j.path = p.key
  left join public.profiles pr on pr.id = j.printed_by
  where public.my_role() in ('impresion', 'direccion')
    and p.value ~ '^[0-9]{1,3}$' and p.value::int between 1 and 500
    and (position(p.key in coalesce(a.act ->> 'html', '')) > 0
         or exists (select 1 from jsonb_array_elements(
                      case when jsonb_typeof(a.act -> 'files') = 'array' then a.act -> 'files' else '[]' end) f
                    where f ->> 'path' = p.key))
  order by 6 nulls last, 2, 4, 5, 8
$$;

-- ============================================================
-- Horario anual por grado
-- ============================================================
create table planificacion.timetables (
  grade       smallint primary key check (grade between 1 and 6),
  data        jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 100000),
  created_by  uuid references auth.users(id),
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id),
  updated_at  timestamptz not null default now()
);

-- ============================================================
-- Disparadores
-- ============================================================
create trigger unit_guard before update on planificacion.units
  for each row execute function planificacion.unit_guard();
create trigger week_plan_guard before insert or update on planificacion.week_plans
  for each row execute function planificacion.week_plan_guard();
create trigger print_job_guard before insert or update on planificacion.print_jobs
  for each row execute function planificacion.print_job_guard();

create trigger stamp before insert or update on planificacion.units
  for each row execute function public.stamp_row();
create trigger stamp before insert or update on planificacion.week_plans
  for each row execute function public.stamp_row();
create trigger stamp before insert or update on planificacion.timetables
  for each row execute function public.stamp_row();

-- Auditoría: misma función que 009, con la clave de los horarios.
create or replace function public.audit() returns trigger
language plpgsql security definer set search_path = public as $$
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
    when 'timetables'        then jsonb_build_object('grade', r->'grade')
    when 'print_jobs'        then jsonb_build_object('week_plan_id', r->'week_plan_id', 'path', r->'path')
    else jsonb_build_object('id', r->'id') end;
  insert into public.audit_log (user_id, user_email, table_name, action, row_key, old_data, new_data)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()),
          tg_table_name, tg_op, k,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke execute on function public.audit() from anon, authenticated, public;

create trigger audit after insert or update or delete on planificacion.units
  for each row execute function public.audit();
create trigger audit after insert or update or delete on planificacion.timetables
  for each row execute function public.audit();
create trigger audit after insert or update or delete on planificacion.print_jobs
  for each row execute function public.audit();
-- La semana se guarda sola mientras la docente escribe: en el registro quedan la creación, el borrado
-- y los cambios de revisión de Dirección (no cada guardado, para no llenar la base).
create trigger audit_ins_del after insert or delete on planificacion.week_plans
  for each row execute function public.audit();
create trigger audit_review after update on planificacion.week_plans
  for each row when (old.review_status is distinct from new.review_status
                     or old.review_comment is distinct from new.review_comment
                     or old.approved_days is distinct from new.approved_days)
  execute function public.audit();

-- ============================================================
-- Row Level Security
-- ============================================================
alter table planificacion.units      enable row level security;
alter table planificacion.week_plans enable row level security;
alter table planificacion.timetables enable row level security;
alter table planificacion.print_jobs enable row level security;

create policy units_select on planificacion.units for select to authenticated
  using (planificacion.can_view_grade(grade));
create policy units_insert on planificacion.units for insert to authenticated
  with check (planificacion.can_edit_grade(grade));
create policy units_update on planificacion.units for update to authenticated
  using (planificacion.can_edit_grade(grade)) with check (planificacion.can_edit_grade(grade));
create policy units_delete on planificacion.units for delete to authenticated
  using (public.is_direccion());

create policy weeks_select on planificacion.week_plans for select to authenticated
  using (planificacion.can_view_grade(planificacion.unit_grade(unit_id)));
create policy weeks_insert on planificacion.week_plans for insert to authenticated
  with check (planificacion.can_edit_grade(planificacion.unit_grade(unit_id)));
create policy weeks_update on planificacion.week_plans for update to authenticated
  using (planificacion.can_edit_grade(planificacion.unit_grade(unit_id)))
  with check (planificacion.can_edit_grade(planificacion.unit_grade(unit_id)));
create policy weeks_delete on planificacion.week_plans for delete to authenticated
  using (public.is_direccion());

create policy tt_select on planificacion.timetables for select to authenticated
  using (planificacion.can_view_grade(grade));
create policy tt_insert on planificacion.timetables for insert to authenticated
  with check (planificacion.can_edit_grade(grade));
create policy tt_update on planificacion.timetables for update to authenticated
  using (planificacion.can_edit_grade(grade)) with check (planificacion.can_edit_grade(grade));
create policy tt_delete on planificacion.timetables for delete to authenticated
  using (public.is_direccion());

-- Impresos: los ven Impresión, Dirección y quienes ven el grado; los marcan Impresión y Dirección.
create policy print_select on planificacion.print_jobs for select to authenticated
  using (public.my_role() in ('impresion', 'direccion')
         or planificacion.can_view_grade(planificacion.plan_grade(week_plan_id)));
create policy print_insert on planificacion.print_jobs for insert to authenticated
  with check (public.my_role() in ('impresion', 'direccion'));
create policy print_delete on planificacion.print_jobs for delete to authenticated
  using (public.my_role() in ('impresion', 'direccion'));

revoke all on all tables in schema planificacion from anon, public;
grant select, insert, update, delete on planificacion.units, planificacion.week_plans, planificacion.timetables to authenticated;
grant select, insert, delete on planificacion.print_jobs to authenticated;

revoke execute on all functions in schema planificacion from anon, public;
grant execute on function planificacion.can_view_grade(smallint), planificacion.can_edit_grade(smallint),
  planificacion.unit_grade(uuid), planificacion.plan_grade(uuid), planificacion.print_queue() to authenticated;

-- ============================================================
-- Archivos: bucket privado "planificacion-adjuntos"
--   <grado>/<unidad>/<semana>/<actividad>/<archivo>  → imágenes JPG y PDF de la planificación (solo esos formatos)
--   app-privada/planificacion/index.html            → la aplicación (solo la escribe Dirección)
-- ============================================================
-- Tipos admitidos: JPG y PDF (y la página de la aplicación, que sube solo Dirección).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('planificacion-adjuntos', 'planificacion-adjuntos', false, 10485760,   -- 10 MB por archivo
        array['image/jpeg', 'application/pdf', 'text/html'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

create policy "planificacion: leer" on storage.objects for select to authenticated
  using (bucket_id = 'planificacion-adjuntos' and (
    (name like 'app-privada/%' and public.my_role() is not null)
    or (split_part(name, '/', 1) ~ '^[1-6]$' and (public.my_role() = 'impresion'
        or planificacion.can_view_grade(split_part(name, '/', 1)::smallint)))));

create policy "planificacion: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'planificacion-adjuntos' and (
    (name like 'app-privada/%' and public.is_direccion())
    or (split_part(name, '/', 1) ~ '^[1-6]$' and name ~* '\.(jpe?g|pdf)$'
        and planificacion.can_edit_grade(split_part(name, '/', 1)::smallint))));

create policy "planificacion: reemplazar" on storage.objects for update to authenticated
  using (bucket_id = 'planificacion-adjuntos' and public.is_direccion())
  with check (bucket_id = 'planificacion-adjuntos' and public.is_direccion());

create policy "planificacion: borrar" on storage.objects for delete to authenticated
  using (bucket_id = 'planificacion-adjuntos' and public.is_direccion());
