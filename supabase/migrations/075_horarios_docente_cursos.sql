-- 075 · Horarios: el docente solo ve los horarios de los cursos que tiene asignados
-- (como docente o co-docente de alguna materia del plan). El resto del personal sigue viendo todo.

create or replace function public.hor_ve_curso(p_course text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.my_role() is distinct from 'docente' then public.hor_staff()
    else exists (
      select 1 from public.hor_asignaciones a
      where a.course_id = p_course
        and (a.docente_id = public.hor_mi_docente()
             or exists (select 1 from public.hor_codocentes cd where cd.asignacion_id = a.id and cd.docente_id = public.hor_mi_docente())))
  end
$$;
revoke execute on function public.hor_ve_curso(text) from anon, public;
grant execute on function public.hor_ve_curso(text) to authenticated;

create or replace function public.hor_cursos(p_anio int) returns table (id text, name text, stage text, level smallint, division text)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.stage, c.level, c.division from public.courses c
  where c.year = p_anio and public.hor_ve_curso(c.id)
$$;

drop policy if exists hor_asignaciones_read on public.hor_asignaciones;
create policy hor_asignaciones_read on public.hor_asignaciones for select to authenticated using (public.hor_ve_curso(course_id));

drop policy if exists hor_codocentes_read on public.hor_codocentes;
create policy hor_codocentes_read on public.hor_codocentes for select to authenticated
  using (exists (select 1 from public.hor_asignaciones a where a.id = asignacion_id and public.hor_ve_curso(a.course_id)));

drop policy if exists hor_clases_read on public.hor_clases;
create policy hor_clases_read on public.hor_clases for select to authenticated
  using (public.hor_ve_curso(course_id) and exists (select 1 from public.hor_versiones v where v.id = version_id and v.estado = 'publicado'));
