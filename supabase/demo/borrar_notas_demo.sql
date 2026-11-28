-- Borra TODAS las evaluaciones, notas y notas trimestrales (y su registro de cambios).
-- Usar solo antes de empezar a cargar notas reales. No toca alumnos, cursos ni usuarios.
delete from public.term_grades;
delete from public.assessments;          -- borra también sus notas (on delete cascade)
delete from public.audit_log where table_name in ('assessments', 'assessment_scores', 'term_grades');
