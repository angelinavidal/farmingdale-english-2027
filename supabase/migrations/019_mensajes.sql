-- Farmingdale – English Assessment & Tracking System 2027
-- 019: mensajes, comunicados y calendario con las familias (paso 2 del reemplazo de Fidu).
--
-- Reglas (decididas el 02/12/2026, ver Familias/BORRADOR_v2_comunicacion.md):
--   · Conversación ("direct") = el colegio y UNA familia (todos sus tutores con cuenta la ven), opcionalmente sobre un alumno.
--       - Dirección y Preceptoría: con cualquier familia; la conversación queda en la bandeja compartida "del colegio".
--       - Docente: con las familias de alumnos de sus cursos.
--       - La familia puede empezar una conversación con el colegio (Dirección y Preceptoría) o con una docente de sus hijos.
--   · Comunicado ("announcement") = un mensaje a todo el colegio o a cursos. Las familias no responden en grupo:
--     "Responder en privado" abre una conversación con quien lo mandó.
--       - Dirección y Preceptoría: a cualquier destino. Docente: solo a sus cursos (con permiso de edición).
--   · Dirección ve todas las conversaciones (supervisión). Consulta ve, no escribe.
--   · Mensajes con borrador y envío programado; marca de leído por persona.
--   · Adjuntos en el bucket privado "familias-adjuntos": cada uno sube a su carpeta u/<su id>/ y un archivo solo lo abre
--     quien puede ver el mensaje o evento que lo usa. También se puede adjuntar el informe mensual aprobado o el resumen
--     de asistencia de un alumno de esa familia (se abren dentro de la app).
--   · Calendario: eventos para todo el colegio o cursos. Cada familia ve los de los cursos de sus hijos.
--   · Avisos por mail (familias.notifications): mensaje nuevo, evento nuevo y recordatorio del día anterior.
--     El mail no lleva el contenido, solo el asunto y el enlace a la app. Los manda send-report-emails (020).
-- Todo se lee y escribe con las funciones de abajo (las tablas no tienen acceso directo), salvo los eventos.

-- ============================================================
-- Quién soy
-- ============================================================
create or replace function familias.my_family_ids() returns setof uuid
language sql stable security definer set search_path = familias, public as $$
  select distinct g.family_id from familias.guardians g
  where g.user_id = auth.uid() and coalesce(public.my_role() = 'familia', false)
$$;

-- Cursos de la docente (p_edit = solo con permiso de edición).
create or replace function familias.teach_courses(p_edit boolean default false) returns text[]
language sql stable security definer set search_path = familias, public as $$
  select coalesce(array_agg(a.course_id), '{}') from public.course_access a join public.profiles p on p.id = a.user_id
  where a.user_id = auth.uid() and p.active and p.role in ('docente','consulta') and (a.can_edit or not p_edit)
$$;

-- Cursos de los hijos de una familia.
create or replace function familias.family_courses(p_family uuid) returns text[]
language sql stable security definer set search_path = familias, public as $$
  select coalesce(array_agg(distinct s.course_id), '{}') from familias.family_students fs join public.students s on s.id = fs.student_id
  where fs.family_id = p_family and s.active
$$;

-- ============================================================
-- Tablas
-- ============================================================
create table familias.conversations (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('direct','announcement')),
  subject     text not null check (length(trim(subject)) between 1 and 150),
  family_id   uuid references familias.families(id) on delete cascade,
  student_id  uuid references public.students(id) on delete set null,
  to_school   boolean not null default false,       -- la ve la bandeja de Dirección y Preceptoría
  audience    text[],                                -- comunicado: cursos (null = todo el colegio)
  created_by  uuid references auth.users(id),
  created_at  timestamptz not null default now(),
  check ((kind = 'direct' and family_id is not null) or (kind = 'announcement' and family_id is null))
);
create index conversations_family on familias.conversations (family_id);

create table familias.conv_staff (
  conversation_id uuid not null references familias.conversations(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  primary key (conversation_id, user_id)
);
create index conv_staff_user on familias.conv_staff (user_id);

create table familias.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references familias.conversations(id) on delete cascade,
  author_id       uuid references auth.users(id) on delete set null,
  body            text not null default '' check (length(body) <= 10000),
  attachments     jsonb not null default '[]' check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 10),
  status          text not null default 'sent' check (status in ('draft','scheduled','sent')),
  send_at         timestamptz not null default now(),
  notified        boolean not null default false,
  created_at      timestamptz not null default now(),
  check (length(trim(body)) > 0 or jsonb_array_length(attachments) > 0)
);
create index messages_conv on familias.messages (conversation_id, send_at);
create index messages_due on familias.messages (send_at) where status = 'scheduled' and not notified;

