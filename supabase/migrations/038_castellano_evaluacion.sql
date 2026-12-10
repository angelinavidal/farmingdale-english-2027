-- 038: Departamento de Castellano – Evaluación y Seguimiento (etapa 2).
--   · Materias por departamento ('en' Inglés, 'es' Castellano) y por nivel (stages; null = todos).
--     Las de Jardín de Castellano son conceptuales (Logrado / En proceso / No logrado), sin notas numéricas.
--   · Cursos asignados por departamento: una docente puede tener 4° A en Castellano y no en Inglés.
--   · Las notas (evaluaciones, prácticas, trimestrales, Report Cards) quedan separadas por departamento con
--     políticas RESTRICTIVAS: una docente o Consulta solo ve y carga las del departamento que tiene asignado.
--     Dirección ve todo. El resto de los permisos (alumnos, familias, mensajes) no cambia.
--   · Informe conceptual de Jardín (concept_marks) y comentarios del boletín por departamento.
--   · official_grades sigue siendo la nota oficial de Inglés; official_grades_es es el promedio general de Castellano.

-- ---------- materias ----------
alter table public.subjects add column department text not null default 'en' check (department in ('en','es'));
alter table public.subjects add column stages text[] check (stages is null or stages <@ array['jardin','primaria','secundaria']);
alter table public.subjects add column grading text not null default 'numeric' check (grading in ('numeric','conceptual'));

insert into public.subjects (id, name, sort, in_official_avg, department, stages, grading) values
  ('es_k_lenguaje',     'Lenguaje',                   101, false, 'es', '{jardin}', 'conceptual'),
  ('es_k_matematica',   'Matemática',                 102, false, 'es', '{jardin}', 'conceptual'),
  ('es_k_ambiente',     'Ambiente natural y social',  103, false, 'es', '{jardin}', 'conceptual'),
  ('es_k_artistica',    'Expresión artística',        104, false, 'es', '{jardin}', 'conceptual'),
  ('es_k_fisica',       'Educación física',           105, false, 'es', '{jardin}', 'conceptual'),
  ('es_p_lenguaje',     'Prácticas del Lenguaje',     111, true,  'es', '{primaria}', 'numeric'),
  ('es_p_matematica',   'Matemática',                 112, true,  'es', '{primaria}', 'numeric'),
  ('es_p_naturales',    'Ciencias Naturales',         113, true,  'es', '{primaria}', 'numeric'),
  ('es_p_sociales',     'Ciencias Sociales',          114, true,  'es', '{primaria}', 'numeric'),
  ('es_p_artistica',    'Educación Artística',        115, true,  'es', '{primaria}', 'numeric'),
  ('es_p_fisica',       'Educación Física',           116, true,  'es', '{primaria}', 'numeric'),
  ('es_s_lengua',       'Lengua y Literatura',        121, true,  'es', '{secundaria}', 'numeric'),
  ('es_s_matematica',   'Matemática',                 122, true,  'es', '{secundaria}', 'numeric'),
  ('es_s_historia',     'Historia',                   123, true,  'es', '{secundaria}', 'numeric'),
  ('es_s_geografia',    'Geografía',                  124, true,  'es', '{secundaria}', 'numeric'),
  ('es_s_biologia',     'Biología',                   125, true,  'es', '{secundaria}', 'numeric'),
  ('es_s_fisicoquimica','Físico-Química',             126, true,  'es', '{secundaria}', 'numeric'),
  ('es_s_ciudadania',   'Construcción de Ciudadanía', 127, true,  'es', '{secundaria}', 'numeric'),
  ('es_s_fisica',       'Educación Física',           128, true,  'es', '{secundaria}', 'numeric')
on conflict (id) do nothing;

create or replace function public.subject_dept(p_subject text) returns text
language sql stable security definer set search_path = public as $$
  select department from public.subjects where id = p_subject
$$;
create or replace function public.assessment_dept(a uuid) returns text
language sql stable security definer set search_path = public as $$
  select s.department from public.assessments x join public.subjects s on s.id = x.subject_id where x.id = a
$$;

