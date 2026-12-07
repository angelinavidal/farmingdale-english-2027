-- Farmingdale – English Assessment & Tracking System 2027
-- 027: al escribirle a una familia, el colegio elige a qué tutores le llega (el padre, la madre o ambos).
--   · conversations.guardian_ids: los tutores elegidos. null = toda la familia (como hasta ahora; también lo que
--     empieza la familia y los informes compartidos).
--   · Solo esos tutores ven la conversación, reciben el aviso por mail y cuentan para "leído".

alter table familias.conversations add column if not exists guardian_ids uuid[];

-- Cuentas de la familia que reciben una conversación directa.
create or replace function familias.conv_family_users(p_conv uuid) returns uuid[]
language sql stable security definer set search_path = familias, public as $$
  select coalesce(array_agg(distinct g.user_id), '{}')
  from familias.conversations c
  join familias.guardians g on g.family_id = c.family_id and g.user_id is not null
  join public.profiles p on p.id = g.user_id and p.role = 'familia'
  where c.id = p_conv and (c.guardian_ids is null or g.id = any(c.guardian_ids))
$$;

create or replace function familias.can_see_conversation(p_conv uuid) returns boolean
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; r text := public.my_role();
begin
  select * into c from familias.conversations where id = p_conv;
  if c.id is null or r is null then return false; end if;
  if r = 'direccion' then return true; end if;
  if r = 'familia' then
    if c.kind = 'direct' then
      return c.family_id is not null and c.family_id in (select familias.my_family_ids())
         and (c.guardian_ids is null or exists (select 1 from familias.guardians g
                where g.user_id = auth.uid() and g.family_id = c.family_id and g.id = any(c.guardian_ids)));
    end if;
    return (c.audience is null or c.audience && array(select familias.my_courses()))
       and exists (select 1 from familias.messages m where m.conversation_id = c.id and m.status <> 'draft' and m.send_at <= now());
  end if;
  -- Personal: solo si está entre los destinatarios (o la escribió).
  return c.created_by = auth.uid()
      or exists (select 1 from familias.conv_staff s where s.conversation_id = c.id and s.user_id = auth.uid());
end $$;

-- Aviso de un mensaje que ya es visible: solo a los tutores elegidos.
create or replace function familias._notify_message(p_msg uuid) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare m familias.messages; c familias.conversations; users uuid[];
begin
  select * into m from familias.messages where id = p_msg;
  if m.id is null or m.notified or m.status = 'draft' or m.send_at > now() then return 0; end if;
  select * into c from familias.conversations where id = m.conversation_id;
  if c.kind = 'announcement' then
    users := familias._family_users_of(c.audience);
  else
    users := familias.conv_family_users(c.id) || array(select s.user_id from familias.conv_staff s where s.conversation_id = c.id);
  end if;
  update familias.messages set notified = true where id = m.id;
  return familias._notify(array(select u from unnest(users) u where u is distinct from m.author_id), 'message', c.id, c.subject);
end $$;

-- Nueva conversación: p_guardians = tutores de la familia a los que les llega (null = toda la familia).
drop function if exists familias.start_conversation(text, text, uuid, uuid, uuid[], jsonb, timestamptz, boolean);
create or replace function familias.start_conversation(p_subject text, p_body text, p_family uuid default null, p_student uuid default null,
  p_staff uuid[] default '{}', p_attachments jsonb default '[]', p_send_at timestamptz default null, p_draft boolean default false,
  p_guardians uuid[] default null) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare r text := public.my_role(); v_conv uuid; u uuid; v_staff uuid[] := coalesce(p_staff, '{}'); v_guard uuid[];
