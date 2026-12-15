-- 063 · Legajos de docentes.
-- Cada usuario del personal tiene un legajo: datos personales (tabla nueva) y un resumen armado con lo que ya
-- registra el sistema: cursos asignados, actividad diaria (registro de cambios), evaluaciones cargadas por
-- materia y fecha, planificaciones entregadas en término / fuera de término y actos donde es responsable.
-- Ve y edita: Dirección. Cada docente ve su propio legajo (sin editar).
-- Desde el legajo del alumno se ven las docentes de su curso (course_teachers) y se puede saltar entre ambos.

create table public.staff_records (
  user_id           uuid primary key references public.profiles(id) on delete cascade,
  first_name        text check (length(first_name) <= 100),
  last_name         text check (length(last_name) <= 100),
  dni               text check (length(dni) <= 20),
  cuil              text check (length(cuil) <= 20),
  birth_date        date,
  nationality       text check (length(nationality) <= 60),
  address           text check (length(address) <= 200),
  phone             text check (length(phone) <= 40),
  personal_email    text check (length(personal_email) <= 200),
  emergency_name    text check (length(emergency_name) <= 120),
  emergency_phone   text check (length(emergency_phone) <= 40),
  degree            text check (length(degree) <= 200),        -- título
  hire_date         date,                                      -- fecha de ingreso
  position          text check (length(position) <= 120),      -- cargo
  employment_status text not null default 'active' check (employment_status in ('active','leave','inactive')),
  notes             text check (length(notes) <= 5000),
  updated_by        uuid references auth.users(id) default auth.uid(),
  updated_at        timestamptz not null default now()
);

create trigger stamp before insert or update on public.staff_records for each row execute function public.stamp_row();
create trigger audit after insert or update or delete on public.staff_records for each row execute function public.audit();

alter table public.staff_records enable row level security;
revoke all on public.staff_records from anon, authenticated;
grant select, insert, update on public.staff_records to authenticated;
create policy staff_records_select on public.staff_records for select to authenticated
  using (public.is_direccion() or user_id = auth.uid());
create policy staff_records_insert on public.staff_records for insert to authenticated with check (public.is_direccion());
create policy staff_records_update on public.staff_records for update to authenticated
  using (public.is_direccion()) with check (public.is_direccion());

create index if not exists audit_log_user_at on public.audit_log (user_id, at desc);
create index if not exists assessments_created_by on public.assessments (created_by);
create index if not exists act_tasks_user on public.act_tasks (user_id);

-- Resumen del legajo de una persona del personal. Dirección: cualquiera; docente: el propio.
create or replace function public.staff_legajo(p_user uuid, p_days int default 90) returns jsonb
language plpgsql stable security definer set search_path = public, planificacion as $$
declare r jsonb;
begin
  if not (public.is_direccion() or p_user = auth.uid()) then
    raise exception 'Sin permiso para ver este legajo.';
  end if;
  select jsonb_build_object(
    -- Cursos asignados
    'courses', coalesce((select jsonb_agg(jsonb_build_object('course_id', a.course_id, 'name', c.name, 'level', c.level,
                 'stage', c.stage, 'department', a.department, 'can_edit', a.can_edit, 'since', a.granted_at) order by a.department, c.stage, c.level, c.division)
               from course_access a join courses c on c.id = a.course_id where a.user_id = p_user), '[]'),
    -- Actividad por día y sección (registro de cambios)
    'activity', coalesce((select jsonb_agg(x order by x->>'day' desc, x->>'table_name') from (
                 select jsonb_build_object('day', (l.at at time zone 'America/Argentina/Buenos_Aires')::date, 'table_name', l.table_name,
                        'inserts', count(*) filter (where l.action = 'INSERT'), 'updates', count(*) filter (where l.action = 'UPDATE'),
                        'deletes', count(*) filter (where l.action = 'DELETE'), 'total', count(*)) x
                 from audit_log l where l.user_id = p_user and l.at >= now() - make_interval(days => p_days)
                 group by (l.at at time zone 'America/Argentina/Buenos_Aires')::date, l.table_name) t), '[]'),
    -- Evaluaciones tomadas y cargadas, por materia y fecha
    'exams', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'date', e.date, 'name', e.name, 'course_id', e.course_id,
                 'subject_id', e.subject_id, 'subject', s.name, 'term', e.term,
                 'scores', (select count(*) from assessment_scores sc where sc.assessment_id = e.id)) order by e.date desc)
               from assessments e join subjects s on s.id = e.subject_id where e.created_by = p_user), '[]'),
    -- Planificaciones semanales de los grados donde edita (Inglés / Castellano).
    -- Fecha límite: miércoles de la semana anterior, 23:59 (hora de Buenos Aires).
    'plans', coalesce((select jsonb_agg(p order by p->>'week_start' desc) from (
                 select jsonb_build_object('unit', u.title, 'grade', u.grade, 'department', u.department, 'week', w.week,
                        'week_start', ws, 'deadline', ws - 5, 'submitted_at', sub, 'review_status', w.review_status,
                        'state', case when sub is null then (case when (ws - 4) <= (now() at time zone 'America/Argentina/Buenos_Aires')::date then 'overdue' else 'pending' end)
                                      when (sub at time zone 'America/Argentina/Buenos_Aires')::date <= ws - 5 then 'on_time' else 'late' end) p
                 from planificacion.units u
                 join planificacion.week_plans w on w.unit_id = u.id
                 cross join lateral (select (date_trunc('week', u.start_date) + (w.week - 1) * interval '7 days')::date ws,
                        coalesce(nullif(w.data->>'weeklySubmittedAt', ''), nullif(w.data->>'completedByDailyAt', ''))::timestamptz sub) k
                 where u.start_date is not null and exists (
                   select 1 from course_access a join courses c on c.id = a.course_id
                   where a.user_id = p_user and a.can_edit and a.department = u.department and c.level = u.grade
                     and (u.department = 'es' or c.stage = 'primaria'))) t), '[]'),
    -- Actos: tareas asignadas y actos donde figura como responsable
    'acts', coalesce((select jsonb_agg(x order by x->>'date' desc) from (
                 select jsonb_build_object('kind', 'task', 'act_id', a.id, 'act', a.title, 'date', coalesce(t.due, a.date), 'act_date', a.date,
                        'task', t.title, 'done', t.done, 'status', a.status) x
                 from act_tasks t join acts a on a.id = t.act_id where t.user_id = p_user
                 union all
                 select jsonb_build_object('kind', 'person', 'act_id', a.id, 'act', a.title, 'date', a.date, 'act_date', a.date,
                        'task', null, 'done', a.status = 'realizado', 'status', a.status)
                 from act_people pp join acts a on a.id = pp.act_id where pp.user_id = p_user) t), '[]')
  ) into r;
  return r;
end $$;

-- Docentes asignados a un curso (para el legajo del alumno). Dirección y Preceptoría.
create or replace function public.course_teachers(p_course text) returns table (user_id uuid, full_name text, email text, department text, can_edit boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.email, a.department, a.can_edit
  from course_access a join profiles p on p.id = a.user_id
  where a.course_id = p_course and p.active and p.role is distinct from 'familia'
    and (public.is_direccion() or public.is_preceptoria())
  order by a.department, p.full_name
$$;

revoke execute on function public.staff_legajo(uuid, int), public.course_teachers(text) from anon, public;
grant execute on function public.staff_legajo(uuid, int), public.course_teachers(text) to authenticated;