create table familias.conv_reads (
  conversation_id uuid not null references familias.conversations(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table familias.events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(trim(title)) between 1 and 150),
  starts_at   timestamptz not null,
  ends_at     timestamptz check (ends_at is null or ends_at >= starts_at),
  all_day     boolean not null default false,
  location    text check (length(location) <= 150),
  description text check (length(description) <= 5000),
  attachments jsonb not null default '[]' check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 10),
  audience    text[],                                -- cursos (null = todo el colegio)
  notify      boolean not null default true,         -- avisar a las familias al publicarlo
  remind      boolean not null default true,         -- recordatorio el día anterior
  reminded    boolean not null default false,
  created_by  uuid references auth.users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index events_start on familias.events (starts_at);

create table familias.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  email      text not null,
  kind       text not null check (kind in ('message','event','event_reminder')),
  ref_id     uuid not null,
  subject    text not null,
  detail     text,
  status     text not null default 'pending' check (status in ('pending','sending','sent','failed','cancelled')),
  attempts   smallint not null default 0,
  last_error text check (length(last_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at    timestamptz
);
create unique index notifications_one_pending on familias.notifications (user_id, ref_id) where status in ('pending','sending');
create index notifications_pending on familias.notifications (created_at) where status = 'pending';

alter table familias.conversations enable row level security;
alter table familias.conv_staff    enable row level security;
alter table familias.messages      enable row level security;
alter table familias.conv_reads    enable row level security;
alter table familias.events        enable row level security;
alter table familias.notifications enable row level security;
revoke all on familias.conversations, familias.conv_staff, familias.messages, familias.conv_reads,
  familias.events, familias.notifications from anon, public, authenticated;

-- ============================================================
-- Permisos
-- ============================================================
create or replace function familias.is_school_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('direccion','preceptoria','docente','consulta'), false)
$$;

create or replace function familias.can_see_conversation(p_conv uuid) returns boolean
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; r text := public.my_role();
begin
  select * into c from familias.conversations where id = p_conv;
  if c.id is null or r is null then return false; end if;
  if r = 'direccion' then return true; end if;
  if r = 'familia' then
    if c.kind = 'direct' then return c.family_id in (select familias.my_family_ids()); end if;
    return (c.audience is null or c.audience && array(select familias.my_courses()))
       and exists (select 1 from familias.messages m where m.conversation_id = c.id and m.status <> 'draft' and m.send_at <= now());
  end if;
  if exists (select 1 from familias.conv_staff s where s.conversation_id = c.id and s.user_id = auth.uid()) then return true; end if;
  if r = 'preceptoria' then return c.to_school or c.kind = 'announcement'; end if;
  if r in ('docente','consulta') and c.kind = 'announcement' then
    return c.audience is not null and c.audience && familias.teach_courses(false);
  end if;
  return false;
end $$;

create or replace function familias.can_post(p_conv uuid) returns boolean
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; r text := public.my_role();
begin
  if not familias.can_see_conversation(p_conv) or r = 'consulta' then return false; end if;
  select * into c from familias.conversations where id = p_conv;
  if c.kind = 'announcement' then return r in ('direccion','preceptoria') or c.created_by = auth.uid(); end if;
  return true;
end $$;

-- Un mensaje es visible para todos cuando está enviado; el autor ve también sus borradores y programados.
create or replace function familias.msg_visible(m familias.messages) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select (m.status <> 'draft' and m.send_at <= now()) or m.author_id = auth.uid()
      or (m.status = 'scheduled' and coalesce(public.my_role() = 'direccion', false))
$$;

