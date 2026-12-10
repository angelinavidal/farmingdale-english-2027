-- 035: los cursos pasan a cubrir los tres niveles del colegio.
--   · stage: 'jardin' (salas de 2 a 5), 'primaria' (1° a 6°, "Junior") y 'secundaria' (1° a 6° año, "Senior").
--   · level: sala (2–5) en Jardín; grado o año (1–6) en Primaria y Secundaria.
--   · Ids: K2A…K5B (Jardín), J1A…J6B (Primaria, como hasta ahora), S1A…S6B (Secundaria).
-- La Planificación semanal sigue siendo por grado de Primaria (planificacion.can_*_grade solo mira cursos de Primaria).
alter table public.courses add column stage text not null default 'primaria' check (stage in ('jardin','primaria','secundaria'));
alter table public.courses drop constraint courses_level_check;
alter table public.courses add constraint courses_level_check
  check ((stage = 'jardin' and level between 2 and 5) or (stage <> 'jardin' and level between 1 and 6));
alter table public.courses drop constraint courses_level_division_year_key;
alter table public.courses add constraint courses_stage_level_division_year_key unique (stage, level, division, year);

insert into public.courses (id, name, level, division, stage)
select 'K' || l || d, 'Sala de ' || l || ' ' || d, l, d, 'jardin' from generate_series(2,5) l, (values ('A'),('B')) v(d)
union all
select 'S' || l || d, 'Senior ' || l || d, l, d, 'secundaria' from generate_series(1,6) l, (values ('A'),('B')) v(d)
on conflict (id) do nothing;

create or replace function planificacion.can_view_grade(g smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() or coalesce(public.my_role() = 'consulta', false) or exists (
    select 1 from public.course_access a
    join public.courses c on c.id = a.course_id
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and c.stage = 'primaria' and c.level = g and p.active and p.role = 'docente')
$$;
create or replace function planificacion.can_edit_grade(g smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() or exists (
    select 1 from public.course_access a
    join public.courses c on c.id = a.course_id
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and c.stage = 'primaria' and c.level = g and a.can_edit and p.active and p.role = 'docente')
$$;
