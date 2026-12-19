-- 092: Activación de usuarios del aula sin listas de contraseñas.
--  A) La familia activa el usuario de su hijo desde el portal (o pide un código para que lo active él).
--  B) En clase: el docente o Dirección muestra un código del curso (20 min); cada alumno elige su nombre,
--     confirma con su DNI y elige su contraseña. Para olvidos: código personal de un solo uso.
-- La creación del usuario la hace la función aula-activar (service role); acá están los códigos y permisos.

create table if not exists public.aula_codes (
  code text primary key,
  kind text not null check (kind in ('curso', 'alumno')),
  course_id text not null references public.courses(id) on delete cascade,
  student_id uuid references public.students(id) on delete cascade,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  fails jsonb not null default '{}'::jsonb,   -- intentos de DNI fallidos por alumno
  tries int not null default 0
);
alter table public.aula_codes enable row level security;
revoke all on public.aula_codes from anon, authenticated;
create index if not exists aula_codes_course on public.aula_codes (course_id, kind, expires_at);

-- Cómo se activó cada usuario (para la lista de Dirección).
alter table public.students add column if not exists aula_activated_via text check (aula_activated_via in ('familia', 'clase', 'codigo', 'colegio'));

-- Personal que puede dar códigos: Dirección del curso o docente con el curso asignado.
create or replace function public.aula_staff_ok(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.aula_account_course(c) and (
    (public.is_direccion() and public.can_view_course(c))
    or exists (select 1 from public.course_access a join public.profiles p on p.id = a.user_id
               where a.user_id = auth.uid() and a.course_id = c and p.active and p.role = 'docente'))
$$;

create or replace function public.aula_new_code() returns text
language plpgsql volatile security definer set search_path = public as $$
declare w text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; r text;
begin
  loop
    r := '';
    for i in 1..6 loop r := r || substr(w, 1 + floor(random() * length(w))::int, 1); end loop;
    exit when not exists (select 1 from public.aula_codes where code = r);
  end loop;
  return r;
end $$;

-- Código del curso: reutiliza el vigente o crea uno nuevo (20 minutos).
create or replace function public.aula_course_code(p_course text, p_new boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r public.aula_codes;
begin
  if not public.aula_staff_ok(p_course) then raise exception 'No tenés ese curso.'; end if;
  if p_new then update public.aula_codes set expires_at = now() where course_id = p_course and kind = 'curso' and expires_at > now(); end if;
  select * into r from public.aula_codes where course_id = p_course and kind = 'curso' and expires_at > now() + interval '3 minutes' order by expires_at desc limit 1;
  if r.code is null then
    insert into public.aula_codes (code, kind, course_id, created_by, expires_at)
    values (public.aula_new_code(), 'curso', p_course, auth.uid(), now() + interval '20 minutes') returning * into r;
  end if;
  return jsonb_build_object('code', r.code, 'expires_at', r.expires_at);
end $$;

-- Código personal (activar o nueva contraseña): 7 días, un solo uso.
create or replace function public.aula_student_code(p_student uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare st public.students; r public.aula_codes;
begin
  select * into st from public.students where id = p_student and active;
  if st.id is null then raise exception 'No se encontró el alumno.'; end if;
  if not (public.aula_staff_ok(st.course_id)
          or (public.aula_account_course(st.course_id) and p_student in (select familias.my_students()))) then
    raise exception 'No podés dar un código para ese alumno.'; end if;
  update public.aula_codes set expires_at = now() where student_id = p_student and kind = 'alumno' and used_at is null and expires_at > now();
  insert into public.aula_codes (code, kind, course_id, student_id, created_by, expires_at)
  values (public.aula_new_code(), 'alumno', st.course_id, p_student, auth.uid(), now() + interval '7 days') returning * into r;
  return jsonb_build_object('code', r.code, 'expires_at', r.expires_at, 'student_name', st.first_name || ' ' || st.last_name, 'has_user', st.user_id is not null);
end $$;

-- Lista del curso (Dirección y docentes del curso).
create or replace function public.aula_student_accounts(p_course text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.aula_staff_ok(p_course) then raise exception 'No tenés ese curso.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('student_id', st.id, 'student_name', st.full_name,
      'user_id', st.user_id, 'email', p.email, 'active', p.active, 'must_change_password', p.must_change_password,
      'via', st.aula_activated_via, 'last_sign_in', u.last_sign_in_at)
      order by st.full_name), '[]'::jsonb)
    from public.students st
    left join public.profiles p on p.id = st.user_id
    left join auth.users u on u.id = st.user_id
    where st.course_id = p_course and st.active);
end $$;

-- Familia: sus hijos con aula (6.º grado o Secundaria) y si ya tienen usuario.
create or replace function public.aula_family_children() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('student_id', st.id, 'student_name', st.first_name || ' ' || st.last_name,
      'first_name', st.first_name, 'course_name', c.name, 'has_user', st.user_id is not null, 'email', p.email) order by st.first_name), '[]'::jsonb)
  from public.students st join public.courses c on c.id = st.course_id
  left join public.profiles p on p.id = st.user_id
  where st.active and st.id in (select familias.my_students()) and public.aula_account_course(st.course_id)
$$;

-- Cursos donde el usuario puede dar códigos (para la pestaña de docentes).
create or replace function public.aula_code_courses() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.stage desc, c.id), '[]'::jsonb)
  from public.courses c where public.aula_staff_ok(c.id)
$$;

revoke all on function public.aula_new_code() from public, anon, authenticated;
grant execute on function public.aula_staff_ok(text), public.aula_course_code(text, boolean), public.aula_student_code(uuid),
  public.aula_student_accounts(text), public.aula_family_children(), public.aula_code_courses() to authenticated;
