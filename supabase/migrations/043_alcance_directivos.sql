-- 043: cada directivo de nivel ve solo los cursos de su nivel y departamento.
-- Niveles (los mismos de Eventos Escolares, tabla act_heads): jardin (solo Castellano), primaria_es, primaria_en,
-- secundaria_es, secundaria_en. Un directivo SIN niveles es dirección general (ve todo), igual que el
-- Super Administrador. Afecta cursos, alumnos, notas, informes, boletines y planificación.

-- ¿Este directivo tiene niveles asignados?
create or replace function public.dir_scoped() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() and not public.is_super()
     and exists (select 1 from public.act_heads where user_id = auth.uid())
$$;

-- ¿El curso (y el departamento, si se indica) está dentro de sus niveles?
create or replace function public.dir_in_scope(c text, d text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.act_heads h join public.courses x on x.id = c
    where h.user_id = auth.uid()
      and case when x.stage = 'jardin' then h.level = 'jardin' and coalesce(d, 'es') = 'es'
               when d is null then h.level like x.stage || '\_%'
               else h.level = x.stage || '_' || d end)
$$;

create or replace function public.can_view_course(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select (public.is_direccion() and (not public.dir_scoped() or public.dir_in_scope(c))) or exists (
    select 1 from public.course_access a
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and a.course_id = c and p.active
      and p.role in ('docente','consulta'))
$$;

create or replace function public.can_edit_course(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select (public.is_direccion() and (not public.dir_scoped() or public.dir_in_scope(c))) or exists (
    select 1 from public.course_access a
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and a.course_id = c and a.can_edit
      and p.active and p.role = 'docente')
$$;

-- Notas por departamento (038): el directivo de nivel solo en su departamento.
create or replace function public.can_view_dept(c text, d text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when public.dir_scoped() then public.dir_in_scope(c, d)
              else coalesce(public.my_role() not in ('docente','consulta'), false)
                   or exists (select 1 from public.course_access where user_id = auth.uid() and course_id = c and department = d) end
$$;
create or replace function public.can_edit_dept(c text, d text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when public.dir_scoped() then public.dir_in_scope(c, d)
              else coalesce(public.my_role() <> 'docente', false)
                   or exists (select 1 from public.course_access where user_id = auth.uid() and course_id = c and department = d and can_edit) end
$$;

-- Vista previa del informe mensual: sin atajo para Dirección (la dirección general igual pasa).
create or replace function familias.report_data(p_student uuid, p_month date, p_dept text default 'en') returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
begin
  if p_dept not in ('en','es') then raise exception 'Departamento inválido.'; end if;
  if not (public.can_view_course(public.student_course(p_student)) and public.can_view_dept(public.student_course(p_student), p_dept)) then
    raise exception 'No tenés permiso para ver este informe.';
  end if;
  return familias._report_data_d(p_student, p_month, p_dept);
end $$;

-- Planificación: el directivo de nivel ve y edita solo los grados de su nivel y departamento.
create or replace function planificacion.can_view_grade(g smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select (public.is_direccion() and (not public.dir_scoped() or exists (select 1 from public.act_heads where user_id = auth.uid() and level = 'primaria_en')))
      or coalesce(public.my_role() = 'consulta', false) or exists (
    select 1 from public.course_access a
    join public.courses c on c.id = a.course_id
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and a.department = 'en' and c.stage = 'primaria' and c.level = g and p.active and p.role = 'docente')
$$;
create or replace function planificacion.can_edit_grade(g smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select (public.is_direccion() and (not public.dir_scoped() or exists (select 1 from public.act_heads where user_id = auth.uid() and level = 'primaria_en')))
      or exists (
    select 1 from public.course_access a
    join public.courses c on c.id = a.course_id
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and a.department = 'en' and a.can_edit and c.stage = 'primaria' and c.level = g and p.active and p.role = 'docente')
$$;
create or replace function planificacion.can_view_grade_d(g smallint, d text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when d = 'en' then planificacion.can_view_grade(g)
    else (public.is_direccion() and (not public.dir_scoped() or exists (select 1 from public.act_heads where user_id = auth.uid()
            and level = case when g <= 6 then 'primaria_es' else 'secundaria_es' end)))
      or coalesce(public.my_role() = 'consulta', false) or exists (
      select 1 from public.course_access a
      join public.courses c on c.id = a.course_id
      join public.profiles p on p.id = a.user_id
      where a.user_id = auth.uid() and a.department = 'es' and p.active and p.role = 'docente'
        and ((c.stage = 'primaria' and c.level = g) or (c.stage = 'secundaria' and c.level + 6 = g))) end
$$;
create or replace function planificacion.can_edit_grade_d(g smallint, d text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when d = 'en' then planificacion.can_edit_grade(g)
    else (public.is_direccion() and (not public.dir_scoped() or exists (select 1 from public.act_heads where user_id = auth.uid()
            and level = case when g <= 6 then 'primaria_es' else 'secundaria_es' end)))
      or exists (
      select 1 from public.course_access a
      join public.courses c on c.id = a.course_id
      join public.profiles p on p.id = a.user_id
      where a.user_id = auth.uid() and a.department = 'es' and a.can_edit and p.active and p.role = 'docente'
        and ((c.stage = 'primaria' and c.level = g) or (c.stage = 'secundaria' and c.level + 6 = g))) end
$$;

revoke execute on function public.dir_scoped(), public.dir_in_scope(text, text) from anon, public;
grant execute on function public.dir_scoped(), public.dir_in_scope(text, text) to authenticated;

-- Alumnos, asistencia y legajos: Dirección los ve por reglas propias; al directivo de nivel se le limita a su nivel.
create policy dir_scope on public.students as restrictive for all to authenticated
  using (not public.dir_scoped() or public.dir_in_scope(course_id))
  with check (not public.dir_scoped() or public.dir_in_scope(course_id));
do $do$
declare t text;
begin
  foreach t in array array['attendance','student_records','student_health','authorized_pickups','student_documents','student_guardians'] loop
    execute format('create policy dir_scope on familias.%I as restrictive for all to authenticated
      using (not public.dir_scoped() or public.dir_in_scope(public.student_course(student_id)))
      with check (not public.dir_scoped() or public.dir_in_scope(public.student_course(student_id)))', t);
  end loop;
end $do$;