-- Adjuntos: objetos { path, name, type } del bucket (en la carpeta de quien sube) o
-- { kind: 'report' | 'attendance', student_id, month } de un alumno de la familia de la conversación.
create or replace function familias.check_attachments(p_att jsonb, p_family uuid) returns void
language plpgsql stable security definer set search_path = familias, public as $$
declare a jsonb;
begin
  for a in select * from jsonb_array_elements(coalesce(p_att, '[]')) loop
    if a ? 'path' then
      if (a->>'path') not like 'u/' || auth.uid() || '/%' then raise exception 'Adjunto inválido.'; end if;
    elsif a->>'kind' in ('report','attendance') then
      if p_family is null or not exists (select 1 from familias.family_students where family_id = p_family and student_id = (a->>'student_id')::uuid) then
        raise exception 'El informe o la asistencia tiene que ser de un alumno de esa familia.';
      end if;
    else raise exception 'Adjunto inválido.';
    end if;
  end loop;
end $$;

-- ============================================================
-- Avisos por mail
-- ============================================================
create or replace function familias._notify(p_users uuid[], p_kind text, p_ref uuid, p_subject text, p_detail text default null) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare n int;
begin
  -- Con el envío por mail apagado (Ajustes) no se encolan avisos: no se acumulan para cuando se prenda.
  if not coalesce((select mail_enabled from familias.settings where id = 1), false) then return 0; end if;
  insert into familias.notifications (user_id, email, kind, ref_id, subject, detail)
  select p.id, lower(p.email), p_kind, p_ref, p_subject, p_detail
  from public.profiles p
  where p.id = any(p_users) and p.active and p.email is not null and p.id is distinct from auth.uid()
    and not exists (select 1 from familias.notifications x where x.user_id = p.id and x.ref_id = p_ref and x.status in ('pending','sending'));
  get diagnostics n = row_count;
  return n;
end $$;

-- Usuarios de familia que tienen hijos en esos cursos (null = todo el colegio).
create or replace function familias._family_users_of(p_courses text[]) returns uuid[]
language sql stable security definer set search_path = familias, public as $$
  select coalesce(array_agg(distinct g.user_id), '{}')
  from familias.guardians g join familias.family_students fs on fs.family_id = g.family_id
  join public.students s on s.id = fs.student_id and s.active
  join public.profiles p on p.id = g.user_id and p.role = 'familia' and p.active
  where g.user_id is not null and (p_courses is null or s.course_id = any(p_courses))
$$;

-- Aviso de un mensaje que ya es visible (se marca notified para no repetir).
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
    users := array(select g.user_id from familias.guardians g join public.profiles p on p.id = g.user_id and p.role = 'familia'
                   where g.family_id = c.family_id and g.user_id is not null
                   union select s.user_id from familias.conv_staff s where s.conversation_id = c.id);
  end if;
  update familias.messages set notified = true where id = m.id;
  return familias._notify(array(select u from unnest(users) u where u is distinct from m.author_id), 'message', c.id, c.subject);
end $$;

-- Mensajes programados que ya llegaron a su hora (lo llama el cron).
create or replace function familias.enqueue_due() returns integer
language plpgsql security definer set search_path = familias, public as $$
declare m record; n int := 0;
begin
  for m in select id from familias.messages where status = 'scheduled' and not notified and send_at <= now() loop
    update familias.messages set status = 'sent' where id = m.id;
    n := n + familias._notify_message(m.id);
  end loop;
  return n;
end $$;

-- Recordatorio de los eventos de mañana (lo llama el cron una vez por día).
create or replace function familias.enqueue_event_reminders() returns integer
language plpgsql security definer set search_path = familias, public as $$
declare e familias.events; n int := 0; manana date := (now() at time zone 'America/Argentina/Buenos_Aires')::date + 1;
begin
  for e in select * from familias.events where remind and not reminded
           and (starts_at at time zone 'America/Argentina/Buenos_Aires')::date = manana loop
    n := n + familias._notify(familias._family_users_of(e.audience), 'event_reminder', e.id, 'Mañana: ' || e.title,
                              to_char(e.starts_at at time zone 'America/Argentina/Buenos_Aires', case when e.all_day then 'DD/MM' else 'DD/MM HH24:MI' end));
    update familias.events set reminded = true where id = e.id;
  end loop;
  return n;
end $$;

