-- 039: Planificación del Departamento de Castellano (etapa 3).
-- La aplicación de Planificación es la misma; desde la tarjeta de Castellano se abre traducida y manda el
-- encabezado "x-fd-dept: es". Con eso:
--   · unidades y horarios guardan department = 'es' (por defecto toma el encabezado; sin encabezado, 'en');
--   · cada pantalla ve solo las unidades y horarios de su departamento;
--   · los permisos de Castellano miran los cursos asignados en Castellano. Grados: 1–6 = Primaria (1.º a 6.º grado),
--     7–12 = Secundaria (1.º a 6.º año). Inglés sigue con Primaria 1–6, como antes.
--   · los archivos de Castellano se guardan con la carpeta "es<grado>/…".

create or replace function planificacion.req_dept() returns text
language sql stable as $$
  select case when coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-fd-dept', 'en') = 'es' then 'es' else 'en' end
$$;

alter table planificacion.units add column department text not null default planificacion.req_dept() check (department in ('en','es'));
alter table planificacion.units drop constraint units_grade_check;
alter table planificacion.units add constraint units_grade_check
  check ((department = 'en' and grade between 1 and 6) or (department = 'es' and grade between 1 and 12));

alter table planificacion.timetables add column department text not null default planificacion.req_dept() check (department in ('en','es'));
alter table planificacion.timetables drop constraint timetables_grade_check;
alter table planificacion.timetables add constraint timetables_grade_check
  check ((department = 'en' and grade between 1 and 6) or (department = 'es' and grade between 1 and 12));
alter table planificacion.timetables drop constraint timetables_pkey;
alter table planificacion.timetables add primary key (department, grade);

-- Una unidad no cambia de grado ni de departamento.
create or replace function planificacion.unit_guard() returns trigger
language plpgsql security definer set search_path = planificacion as $$
begin
  if tg_op = 'UPDATE' and (new.grade <> old.grade or new.department <> old.department) then
    raise exception 'Una unidad no puede cambiar de grado ni de departamento.';
  end if;
  if tg_op = 'UPDATE' and new.weeks < old.weeks and exists (
      select 1 from planificacion.week_plans w where w.unit_id = new.id and w.week > new.weeks) then
    raise exception 'Hay semanas planificadas después de la semana %.', new.weeks;
  end if;
  return new;
end $$;

create or replace function planificacion.unit_dept(u uuid) returns text
language sql stable security definer set search_path = planificacion as $$
  select department from planificacion.units where id = u
$$;

