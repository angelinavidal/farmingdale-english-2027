-- 080: Resumen de la planificación diaria por curso, para directivos.
-- La planificación se guarda por grado y departamento (planificacion.units / week_plans); cada curso de
-- primaria (J1A, J1B…) usa la de su grado. Para una fecha, se busca la unidad en curso, la semana y el día.
-- Dirección general ve todos los cursos; el director de área, solo los de su nivel y departamento.
create or replace function planificacion.daily_summary(p_date date)
returns table(course_id text, course_name text, department text, grade int, unit_title text, week int, day_index int,
  focus text, activities jsonb, notes text, teacher text, plan_status text, review_status text, day_approved boolean, submitted_at text)
language sql stable security definer set search_path = planificacion, public as $$
  with c as (
    select x.id, x.name, x.level::int grade, d.dept
    from public.courses x cross join (values ('en'), ('es')) d(dept)
    where x.stage = 'primaria' and public.is_direccion()
      and (not public.dir_scoped() or public.dir_in_scope(x.id, d.dept))
  ), u as (
    select distinct on (c.id, c.dept) c.id cid, c.dept, un.*
    from c join planificacion.units un on un.grade = c.grade and coalesce(un.department, 'en') = c.dept
      and un.start_date <= p_date and un.start_date + un.weeks * 7 > p_date
    order by c.id, c.dept, un.start_date desc
  )
  select c.id, c.name, c.dept, c.grade, u.title,
    case when u.id is not null then (p_date - u.start_date) / 7 + 1 end,
    case when extract(isodow from p_date) between 1 and 5 then extract(isodow from p_date)::int - 1 end,
    d->>'focus', coalesce(d->'activities', '[]'::jsonb), nullif(d->>'notes', ''),
    w.data->>'teacher', w.data->>'status', w.review_status,
    extract(isodow from p_date)::int - 1 = any (coalesce(w.approved_days, '{}')),
    d->>'submittedAt'
  from c
  left join u on u.cid = c.id and u.dept = c.dept
  left join planificacion.week_plans w on w.unit_id = u.id and w.week = (p_date - u.start_date) / 7 + 1
  left join lateral (select w.data->'days'->(extract(isodow from p_date)::int - 1) d) dd on extract(isodow from p_date) between 1 and 5
  order by c.dept, c.grade, c.id
$$;
grant execute on function planificacion.daily_summary(date) to authenticated;
