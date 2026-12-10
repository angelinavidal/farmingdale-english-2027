-- 040: Informe mensual por departamento (Inglés / Castellano).
--   · monthly_reports.department: un informe por alumno, mes y departamento.
--   · El informe de Castellano trae las evaluaciones y notas de las materias de Castellano del nivel del alumno
--     y el promedio general; en Jardín, el informe conceptual del trimestre. La asistencia es la misma.
--   · La docente escribe y presenta el informe de su departamento; Dirección aprueba (igual que antes).
--   · Al compartirlo con la familia, el mensaje dice de qué departamento es.

alter table familias.monthly_reports add column department text not null default 'en' check (department in ('en','es'));
alter table familias.monthly_reports drop constraint monthly_reports_student_id_month_key;
alter table familias.monthly_reports add constraint monthly_reports_student_month_dept_key unique (student_id, month, department);

create or replace function familias._report_data_d(p_student uuid, p_month date, p_dept text) returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
declare
  s public.students; st text; m0 date := date_trunc('month', p_month)::date; m1 date; y0 date; v_term smallint;
  cfg familias.settings; school_days int; res jsonb; n_avg int;
begin
  m1 := (m0 + interval '1 month')::date;
  y0 := date_trunc('year', m0)::date;
  select * into s from public.students where id = p_student;
  if s.id is null then return null; end if;
  select stage into st from public.courses where id = s.course_id;
  select * into cfg from familias.settings where id = 1;

  -- Trimestre: el de las evaluaciones del mes (del departamento); si no hay, la última anterior; si tampoco, por el mes.
  select max(a.term) into v_term from public.assessments a join public.subjects x on x.id = a.subject_id and x.department = p_dept
   where a.course_id = s.course_id and a.date >= m0 and a.date < m1;
  if v_term is null then
    select a.term into v_term from public.assessments a join public.subjects x on x.id = a.subject_id and x.department = p_dept
     where a.course_id = s.course_id and a.date < m1 order by a.date desc limit 1;
  end if;
  v_term := coalesce(v_term, case when extract(month from m0) <= 5 then 1 when extract(month from m0) <= 8 then 2 else 3 end);

  select count(*) into school_days
  from generate_series(m0, least(m1 - 1, current_date), interval '1 day') d
  where extract(isodow from d) <= 5 and not exists (select 1 from familias.days_off o where o.date = d::date);

  select count(*) into n_avg from public.subjects x
   where x.department = p_dept and x.in_official_avg and (x.stages is null or st = any (x.stages));

  select jsonb_build_object(
    'department', p_dept,
    'stage', st,
    'student', jsonb_build_object('id', s.id, 'full_name', s.full_name, 'course_id', s.course_id,
                                  'course', (select name from public.courses where id = s.course_id)),
    'month', to_char(m0, 'YYYY-MM-DD'),
    'term', v_term,
    'families', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name,
        'guardians', coalesce((select jsonb_agg(jsonb_build_object('name', g.last_name || ', ' || g.first_name, 'relation', g.relation)
                               order by g.last_name) from familias.guardians g where g.family_id = f.id and g.receives_reports), '[]'::jsonb))
        order by f.name)
      from familias.families f join familias.family_students fs on fs.family_id = f.id where fs.student_id = s.id), '[]'::jsonb),
    'evaluations', coalesce((select jsonb_agg(jsonb_build_object(
          'subject_id', a.subject_id, 'subject', sub.name, 'name', a.name, 'date', a.date,
          'score', sc.score, 'recovery_score', sc.recovery_score) order by sub.sort, a.date, a.name)
        from public.assessments a
        join public.subjects sub on sub.id = a.subject_id and sub.department = p_dept
        join public.assessment_scores sc on sc.assessment_id = a.id and sc.student_id = s.id
        where a.course_id = s.course_id and a.date >= m0 and a.date < m1
          and (sc.score is not null or sc.recovery_score is not null)), '[]'::jsonb),
    'term_grades', coalesce((select jsonb_agg(jsonb_build_object('subject_id', sub.id, 'subject', sub.name,
          'score', tg.score, 'in_official_avg', sub.in_official_avg) order by sub.sort)
        from public.subjects sub
        left join public.term_grades tg on tg.subject_id = sub.id and tg.student_id = s.id and tg.term = v_term
        where sub.department = p_dept and sub.grading = 'numeric' and (sub.stages is null or st = any (sub.stages))), '[]'::jsonb),
    'official_avg', (select case when (p_dept = 'en' and count(tg.score) = 4) or (p_dept = 'es' and n_avg > 0 and count(tg.score) = n_avg)
                                 then round(avg(tg.score), 2) end
        from public.term_grades tg join public.subjects sub on sub.id = tg.subject_id and sub.in_official_avg and sub.department = p_dept
        where tg.student_id = s.id and tg.term = v_term),
    'concept', coalesce((select jsonb_agg(jsonb_build_object('subject', sub.name, 'mark', cm.mark, 'comment', cm.comment) order by sub.sort)
        from public.subjects sub
        left join public.concept_marks cm on cm.subject_id = sub.id and cm.student_id = s.id and cm.term = v_term
        where sub.department = p_dept and sub.grading = 'conceptual' and (sub.stages is null or st = any (sub.stages))), '[]'::jsonb),
    'attendance', jsonb_build_object(
      'school_days', school_days,
      'absent', (select count(*) from familias.attendance where student_id = s.id and date >= m0 and date < m1 and status = 'absent'),
      'absent_justified', (select count(*) from familias.attendance where student_id = s.id and date >= m0 and date < m1 and status = 'absent' and justified),
      'late', (select count(*) from familias.attendance where student_id = s.id and date >= m0 and date < m1 and status = 'late'),
      'early_leave', (select count(*) from familias.attendance where student_id = s.id and date >= m0 and date < m1 and status = 'early_leave'),
      'month_total', (select coalesce(sum(familias.weight(status)), 0) from familias.attendance where student_id = s.id and date >= m0 and date < m1),
      'year_total', (select coalesce(sum(familias.weight(status)), 0) from familias.attendance where student_id = s.id and date >= y0 and date < m1),
      'yearly_limit', cfg.yearly_limit,
      'dates', coalesce((select jsonb_agg(jsonb_build_object('date', date, 'status', status, 'justified', justified) order by date)
        from familias.attendance where student_id = s.id and date >= m0 and date < m1), '[]'::jsonb))
  ) into res;
  return res;