begin
  if r = 'familia' then
    if p_family is null then select f into p_family from familias.my_family_ids() f limit 1; end if;
    if p_family is null or p_family not in (select familias.my_family_ids()) then raise exception 'Familia inválida.'; end if;
    if cardinality(v_staff) = 0 then raise exception 'Elegí a quién del colegio le escribís.'; end if;
    if p_guardians is not null then raise exception 'La familia no elige tutores.'; end if;
    foreach u in array v_staff loop
      if not exists (select 1 from public.profiles p where p.id = u and p.active
                     and (p.role in ('direccion','preceptoria')
                          or (p.role = 'docente' and exists (select 1 from public.course_access a where a.user_id = u and a.course_id = any(familias.family_courses(p_family)))))) then
        raise exception 'Solo podés escribirle a Dirección, Preceptoría o a las docentes de tus hijos.';
      end if;
    end loop;
  elsif r in ('direccion','preceptoria','docente') then
    if p_family is not null then
      if not exists (select 1 from familias.families where id = p_family) then raise exception 'Familia inválida.'; end if;
      if r = 'docente' and not (familias.family_courses(p_family) && familias.teach_courses(false)) then
        raise exception 'Solo podés escribirle a las familias de tus cursos.';
      end if;
    end if;
    foreach u in array v_staff loop
      if not familias.is_member_staff(u) then raise exception 'Destinatario inválido.'; end if;
    end loop;
    if p_family is null and cardinality(array_remove(v_staff, auth.uid())) = 0 then raise exception 'Elegí al menos un destinatario.'; end if;
    v_staff := array_append(v_staff, auth.uid());
  else raise exception 'No tenés permiso para escribir mensajes.';
  end if;
  if p_guardians is not null then
    if p_family is null then raise exception 'Elegí la familia de esos tutores.'; end if;
    v_guard := array(select distinct x from unnest(p_guardians) x where x is not null);
    if cardinality(v_guard) = 0 then raise exception 'Elegí al menos un tutor de la familia.'; end if;
    if exists (select 1 from unnest(v_guard) x where not exists (select 1 from familias.guardians g where g.id = x and g.family_id = p_family)) then
      raise exception 'Ese tutor no es de la familia.';
    end if;
    -- Si eligió a todos los tutores, queda para toda la familia.
    if not exists (select 1 from familias.guardians g where g.family_id = p_family and not g.id = any(v_guard)) then v_guard := null; end if;
  end if;
  if p_student is not null and (p_family is null or not exists (select 1 from familias.family_students where family_id = p_family and student_id = p_student)) then
    raise exception 'El alumno no es de esa familia.';
  end if;
  perform familias.check_attachments(p_attachments, p_family);
  insert into familias.conversations (kind, subject, family_id, student_id, to_school, created_by, guardian_ids)
  values ('direct', trim(p_subject), p_family, p_student, false, auth.uid(), v_guard) returning id into v_conv;
  insert into familias.conv_staff (conversation_id, user_id) select distinct v_conv, x from unnest(v_staff) x on conflict do nothing;
  perform familias._add_message(v_conv, p_body, p_attachments, p_send_at, p_draft);
  return v_conv;
end $$;

