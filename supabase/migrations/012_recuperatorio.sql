-- 012: Recuperatorio (pedido el 01/12/2026).
-- Si un alumno saca menos de 7 en una evaluación, se le toma un recuperatorio (solo a él, no al resto).
-- La nota del recuperatorio va en una columna propia: la nota original queda guardada y visible,
-- y para el promedio (nota trimestral) cuenta SOLO la del recuperatorio, que la reemplaza (aunque sea menor).

alter table public.assessment_scores
  add column recovery_score numeric(4,2) check (recovery_score between 1 and 10);

comment on column public.assessment_scores.recovery_score is
  'Nota del recuperatorio. Solo si la nota original es menor que 7. Reemplaza a la original en el promedio.';

-- Solo se carga recuperatorio a quien tiene nota original menor que 7.
-- Corre después de a_force_practice (orden alfabético), así en las prácticas por ítems mira la nota ya calculada.
create or replace function public.check_recovery() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.recovery_score is not null and (new.score is null or new.score >= 7) then
    raise exception 'El recuperatorio es solo para notas menores que 7 (la nota del alumno es %). Borrá primero la nota del recuperatorio.',
      coalesce(new.score::text, 'vacía');
  end if;
  return new;
end $$;
create trigger b_check_recovery before insert or update on public.assessment_scores
  for each row execute function public.check_recovery();

-- Nota que cuenta para el promedio: la del recuperatorio si hay, si no la original.
create or replace function public.term_avg(st uuid, sub text, t smallint) returns numeric
language sql stable security definer set search_path = public as $$
  select round(avg(coalesce(sc.recovery_score, sc.score)), 2)
  from public.assessment_scores sc
  join public.assessments a on a.id = sc.assessment_id
  where sc.student_id = st and a.subject_id = sub and a.term = t and sc.score is not null
$$;

create or replace view public.assessment_averages with (security_invoker = true) as
select sc.student_id, a.course_id, a.subject_id, a.term,
       round(avg(coalesce(sc.recovery_score, sc.score)), 2) as avg_score, count(sc.score) as n
from public.assessment_scores sc
join public.assessments a on a.id = sc.assessment_id
where sc.score is not null
group by sc.student_id, a.course_id, a.subject_id, a.term;

-- Práctica por ítems que se queda sin nota: no borrar la fila si tiene recuperatorio
-- (el control de arriba avisa que hay que borrarlo primero).
create or replace function public.recalc_practice(a uuid, st uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  if not exists (select 1 from public.assessments where id = a) then return; end if;
  if not public.has_items(a) then return; end if;
  v := public.practice_score(a, st);
  if v is null then
    delete from public.assessment_scores where assessment_id = a and student_id = st and observation is null and recovery_score is null;
    update public.assessment_scores set score = null where assessment_id = a and student_id = st and score is not null;
  else
    insert into public.assessment_scores (assessment_id, student_id) values (a, st)
    on conflict (assessment_id, student_id) do update set score = excluded.score
    where public.assessment_scores.score is distinct from v;
  end if;
end $$;