-- Para la función de mails (solo con la clave de servicio, ver 020): toma avisos pendientes sin pasar
-- el límite diario (compartido con los informes) y registra el resultado.
create or replace function familias.claim_notifications(p_limit integer default 40) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare cfg familias.settings; room int; res jsonb;
begin
  select * into cfg from familias.settings where id = 1;
  update familias.notifications set status = 'pending', updated_at = now() where status = 'sending' and updated_at < now() - interval '15 minutes';
  room := greatest(0, cfg.daily_limit
    - (select count(*) from familias.email_queue where status = 'sent' and sent_at > now() - interval '24 hours')::int
    - (select count(*) from familias.notifications where status = 'sent' and sent_at > now() - interval '24 hours')::int);
  with picked as (
    select id from familias.notifications where status = 'pending' order by created_at
    limit least(greatest(p_limit, 0), room) for update skip locked
  ), upd as (
    update familias.notifications n set status = 'sending', attempts = n.attempts + 1, updated_at = now()
    from picked where n.id = picked.id returning n.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email, 'kind', u.kind, 'subject', u.subject, 'detail', u.detail,
      'name', (select full_name from public.profiles where id = u.user_id))), '[]') into res from upd u;
  return jsonb_build_object('notifications', res, 'room', room,
    'settings', jsonb_build_object('from_name', cfg.mail_from_name, 'reply_to', cfg.mail_reply_to));
end $$;

create or replace function familias.notification_result(p_id uuid, p_ok boolean, p_error text default null) returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if p_ok then
    update familias.notifications set status = 'sent', sent_at = now(), last_error = null, updated_at = now() where id = p_id;
  else
    update familias.notifications set status = case when attempts >= 3 then 'failed' else 'pending' end,
           last_error = left(coalesce(p_error, 'Error desconocido'), 500), updated_at = now() where id = p_id;
  end if;
end $$;

-- ============================================================
-- Escribir
-- ============================================================
create or replace function familias._add_message(p_conv uuid, p_body text, p_att jsonb, p_send_at timestamptz, p_draft boolean) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare v_id uuid; v_status text;
begin
  v_status := case when p_draft then 'draft' when p_send_at is not null and p_send_at > now() + interval '1 minute' then 'scheduled' else 'sent' end;
  insert into familias.messages (conversation_id, author_id, body, attachments, status, send_at)
  values (p_conv, auth.uid(), coalesce(trim(p_body), ''), coalesce(p_att, '[]'), v_status,
          case when v_status = 'scheduled' then p_send_at else now() end)
  returning id into v_id;
  insert into familias.conv_reads (conversation_id, user_id) values (p_conv, auth.uid())
  on conflict (conversation_id, user_id) do update set read_at = now();
  if v_status = 'sent' then perform familias._notify_message(v_id); end if;
  return v_id;
end $$;

-- Nueva conversación con una familia (la empieza el colegio o la familia).
create or replace function familias.start_conversation(p_subject text, p_body text, p_family uuid default null, p_student uuid default null,
  p_to_user uuid default null, p_to_school boolean default false, p_attachments jsonb default '[]',
  p_send_at timestamptz default null, p_draft boolean default false) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare r text := public.my_role(); v_conv uuid; v_school boolean := false; v_staff uuid;
begin
  if r = 'familia' then
    if p_family is null then select f into p_family from familias.my_family_ids() f limit 1; end if;
    if p_family is null or p_family not in (select familias.my_family_ids()) then raise exception 'Familia inválida.'; end if;
    if p_to_user is not null then
      if not exists (select 1 from public.course_access a join public.profiles p on p.id = a.user_id
                     where a.user_id = p_to_user and p.active and p.role = 'docente' and a.course_id = any(familias.family_courses(p_family))) then
        raise exception 'Solo podés escribirle a las docentes de tus hijos.';
      end if;
      v_staff := p_to_user;
    else v_school := true;
    end if;
  elsif r in ('direccion','preceptoria') then
    if p_family is null or not exists (select 1 from familias.families where id = p_family) then raise exception 'Elegí la familia.'; end if;
    v_school := true; v_staff := auth.uid();
  elsif r = 'docente' then
    if p_family is null or not (familias.family_courses(p_family) && familias.teach_courses(false)) then
      raise exception 'Solo podés escribirle a las familias de tus cursos.';
    end if;
    v_staff := auth.uid();
  else raise exception 'No tenés permiso para escribir mensajes.';
  end if;
  if p_student is not null and not exists (select 1 from familias.family_students where family_id = p_family and student_id = p_student) then
    raise exception 'El alumno no es de esa familia.';
  end if;
  perform familias.check_attachments(p_attachments, p_family);
  insert into familias.conversations (kind, subject, family_id, student_id, to_school, created_by)
  values ('direct', trim(p_subject), p_family, p_student, v_school, auth.uid()) returning id into v_conv;
  if v_staff is not null then insert into familias.conv_staff values (v_conv, v_staff) on conflict do nothing; end if;
  perform familias._add_message(v_conv, p_body, p_attachments, p_send_at, p_draft);
  return v_conv;
