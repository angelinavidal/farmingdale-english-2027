-- DATOS DE PRUEBA (no reales): valoraciones C/U/S/N de todos los alumnos, en los 3 trimestres y en
-- todos los descriptores del Report Card. Exactamente el 2 % de las valoraciones son S o N.
-- El resto se reparte entre C y U. Reemplaza las valoraciones existentes (no toca otras tablas).

with base as (
  select st.id as student_id, d.id as descriptor_id, t.term,
         row_number() over (order by random()) as rn,
         count(*) over () as n
  from public.students st
  cross join public.report_descriptors d
  cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
  where st.active
)
insert into public.report_marks (student_id, descriptor_id, term, mark)
select student_id, descriptor_id, term,
       case when rn <= floor(0.02 * n) then (case when rn % 2 = 1 then 'S' else 'N' end)
            else (case when random() < 0.5 then 'C' else 'U' end) end
from base
on conflict (student_id, descriptor_id, term) do update set mark = excluded.mark;

select count(*) as valoraciones,
       count(*) filter (where mark in ('S','N')) as s_o_n,
       round(100.0 * count(*) filter (where mark in ('S','N')) / count(*), 2) as porcentaje_s_o_n
from public.report_marks;
