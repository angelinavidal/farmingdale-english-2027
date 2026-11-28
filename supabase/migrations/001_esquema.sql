-- Farmingdale – English Assessment & Tracking System 2027
-- 001: tablas, funciones de permisos, auditoría y vistas.

-- ============================================================
-- Catálogos
-- ============================================================
create table public.courses (
  id        text primary key,               -- 'J1A' … 'J6B'
  name      text not null,                  -- 'Junior 1A'
  level     smallint not null check (level between 1 and 6),
  division  text not null check (division in ('A','B')),
  year      smallint not null default 2027,
  unique (level, division, year)
);

create table public.subjects (
  id               text primary key,        -- 'oral_work', …
  name             text not null,
  sort             smallint not null,
  in_official_avg  boolean not null default false
);

create table public.students (
  id          uuid primary key default gen_random_uuid(),
  course_id   text not null references public.courses(id),
  last_name   text not null,
  first_name  text not null,
  full_name   text generated always as (last_name || ', ' || first_name) stored,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (course_id, last_name, first_name)
);
create index on public.students (course_id);

-- ============================================================
-- Usuarios, roles y asignaciones
-- ============================================================
-- role: 'direccion' | 'docente' | 'consulta'
-- Un perfil nace sin rol y desactivado: no ve nada hasta que Dirección lo habilita.
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text not null,
  full_name   text,
  role        text check (role in ('direccion','docente','consulta')),
  active      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Qué cursos ve cada usuario y si puede editarlos.
-- Docente: sus cursos con can_edit = true. Consulta: cursos asignados con can_edit = false.
-- Dirección ve y edita todo sin necesidad de filas acá.
create table public.course_access (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  course_id  text not null references public.courses(id),
  can_edit   boolean not null default false,
  granted_by uuid references auth.users(id) default auth.uid(),
  granted_at timestamptz not null default now(),
  primary key (user_id, course_id)
);

-- ============================================================
-- Evaluaciones cotidianas
-- ============================================================
create table public.assessments (
  id          uuid primary key default gen_random_uuid(),
  course_id   text not null references public.courses(id),
  subject_id  text not null references public.subjects(id),
  term        smallint not null check (term between 1 and 3),
  date        date not null,
  name        text not null check (length(trim(name)) > 0),  -- nombre libre
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) default auth.uid(),
  updated_at  timestamptz not null default now()
);
create index on public.assessments (course_id, subject_id, term);

create table public.assessment_scores (
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id    uuid not null references public.students(id),
  score         numeric(4,2) check (score between 1 and 10),
  observation   text,
  created_by    uuid references auth.users(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_by    uuid references auth.users(id) default auth.uid(),
  updated_at    timestamptz not null default now(),
  primary key (assessment_id, student_id)
);
create index on public.assessment_scores (student_id);

-- ============================================================
-- Notas trimestrales (una por alumno, materia y trimestre)
-- ============================================================
create table public.term_grades (
  student_id  uuid not null references public.students(id),
  subject_id  text not null references public.subjects(id),
  term        smallint not null check (term between 1 and 3),
  score       numeric(4,2) check (score between 1 and 10),
  observation text,
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  primary key (student_id, subject_id, term)
);

-- ============================================================
-- Funciones de permisos (security definer: leen perfiles sin pasar por RLS)
-- ============================================================
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.is_direccion() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'direccion', false)
$$;