end $$;

-- Comunicado a todo el colegio (p_courses null) o a cursos.
create or replace function familias.send_announcement(p_subject text, p_body text, p_courses text[] default null,
  p_attachments jsonb default '[]', p_send_at timestamptz default null, p_draft boolean default false) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare r text := public.my_role(); v_conv uuid;
begin
  if r in ('direccion','preceptoria') then null;
  elsif r = 'docente' then
    if p_courses is null or cardinality(p_courses) = 0 or not (p_courses <@ familias.teach_courses(true)) then
      raise exception 'Solo podés mandar comunicados a tus cursos.';
    end if;
  else raise exception 'No tenés permiso para mandar comunicados.';
  end if;
  if p_courses is not null and exists (select 1 from unnest(p_courses) x where x not in (select id from public.courses)) then
    raise exception 'Curso inválido.';
  end if;
  perform familias.check_attachments(p_attachments, null);
  insert into familias.conversations (kind, subject, audience, created_by)
  values ('announcement', trim(p_subject), case when cardinality(p_courses) = 0 then null else p_courses end, auth.uid()) returning id into v_conv;
  insert into familias.conv_staff values (v_conv, auth.uid());
  perform familias._add_message(v_conv, p_body, p_attachments, p_send_at, p_draft);
  return v_conv;
end $$;

create or replace function familias.post_message(p_conv uuid, p_body text, p_attachments jsonb default '[]',
  p_send_at timestamptz default null, p_draft boolean default false) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare c familias.conversations;
begin
  if not familias.can_post(p_conv) then raise exception 'No podés escribir en esta conversación.'; end if;
  select * into c from familias.conversations where id = p_conv;
  perform familias.check_attachments(p_attachments, c.family_id);
  -- Quien del colegio responde queda en la conversación (recibe los avisos de las respuestas).
  if public.my_role() <> 'familia' then insert into familias.conv_staff values (p_conv, auth.uid()) on conflict do nothing; end if;
  return familias._add_message(p_conv, p_body, p_attachments, p_send_at, p_draft);
end $$;

-- Enviar (ahora o programado) un borrador propio.
create or replace function familias.publish_message(p_msg uuid, p_send_at timestamptz default null) returns void
language plpgsql security definer set search_path = familias, public as $$
declare m familias.messages;
begin
  select * into m from familias.messages where id = p_msg;
  if m.id is null or m.author_id is distinct from auth.uid() or m.status = 'sent' then raise exception 'No se puede enviar este mensaje.'; end if;
  update familias.messages set
    status = case when p_send_at is not null and p_send_at > now() + interval '1 minute' then 'scheduled' else 'sent' end,
    send_at = case when p_send_at is not null and p_send_at > now() + interval '1 minute' then p_send_at else now() end
  where id = p_msg;
  perform familias._notify_message(p_msg);
end $$;

-- Borrar un borrador o un programado propio (si la conversación queda vacía, se borra).
create or replace function familias.delete_message(p_msg uuid) returns void
language plpgsql security definer set search_path = familias, public as $$
declare m familias.messages;
begin
  select * into m from familias.messages where id = p_msg;
  if m.id is null or m.author_id is distinct from auth.uid() or m.status = 'sent' then raise exception 'Solo se borran borradores o programados propios.'; end if;
  delete from familias.messages where id = p_msg;
  delete from familias.conversations c where c.id = m.conversation_id and not exists (select 1 from familias.messages x where x.conversation_id = c.id);
end $$;

create or replace function familias.mark_read(p_conv uuid) returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if not familias.can_see_conversation(p_conv) then return; end if;
  insert into familias.conv_reads (conversation_id, user_id) values (p_conv, auth.uid())
  on conflict (conversation_id, user_id) do update set read_at = now();
end $$;

-- ============================================================
-- Leer
-- ============================================================
create or replace function familias._name(p_user uuid) returns text
language sql stable security definer set search_path = familias, public as $$
  select coalesce(nullif(full_name, ''), email) from public.profiles where id = p_user
$$;

