-- Farmingdale – English Assessment & Tracking System 2027
-- 029: Roles personalizados que crea el Super Administrador y Dirección asigna en Administrator.
--
-- Cada rol personalizado tiene:
--   · un nombre (ej. "Coordinadora de Primaria"),
--   · un rol base (direccion, docente, consulta, impresion o preceptoria): define qué DATOS puede ver y cambiar
--     (las reglas de la base siguen siendo las de ese rol; un rol personalizado nunca da más que su base),
--   · las secciones que ve (claves de app_sections): puede ver MENOS que su rol base, nunca más.
-- Al asignarlo, profiles.role pasa a ser el rol base (lo pone esta base, no la aplicación).

create table public.custom_roles (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 2 and 60),
  description text,
  base_role   text not null check (base_role in ('direccion','docente','consulta','impresion','preceptoria')),
  sections    text[] not null default '{}',
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id),
  updated_at  timestamptz not null default now()
);
create unique index custom_roles_name on public.custom_roles (lower(btrim(name)));

alter table public.custom_roles enable row level security;
revoke all on public.custom_roles from anon, authenticated;
grant select, insert, update, delete on public.custom_roles to authenticated;
-- Todos los usuarios activos leen los roles (para saber qué secciones ver y mostrar el nombre del rol).
create policy custom_roles_select on public.custom_roles for select to authenticated
  using (public.my_role() is not null);
create policy custom_roles_write on public.custom_roles for all to authenticated
  using (public.is_super()) with check (public.is_super());

create or replace function public.stamp_custom_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(new.name);
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
revoke execute on function public.stamp_custom_role() from anon, authenticated, public;
create trigger stamp before insert or update on public.custom_roles
  for each row execute function public.stamp_custom_role();

alter table public.profiles add column custom_role_id uuid references public.custom_roles(id) on delete set null;
create index profiles_custom_role on public.profiles (custom_role_id);

-- Solo Dirección asigna roles personalizados (igual que los roles comunes), y el rol pasa a ser el base.
create or replace function public.apply_custom_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.custom_role_id is distinct from old.custom_role_id and auth.uid() is not null and not public.is_direccion() then
    raise exception 'Solo Dirección puede cambiar roles o estado de usuarios';
  end if;
  if new.custom_role_id is not null then
    if new.role = 'familia' then raise exception 'Las familias no usan roles personalizados'; end if;
    new.role := (select base_role from public.custom_roles where id = new.custom_role_id);
  end if;
  return new;
end $$;
revoke execute on function public.apply_custom_role() from anon, authenticated, public;
-- "a_" para que corra antes que protect (que valida, entre otras cosas, que Dirección no se quite su propio rol).
create trigger a_custom_role before update on public.profiles
  for each row execute function public.apply_custom_role();

-- Si el Super Administrador cambia el rol base, cambia el de todos los usuarios que lo tienen.
create or replace function public.propagate_custom_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.base_role is distinct from old.base_role then
    if exists (select 1 from public.profiles where custom_role_id = new.id and id = auth.uid() and old.base_role = 'direccion') then
      raise exception 'No podés quitarle Dirección al rol que tenés vos';
    end if;
    update public.profiles set role = new.base_role where custom_role_id = new.id;
  end if;
  return new;
end $$;
revoke execute on function public.propagate_custom_role() from anon, authenticated, public;
create trigger propagate after update on public.custom_roles
  for each row execute function public.propagate_custom_role();

-- Queda en el registro de cambios.
create trigger audit after insert or update or delete on public.custom_roles
  for each row execute function public.audit();

-- Registro de cambios (026): los roles personalizados van al área Administrator.
create or replace function public.audit_feed(p_limit int default 100, p_offset int default 0,
  p_user uuid default null, p_area text default null, p_people_only boolean default true)
returns table (id bigint, at timestamptz, who text, action text, table_name text, area text,
               place text, item text, changes jsonb)
