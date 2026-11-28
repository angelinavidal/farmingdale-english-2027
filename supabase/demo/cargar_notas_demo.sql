-- DATOS DE PRUEBA (no reales): notas aleatorias entre 4 y 9 para todos los alumnos.
-- Por curso, materia y trimestre crea 4 evaluaciones y les pone nota a cada alumno.
-- La nota trimestral se calcula sola: promedio de las evaluaciones de la materia (con 2 decimales).
-- Para borrarlo todo antes de usar el sistema en serio: borrar_notas_demo.sql

insert into public.assessments (course_id, subject_id, term, date, name)
select c.id, s.id, t.term,
       -- fechas repartidas en el trimestre: T1 marzo–mayo, T2 junio–agosto, T3 septiembre–noviembre
       make_date(2027, 3 + (t.term - 1) * 3, 1) + (e.n - 1) * 21 + (random() * 6)::int,
       e.name
from public.courses c
cross join public.subjects s
cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
cross join (values (1, 'Prueba escrita'), (2, 'Dictado'), (3, 'Lección oral'), (4, 'Trabajo de cierre de unidad')) e(n, name);

-- Use of English y Literature: además, 2 Prácticas autónomas por trimestre.
insert into public.assessments (course_id, subject_id, term, date, name)
select c.id, s.id, t.term,
       make_date(2027, 3 + (t.term - 1) * 3, 1) + 10 + (p.n - 1) * 35 + (random() * 5)::int,
       'Práctica autónoma ' || p.n
from public.courses c
cross join public.subjects s
cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
cross join generate_series(1, 2) p(n)
where s.id in ('use_of_english', 'literature');

-- Cada Práctica autónoma tiene una planilla de 5 ítems (/5 /8 /5 /8 /10 = /36) con puntajes al azar.
-- Su nota (puntos ÷ 36 × 10) la calcula la base sola.
insert into public.assessment_items (assessment_id, position, name, max_points)
select a.id, i.pos, i.name, i.mx
from public.assessments a
cross join (values (1, 'Vocabulary', 5), (2, 'Listening', 8), (3, 'Reading comprehension', 5),
                   (4, 'Wh Words-Asking questions', 8), (5, 'Writing', 10)) i(pos, name, mx)
where a.name like 'Práctica autónoma %';

insert into public.item_scores (item_id, student_id, points)
select it.id, st.id, round(it.max_points * (0.4 + random() * 0.55))
from public.assessment_items it
join public.assessments a on a.id = it.assessment_id
join public.students st on st.course_id = a.course_id and st.active;

-- Resto de las evaluaciones: nota directa entera entre 4 y 9.
insert into public.assessment_scores (assessment_id, student_id, score)
select a.id, st.id, 4 + floor(random() * 6)::int
from public.assessments a
join public.students st on st.course_id = a.course_id and st.active
where not exists (select 1 from public.assessment_items i where i.assessment_id = a.id);

-- Las notas trimestrales no se cargan: la base las calcula sola (promedio de las evaluaciones).
