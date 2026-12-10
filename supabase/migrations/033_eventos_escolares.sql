-- 033: "Actos escolares" pasa a llamarse "Eventos Escolares" (textos que ve el usuario; las tablas no cambian).
-- El aviso de lugar ocupado dice también cuándo se registró el evento, y act_conflicted() marca los eventos
-- confirmados que comparten lugar y horario con otro confirmado ("Conflicto").

drop function if exists public.act_conflicts(uuid, uuid, date, time, time);
create or replace function public.act_conflicts(p_act uuid, p_place uuid, p_date date, p_start time, p_end time)
returns table (title text, start_time time, end_time time, levels text[], status text, created_by_name text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.title, a.start_time, a.end_time, a.levels, a.status,
         coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1)), a.created_at
  from public.acts a left join public.profiles p on p.id = a.created_by
  where public.act_access() is not null and p_place is not null
    and a.place_id = p_place and a.date = p_date and a.id is distinct from p_act and a.status <> 'suspendido'
    and (p_start is null or a.end_time is null or a.end_time > p_start)
    and (p_end is null or a.start_time is null or a.start_time < p_end)
  order by a.start_time nulls first
$$;

-- Eventos (que quien consulta ve) confirmados con otro confirmado en el mismo lugar, día y horario.
create or replace function public.act_conflicted() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct a.id), '{}') from public.acts a
  join public.acts b on b.id <> a.id and b.place_id = a.place_id and b.date = a.date and b.status = 'confirmado'
   and (a.start_time is null or b.end_time is null or b.end_time > a.start_time)
   and (a.end_time is null or b.start_time is null or b.start_time < a.end_time)
  where a.status = 'confirmado' and a.place_id is not null and public.act_can_see(a.id)
$$;
revoke execute on function public.act_conflicts(uuid, uuid, date, time, time), public.act_conflicted() from anon, public;
grant execute on function public.act_conflicts(uuid, uuid, date, time, time), public.act_conflicted() to authenticated;

create or replace function public.act_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare mine text[] := public.act_my_levels();
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
    if auth.uid() is not null then new.status := 'borrador'; end if;
  else
    new.created_by := old.created_by; new.created_at := old.created_at;
    if auth.uid() is not null then
      if not public.act_is_head(old.levels) then
        -- Responsables: todo menos niveles y estado.
        if new.levels is distinct from old.levels or new.status is distinct from old.status then
          raise exception 'Solo un directivo del nivel cambia el nivel o el estado del evento.';
        end if;
      elsif exists (select 1 from unnest(new.levels) x where x <> all (old.levels) and x <> all (mine))
         or exists (select 1 from unnest(old.levels) x where x <> all (new.levels) and x <> all (mine)) then
        raise exception 'Solo podés sumar o quitar tus propios niveles.';
      end if;
    end if;
  end if;
  if cardinality(new.audience) = 0 then new.audience := null; end if;
  if new.audience is not null and exists (select 1 from unnest(new.audience) x where x not in (select id from public.courses)) then
    raise exception 'Curso inválido.';
  end if;
  new.title := btrim(new.title);
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;

create or replace function public.act_item_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.act_id is distinct from old.act_id then raise exception 'No se puede mover a otro evento.'; end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;

create or replace function public.act_duplicate(p_act uuid, p_date date, p_title text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.acts; v uuid;
begin
  select * into a from public.acts where id = p_act;
  if a.id is null or not public.act_is_head(a.levels) then raise exception 'Solo un directivo del nivel duplica el evento.'; end if;
  if not (a.levels <@ public.act_my_levels()) then raise exception 'El evento tiene niveles que no son tuyos.'; end if;
  insert into public.acts (title, levels, date, start_time, end_time, setup_at, place_id, place_note, participants, audience, notes)
  values (coalesce(nullif(btrim(p_title), ''), a.title), a.levels, p_date, a.start_time, a.end_time,
          case when a.setup_at is null then null else a.setup_at + (p_date - a.date) * interval '1 day' end,
          a.place_id, a.place_note, a.participants, a.audience, a.notes) returning id into v;
  insert into public.act_people (act_id, user_id) select v, user_id from public.act_people where act_id = p_act;
  insert into public.act_requests (act_id, item, qty, due_at, note, position)
  select v, item, qty, case when due_at is null then null else due_at + (p_date - a.date) * interval '1 day' end, null, position
  from public.act_requests where act_id = p_act;
  insert into public.act_tasks (act_id, title, user_id, due, position)
  select v, title, user_id, case when due is null then null else due + (p_date - a.date) end, position from public.act_tasks where act_id = p_act;
  return v;
end $$;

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
           when l.table_name in ('acts','act_people','act_requests','act_tasks','act_notices','act_places','act_heads') then 'actos'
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
        when 'authorized_pickups' then 'Legajos (retiro)' when 'student_guardians' then 'Legajos (responsables)'
        when 'acts' then 'Eventos Escolares' when 'act_people' then 'Eventos (responsables)' when 'act_requests' then 'Eventos (pedidos a Mantenimiento)'
        when 'act_tasks' then 'Eventos (tareas)' when 'act_notices' then 'Eventos (aviso a las familias)' when 'act_places' then 'Eventos (lugares)'
        when 'act_heads' then 'Eventos (niveles de los directivos)' else r.table_name end),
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
      when 'acts' then r.d->>'title'
      when 'act_places' then r.d->>'name'
      when 'act_heads' then concat_ws(' · ', (select coalesce(nullif(x.full_name, ''), x.email) from public.profiles x where x.id = (r.d->>'user_id')::uuid), r.d->>'level')
      when 'act_people' then concat_ws(' · ', (select t.title from public.acts t where t.id = (r.d->>'act_id')::uuid),
                                      (select coalesce(nullif(x.full_name, ''), x.email) from public.profiles x where x.id = (r.d->>'user_id')::uuid))
      when 'act_requests' then concat_ws(' · ', (select t.title from public.acts t where t.id = (r.d->>'act_id')::uuid), r.d->>'item')
      when 'act_tasks' then concat_ws(' · ', (select t.title from public.acts t where t.id = (r.d->>'act_id')::uuid), r.d->>'title')
      when 'act_notices' then concat_ws(' · ', (select t.title from public.acts t where t.id = (r.d->>'act_id')::uuid), r.d->>'subject')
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
