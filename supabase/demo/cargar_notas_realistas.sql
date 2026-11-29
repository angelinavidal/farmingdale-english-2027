-- DATOS DE PRUEBA (no reales). Reemplaza TODAS las notas del sistema.
-- Criterio: todas las notas entre 5 y 10; el 2 % del total de notas (evaluaciones, prácticas
-- y notas trimestrales) son 6 o menos.
--
-- Un "grupo" = alumno × materia × trimestre. Hay grupos "bajos" (≈2 % del total de notas):
-- todas sus evaluaciones van de 5 a 6, y por eso su nota trimestral también queda ≤ 6.
-- El resto de los grupos tiene todas sus notas de 7 a 10.
--
-- Se ejecuta en partes (ver los comentarios PARTE). No borra alumnos, cursos, usuarios,
-- asignaciones ni Report Cards. Sí borra el registro de alertas vistas (pertenece a las notas).

-- ===== PARTE 1: limpiar y preparar grupos =====
truncate public.assessments, public.term_grades, public.alert_reviews cascade;

drop schema if exists demo_tmp cascade;
create schema demo_tmp;

-- Peso de cada grupo = notas que tiene (evaluaciones + su nota trimestral).
-- Use of English y Literature tienen 4 evaluaciones + 2 prácticas.
create table demo_tmp.grupos as
with g as (
  select st.id as student_id, st.course_id, s.id as subject_id, t.term,
         (case when s.id in ('use_of_english', 'literature') then 6 else 4 end) + 1 as peso,
         random() as azar
  from public.students st
  cross join public.subjects s
  cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
  where st.active
),
o as (
  select g.*,
         sum(peso) over (order by azar rows between unbounded preceding and current row) as acum,
         sum(peso) over () as total
  from g
)
select student_id, course_id, subject_id, term, (acum <= floor(0.02 * total)) as bajo
from o;

-- ===== PARTE 2: evaluaciones, prácticas y planillas de ítems =====
insert into public.assessments (course_id, subject_id, term, date, name)
select c.id, s.id, t.term,
       make_date(2027, 3 + (t.term - 1) * 3, 1) + (e.n - 1) * 21 + (random() * 6)::int,
       e.name
from public.courses c
cross join public.subjects s
cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
cross join (values (1, 'Prueba escrita'), (2, 'Dictado'), (3, 'Lección oral'), (4, 'Trabajo de cierre de unidad')) e(n, name);

insert into public.assessments (course_id, subject_id, term, date, name)
select c.id, s.id, t.term,
       make_date(2027, 3 + (t.term - 1) * 3, 1) + 10 + (p.n - 1) * 35 + (random() * 5)::int,
       'Práctica autónoma ' || p.n
from public.courses c
cross join public.subjects s
cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
cross join generate_series(1, 2) p(n)
where s.id in ('use_of_english', 'literature');

-- Planilla de cada práctica: 5 ítems /5 /8 /5 /8 /10 (= /36).
insert into public.assessment_items (assessment_id, position, name, max_points)
select a.id, i.pos, i.name, i.mx
from public.assessments a
cross join (values (1, 'Vocabulary', 5), (2, 'Listening', 8), (3, 'Reading comprehension', 5),
                   (4, 'Wh Words-Asking questions', 8), (5, 'Writing', 10)) i(pos, name, mx)
where a.name like 'Práctica autónoma %';

-- Un "ritmo" por alumno y práctica: bajo = 55–59 % de los puntos (nota 5,5–5,9); resto = 75–100 %.
create table demo_tmp.practica_ritmo as
select a.id as assessment_id, st.id as student_id,
       case when g.bajo then 0.55 + random() * 0.04 else 0.75 + random() * 0.25 end as r
from public.assessments a
join public.students st on st.course_id = a.course_id and st.active
join demo_tmp.grupos g on g.student_id = st.id and g.subject_id = a.subject_id and g.term = a.term
where a.name like 'Práctica autónoma %';

-- ===== PARTE 3a: puntajes de prácticas, cursos J1A a J3B =====
insert into public.item_scores (item_id, student_id, points)
select i.id, r.student_id, round((i.max_points * r.r)::numeric, 2)
from public.assessment_items i
join demo_tmp.practica_ritmo r on r.assessment_id = i.assessment_id
where i.assessment_id in (select id from public.assessments where course_id in ('J1A','J1B','J2A','J2B','J3A','J3B'));

-- ===== PARTE 3b: puntajes de prácticas, cursos J4A a J6B =====
insert into public.item_scores (item_id, student_id, points)
select i.id, r.student_id, round((i.max_points * r.r)::numeric, 2)
from public.assessment_items i
join demo_tmp.practica_ritmo r on r.assessment_id = i.assessment_id
where i.assessment_id in (select id from public.assessments where course_id in ('J4A','J4B','J5A','J5B','J6A','J6B'));

-- ===== PARTE 4a: notas de evaluaciones comunes, cursos J1A a J3B =====
insert into public.assessment_scores (assessment_id, student_id, score)
select a.id, st.id,
       case when g.bajo then 5 + floor(random() * 2) else 7 + floor(random() * 4) end
from public.assessments a
join public.students st on st.course_id = a.course_id and st.active
join demo_tmp.grupos g on g.student_id = st.id and g.subject_id = a.subject_id and g.term = a.term
where not exists (select 1 from public.assessment_items i where i.assessment_id = a.id)
  and a.course_id in ('J1A','J1B','J2A','J2B','J3A','J3B');

-- ===== PARTE 4b: notas de evaluaciones comunes, cursos J4A a J6B =====
insert into public.assessment_scores (assessment_id, student_id, score)
select a.id, st.id,
       case when g.bajo then 5 + floor(random() * 2) else 7 + floor(random() * 4) end
from public.assessments a
join public.students st on st.course_id = a.course_id and st.active
join demo_tmp.grupos g on g.student_id = st.id and g.subject_id = a.subject_id and g.term = a.term
where not exists (select 1 from public.assessment_items i where i.assessment_id = a.id)
  and a.course_id in ('J4A','J4B','J5A','J5B','J6A','J6B');

-- ===== PARTE 5: verificación (las notas trimestrales se calculan solas) =====
select
  (select count(*) from public.assessment_scores) + (select count(*) from public.term_grades) as notas_totales,
  (select count(*) from public.assessment_scores where score <= 6) + (select count(*) from public.term_grades where score <= 6) as notas_6_o_menos,
  (select min(score) || ' a ' || max(score) from public.assessment_scores) as rango_evaluaciones,
  (select min(score) || ' a ' || max(score) from public.term_grades) as rango_trimestrales,
  (select count(*) from public.term_grades) as trimestrales;

-- ===== LIMPIEZA =====
drop schema demo_tmp cascade;