end $$;

-- El de Inglés de siempre.
create or replace function familias._report_data(p_student uuid, p_month date) returns jsonb
language sql stable security definer set search_path = familias, public as $$
  select familias._report_data_d(p_student, p_month, 'en')
$$;

drop function familias.report_data(uuid, date);
create or replace function familias.report_data(p_student uuid, p_month date, p_dept text default 'en') returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
begin
  if p_dept not in ('en','es') then raise exception 'Departamento inválido.'; end if;
  if not (public.is_direccion() or (public.can_view_course(public.student_course(p_student))
          and public.can_view_dept(public.student_course(p_student), p_dept))) then
    raise exception 'No tenés permiso para ver este informe.';
  end if;
  return familias._report_data_d(p_student, p_month, p_dept);
end $$;
revoke execute on function familias.report_data(uuid, date, text), familias._report_data_d(uuid, date, text) from anon, public, authenticated;
grant execute on function familias.report_data(uuid, date, text) to authenticated;

-- Flujo del informe: igual que antes, pero la docente debe tener el curso en ese departamento y la foto es del departamento.
create or replace function familias.report_guard() returns trigger
language plpgsql security definer set search_path = familias, public as $$
declare
  dir boolean := public.is_direccion();
  teacher boolean := public.can_edit_course(public.student_course(new.student_id))
                     and public.can_edit_dept(public.student_course(new.student_id), new.department);
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and (new.student_id <> old.student_id or new.month <> old.month or new.department <> old.department) then
    raise exception 'Un informe no puede cambiar de alumno, de mes ni de departamento.';
  end if;

  if dir then
    if tg_op = 'INSERT' or new.status is distinct from old.status or new.review_comment is distinct from old.review_comment then
      if new.status in ('Approved', 'Changes requested') then new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
    else
      new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
    end if;
    if new.status = 'Approved' and (tg_op = 'INSERT' or old.status <> 'Approved') then
      new.snapshot := familias._report_data_d(new.student_id, new.month, new.department);
      new.delivered_by := null; new.delivered_at := null;
    elsif new.status <> 'Approved' then
      new.snapshot := null; new.delivered_by := null; new.delivered_at := null;
    else
      new.snapshot := old.snapshot;
    end if;
  elsif teacher then
    if tg_op = 'INSERT' then
      if new.status not in ('Draft', 'Under review') then new.status := 'Draft'; end if;
      new.review_comment := null; new.reviewed_by := null; new.reviewed_at := null;
      new.snapshot := null; new.delivered_by := null; new.delivered_at := null;
    else
      new.review_comment := old.review_comment; new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
      new.snapshot := old.snapshot; new.delivered_by := old.delivered_by; new.delivered_at := old.delivered_at;
      if new.status is distinct from old.status
         and not (new.status = 'Under review' and old.status in ('Draft', 'Changes requested'))
         and not (new.status = 'Draft' and old.status = 'Under review') then
        raise exception 'Solo Dirección aprueba u observa informes.';
      end if;
      if old.status = 'Approved' and new.comment is distinct from old.comment then
        new.status := 'Under review'; new.snapshot := null; new.delivered_by := null; new.delivered_at := null;
      end if;
    end if;
  elsif public.is_preceptoria() and tg_op = 'UPDATE' then
    if new.comment is distinct from old.comment or new.status is distinct from old.status
       or new.review_comment is distinct from old.review_comment or new.snapshot is distinct from old.snapshot then
      raise exception 'Preceptoría solo puede marcar informes como entregados.';
    end if;
    if old.status <> 'Approved' then raise exception 'Solo se entregan informes aprobados por Dirección.'; end if;
    new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
    if new.delivered_at is not null and old.delivered_at is null then
      new.delivered_by := auth.uid(); new.delivered_at := now();
    elsif new.delivered_at is null then
      new.delivered_by := null;
    else
      new.delivered_by := old.delivered_by; new.delivered_at := old.delivered_at;
    end if;
  else
    raise exception 'No tenés permiso para modificar este informe.';
  end if;
  return new;