-- Conversación: "leído" cuenta solo a los tutores elegidos; para el colegio, a quiénes de la familia les llega.
create or replace function familias.thread(p_conv uuid) returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; fam_users uuid[]; res jsonb; r text := public.my_role();
begin
  if not familias.can_see_conversation(p_conv) then raise exception 'No podés ver esta conversación.'; end if;
  select * into c from familias.conversations where id = p_conv;
  fam_users := case when c.kind = 'direct' then familias.conv_family_users(c.id) else familias._family_users_of(c.audience) end;
  select jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'subject', c.subject, 'created_by', c.created_by, 'created_by_name', familias._name(c.created_by),
    'internal', c.kind = 'direct' and c.family_id is null,
    'audience', to_jsonb(c.audience), 'audience_label', familias._audience_label(c.audience),
    'family_id', c.family_id, 'family_name', (select name from familias.families where id = c.family_id),
    'guardians', case when r <> 'familia' and c.guardian_ids is not null then
        (select jsonb_agg(g.first_name || ' ' || g.last_name || ' (' || g.relation || ')' order by g.relation, g.first_name)
         from familias.guardians g where g.id = any(c.guardian_ids)) end,
    'student_id', c.student_id, 'student_name', (select full_name from public.students where id = c.student_id),
    'staff', coalesce((select jsonb_agg(familias._name(s.user_id) order by familias._name(s.user_id)) from familias.conv_staff s where s.conversation_id = c.id), '[]'),
    'staff_ids', coalesce((select jsonb_agg(s.user_id) from familias.conv_staff s where s.conversation_id = c.id), '[]'),
    'can_post', familias.can_post(c.id), 'am_member', familias.am_member(c.id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'author', familias._name(m.author_id), 'mine', m.author_id = auth.uid(),
        'from_family', exists (select 1 from public.profiles p where p.id = m.author_id and p.role = 'familia'),
        'body', m.body, 'attachments', m.attachments, 'status', m.status, 'send_at', m.send_at) order by m.send_at, m.created_at)
      from familias.messages m where m.conversation_id = c.id and familias.msg_visible(m)), '[]'),
    'reads', case when r = 'familia' then
        (select jsonb_build_object('school_read_at', max(rd.read_at)) from familias.conv_reads rd
          join public.profiles p on p.id = rd.user_id and p.role <> 'familia' where rd.conversation_id = c.id)
      else jsonb_build_object(
        'total', cardinality(fam_users),
        'read', (select count(*) from familias.conv_reads rd where rd.conversation_id = c.id and rd.user_id = any(fam_users)),
        'readers', coalesce((select jsonb_agg(jsonb_build_object('name', familias._name(rd.user_id), 'at', rd.read_at) order by rd.read_at)
                             from familias.conv_reads rd where rd.conversation_id = c.id and rd.user_id = any(fam_users)), '[]'),
        'staff_readers', coalesce((select jsonb_agg(jsonb_build_object('name', familias._name(rd.user_id), 'at', rd.read_at) order by rd.read_at)
                             from familias.conv_reads rd join familias.conv_staff s on s.conversation_id = rd.conversation_id and s.user_id = rd.user_id
                             where rd.conversation_id = c.id and rd.user_id <> auth.uid()), '[]'))
      end
  ) into res;
  return res;
end $$;

-- Familias de un curso, ahora con la lista de tutores (para elegir a quién le llega).
drop function if exists familias.families_of_course(text);
create or replace function familias.families_of_course(p_course text)
returns table (student_id uuid, student_name text, family_id uuid, family_name text, guardians text, with_app integer, guardian_list jsonb)
language sql stable security definer set search_path = familias, public as $$
  select s.id, s.full_name, f.id, f.name,
    (select string_agg(g.first_name || ' ' || g.last_name || ' (' || g.relation || ')', ', ') from familias.guardians g where g.family_id = f.id),
    (select count(*)::int from familias.guardians g where g.family_id = f.id and g.user_id is not null),
    coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.first_name || ' ' || g.last_name, 'relation', g.relation,
                                                  'with_app', g.user_id is not null) order by g.relation, g.first_name)
              from familias.guardians g where g.family_id = f.id), '[]')
  from public.students s join familias.family_students fs on fs.student_id = s.id join familias.families f on f.id = fs.family_id
  where s.course_id = p_course and s.active
    and (familias.is_staff() or p_course = any(familias.teach_courses(false)))
  order by s.last_name, s.first_name, f.name
$$;

revoke execute on function familias.conv_family_users(uuid) from anon, public, authenticated;
revoke execute on function familias.start_conversation(text, text, uuid, uuid, uuid[], jsonb, timestamptz, boolean, uuid[]),
  familias.families_of_course(text) from anon, public;
grant execute on function familias.start_conversation(text, text, uuid, uuid, uuid[], jsonb, timestamptz, boolean, uuid[]),
  familias.families_of_course(text), familias.can_see_conversation(uuid), familias.thread(uuid) to authenticated;