create or replace function public.can_view_course(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() or exists (
    select 1 from public.course_access a
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and a.course_id = c and p.active
      and p.role in ('docente','consulta'))
$$;

create or replace function public.can_edit_course(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() or exists (
    select 1 from public.course_access a
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and a.course_id = c and a.can_edit
      and p.active and p.role = 'docente')
$$;

create or replace function public.student_course(s uuid) returns text
language sql stable security definer set search_path = public as $$
  select course_id from public.students where id = s
$$;

create or replace function public.assessment_course(a uuid) returns text
language sql stable security definer set search_path = public as $$
  select course_id from public.assessments where id = a
$$;

-- ============================================================
-- Sellos de usuario/fecha: no se pueden falsificar desde el cliente
-- ============================================================
create or replace function public.stamp_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;

create trigger stamp before insert or update on public.assessments
  for each row execute function public.stamp_row();
create trigger stamp before insert or update on public.assessment_scores
  for each row execute function public.stamp_row();
create trigger stamp before insert or update on public.term_grades
  for each row execute function public.stamp_row();

-- Una evaluación no puede moverse de curso; un alumno de otro curso no puede recibir nota.
create or replace function public.check_score_student() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.student_course(new.student_id) is distinct from public.assessment_course(new.assessment_id) then
    raise exception 'El alumno no pertenece al curso de la evaluación';
  end if;
  return new;
end $$;
create trigger check_student before insert or update on public.assessment_scores
  for each row execute function public.check_score_student();

create or replace function public.lock_assessment_course() returns trigger
language plpgsql as $$
begin
  if new.course_id <> old.course_id then
    raise exception 'No se puede cambiar el curso de una evaluación';
  end if;
  return new;
end $$;
create trigger lock_course before update on public.assessments
  for each row execute function public.lock_assessment_course();

-- ============================================================
-- Registro de cambios (quién, cuándo, valor anterior y nuevo)
-- ============================================================
create table public.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  user_id    uuid,
  user_email text,
  table_name text not null,
  action     text not null,
  row_key    jsonb,
  old_data   jsonb,
  new_data   jsonb
);
create index on public.audit_log (at desc);

create or replace function public.audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k jsonb;
  r jsonb := to_jsonb(coalesce(new, old));
begin
  k := case tg_table_name
    when 'assessments'       then jsonb_build_object('id', r->'id')
    when 'assessment_scores' then jsonb_build_object('assessment_id', r->'assessment_id', 'student_id', r->'student_id')
    when 'term_grades'       then jsonb_build_object('student_id', r->'student_id', 'subject_id', r->'subject_id', 'term', r->'term')
    when 'course_access'     then jsonb_build_object('user_id', r->'user_id', 'course_id', r->'course_id')
    else jsonb_build_object('id', r->'id') end;
  insert into public.audit_log (user_id, user_email, table_name, action, row_key, old_data, new_data)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()),
          tg_table_name, tg_op, k,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

create trigger audit after insert or update or delete on public.assessments       for each row execute function public.audit();
create trigger audit after insert or update or delete on public.assessment_scores for each row execute function public.audit();
create trigger audit after insert or update or delete on public.term_grades       for each row execute function public.audit();
create trigger audit after insert or update or delete on public.profiles          for each row execute function public.audit();
create trigger audit after insert or update or delete on public.course_access     for each row execute function public.audit();
create trigger audit after insert or update or delete on public.students          for each row execute function public.audit();

-- ============================================================
-- Perfil automático al crearse un usuario (sin rol, inactivo)
-- ============================================================
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Nadie puede cambiarse su propio rol, estado ni email (solo Dirección los cambia).
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_direccion() then
    if new.role is distinct from old.role or new.active is distinct from old.active
       or new.email is distinct from old.email or new.id is distinct from old.id then
      raise exception 'Solo Dirección puede cambiar roles o estado de usuarios';
    end if;
  end if;
  -- Dirección no puede quitarse a sí misma el rol (evita quedar sin administradores).
  if auth.uid() = old.id and old.role = 'direccion'
     and (new.role is distinct from 'direccion' or not new.active) then
    raise exception 'No podés quitarte tu propio acceso de Dirección';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger protect before update on public.profiles
  for each row execute function public.protect_profile();

-- ============================================================
-- Vistas (security_invoker: respetan los permisos de quien consulta)
-- ============================================================
-- Nota oficial de Inglés = (Oral Work + Use of English + Reading + Writing) / 4
-- Se calcula solo cuando están las cuatro notas. Valor sin redondear (redondeo a definir).
create view public.official_grades with (security_invoker = true) as
select s.id as student_id, s.course_id, t.term,
       count(tg.score) as notas_cargadas,
       case when count(tg.score) = 4 then round(avg(tg.score), 2) end as official_avg
from public.students s
cross join (values (1::smallint), (2::smallint), (3::smallint)) t(term)
left join public.term_grades tg
  on tg.student_id = s.id and tg.term = t.term
 and tg.subject_id in (select id from public.subjects where in_official_avg)
group by s.id, s.course_id, t.term;

-- Promedio orientativo de las evaluaciones cotidianas (no reemplaza la nota trimestral).
create view public.assessment_averages with (security_invoker = true) as
select sc.student_id, a.course_id, a.subject_id, a.term,
       round(avg(sc.score), 2) as avg_score, count(sc.score) as n
from public.assessment_scores sc
join public.assessments a on a.id = sc.assessment_id
where sc.score is not null
group by sc.student_id, a.course_id, a.subject_id, a.term;

-- ============================================================
-- Datos fijos: cursos y materias
-- ============================================================
insert into public.courses (id, name, level, division)
select 'J' || l || d, 'Junior ' || l || d, l, d
from generate_series(1,6) l, (values ('A'),('B')) v(d);

insert into public.subjects (id, name, sort, in_official_avg) values
  ('oral_work',      'Oral Work',      1, true),
  ('use_of_english', 'Use of English', 2, true),
  ('reading',        'Reading',        3, true),
  ('literature',     'Literature',     4, false),
  ('writing',        'Writing',        5, true),
  ('working_habits', 'Working Habits', 6, false);
