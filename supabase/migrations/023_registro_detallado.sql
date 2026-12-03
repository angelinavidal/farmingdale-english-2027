-- 023: Registro de cambios con detalle y link al lugar del cambio (Administrator → Registro de cambios).
-- audit_feed() devuelve, por cada cambio: quién, qué (alumno, evaluación, familia…), dónde (curso · sección),
-- los campos que cambiaron (antes → después) y un "link" con lo necesario para abrir esa pantalla.
-- Solo Dirección (igual que el registro).

create or replace function public.audit_feed(p_limit int default 100, p_offset int default 0,
  p_user uuid default null, p_area text default null, p_people_only boolean default true)
returns table (id bigint, at timestamptz, who text, action text, table_name text, area text,
               place text, item text, changes jsonb, link jsonb)
language sql stable security definer set search_path = public, familias, planificacion as $$
  with base as (
    select l.*, coalesce(l.new_data, l.old_data) d,
      case when l.table_name in ('profiles','course_access') then 'admin'
           when l.table_name in ('families','guardians','family_students','attendance','monthly_reports','settings','days_off',
                                 'events','conversations','invites','email_queue') then 'fam'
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
        when 'profiles' then 'Usuarios' when 'course_access' then 'Usuarios (cursos asignados)'
        when 'attendance' then 'Asistencia' when 'days_off' then 'Asistencia (días sin clase)' when 'settings' then 'Ajustes'
        when 'families' then 'Familias' when 'guardians' then 'Familias' when 'family_students' then 'Familias'
        when 'monthly_reports' then 'Informes mensuales' when 'events' then 'Calendario' when 'conversations' then 'Mensajes'
        when 'invites' then 'App familias' when 'email_queue' then 'Envíos por mail'
        when 'units' then 'Unidades' when 'week_plans' then 'Planificación semanal' when 'timetables' then 'Horarios'
        when 'print_jobs' then 'Impresión' else r.table_name end),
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
    end,
    -- Adónde lleva el link
    case r.ar
      when 'eval' then jsonb_build_object('m', 'eval',
        'tab', case r.table_name when 'term_grades' then 'trimestrales' when 'students' then 'alumnos'
                                 when 'report_marks' then 'reportcards' when 'report_comments' then 'reportcards' else 'evaluaciones' end,
        'course', c.id, 'assessment', a.id, 'subject', coalesce(a.subject_id::text, r.d->>'subject_id'),
        'term', coalesce(a.term::text, r.d->>'term'), 'student', s.id)
      when 'admin' then jsonb_build_object('m', 'admin',
        'user', case when r.table_name = 'profiles' then coalesce(r.row_key->>'id', r.d->>'id') else r.d->>'user_id' end)
      when 'fam' then jsonb_build_object('m', 'fam',
        'tab', case r.table_name when 'attendance' then 'asis' when 'days_off' then 'asis' when 'settings' then 'cfg'
                                 when 'monthly_reports' then 'inf' when 'events' then 'cal' when 'conversations' then 'msg'
                                 when 'invites' then 'app' when 'email_queue' then 'app' else 'fam' end,
        'course', c.id, 'student', s.id, 'date', r.d->>'date', 'month', r.d->>'month',
        'conv', case when r.table_name = 'conversations' and r.action <> 'DELETE' then r.d->>'id' end)
      else jsonb_build_object('m', 'plan') end
  from r
  left join public.profiles pr on pr.id = r.user_id
  left join public.assessments a on a.id = r.a_id
  left join public.students s on s.id = r.s_id
  left join public.courses c on c.id = coalesce(a.course_id, s.course_id, r.d->>'course_id')
  left join public.subjects sub on sub.id = coalesce(a.subject_id::text, r.d->>'subject_id')
  order by r.at desc, r.id desc
$$;
revoke execute on function public.audit_feed(int, int, uuid, text, boolean) from anon, public;
grant execute on function public.audit_feed(int, int, uuid, text, boolean) to authenticated;
