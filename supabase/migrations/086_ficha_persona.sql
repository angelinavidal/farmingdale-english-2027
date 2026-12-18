-- Mensajes con formato de mail: ficha rápida de la persona (alumnos, curso, contacto) y autor de cada mensaje.

-- Autor de cada mensaje y personal de la conversación (nombre → id) de una conversación que el usuario puede ver.
create or replace function familias.msg_authors(p_conv uuid) returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
begin
  if not familias.can_see_conversation(p_conv) then raise exception 'No podés ver esta conversación.'; end if;
  return jsonb_build_object(
    'authors', coalesce((select jsonb_object_agg(m.id, m.author_id) from familias.messages m
                         where m.conversation_id = p_conv and familias.msg_visible(m)), '{}'),
    'staff', coalesce((select jsonb_object_agg(familias._name(s.user_id), s.user_id) from familias.conv_staff s where s.conversation_id = p_conv), '{}'),
    'created_by', (select created_by from familias.conversations where id = p_conv));
end $$;

-- Ficha rápida. p_user: una persona (familia o personal). p_family: una familia entera (el "para: Familia X").
-- Las familias solo ven nombre y rol del personal; el personal ve contacto, alumnos y cursos.
create or replace function familias.person_card(p_user uuid default null, p_family uuid default null) returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
declare me text := public.my_role(); pr public.profiles; fid uuid; res jsonb;
begin
  if me is null then raise exception 'Sin permiso.'; end if;
  if p_user is not null then
    select * into pr from public.profiles where id = p_user;
    if not found then return null; end if;
    if pr.role <> 'familia' then
      if me = 'familia' then return jsonb_build_object('kind', 'staff', 'id', pr.id, 'name', familias._name(pr.id), 'role', pr.role); end if;
      return jsonb_build_object('kind', 'staff', 'id', pr.id, 'name', familias._name(pr.id), 'role', pr.role, 'email', pr.email,
        'phone', (select phone from public.staff_records where user_id = pr.id),
        'courses', coalesce((select jsonb_agg(distinct coalesce(c.name, ca.course_id)) from public.course_access ca
                             left join public.courses c on c.id = ca.course_id where ca.user_id = pr.id), '[]'));
    end if;
    if me = 'familia' then raise exception 'Sin permiso.'; end if;
    select g.family_id into fid from familias.guardians g where g.user_id = p_user limit 1;
    select jsonb_build_object('kind', 'guardian', 'id', pr.id, 'name', familias._name(pr.id), 'email', coalesce(g.email, pr.email),
             'phone', g.phone, 'relation', g.relation, 'family_id', g.family_id, 'family', f.name)
      into res from familias.guardians g left join familias.families f on f.id = g.family_id where g.user_id = p_user limit 1;
    res := coalesce(res, jsonb_build_object('kind', 'guardian', 'id', pr.id, 'name', familias._name(pr.id), 'email', pr.email));
  else
    if me = 'familia' or p_family is null then raise exception 'Sin permiso.'; end if;
    fid := p_family;
    select jsonb_build_object('kind', 'family', 'family_id', f.id, 'name', 'Familia ' || f.name, 'family', f.name,
             'guardians', coalesce((select jsonb_agg(jsonb_build_object('name', g.first_name || ' ' || g.last_name, 'relation', g.relation,
                 'email', g.email, 'phone', g.phone) order by g.relation, g.first_name) from familias.guardians g where g.family_id = f.id), '[]'))
      into res from familias.families f where f.id = p_family;
    if res is null then return null; end if;
  end if;
  return res || jsonb_build_object('students', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name,
      'course', coalesce(c.name, s.course_id)) order by s.full_name)
    from familias.family_students fs join public.students s on s.id = fs.student_id and s.active
    left join public.courses c on c.id = s.course_id where fs.family_id = fid), '[]'));
end $$;

revoke all on function familias.msg_authors(uuid), familias.person_card(uuid, uuid) from public, anon;
grant execute on function familias.msg_authors(uuid), familias.person_card(uuid, uuid) to authenticated;
