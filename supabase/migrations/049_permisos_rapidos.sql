-- 049 · Permisos rápidos: las mismas reglas de lectura, calculadas una vez por consulta.
--
-- Antes, cada fila leída (notas, puntajes, asistencia…) llamaba a varias funciones de permiso
-- (can_view_course, can_view_dept, dir_scoped…), y cada una hacía sus propias consultas.
-- Con 20.000–90.000 filas eso tardaba segundos: la vista de alertas llegaba a 16 s y la base la cortaba.
--
-- Ahora, para la persona que consulta, se arma una sola vez la lista de cursos, alumnos y
-- evaluaciones que puede ver (usando exactamente las mismas funciones de siempre) y cada fila
-- solo se busca en esa lista. Quién ve qué no cambia: solo cambia el USING de las reglas de
-- lectura. Las reglas de escritura (WITH CHECK, INSERT, UPDATE, DELETE) quedan iguales.

-- ---------- listas de la persona que consulta ----------
create or replace function public.my_view_courses() returns setof text
language sql stable security definer set search_path = public as $$
  select c.id from public.courses c where public.can_view_course(c.id)
$$;

-- 'curso|departamento' visibles (can_view_dept).
create or replace function public.my_view_course_depts() returns setof text
language sql stable security definer set search_path = public as $$
  select c.id || '|' || d.d from public.courses c cross join (values ('en'), ('es')) d(d)
  where public.can_view_dept(c.id, d.d)
$$;

create or replace function public.my_view_students() returns setof uuid
language sql stable security definer set search_path = public as $$
  select s.id from public.students s where s.course_id in (select public.my_view_courses())
$$;

-- 'alumno|departamento' visibles.
create or replace function public.my_view_student_depts() returns setof text
language sql stable security definer set search_path = public as $$
  select s.id::text || '|' || d.d from public.students s cross join (values ('en'), ('es')) d(d)
  where s.course_id || '|' || d.d in (select public.my_view_course_depts())
$$;

-- 'alumno|materia' visibles (según el departamento de la materia).
create or replace function public.my_view_student_subjects() returns setof text
language sql stable security definer set search_path = public as $$
  select s.id::text || '|' || x.id from public.students s cross join public.subjects x
  where s.course_id || '|' || x.department in (select public.my_view_course_depts())
$$;

create or replace function public.my_view_assessments() returns setof uuid
language sql stable security definer set search_path = public as $$
  select a.id from public.assessments a where a.course_id in (select public.my_view_courses())
$$;

-- 'curso|materia' visibles (según el departamento de la materia).
create or replace function public.my_view_course_subjects() returns setof text
language sql stable security definer set search_path = public as $$
  select c.id || '|' || x.id from public.courses c cross join public.subjects x
  where c.id || '|' || x.department in (select public.my_view_course_depts())
$$;

create or replace function public.my_view_assessments_dept() returns setof uuid
language sql stable security definer set search_path = public as $$
  select a.id from public.assessments a join public.subjects x on x.id = a.subject_id
  where a.course_id || '|' || x.department in (select public.my_view_course_depts())
$$;

create or replace function public.my_view_items() returns setof uuid
language sql stable security definer set search_path = public as $$
  select i.id from public.assessment_items i where i.assessment_id in (select public.my_view_assessments())
$$;

create or replace function public.my_view_items_dept() returns setof uuid
language sql stable security definer set search_path = public as $$
  select i.id from public.assessment_items i where i.assessment_id in (select public.my_view_assessments_dept())
$$;

-- Directivos de nivel: cursos y alumnos dentro de sus niveles.
create or replace function public.my_scope_courses() returns setof text
language sql stable security definer set search_path = public as $$
  select c.id from public.courses c where public.dir_in_scope(c.id)
$$;

create or replace function public.my_scope_students() returns setof uuid
language sql stable security definer set search_path = public as $$
  select s.id from public.students s where s.course_id in (select public.my_scope_courses())
$$;

revoke execute on function public.my_view_courses(), public.my_view_course_depts(), public.my_view_course_subjects(), public.my_view_students(),
  public.my_view_student_depts(), public.my_view_student_subjects(), public.my_view_assessments(),
  public.my_view_assessments_dept(), public.my_view_items(), public.my_view_items_dept(),
  public.my_scope_courses(), public.my_scope_students() from public, anon;
grant execute on function public.my_view_courses(), public.my_view_course_depts(), public.my_view_course_subjects(), public.my_view_students(),
  public.my_view_student_depts(), public.my_view_student_subjects(), public.my_view_assessments(),
  public.my_view_assessments_dept(), public.my_view_items(), public.my_view_items_dept(),
  public.my_scope_courses(), public.my_scope_students() to authenticated;

-- ---------- reglas de lectura (solo USING) ----------
-- Alumnos
alter policy students_select on public.students using (course_id in (select public.my_view_courses()));
alter policy dir_scope on public.students using ((select not public.dir_scoped()) or course_id in (select public.my_scope_courses()));

-- Notas trimestrales
alter policy term_select on public.term_grades using (student_id in (select public.my_view_students()));
alter policy dept_guard on public.term_grades using (student_id::text || '|' || subject_id in (select public.my_view_student_subjects()));

-- Evaluaciones, ítems y puntajes
alter policy assess_select on public.assessments using (course_id in (select public.my_view_courses()));
-- (con las columnas de la fila: así también vale para la evaluación que se está creando)
alter policy dept_guard on public.assessments using (course_id || '|' || subject_id in (select public.my_view_course_subjects()));
alter policy items_select on public.assessment_items using (assessment_id in (select public.my_view_assessments()));
alter policy dept_guard on public.assessment_items using (assessment_id in (select public.my_view_assessments_dept()));
alter policy scores_select on public.assessment_scores using (assessment_id in (select public.my_view_assessments()));
alter policy dept_guard on public.assessment_scores using (assessment_id in (select public.my_view_assessments_dept()));
alter policy iscores_select on public.item_scores using (item_id in (select public.my_view_items()));
alter policy dept_guard on public.item_scores using (item_id in (select public.my_view_items_dept()));

-- Report cards, comentarios e informe conceptual
alter policy rmarks_select on public.report_marks using (student_id in (select public.my_view_students()));
alter policy dept_guard on public.report_marks using (student_id::text || '|en' in (select public.my_view_student_depts()));
alter policy rcom_select on public.report_comments using (student_id in (select public.my_view_students()));
alter policy dept_guard on public.report_comments using (student_id::text || '|' || department in (select public.my_view_student_depts()));
alter policy concept_select on public.concept_marks using (student_id in (select public.my_view_students())
  and student_id::text || '|' || subject_id in (select public.my_view_student_subjects()));

-- Informes mensuales (familias)
alter policy dept_guard on familias.monthly_reports using (student_id::text || '|' || department in (select public.my_view_student_depts()));

-- Alcance de directivos de nivel en asistencia y legajos
do $$
declare t text;
begin
  foreach t in array array['attendance', 'authorized_pickups', 'guardian_restrictions', 'student_documents',
                           'student_guardians', 'student_health', 'student_records'] loop
    execute format('alter policy dir_scope on familias.%I using ((select not public.dir_scoped()) or student_id in (select public.my_scope_students()))', t);
  end loop;
end $$;

-- Alumnos: las comprobaciones de rol, una vez por consulta (no por fila).
alter policy students_select_preceptoria on public.students using ((select public.is_preceptoria()));
alter policy students_write on public.students using ((select public.is_direccion()));