language sql stable security definer set search_path = public, familias, planificacion as $$
  with base as (
    select l.*, coalesce(l.new_data, l.old_data) d,
      case when l.table_name in ('profiles','course_access','custom_roles') then 'admin'
           when l.table_name in ('families','guardians','family_students','attendance','monthly_reports','settings','days_off',
                                 'events','conversations','invites','email_queue',
                                 'student_guardians','student_records','student_health','authorized_pickups','student_documents') then 'fam'
           when l.table_name in ('units','timetables','week_plans','print_jobs') then 'plan'
           else 'eval' end ar
    from public.audit_log l
    where coalesce(public.my_role() = 'direccion', false)
      and (p_user is null or l.user_id = p_user)
      and (not p_people_only or l.user_id is not null)
  ), pick as (
    select * from base b where p_area is null or b.ar = p_area
    order by b.at desc, b.id desc limit greatest(1, least(p_limit, 500)) offset greatest(p_offset, 0)
  ), r as (
    select p.*,
      case p.table_name when 'assessments' then (p.d->>'id')::uuid
                        when 'assessment_scores' then (p.d->>'assessment_id')::uuid
                        when 'assessment_items' then (p.d->>'assessment_id')::uuid
                        when 'item_scores' then (select ai.assessment_id from public.assessment_items ai where ai.id = (p.d->>'item_id')::uuid) end a_id,
      case when p.table_name = 'students' then (p.d->>'id')::uuid
           when p.d ? 'student_id' then (p.d->>'student_id')::uuid
           when p.table_name in ('families','guardians') then
             (select fs.student_id from familias.family_students fs
               where fs.family_id = (case when p.table_name = 'families' then p.d->>'id' else p.d->>'family_id' end)::uuid limit 1) end s_id
    from pick p
  )
  select r.id, r.at,
    coalesce(nullif(pr.full_name, ''), r.user_email, 'Sistema'),
    r.action, r.table_name, r.ar,
    -- Dónde
    concat_ws(' · ', c.name,
      case r.table_name
        when 'assessments' then 'Evaluaciones' when 'assessment_scores' then 'Evaluaciones' when 'assessment_items' then 'Evaluaciones'
        when 'item_scores' then 'Evaluaciones' when 'term_grades' then 'Notas del Trimestre' when 'students' then 'Alumnos'
        when 'report_marks' then 'Report Cards' when 'report_comments' then 'Report Cards'
        when 'profiles' then 'Usuarios' when 'custom_roles' then 'Super Administrador (roles)' when 'course_access' then 'Usuarios (cursos asignados)'
        when 'attendance' then 'Asistencia' when 'days_off' then 'Asistencia (días sin clase)' when 'settings' then 'Ajustes'
        when 'families' then 'Familias' when 'guardians' then 'Familias' when 'family_students' then 'Familias'
        when 'monthly_reports' then 'Informes mensuales' when 'events' then 'Calendario' when 'conversations' then 'Mensajes'
        when 'invites' then 'App familias' when 'email_queue' then 'Envíos por mail'
        when 'units' then 'Unidades' when 'week_plans' then 'Planificación semanal' when 'timetables' then 'Horarios'
        when 'print_jobs' then 'Impresión'
        when 'student_records' then 'Legajos' when 'student_health' then 'Legajos (salud)' when 'student_documents' then 'Legajos (documentos)'
        when 'authorized_pickups' then 'Legajos (retiro)' when 'student_guardians' then 'Legajos (responsables)' else r.table_name end),
    -- Qué
    case r.table_name
      when 'assessments' then concat_ws(' · ', sub.name, 'T' || (r.d->>'term'), r.d->>'name')
      when 'assessment_scores' then concat_ws(' · ', s.full_name, coalesce(a.name, '(evaluación borrada)'), sub.name)
      when 'item_scores' then concat_ws(' · ', s.full_name, a.name, 'ítem ' || (select ai.name from public.assessment_items ai where ai.id = (r.d->>'item_id')::uuid))
      when 'assessment_items' then concat_ws(' · ', a.name, 'ítem ' || (r.d->>'name'))
      when 'term_grades' then concat_ws(' · ', s.full_name, sub.name, 'T' || (r.d->>'term'))
      when 'students' then coalesce(s.full_name, concat_ws(', ', r.d->>'last_name', r.d->>'first_name'))
      when 'report_marks' then concat_ws(' · ', s.full_name, 'T' || (r.d->>'term'),
                                         left((select rd.text from public.report_descriptors rd where rd.id = r.d->>'descriptor_id'), 80))
      when 'report_comments' then concat_ws(' · ', s.full_name, 'comentario T' || (r.d->>'term'))
      when 'profiles' then coalesce(nullif(r.d->>'full_name', ''), r.d->>'email')
      when 'custom_roles' then 'Rol ' || (r.d->>'name')
      when 'course_access' then (select coalesce(nullif(x.full_name, ''), x.email) from public.profiles x where x.id = (r.d->>'user_id')::uuid)
      when 'attendance' then concat_ws(' · ', s.full_name, to_char((r.d->>'date')::date, 'DD/MM/YYYY'))
      when 'days_off' then concat_ws(' · ', to_char((r.d->>'date')::date, 'DD/MM/YYYY'), r.d->>'reason')
      when 'settings' then 'Cómputo de faltas y envíos'
      when 'families' then 'Familia ' || (r.d->>'name')
      when 'guardians' then concat_ws(' ', r.d->>'first_name', r.d->>'last_name')
                            || coalesce(' (familia ' || (select f.name from familias.families f where f.id = (r.d->>'family_id')::uuid) || ')', '')
      when 'family_students' then concat_ws(' · ', 'Familia ' || (select f.name from familias.families f where f.id = (r.d->>'family_id')::uuid), s.full_name)
      when 'monthly_reports' then concat_ws(' · ', s.full_name, familias._mes((r.d->>'month')::date))
      when 'events' then r.d->>'title'
      when 'conversations' then r.d->>'subject'
      when 'invites' then r.d->>'email'
      when 'email_queue' then r.d->>'email'
      when 'units' then concat_ws(' · ', r.d->>'grade', r.d->>'title')
      when 'week_plans' then concat_ws(' · ', (select u.grade || ' · ' || u.title from planificacion.units u where u.id = (r.d->>'unit_id')::uuid), 'semana ' || (r.d->>'week'))
      when 'timetables' then 'Horario ' || (r.d->>'grade')
      when 'student_records' then s.full_name
      when 'student_health' then s.full_name
      when 'student_documents' then concat_ws(' · ', s.full_name, r.d->>'file_name')
      when 'authorized_pickups' then concat_ws(' · ', s.full_name, (r.d->>'last_name') || ', ' || (r.d->>'first_name'))
      when 'student_guardians' then s.full_name
      else null end,
    -- Qué cambió: en una modificación, los campos distintos (antes → después); al crear/borrar, los valores principales.
    case when r.action = 'UPDATE' then
      (select coalesce(jsonb_agg(jsonb_build_object('f', k,
                'a', case when k in ('data','attachments','objectives','contents','description') then null else r.old_data->k end,
                'b', case when k in ('data','attachments','objectives','contents','description') then null else r.new_data->k end,
                'big', k in ('data','attachments','objectives','contents','description')) order by k), '[]'::jsonb)
       from jsonb_object_keys(r.new_data) k
       where (r.old_data->k) is distinct from (r.new_data->k)
         and not (k ~ '(_by|_at|_id)$' or k in ('id','snapshot','attempts','version') or (r.table_name = 'students' and k = 'full_name')))
    else
      (select coalesce(jsonb_agg(jsonb_build_object('f', k, case when r.action = 'DELETE' then 'a' else 'b' end, r.d->k) order by k), '[]'::jsonb)
       from jsonb_object_keys(r.d) k
       where k in ('score','recovery_score','theme','points','mark','comment','status','justified','reason','role','active','can_edit',
                   'date','max_points','starts_at','email','relation','configured','review_status','observation')
         and r.d->k is not null and r.d->>k <> '')
    end
  from r
  left join public.profiles pr on pr.id = r.user_id
  left join public.assessments a on a.id = r.a_id
  left join public.students s on s.id = r.s_id
  left join public.courses c on c.id = coalesce(a.course_id, s.course_id, r.d->>'course_id')
  left join public.subjects sub on sub.id = coalesce(a.subject_id::text, r.d->>'subject_id')
  order by r.at desc, r.id desc
$$;