-- No se evalúa con números una materia conceptual, ni una materia en un curso de otro nivel.
create or replace function public.assessment_subject_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare s public.subjects; c public.courses;
begin
  select * into s from public.subjects where id = new.subject_id;
  select * into c from public.courses where id = new.course_id;
  if s.grading = 'conceptual' then raise exception 'Esta materia se evalúa con el informe conceptual, sin notas.'; end if;
  if s.stages is not null and not (c.stage = any (s.stages)) then raise exception 'La materia no corresponde al nivel del curso.'; end if;
  return new;
end $$;
revoke execute on function public.assessment_subject_guard() from anon, authenticated, public;
create trigger subject_guard before insert or update of subject_id, course_id on public.assessments
  for each row execute function public.assessment_subject_guard();

-- ---------- cursos asignados por departamento ----------
alter table public.course_access add column department text not null default 'en' check (department in ('en','es'));
alter table public.course_access drop constraint course_access_pkey;
alter table public.course_access add primary key (user_id, course_id, department);

-- Ve / carga notas de ese curso y departamento. Solo restringe a Docente y Consulta (Dirección ve todo;
-- los demás roles siguen con los permisos que ya tenían en cada tabla).
create or replace function public.can_view_dept(c text, d text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() not in ('docente','consulta'), false)
      or exists (select 1 from public.course_access where user_id = auth.uid() and course_id = c and department = d)
$$;
create or replace function public.can_edit_dept(c text, d text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() <> 'docente', false)
      or exists (select 1 from public.course_access where user_id = auth.uid() and course_id = c and department = d and can_edit)
$$;
revoke execute on function public.subject_dept(text), public.assessment_dept(uuid), public.can_view_dept(text, text), public.can_edit_dept(text, text) from anon, public;
grant execute on function public.subject_dept(text), public.assessment_dept(uuid), public.can_view_dept(text, text), public.can_edit_dept(text, text) to authenticated;

create policy dept_guard on public.assessments as restrictive for all to authenticated
  using (public.can_view_dept(course_id, public.subject_dept(subject_id)))
  with check (public.can_edit_dept(course_id, public.subject_dept(subject_id)));
create policy dept_guard on public.assessment_scores as restrictive for all to authenticated
  using (public.can_view_dept(public.assessment_course(assessment_id), public.assessment_dept(assessment_id)))
  with check (public.can_edit_dept(public.assessment_course(assessment_id), public.assessment_dept(assessment_id)));
create policy dept_guard on public.assessment_items as restrictive for all to authenticated
  using (public.can_view_dept(public.assessment_course(assessment_id), public.assessment_dept(assessment_id)))
  with check (public.can_edit_dept(public.assessment_course(assessment_id), public.assessment_dept(assessment_id)));
create policy dept_guard on public.item_scores as restrictive for all to authenticated
  using (public.can_view_dept(public.assessment_course(public.item_assessment(item_id)), public.assessment_dept(public.item_assessment(item_id))))
  with check (public.can_edit_dept(public.assessment_course(public.item_assessment(item_id)), public.assessment_dept(public.item_assessment(item_id))));
create policy dept_guard on public.term_grades as restrictive for all to authenticated
  using (public.can_view_dept(public.student_course(student_id), public.subject_dept(subject_id)))
  with check (public.can_edit_dept(public.student_course(student_id), public.subject_dept(subject_id)));
create policy dept_guard on public.report_marks as restrictive for all to authenticated
  using (public.can_view_dept(public.student_course(student_id), 'en'))
  with check (public.can_edit_dept(public.student_course(student_id), 'en'));

-- ---------- comentarios del boletín por departamento ----------
alter table public.report_comments add column department text not null default 'en' check (department in ('en','es'));
alter table public.report_comments drop constraint report_comments_pkey;
alter table public.report_comments add primary key (student_id, term, department);
create policy dept_guard on public.report_comments as restrictive for all to authenticated
  using (public.can_view_dept(public.student_course(student_id), department))
  with check (public.can_edit_dept(public.student_course(student_id), department));