create or replace function familias._audience_label(p_aud text[]) returns text
language sql stable security definer set search_path = familias, public as $$
  select case when p_aud is null then 'Todo el colegio'
              else (select string_agg(name, ', ' order by level, division) from public.courses where id = any(p_aud)) end
$$;

-- Bandejas: 'inbox' (conversaciones), 'announcements', 'scheduled' (mis programados; Dirección ve todos), 'drafts' (mis borradores).
create or replace function familias.inbox(p_box text default 'inbox')
returns table (id uuid, kind text, subject text, title text, student_name text, last_at timestamptz, last_body text,
               last_author text, unread integer, has_attachments boolean, pending_id uuid, pending_at timestamptz)
language sql stable security definer set search_path = familias, public as $$
  with mine as (
    select c.* from familias.conversations c where familias.can_see_conversation(c.id)
  ), vis as (
    select m.* from familias.messages m join mine c on c.id = m.conversation_id where familias.msg_visible(m)
  )
  select c.id, c.kind, c.subject,
    case when c.kind = 'announcement' then 'Comunicado · ' || familias._audience_label(c.audience)
         when public.my_role() = 'familia' then
           case when c.to_school then 'Dirección y Preceptoría'
                else coalesce((select string_agg(familias._name(s.user_id), ', ') from familias.conv_staff s where s.conversation_id = c.id), 'Colegio') end
         else 'Familia ' || (select name from familias.families where id = c.family_id) end,
    (select full_name from public.students where id = c.student_id),
    last.send_at, left(last.body, 160), familias._name(last.author_id),
    (select count(*)::int from vis v where v.conversation_id = c.id and v.status <> 'draft' and v.send_at <= now()
       and v.author_id is distinct from auth.uid()
       and v.send_at > coalesce((select r.read_at from familias.conv_reads r where r.conversation_id = c.id and r.user_id = auth.uid()), '-infinity')),
    exists (select 1 from vis v where v.conversation_id = c.id and jsonb_array_length(v.attachments) > 0),
    pend.id, pend.send_at
  from mine c
  left join lateral (select * from vis v where v.conversation_id = c.id and ((v.status <> 'draft' and v.send_at <= now()) or p_box in ('scheduled','drafts'))
                     order by v.send_at desc limit 1) last on true
  left join lateral (select v.id, v.send_at from vis v where v.conversation_id = c.id
                       and v.status = case p_box when 'drafts' then 'draft' else 'scheduled' end
                       and (v.author_id = auth.uid() or (p_box = 'scheduled' and public.my_role() = 'direccion'))
                     order by v.send_at limit 1) pend on true
  where case p_box
          when 'inbox' then c.kind = 'direct' and exists (select 1 from vis v where v.conversation_id = c.id and v.status <> 'draft' and v.send_at <= now())
          when 'announcements' then c.kind = 'announcement' and exists (select 1 from vis v where v.conversation_id = c.id and v.status <> 'draft' and v.send_at <= now())
          when 'scheduled' then pend.id is not null
          when 'drafts' then pend.id is not null
          else false end
  order by coalesce(last.send_at, c.created_at) desc
$$;

-- Una conversación: datos, mensajes visibles y quién leyó.
create or replace function familias.thread(p_conv uuid) returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; fam_users uuid[]; res jsonb; r text := public.my_role();
begin
  if not familias.can_see_conversation(p_conv) then raise exception 'No podés ver esta conversación.'; end if;
  select * into c from familias.conversations where id = p_conv;
  fam_users := case when c.kind = 'direct'
    then array(select distinct g.user_id from familias.guardians g join public.profiles p on p.id = g.user_id and p.role = 'familia' where g.family_id = c.family_id)
    else familias._family_users_of(c.audience) end;
  select jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'subject', c.subject, 'created_by', c.created_by, 'created_by_name', familias._name(c.created_by),
    'to_school', c.to_school, 'audience', to_jsonb(c.audience), 'audience_label', familias._audience_label(c.audience),
    'family_id', c.family_id, 'family_name', (select name from familias.families where id = c.family_id),
    'student_id', c.student_id, 'student_name', (select full_name from public.students where id = c.student_id),
    'staff', coalesce((select jsonb_agg(familias._name(s.user_id)) from familias.conv_staff s where s.conversation_id = c.id), '[]'),
    'can_post', familias.can_post(c.id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'author', familias._name(m.author_id), 'mine', m.author_id = auth.uid(),
        'from_family', exists (select 1 from public.profiles p where p.id = m.author_id and p.role = 'familia'),
        'body', m.body, 'attachments', m.attachments, 'status', m.status, 'send_at', m.send_at) order by m.send_at, m.created_at)
      from familias.messages m where m.conversation_id = c.id and familias.msg_visible(m)), '[]'),
    -- Lecturas: el colegio ve qué familias leyeron; la familia ve si el colegio leyó.
    'reads', case when r = 'familia' then
        (select jsonb_build_object('school_read_at', max(rd.read_at)) from familias.conv_reads rd
          join public.profiles p on p.id = rd.user_id and p.role <> 'familia' where rd.conversation_id = c.id)
      else jsonb_build_object(
        'total', cardinality(fam_users),
        'read', (select count(*) from familias.conv_reads rd where rd.conversation_id = c.id and rd.user_id = any(fam_users)),
        'readers', coalesce((select jsonb_agg(jsonb_build_object('name', familias._name(rd.user_id), 'at', rd.read_at) order by rd.read_at)
                             from familias.conv_reads rd where rd.conversation_id = c.id and rd.user_id = any(fam_users)), '[]'))
      end
  ) into res;
  return res;
