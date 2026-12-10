-- DATOS DE PRUEBA (no reales): notas del Departamento de Castellano (migración 038). Cargado el 10/12/2026.
-- Primaria y Secundaria: 3 evaluaciones por materia y trimestre (notas de 6 a 10; ~3 % de 4 a 6).
-- Las notas trimestrales y el promedio general se calculan solos.
-- Jardín: informe conceptual (Logrado 62 %, En proceso 33 %, No logrado 5 %) con algunas observaciones.
-- Correr por partes si tarda (las notas, por grupo de cursos).

insert into public.assessments (course_id, subject_id, term, date, name)
select c.id, s.id, t.term, make_date(2027, 3 + (t.term - 1) * 3, 3) + (e.n - 1) * 25 + (random() * 6)::int, e.name
from public.courses c
join public.subjects s on s.department = 'es' and s.grading = 'numeric' and c.stage = any (s.stages)
cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
cross join (values (1, 'Evaluación escrita'), (2, 'Trabajo práctico'), (3, 'Evaluación integradora')) e(n, name);

-- (repetir cambiando la lista de cursos: J1A–J3B, J4A–J6B, S1A–S3B, S4A–S6B)
insert into public.assessment_scores (assessment_id, student_id, score)
select a.id, st.id, case when random() < 0.03 then 4 + floor(random() * 3) else 6 + floor(random() * 5) end
from public.assessments a join public.subjects s on s.id = a.subject_id and s.department = 'es'
join public.students st on st.course_id = a.course_id and st.active
where a.course_id in ('J1A','J1B','J2A','J2B','J3A','J3B');

insert into public.concept_marks (student_id, subject_id, term, mark, comment)
select st.id, s.id, t.term,
       case when r < 0.62 then 'L' when r < 0.95 then 'EP' else 'NL' end,
       case when r >= 0.95 then 'Necesita acompañamiento: lo trabajamos con la familia.'
            when random() < 0.12 then (array['Participa con entusiasmo.','Muy buen trabajo en grupo.','Avanza con el trazo y el reconocimiento de su nombre.','Le cuesta respetar los turnos de habla.','Disfruta de las propuestas de juego.'])[1 + floor(random() * 5)::int] end
from public.students st join public.courses c on c.id = st.course_id and c.stage = 'jardin'
join public.subjects s on s.department = 'es' and s.grading = 'conceptual'
cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
cross join lateral (select random() r) x
where st.active;