-- ---------- informe conceptual (Jardín, Castellano) ----------
create table public.concept_marks (
  student_id uuid not null references public.students(id) on delete cascade,
  subject_id text not null references public.subjects(id),
  term       smallint not null check (term between 1 and 3),
  mark       text check (mark in ('L','EP','NL')),            -- Logrado / En proceso / No logrado
  comment    text check (length(comment) <= 1000),
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (student_id, subject_id, term)
);
create or replace function public.concept_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select grading from public.subjects where id = new.subject_id) is distinct from 'conceptual' then
    raise exception 'Esta materia se evalúa con notas, no con el informe conceptual.';
  end if;
  return new;
end $$;
revoke execute on function public.concept_guard() from anon, authenticated, public;
create trigger guard before insert or update on public.concept_marks for each row execute function public.concept_guard();
create trigger stamp before insert or update on public.concept_marks for each row execute function public.stamp_row();
create trigger audit after insert or update or delete on public.concept_marks for each row execute function public.audit();

alter table public.concept_marks enable row level security;
revoke all on public.concept_marks from anon, authenticated;
grant select, insert, update, delete on public.concept_marks to authenticated;
create policy concept_select on public.concept_marks for select to authenticated
  using (public.can_view_course(public.student_course(student_id)) and public.can_view_dept(public.student_course(student_id), public.subject_dept(subject_id)));
create policy concept_write on public.concept_marks for all to authenticated
  using (public.can_edit_course(public.student_course(student_id)) and public.can_edit_dept(public.student_course(student_id), public.subject_dept(subject_id)))
  with check (public.can_edit_course(public.student_course(student_id)) and public.can_edit_dept(public.student_course(student_id), public.subject_dept(subject_id)));

-- ---------- notas oficiales ----------
-- Inglés: igual que antes, solo materias de Inglés.
create or replace view public.official_grades with (security_invoker = true) as
select s.id as student_id, s.course_id, t.term,
       count(tg.score) as notas_cargadas,
       case when count(tg.score) = 4 then round(avg(tg.score), 2) end as official_avg
from public.students s
cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
left join public.term_grades tg
  on tg.student_id = s.id and tg.term = t.term
 and tg.subject_id in (select id from public.subjects where in_official_avg and department = 'en')
group by s.id, s.course_id, t.term;

-- Castellano: promedio general = promedio de las notas trimestrales de las materias del nivel (cuando están todas).
create view public.official_grades_es with (security_invoker = true) as
select s.id as student_id, s.course_id, t.term,
       count(tg.score) as notas_cargadas,
       (select count(*) from public.subjects x where x.department = 'es' and x.in_official_avg and c.stage = any (x.stages)) as materias,
       case when count(tg.score) > 0 and count(tg.score) = (select count(*) from public.subjects x where x.department = 'es' and x.in_official_avg and c.stage = any (x.stages))
            then round(avg(tg.score), 2) end as official_avg
from public.students s
join public.courses c on c.id = s.course_id
cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
left join public.term_grades tg
  on tg.student_id = s.id and tg.term = t.term
 and tg.subject_id in (select id from public.subjects where in_official_avg and department = 'es')
group by s.id, s.course_id, c.stage, t.term;
revoke all on public.official_grades_es from anon;
grant select on public.official_grades_es to authenticated;

-- Planificación (por ahora solo Inglés): cuenta solo los cursos asignados en Inglés.
create or replace function planificacion.can_view_grade(g smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() or coalesce(public.my_role() = 'consulta', false) or exists (
    select 1 from public.course_access a
    join public.courses c on c.id = a.course_id
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and a.department = 'en' and c.stage = 'primaria' and c.level = g and p.active and p.role = 'docente')
$$;
create or replace function planificacion.can_edit_grade(g smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() or exists (
    select 1 from public.course_access a
    join public.courses c on c.id = a.course_id
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and a.department = 'en' and c.stage = 'primaria' and c.level = g and a.can_edit and p.active and p.role = 'docente')
$$;

-- Sección de la tarjeta para el Super Administrador.
insert into public.app_sections (key, enabled) values ('eval_es', true) on conflict (key) do nothing;