end $$;

-- Para la familia: a quién puede escribir (el colegio y las docentes de sus hijos).
create or replace function familias.my_contacts() returns jsonb
language sql stable security definer set search_path = familias, public as $$
  select jsonb_build_object(
    'families', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name)) from familias.families f where f.id in (select familias.my_family_ids())), '[]'),
    'teachers', coalesce((select jsonb_agg(jsonb_build_object('user_id', t.id, 'name', t.name, 'courses', t.courses) order by t.name) from (
        select p.id, coalesce(nullif(p.full_name, ''), p.email) as name, string_agg(distinct c.name, ', ') as courses
        from public.course_access a join public.profiles p on p.id = a.user_id and p.active and p.role = 'docente'
        join public.courses c on c.id = a.course_id
        where a.course_id in (select familias.my_courses())
        group by p.id, p.full_name, p.email) t), '[]'))
  where coalesce(public.my_role() = 'familia', false)
$$;

-- Para el colegio: familias de un curso (para elegir a quién escribir). Docente: solo sus cursos.
create or replace function familias.families_of_course(p_course text)
returns table (student_id uuid, student_name text, family_id uuid, family_name text, guardians text, with_app integer)
language sql stable security definer set search_path = familias, public as $$
  select s.id, s.full_name, f.id, f.name,
    (select string_agg(g.first_name || ' ' || g.last_name || ' (' || g.relation || ')', ', ') from familias.guardians g where g.family_id = f.id),
    (select count(*)::int from familias.guardians g where g.family_id = f.id and g.user_id is not null)
  from public.students s join familias.family_students fs on fs.student_id = s.id join familias.families f on f.id = fs.family_id
  where s.course_id = p_course and s.active
    and (familias.is_staff() or p_course = any(familias.teach_courses(false)))
  order by s.last_name, s.first_name, f.name
$$;

-- ============================================================
-- Calendario
-- ============================================================
create or replace function familias.can_see_event(p_aud text[]) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select familias.is_school_staff()
      or (coalesce(public.my_role() = 'familia', false) and (p_aud is null or p_aud && array(select familias.my_courses())))
$$;
create or replace function familias.can_edit_event(p_aud text[], p_owner uuid) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select familias.is_staff()
      or (coalesce(public.my_role() = 'docente', false) and p_aud is not null and cardinality(p_aud) > 0
          and p_aud <@ familias.teach_courses(true) and (p_owner is null or p_owner = auth.uid()))
$$;

create policy events_select on familias.events for select to authenticated using (familias.can_see_event(audience));
create policy events_insert on familias.events for insert to authenticated with check (familias.can_edit_event(audience, null));
create policy events_update on familias.events for update to authenticated
  using (familias.can_edit_event(audience, created_by)) with check (familias.can_edit_event(audience, created_by));
create policy events_delete on familias.events for delete to authenticated using (familias.can_edit_event(audience, created_by));
grant select, insert, update, delete on familias.events to authenticated;

