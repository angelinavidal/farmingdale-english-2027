-- 004: La nota trimestral de cada materia es AUTOMÁTICA (decidido el 28/11/2026).
-- Nota trimestral = promedio de todas las evaluaciones del trimestre en esa materia
-- (incluidas las Prácticas autónomas), con 2 decimales. Las evaluaciones sin nota no cuentan.
-- La docente solo escribe la observación de cierre. Nadie puede cargar la nota a mano:
-- cualquier escritura en term_grades recalcula el valor desde las evaluaciones.

create or replace function public.term_avg(st uuid, sub text, t smallint) returns numeric
language sql stable security definer set search_path = public as $$
  select round(avg(sc.score), 2)
  from public.assessment_scores sc
  join public.assessments a on a.id = sc.assessment_id
  where sc.student_id = st and a.subject_id = sub and a.term = t and sc.score is not null
$$;

-- Toda fila de term_grades lleva siempre el promedio real (ignora lo que mande el cliente).
create or replace function public.force_term_avg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.score := public.term_avg(new.student_id, new.subject_id, new.term);
  return new;
end $$;
create trigger force_avg before insert or update on public.term_grades
  for each row execute function public.force_term_avg();

-- Recalcula (o crea / borra) la nota trimestral de un alumno en una materia y trimestre.
create or replace function public.recalc_term_grade(st uuid, sub text, t smallint) returns void
language plpgsql security definer set search_path = public as $$
declare v numeric := public.term_avg(st, sub, t);
begin
  if v is null then
    -- Sin evaluaciones con nota: se borra, salvo que tenga observación de cierre.
    delete from public.term_grades
     where student_id = st and subject_id = sub and term = t and observation is null;
    update public.term_grades set score = null
     where student_id = st and subject_id = sub and term = t and score is not null;
  else
    insert into public.term_grades (student_id, subject_id, term) values (st, sub, t)
    on conflict (student_id, subject_id, term) do update set score = excluded.score
    where public.term_grades.score is distinct from v;
  end if;
end $$;

-- Cambia una nota de evaluación → recalcular a ese alumno.
create or replace function public.on_score_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in
    select distinct x.student_id, ass.subject_id, ass.term
    from (select new.assessment_id, new.student_id where tg_op <> 'DELETE'
          union all select old.assessment_id, old.student_id where tg_op <> 'INSERT') x(assessment_id, student_id)
    join public.assessments ass on ass.id = x.assessment_id   -- si la evaluación se está borrando, la recalcula el trigger de abajo
  loop
    perform public.recalc_term_grade(a.student_id, a.subject_id, a.term);
  end loop;
  return null;
end $$;
create trigger recalc after insert or update or delete on public.assessment_scores
  for each row execute function public.on_score_change();

-- Se borra una evaluación o se le cambia materia/trimestre → recalcular a todo el curso.
create or replace function public.on_assessment_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  for s in select id from public.students where course_id = coalesce(old.course_id, new.course_id) loop
    perform public.recalc_term_grade(s.id, old.subject_id, old.term);
    if tg_op = 'UPDATE' and (new.subject_id, new.term) is distinct from (old.subject_id, old.term) then
      perform public.recalc_term_grade(s.id, new.subject_id, new.term);
    end if;
  end loop;
  return null;
end $$;
create trigger recalc after delete or update of subject_id, term on public.assessments
  for each row execute function public.on_assessment_change();

-- Recalcular lo que ya exista (por si había notas cargadas a mano).
update public.term_grades set score = score;
do $$
declare r record;
begin
  for r in select distinct sc.student_id, a.subject_id, a.term
           from public.assessment_scores sc join public.assessments a on a.id = sc.assessment_id loop
    perform public.recalc_term_grade(r.student_id, r.subject_id, r.term);
  end loop;
end $$;

-- Las notas trimestrales ya no se borran a mano (solo las borra el recálculo).
drop policy if exists term_delete on public.term_grades;
