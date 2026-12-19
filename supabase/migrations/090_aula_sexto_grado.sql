-- 090: Aula virtual · también tienen usuario propio los alumnos de 6.º grado de Primaria (no solo Secundaria).
--   Ven las materias de su curso de los dos departamentos (Inglés y Castellano), como en Secundaria.

-- Curso cuyos alumnos tienen usuario: Secundaria o 6.º grado de Primaria.
create or replace function public.aula_account_course(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.courses x where x.id = c
                 and (x.stage = 'secundaria' or (x.stage = 'primaria' and x.level = 6)))
$$;
revoke execute on function public.aula_account_course(text) from anon, public;
grant execute on function public.aula_account_course(text) to authenticated;

create or replace function public.aula_student_accounts(p_course text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_direccion() and public.can_view_course(p_course)) then raise exception 'Solo Dirección.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('student_id', st.id, 'student_name', st.full_name,
      'user_id', st.user_id, 'email', p.email, 'active', p.active, 'must_change_password', p.must_change_password)
      order by st.full_name), '[]'::jsonb)
    from public.students st
    left join public.profiles p on p.id = st.user_id
    where st.course_id = p_course and public.aula_account_course(st.course_id) and st.active);
end $$;

create or replace function public.aula_link_student(p_student uuid, p_user uuid, p_link boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_direccion() and public.can_edit_course(public.student_course(p_student))) then raise exception 'Solo Dirección.'; end if;
  if not exists (select 1 from public.students st where st.id = p_student and public.aula_account_course(st.course_id)) then
    raise exception 'Solo los alumnos de 6.º grado y de Secundaria tienen usuario.';
  end if;
  if p_link then
    if not exists (select 1 from public.profiles where id = p_user and role = 'alumno') then raise exception 'La cuenta tiene que ser de alumno.'; end if;
    if exists (select 1 from public.students where user_id = p_user and id <> p_student) then raise exception 'Esa cuenta ya es de otro alumno.'; end if;
    update public.students set user_id = p_user where id = p_student;
  else
    update public.students set user_id = null where id = p_student and user_id = p_user;
  end if;
end $$;
