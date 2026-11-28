-- 002: Row Level Security. Los permisos se controlan en la base, no en la pantalla.

alter table public.courses           enable row level security;
alter table public.subjects          enable row level security;
alter table public.students          enable row level security;
alter table public.profiles          enable row level security;
alter table public.course_access     enable row level security;
alter table public.assessments       enable row level security;
alter table public.assessment_scores enable row level security;
alter table public.term_grades       enable row level security;
alter table public.audit_log         enable row level security;

-- Sin acceso para usuarios anónimos (sin login): ninguna política es "to anon".
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.my_role(), public.is_direccion(), public.can_view_course(text),
  public.can_edit_course(text), public.student_course(uuid), public.assessment_course(uuid)
  to authenticated;

-- Cursos: cada uno ve los suyos; Dirección todos.
create policy courses_select on public.courses for select to authenticated
  using (public.can_view_course(id));

-- Materias: cualquier usuario habilitado.
create policy subjects_select on public.subjects for select to authenticated
  using (public.my_role() is not null);

-- Alumnos: lectura según curso; altas/bajas/cambios solo Dirección.
create policy students_select on public.students for select to authenticated
  using (public.can_view_course(course_id));
create policy students_write on public.students for all to authenticated
  using (public.is_direccion()) with check (public.is_direccion());

-- Perfiles: cada uno ve el suyo; Dirección ve y modifica todos.
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_direccion());
create policy profiles_update on public.profiles for update to authenticated
  using (public.is_direccion()) with check (public.is_direccion());

-- Asignaciones: cada uno ve las suyas; Dirección administra.
create policy access_select on public.course_access for select to authenticated
  using (user_id = auth.uid() or public.is_direccion());
create policy access_write on public.course_access for all to authenticated
  using (public.is_direccion()) with check (public.is_direccion());

-- Evaluaciones cotidianas
create policy assess_select on public.assessments for select to authenticated
  using (public.can_view_course(course_id));
create policy assess_insert on public.assessments for insert to authenticated
  with check (public.can_edit_course(course_id));
create policy assess_update on public.assessments for update to authenticated
  using (public.can_edit_course(course_id)) with check (public.can_edit_course(course_id));
create policy assess_delete on public.assessments for delete to authenticated
  using (public.can_edit_course(course_id));

create policy scores_select on public.assessment_scores for select to authenticated
  using (public.can_view_course(public.assessment_course(assessment_id)));
create policy scores_insert on public.assessment_scores for insert to authenticated
  with check (public.can_edit_course(public.assessment_course(assessment_id)));
create policy scores_update on public.assessment_scores for update to authenticated
  using (public.can_edit_course(public.assessment_course(assessment_id)))
  with check (public.can_edit_course(public.assessment_course(assessment_id)));
create policy scores_delete on public.assessment_scores for delete to authenticated
  using (public.can_edit_course(public.assessment_course(assessment_id)));

-- Notas trimestrales
create policy term_select on public.term_grades for select to authenticated
  using (public.can_view_course(public.student_course(student_id)));
create policy term_insert on public.term_grades for insert to authenticated
  with check (public.can_edit_course(public.student_course(student_id)));
create policy term_update on public.term_grades for update to authenticated
  using (public.can_edit_course(public.student_course(student_id)))
  with check (public.can_edit_course(public.student_course(student_id)));
create policy term_delete on public.term_grades for delete to authenticated
  using (public.can_edit_course(public.student_course(student_id)));

-- Registro de cambios: solo lectura y solo Dirección. Nadie lo puede editar ni borrar.
create policy audit_select on public.audit_log for select to authenticated
  using (public.is_direccion());

-- Permisos de tabla para usuarios con login (las políticas de arriba filtran filas).
grant select on public.courses, public.subjects, public.audit_log to authenticated;
grant select, insert, update, delete on public.students, public.course_access,
  public.assessments, public.assessment_scores, public.term_grades to authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.official_grades, public.assessment_averages to authenticated;
