-- 051 · Ajustes de velocidad sugeridos por el revisor de Supabase. No cambian quién ve qué.
--
-- 1. Usuarios (profiles) y accesos a cursos (course_access) se leen en casi todas las pantallas:
--    las comprobaciones que no dependen de la fila (quién soy, si soy Dirección, si tengo niveles)
--    se calculan una vez por consulta con (select …), no una vez por fila.
-- 2. Índices para las búsquedas por alumno, materia, responsable o mensaje que no los tenían.

alter policy profiles_select on public.profiles
  using (id = (select auth.uid()) or (select public.is_direccion()));
alter policy dir_scope on public.profiles
  using ((select not public.dir_scoped()) or public.dir_can_manage(id));
alter policy access_select on public.course_access
  using (user_id = (select auth.uid()) or (select public.is_direccion()));
alter policy dir_scope on public.course_access
  using ((select not public.dir_scoped()) or (public.dir_in_scope(course_id, department) and (user_id = (select auth.uid()) or public.dir_can_manage(user_id))));

create index if not exists term_grades_subject on public.term_grades (subject_id);
create index if not exists assessments_subject on public.assessments (subject_id);
create index if not exists alert_reviews_subject on public.alert_reviews (subject_id);
create index if not exists concept_marks_subject on public.concept_marks (subject_id);
create index if not exists report_marks_descriptor on public.report_marks (descriptor_id);
create index if not exists course_access_course on public.course_access (course_id);
create index if not exists acts_place on public.acts (place_id);
create index if not exists act_requests_item on public.act_requests (item_id);
create index if not exists student_guardians_guardian on familias.student_guardians (guardian_id);
create index if not exists authorized_pickups_student on familias.authorized_pickups (student_id);
create index if not exists conversations_student on familias.conversations (student_id);
create index if not exists messages_author on familias.messages (author_id);
create index if not exists conv_reads_user on familias.conv_reads (user_id);
create index if not exists email_queue_guardian on familias.email_queue (guardian_id);
create index if not exists admission_log_applicant on familias.admission_log (applicant_id);
create index if not exists admission_applicants_student on familias.admission_applicants (student_id);
create index if not exists noapp_mails_message on familias.noapp_mails (message_id);
