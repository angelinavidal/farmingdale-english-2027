-- 050 · Mail a los responsables que todavía no usan la app.
--
-- Cuando el colegio manda un mensaje a una familia o un comunicado a cursos, a cada responsable
-- que todavía no entró nunca a la app le sale un mail con el mensaje completo y la guía para
-- crear su contraseña, instalar la app y responder desde ahí.
--
-- · Tiene su propio interruptor (settings.noapp_mail), apagado: no sale nada hasta que Dirección lo prenda.
-- · Sale por el mismo proveedor y la misma función que los informes (send-report-emails) y comparte
--   el límite diario.
-- · Respeta las restricciones del legajo: mensajes individuales, solo a responsables sin restricción
--   ("Sin comunicación" y "Solo informativo" quedan afuera); comunicados, a todos menos "Sin comunicación".
-- · "No usa la app" = no tiene usuario o nunca inició sesión.

alter table familias.settings
  add column if not exists noapp_mail boolean not null default false,
  add column if not exists school_contact text check (length(school_contact) <= 200);

create table if not exists familias.noapp_mails (
  id          uuid primary key default gen_random_uuid(),
  guardian_id uuid not null references familias.guardians(id) on delete cascade,
  email       text not null,
  message_id  uuid not null references familias.messages(id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending','sending','sent','failed','cancelled')),
  attempts    smallint not null default 0,
  last_error  text check (length(last_error) <= 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  sent_at     timestamptz,
  unique (guardian_id, message_id)
);
create index if not exists noapp_mails_pending on familias.noapp_mails (created_at) where status = 'pending';
alter table familias.noapp_mails enable row level security;
revoke all on familias.noapp_mails from anon, authenticated;
grant select on familias.noapp_mails to authenticated;
create policy noapp_select on familias.noapp_mails for select to authenticated using (familias.is_staff());

-- ¿Este responsable nunca entró a la app?
create or replace function familias.never_logged_in(p_guardian uuid) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select coalesce((select g.user_id is null or not exists (select 1 from auth.users u where u.id = g.user_id and u.last_sign_in_at is not null)
                   from familias.guardians g where g.id = p_guardian), false)
$$;

-- Encola los mails de un mensaje ya visible. Solo mensajes del personal del colegio.
create or replace function familias._queue_noapp(p_msg uuid) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare m familias.messages; c familias.conversations; n int := 0;
begin
  if not coalesce((select noapp_mail from familias.settings where id = 1), false) then return 0; end if;
  select * into m from familias.messages where id = p_msg;
  if m.id is null or m.status = 'draft' or m.send_at > now() then return 0; end if;
  if coalesce((select role from public.profiles where id = m.author_id), 'familia') = 'familia' then return 0; end if;
  select * into c from familias.conversations where id = m.conversation_id;
  if c.is_report then return 0; end if;

  if c.kind = 'announcement' then
    insert into familias.noapp_mails (guardian_id, email, message_id)
    select distinct on (lower(g.email)) g.id, lower(g.email), m.id
    from familias.guardians g
    join familias.family_students fs on fs.family_id = g.family_id
    join public.students s on s.id = fs.student_id and s.active
    where g.email is not null and familias.never_logged_in(g.id)
      and (c.audience is null or s.course_id = any(c.audience))
      and familias.restriction_of(g.id, s.id) <> 'none'
    order by lower(g.email), g.id
    on conflict do nothing;
  elsif c.family_id is not null then
    insert into familias.noapp_mails (guardian_id, email, message_id)
    select distinct on (lower(g.email)) g.id, lower(g.email), m.id
    from familias.guardians g
    where g.family_id = c.family_id and g.email is not null and familias.never_logged_in(g.id)
      and (c.guardian_ids is null or g.id = any(c.guardian_ids))
      and (c.student_id is null or familias.restriction_of(g.id, c.student_id) not in ('none', 'info_only'))
    order by lower(g.email), g.id
    on conflict do nothing;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- El aviso de siempre (019) + los mails a quienes no usan la app.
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
  perform familias._queue_noapp(m.id);
  return familias._notify(array(select u from unnest(users) u where u is distinct from m.author_id), 'message', c.id, c.subject);
end $$;

-- Para la función de envío (solo con la clave de servicio).
create or replace function familias.claim_noapp_mails(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare cfg familias.settings; room int; res jsonb;
begin
  select * into cfg from familias.settings where id = 1;
  update familias.noapp_mails set status = 'pending', updated_at = now() where status = 'sending' and updated_at < now() - interval '15 minutes';
  -- Si alguien empezó a usar la app mientras esperaba, ya no hace falta el mail.
  update familias.noapp_mails x set status = 'cancelled', updated_at = now()
   where x.status = 'pending' and not familias.never_logged_in(x.guardian_id);
  room := greatest(0, cfg.daily_limit
    - (select count(*) from familias.email_queue where status = 'sent' and sent_at > now() - interval '24 hours')::int
    - (select count(*) from familias.notifications where status = 'sent' and sent_at > now() - interval '24 hours')::int
    - (select count(*) from familias.noapp_mails where status = 'sent' and sent_at > now() - interval '24 hours')::int);
  with picked as (
    select id from familias.noapp_mails where status = 'pending' order by created_at
    limit least(greatest(p_limit, 0), room) for update skip locked
  ), upd as (
    update familias.noapp_mails x set status = 'sending', attempts = x.attempts + 1, updated_at = now()
    from picked where x.id = picked.id returning x.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'email', u.email, 'guardian_id', g.id,
      'first_name', g.first_name, 'last_name', g.last_name,
      'user_id', (select p.id from public.profiles p where lower(p.email) = lower(u.email) limit 1),
      'profile_role', (select p.role from public.profiles p where lower(p.email) = lower(u.email) limit 1),
      'kind', c.kind, 'subject', c.subject, 'body', m.body,
      'attachments', (select coalesce(jsonb_agg(coalesce(a->>'name', case a->>'kind' when 'report' then 'Informe mensual' when 'attendance' then 'Asistencia' else 'Archivo' end)), '[]')
                      from jsonb_array_elements(m.attachments) a),
      'sent_at', coalesce(m.send_at, m.created_at),
      'author', (select full_name from public.profiles where id = m.author_id),
      'author_role', (select role from public.profiles where id = m.author_id),
      'student', (select full_name from public.students where id = c.student_id),
      'course', (select x.name from public.students s join public.courses x on x.id = s.course_id where s.id = c.student_id),
      'audience', case when c.kind = 'announcement' then
                    coalesce((select string_agg(x.name, ', ' order by x.level, x.division) from public.courses x where x.id = any(c.audience)), 'Todo el colegio') end,
      'children', (select string_agg(distinct s.full_name, ', ') from familias.family_students fs join public.students s on s.id = fs.student_id and s.active
                   where fs.family_id = g.family_id and (c.kind <> 'announcement' or c.audience is null or s.course_id = any(c.audience)))
    )), '[]') into res
  from upd u join familias.guardians g on g.id = u.guardian_id
  join familias.messages m on m.id = u.message_id join familias.conversations c on c.id = m.conversation_id;
  return jsonb_build_object('mails', res, 'room', room,
    'settings', jsonb_build_object('from_name', cfg.mail_from_name, 'reply_to', cfg.mail_reply_to, 'school_contact', cfg.school_contact));
end $$;

-- Resultado: con el usuario creado para el enlace, se vincula al responsable (como una invitación).
create or replace function familias.noapp_mail_result(p_id uuid, p_ok boolean, p_user_id uuid default null, p_error text default null) returns void
language plpgsql security definer set search_path = familias, public as $$
declare x familias.noapp_mails; r text;
begin
  select * into x from familias.noapp_mails where id = p_id;
  if x.id is null then return; end if;
  if p_ok then
    if p_user_id is not null then
      select role into r from public.profiles where id = p_user_id;
      if r is null or r = 'familia' then
        insert into public.profiles (id, email, full_name, role, active)
          select p_user_id, x.email, (select first_name || ' ' || last_name from familias.guardians where id = x.guardian_id), 'familia', true
        on conflict (id) do update set role = 'familia', active = true, full_name = coalesce(public.profiles.full_name, excluded.full_name);
        update familias.guardians set user_id = p_user_id where lower(email) = lower(x.email) and user_id is null;
      end if;
    end if;
    update familias.noapp_mails set status = 'sent', sent_at = now(), last_error = null, updated_at = now() where id = p_id;
  else
    update familias.noapp_mails set status = case when attempts >= 3 then 'failed' else 'pending' end,
           last_error = left(coalesce(p_error, 'Error desconocido'), 500), updated_at = now() where id = p_id;
  end if;
end $$;

-- El cron despierta a la función también si hay de estos mails.
create or replace function familias.kick_worker() returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if exists (select 1 from familias.email_queue where status = 'pending')
     or exists (select 1 from familias.notifications where status = 'pending')
     or exists (select 1 from familias.noapp_mails where status = 'pending') then
    perform net.http_post(
      url := 'https://pfqzhdmicujfelahnust.supabase.co/functions/v1/send-report-emails',
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'familias_cron_secret')),
      body := '{"action":"process"}'::jsonb,
      timeout_milliseconds := 5000);
  end if;
end $$;

revoke execute on function familias.never_logged_in(uuid), familias._queue_noapp(uuid), familias._notify_message(uuid),
  familias.claim_noapp_mails(integer), familias.noapp_mail_result(uuid, boolean, uuid, text), familias.kick_worker() from public, anon, authenticated;
-- La función de envío (clave de servicio) toma la cola y anota el resultado.
grant execute on function familias.claim_noapp_mails(integer), familias.noapp_mail_result(uuid, boolean, uuid, text) to service_role;
grant select, update on familias.noapp_mails to service_role;