create or replace function familias.event_guard() returns trigger
language plpgsql security definer set search_path = familias, public as $$
begin
  if tg_op = 'INSERT' then new.created_by := auth.uid(); new.created_at := now(); new.reminded := false;
  else new.created_by := old.created_by; new.created_at := old.created_at;
       if new.starts_at is distinct from old.starts_at then new.reminded := false; end if;
  end if;
  if cardinality(new.audience) = 0 then new.audience := null; end if;
  -- Se controlan solo los adjuntos nuevos (los que ya tenía el evento pueden ser de otra persona).
  perform familias.check_attachments((select coalesce(jsonb_agg(a), '[]') from jsonb_array_elements(new.attachments) a
                                       where tg_op = 'INSERT' or not coalesce(old.attachments @> jsonb_build_array(a), false)), null);
  new.updated_at := now();
  return new;
end $$;
create trigger guard before insert or update on familias.events for each row execute function familias.event_guard();

create or replace function familias.event_notify() returns trigger
language plpgsql security definer set search_path = familias, public as $$
begin
  if new.notify then
    perform familias._notify(familias._family_users_of(new.audience), 'event', new.id, 'Nuevo evento: ' || new.title,
      to_char(new.starts_at at time zone 'America/Argentina/Buenos_Aires', case when new.all_day then 'DD/MM' else 'DD/MM HH24:MI' end));
  end if;
  return new;
end $$;
create trigger notify after insert on familias.events for each row execute function familias.event_notify();

create trigger audit after insert or update or delete on familias.events for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.conversations for each row execute function public.audit();

-- ============================================================
-- Adjuntos: bucket privado "familias-adjuntos"
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('familias-adjuntos', 'familias-adjuntos', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function familias.can_read_attachment(p_path text) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select p_path like 'u/' || auth.uid() || '/%'
    or exists (select 1 from familias.messages m where m.attachments @> jsonb_build_array(jsonb_build_object('path', p_path))
               and familias.msg_visible(m) and familias.can_see_conversation(m.conversation_id))
    or exists (select 1 from familias.events e where e.attachments @> jsonb_build_array(jsonb_build_object('path', p_path))
               and familias.can_see_event(e.audience))
$$;

create policy "familias: leer adjunto" on storage.objects for select to authenticated
  using (bucket_id = 'familias-adjuntos' and familias.can_read_attachment(name));
create policy "familias: subir adjunto" on storage.objects for insert to authenticated
  with check (bucket_id = 'familias-adjuntos' and public.my_role() is not null and public.my_role() <> 'impresion'
              and name like 'u/' || auth.uid() || '/%' and name ~* '\.(pdf|jpe?g|png)$');
create policy "familias: borrar adjunto propio" on storage.objects for delete to authenticated
  using (bucket_id = 'familias-adjuntos' and name like 'u/' || auth.uid() || '/%');

-- ============================================================
-- Permisos de funciones
-- ============================================================
revoke execute on all functions in schema familias from anon, public, authenticated;
grant execute on function familias.is_staff(), familias.can_view_student(uuid), familias.weight(text),
  familias.course_contacts(text), familias.import_guardians(jsonb, boolean), familias.report_data(uuid, date),
  familias.norm(text), familias.yes(text, boolean),
  familias.queue_reports(uuid[], boolean), familias.queue_month(date, text, boolean),
  familias.cancel_emails(uuid[]), familias.retry_emails(uuid[]), familias.test_email_data(uuid),
  familias.my_students(), familias.my_courses(), familias.my_home(), familias.my_reports(uuid),
  familias.queue_invites(uuid[], boolean), familias.cancel_invites(uuid[]), familias.retry_invites(uuid[]),
  familias.guardian_access(uuid[]),
  familias.my_family_ids(), familias.teach_courses(boolean), familias.is_school_staff(),
  familias.can_see_conversation(uuid), familias.can_post(uuid), familias.can_see_event(text[]), familias.can_edit_event(text[], uuid),
  familias.can_read_attachment(text),
  familias.start_conversation(text, text, uuid, uuid, uuid, boolean, jsonb, timestamptz, boolean),
  familias.send_announcement(text, text, text[], jsonb, timestamptz, boolean),
  familias.post_message(uuid, text, jsonb, timestamptz, boolean), familias.publish_message(uuid, timestamptz),
  familias.delete_message(uuid), familias.mark_read(uuid), familias.inbox(text), familias.thread(uuid),
  familias.my_contacts(), familias.families_of_course(text) to authenticated;
