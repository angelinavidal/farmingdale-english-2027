-- Portal de familias: pestaña Notas. Cada familia ve las notas de sus hijos (y solo de ellos):
-- notas trimestrales, conceptos de Jardín y cada evaluación con su nota.
create or replace function familias.my_grades(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = familias, public as $$
begin
  if not coalesce(public.my_role() = 'familia', false) then raise exception 'Solo para familias.'; end if;
  if not exists (select 1 from familias.my_students() s where s = p_student) then raise exception 'Alumno no vinculado a tu cuenta.'; end if;
  return jsonb_build_object(
    'subjects', coalesce((select jsonb_agg(jsonb_build_object('id', sub.id, 'name', sub.name, 'department', sub.department, 'grading', sub.grading) order by sub.department, sub.sort, sub.name)
      from public.subjects sub where sub.id in (
        select subject_id from public.term_grades where student_id = p_student
        union select subject_id from public.concept_marks where student_id = p_student
        union select a.subject_id from public.assessment_scores sc join public.assessments a on a.id = sc.assessment_id where sc.student_id = p_student)), '[]'::jsonb),
    'terms', coalesce((select jsonb_agg(jsonb_build_object('subject_id', subject_id, 'term', term, 'score', score, 'observation', observation))
      from public.term_grades where student_id = p_student), '[]'::jsonb),
    'concepts', coalesce((select jsonb_agg(jsonb_build_object('subject_id', subject_id, 'term', term, 'mark', mark, 'comment', comment))
      from public.concept_marks where student_id = p_student), '[]'::jsonb),
    'assessments', coalesce((select jsonb_agg(jsonb_build_object('subject_id', a.subject_id, 'term', a.term, 'date', a.date, 'name', a.name,
        'score', sc.score, 'recovery_score', sc.recovery_score, 'observation', sc.observation) order by a.date)
      from public.assessment_scores sc join public.assessments a on a.id = sc.assessment_id
      where sc.student_id = p_student and (sc.score is not null or sc.recovery_score is not null)), '[]'::jsonb));
end $$;
revoke all on function familias.my_grades(uuid) from public, anon;
grant execute on function familias.my_grades(uuid) to authenticated;