-- Permisos por grado y departamento.
create or replace function planificacion.can_view_grade_d(g smallint, d text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when d = 'en' then planificacion.can_view_grade(g)
    else public.is_direccion() or coalesce(public.my_role() = 'consulta', false) or exists (
      select 1 from public.course_access a
      join public.courses c on c.id = a.course_id
      join public.profiles p on p.id = a.user_id
      where a.user_id = auth.uid() and a.department = 'es' and p.active and p.role = 'docente'
        and ((c.stage = 'primaria' and c.level = g) or (c.stage = 'secundaria' and c.level + 6 = g))) end
$$;
create or replace function planificacion.can_edit_grade_d(g smallint, d text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when d = 'en' then planificacion.can_edit_grade(g)
    else public.is_direccion() or exists (
      select 1 from public.course_access a
      join public.courses c on c.id = a.course_id
      join public.profiles p on p.id = a.user_id
      where a.user_id = auth.uid() and a.department = 'es' and a.can_edit and p.active and p.role = 'docente'
        and ((c.stage = 'primaria' and c.level = g) or (c.stage = 'secundaria' and c.level + 6 = g))) end
$$;

drop policy units_select on planificacion.units;
drop policy units_insert on planificacion.units;
drop policy units_update on planificacion.units;
create policy units_select on planificacion.units for select to authenticated
  using (planificacion.can_view_grade_d(grade, department));
create policy units_insert on planificacion.units for insert to authenticated
  with check (planificacion.can_edit_grade_d(grade, department));
create policy units_update on planificacion.units for update to authenticated
  using (planificacion.can_edit_grade_d(grade, department)) with check (planificacion.can_edit_grade_d(grade, department));

drop policy weeks_select on planificacion.week_plans;
drop policy weeks_insert on planificacion.week_plans;
drop policy weeks_update on planificacion.week_plans;
create policy weeks_select on planificacion.week_plans for select to authenticated
  using (planificacion.can_view_grade_d(planificacion.unit_grade(unit_id), planificacion.unit_dept(unit_id)));
create policy weeks_insert on planificacion.week_plans for insert to authenticated
  with check (planificacion.can_edit_grade_d(planificacion.unit_grade(unit_id), planificacion.unit_dept(unit_id)));
create policy weeks_update on planificacion.week_plans for update to authenticated
  using (planificacion.can_edit_grade_d(planificacion.unit_grade(unit_id), planificacion.unit_dept(unit_id)))
  with check (planificacion.can_edit_grade_d(planificacion.unit_grade(unit_id), planificacion.unit_dept(unit_id)));

drop policy tt_select on planificacion.timetables;
drop policy tt_insert on planificacion.timetables;
drop policy tt_update on planificacion.timetables;
create policy tt_select on planificacion.timetables for select to authenticated
  using (planificacion.can_view_grade_d(grade, department));
create policy tt_insert on planificacion.timetables for insert to authenticated
  with check (planificacion.can_edit_grade_d(grade, department));
create policy tt_update on planificacion.timetables for update to authenticated
  using (planificacion.can_edit_grade_d(grade, department)) with check (planificacion.can_edit_grade_d(grade, department));

drop policy print_select on planificacion.print_jobs;
create policy print_select on planificacion.print_jobs for select to authenticated
  using (public.my_role() in ('impresion', 'direccion')
         or planificacion.can_view_grade_d(planificacion.plan_grade(week_plan_id),
              (select u.department from planificacion.week_plans w join planificacion.units u on u.id = w.unit_id where w.id = week_plan_id)));

-- Cada pantalla trabaja con su departamento (el de la tarjeta por la que se entró).
create policy dept_scope on planificacion.units as restrictive for all to authenticated
  using (department = planificacion.req_dept()) with check (department = planificacion.req_dept());
create policy dept_scope on planificacion.timetables as restrictive for all to authenticated
  using (department = planificacion.req_dept()) with check (department = planificacion.req_dept());
create policy dept_scope on planificacion.week_plans as restrictive for all to authenticated
  using (planificacion.unit_dept(unit_id) = planificacion.req_dept()) with check (planificacion.unit_dept(unit_id) = planificacion.req_dept());

-- Lista de impresión: Impresión ve las de los dos departamentos (las de Castellano dicen "Castellano ·");
-- Dirección ve las del departamento de la pantalla.
create or replace function planificacion.print_queue()
returns table (week_plan_id uuid, grade smallint, unit_title text, week smallint, day smallint, day_date date,
               activity text, activity_no int, kind text, path text, name text, copies int,
               printed_at timestamptz, printed_by text)
language sql stable security definer set search_path = planificacion, public as $$
  select w.id, u.grade, case when u.department = 'es' then 'Castellano · ' || u.title else u.title end, w.week, d.i, u.start_date + (w.week - 1) * 7 + d.i,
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
    and (public.my_role() = 'impresion' or u.department = planificacion.req_dept())
    and p.value ~ '^[0-9]{1,3}$' and p.value::int between 1 and 500
    and (position(p.key in coalesce(a.act ->> 'html', '')) > 0
         or exists (select 1 from jsonb_array_elements(
                      case when jsonb_typeof(a.act -> 'files') = 'array' then a.act -> 'files' else '[]' end) f
                    where f ->> 'path' = p.key))
  order by 6 nulls last, 2, 4, 5, 8
$$;

revoke execute on function planificacion.req_dept(), planificacion.unit_dept(uuid), planificacion.can_view_grade_d(smallint, text),
  planificacion.can_edit_grade_d(smallint, text) from anon, public;
grant execute on function planificacion.req_dept(), planificacion.unit_dept(uuid), planificacion.can_view_grade_d(smallint, text),
  planificacion.can_edit_grade_d(smallint, text) to authenticated;

-- Archivos de Castellano: carpeta "es<grado>/…".
create policy "planificacion es: leer" on storage.objects for select to authenticated
  using (bucket_id = 'planificacion-adjuntos' and split_part(name, '/', 1) ~ '^es([1-9]|1[0-2])$'
         and (public.my_role() = 'impresion' or planificacion.can_view_grade_d(substr(split_part(name, '/', 1), 3)::smallint, 'es')));
create policy "planificacion es: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'planificacion-adjuntos' and split_part(name, '/', 1) ~ '^es([1-9]|1[0-2])$' and name ~* '\.(jpe?g|pdf)$'
              and planificacion.can_edit_grade_d(substr(split_part(name, '/', 1), 3)::smallint, 'es'));

insert into public.app_sections (key, enabled) values ('plan_es', true) on conflict (key) do nothing;
