-- 091: Las evaluaciones que crea el aula virtual quedan marcadas (assessments.source = 'aula'),
--   para mostrarlas con la etiqueta "Aula virtual" en Evaluación y Seguimiento.
alter table public.assessments add column if not exists source text check (source in ('aula'));
update public.assessments a set source = 'aula' from public.aula_items i where i.assessment_id = a.id and a.source is null;

create or replace function public.aula_grade(p_item uuid, p_student uuid, p_score numeric, p_feedback text, p_status text default 'corregida')
returns void language plpgsql security definer set search_path = public as $$
declare v public.aula_items; aid uuid;
begin
  select * into v from public.aula_items where id = p_item for update;
  if v.id is null or not public.aula_can_manage(v.course_id, v.subject_id) then raise exception 'No podés corregir en esta aula.'; end if;
  if v.kind = 'material' then raise exception 'Un material no se corrige.'; end if;
  if p_status not in ('corregida','devuelta') then raise exception 'Estado inválido.'; end if;
  if not exists (select 1 from public.students st where st.id = p_student and st.course_id = v.course_id
                 and (v.recipients is null or st.id = any (v.recipients))) then raise exception 'El alumno no es destinatario.'; end if;
  if p_score is not null and not v.gradable then raise exception 'Este contenido no lleva nota.'; end if;
  if p_score is not null and (p_score < 1 or p_score > 10) then raise exception 'La nota va de 1 a 10.'; end if;
  if p_status = 'devuelta' then p_score := null; end if;
  insert into public.aula_submissions (item_id, student_id, status, score, feedback, graded_by, graded_at)
  values (p_item, p_student, p_status, p_score, nullif(trim(p_feedback), ''), auth.uid(), now())
  on conflict (item_id, student_id) do update set status = excluded.status, score = excluded.score,
    feedback = excluded.feedback, graded_by = auth.uid(), graded_at = now();
  if v.gradable then
    aid := v.assessment_id;
    if aid is null and p_score is not null then
      insert into public.assessments (course_id, subject_id, term, date, name, source)
      values (v.course_id, v.subject_id, v.term, coalesce(v.due_at, v.publish_at)::date, v.title, 'aula') returning id into aid;
      update public.aula_items set assessment_id = aid where id = v.id;
    end if;
    if aid is not null then
      if p_score is null then
        delete from public.assessment_scores where assessment_id = aid and student_id = p_student;
      else
        insert into public.assessment_scores (assessment_id, student_id, score, observation)
        values (aid, p_student, p_score, 'Aula virtual')
        on conflict (assessment_id, student_id) do update set score = excluded.score;
      end if;
    end if;
  end if;
end $$;