end $$;

-- Una docente o Consulta ve solo los informes del departamento que tiene asignado.
create policy dept_guard on familias.monthly_reports as restrictive for all to authenticated
  using (public.can_view_dept(public.student_course(student_id), department))
  with check (public.can_edit_dept(public.student_course(student_id), department));

-- Portal de las familias: los informes aprobados dicen de qué departamento son.
drop function familias.my_reports(uuid);
create or replace function familias.my_reports(p_student uuid)
returns table (id uuid, month date, department text, comment text, snapshot jsonb, reviewed_at timestamptz)
language sql stable security definer set search_path = familias, public as $$
  select r.id, r.month, r.department, r.comment, r.snapshot, r.reviewed_at
  from familias.monthly_reports r
  where r.student_id = p_student and r.status = 'Approved'
    and p_student in (select familias.my_students())
  order by r.month desc, r.department
$$;
revoke execute on function familias.my_reports(uuid) from anon, public;
grant execute on function familias.my_reports(uuid) to authenticated;

-- Compartir con la familia: el mensaje dice el departamento y el adjunto lo lleva.
create or replace function familias._share_report(p_report uuid, p_author uuid) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare rep familias.monthly_reports; st public.students; f uuid; v_conv uuid; n int := 0; mes text; dep text;
begin
  select * into rep from familias.monthly_reports where id = p_report;
  if rep.id is null or rep.status <> 'Approved' then return 0; end if;
  select * into st from public.students where id = rep.student_id;
  mes := familias._mes(rep.month);
  dep := case when rep.department = 'es' then ' (Castellano)' else ' (Inglés)' end;
  for f in select family_id from familias.family_students where student_id = rep.student_id loop
    insert into familias.conversations (kind, subject, family_id, student_id, created_by)
    values ('direct', 'Informe de ' || mes || dep || ' · ' || st.full_name, f, st.id, p_author) returning id into v_conv;
    if p_author is not null then insert into familias.conv_staff values (v_conv, p_author) on conflict do nothing; end if;
    insert into familias.messages (conversation_id, author_id, body, attachments, notified)
    values (v_conv, p_author, 'Les compartimos el informe mensual' || dep || ' de ' || mes || ' de ' || st.first_name || '.',
            jsonb_build_array(jsonb_build_object('kind', 'report', 'student_id', st.id, 'month', rep.month, 'department', rep.department, 'student_name', st.full_name)), true);
    n := n + 1;
  end loop;
  if n > 0 then
    update familias.monthly_reports set shared_at = now() where id = rep.id;
  end if;
  return n;
end $$;
