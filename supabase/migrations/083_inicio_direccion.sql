-- 083 · Inicio de Dirección: todo lo que espera una decisión del directivo, filtrado por su área (act_heads),
-- y sus reuniones con familias de los próximos días.

create or replace function public.dir_home()
returns jsonb language plpgsql stable security definer set search_path = public, familias, planificacion as $$
declare v jsonb;
begin
  if not public.is_direccion() then return '{}'::jsonb; end if;
  select jsonb_build_object(
    -- Planificaciones semanales enviadas a revisión.
    'plans', (select coalesce(jsonb_agg(x order by x->>'since'), '[]') from (
        select jsonb_build_object('id', w.id, 'unit', u.title, 'grade', u.grade, 'department', u.department, 'week', w.week,
               'since', coalesce(w.updated_at, w.created_at),
               'course', (select string_agg(c.name, ' · ' order by c.name) from public.courses c where c.stage = 'primaria' and c.level = u.grade)) x
        from planificacion.week_plans w join planificacion.units u on u.id = w.unit_id
        where w.review_status = 'Under review'
          and (not public.dir_scoped() or exists (select 1 from public.courses c where c.stage = 'primaria' and c.level = u.grade
                                                  and public.dir_in_scope(c.id, u.department)))) q),
    -- Legajos de alumnos enviados a revisión.
    'records', (select count(*) from familias.student_records r join public.students s on s.id = r.student_id
                where r.file_status = 'review' and (not public.dir_scoped() or public.dir_in_scope(s.course_id))),
    -- Informes mensuales en revisión.
    'reports', (select count(*) from familias.monthly_reports m join public.students s on s.id = m.student_id
                where m.status in ('Under review', 'review') and (not public.dir_scoped() or public.dir_in_scope(s.course_id, m.department))),
    -- Avisos de eventos escolares a revisar antes de enviarlos.
    'notices', (select count(*) from public.act_notices n where n.status = 'review'),
    -- Reuniones con familias de los próximos 14 días.
    'meetings', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'day', m.day, 'start', m.start_time, 'end', m.end_time,
                   'reason', m.reason, 'student_id', m.student_id, 'student', s.full_name, 'course', c.name,
                   'requester', coalesce(p.full_name, p.email)) order by m.day, m.start_time), '[]')
                 from public.meetings m join public.students s on s.id = m.student_id left join public.courses c on c.id = s.course_id
                 join public.profiles p on p.id = m.requested_by
                 where m.staff = auth.uid() and m.status = 'reservada' and m.day between current_date and current_date + 14)
  ) into v;
  return v;
end $$;
revoke all on function public.dir_home() from public, anon;
grant execute on function public.dir_home() to authenticated;
