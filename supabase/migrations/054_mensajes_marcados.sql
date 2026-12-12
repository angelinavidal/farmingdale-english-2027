-- 054 · Mensajes marcados para revisar (faltas de respeto, agresiones, amenazas).
--
-- Dos formas de marcar un mensaje:
--   · La IA (Claude Haiku 5.5): cada mensaje que se envía entra en una cola; la función
--     moderate-messages lo analiza y, si encuentra algo, lo marca. Se prende en Ajustes de Familias
--     (settings.ai_moderation, apagado de entrada). Analiza mensajes de familias y del personal.
--   · Cualquier persona del colegio que vea la conversación: botón "Marcar para revisar".
-- El mensaje llega igual: marcar no frena ni oculta nada.
-- Las marcas las ve Dirección (y cada uno las que marcó él), que las revisa:
-- "Sin problema" o "Seguimiento", con una nota.

alter table familias.settings add column if not exists ai_moderation boolean not null default false;

create table if not exists familias.message_flags (
  id              uuid primary key default gen_random_uuid(),
  message_id      uuid not null references familias.messages(id) on delete cascade,
  conversation_id uuid not null references familias.conversations(id) on delete cascade,
  source          text not null check (source in ('ia', 'manual')),
  category        text not null default 'otro' check (category in ('falta_de_respeto', 'agresion', 'amenaza', 'discriminacion', 'acoso', 'otro')),
  severity        text not null default 'media' check (severity in ('baja', 'media', 'alta')),
  reason          text check (length(reason) <= 500),
  flagged_by      uuid references auth.users(id) on delete set null,
  status          text not null default 'pendiente' check (status in ('pendiente', 'sin_problema', 'seguimiento')),
  review_note     text check (length(review_note) <= 1000),
  reviewed_by     uuid references auth.users(id) on delete set null,
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now()
);
create unique index if not exists message_flags_once on familias.message_flags (message_id, source, flagged_by) nulls not distinct;
create index if not exists message_flags_pending on familias.message_flags (created_at) where status = 'pendiente';
create index if not exists message_flags_conv on familias.message_flags (conversation_id);
create index if not exists message_flags_flagged_by on familias.message_flags (flagged_by);
create index if not exists message_flags_reviewed_by on familias.message_flags (reviewed_by);
alter table familias.message_flags enable row level security;
revoke all on familias.message_flags from anon, authenticated;
grant select on familias.message_flags to authenticated;
create policy flags_select on familias.message_flags for select to authenticated
  using ((select public.my_role()) = 'direccion' or flagged_by = (select auth.uid()));

-- Cola de mensajes por analizar con la IA (nadie la ve desde la app).
create table if not exists familias.moderation_queue (
  message_id uuid primary key references familias.messages(id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'sending', 'done', 'failed')),
  attempts   smallint not null default 0,
  last_error text check (length(last_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists moderation_queue_pending on familias.moderation_queue (created_at) where status = 'pending';
alter table familias.moderation_queue enable row level security;
revoke all on familias.moderation_queue from anon, authenticated;

-- Al enviarse un mensaje (no los borradores ni los informes mensuales), entra en la cola si la IA está prendida.
create or replace function familias._queue_moderation() returns trigger
language plpgsql security definer set search_path = familias, public as $$
begin
  if new.status = 'draft' or coalesce(btrim(new.body), '') = '' then return new; end if;
  if not coalesce((select ai_moderation from familias.settings where id = 1), false) then return new; end if;
  if coalesce((select is_report from familias.conversations where id = new.conversation_id), false) then return new; end if;
  insert into familias.moderation_queue (message_id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists moderation_queue on familias.messages;
create trigger moderation_queue after insert or update of status on familias.messages
  for each row execute function familias._queue_moderation();

-- Para la función moderate-messages (solo service_role): toma una tanda de la cola.
create or replace function familias.claim_moderation(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare res jsonb;
begin
  if not coalesce((select ai_moderation from familias.settings where id = 1), false) then return '[]'::jsonb; end if;
  update familias.moderation_queue set status = 'pending', updated_at = now()
   where status = 'sending' and updated_at < now() - interval '15 minutes';
  with picked as (
    select message_id from familias.moderation_queue where status = 'pending' order by created_at
    limit greatest(least(p_limit, 50), 0) for update skip locked
  ), upd as (
    update familias.moderation_queue q set status = 'sending', attempts = q.attempts + 1, updated_at = now()
    from picked where q.message_id = picked.message_id returning q.message_id
  )
  -- Solo el texto, el asunto y si lo escribió una familia o el colegio: sin nombres ni datos de alumnos.
  select coalesce(jsonb_agg(jsonb_build_object(
      'message_id', m.id, 'body', left(m.body, 4000), 'subject', c.subject,
      'from', case when coalesce(p.role, 'familia') = 'familia' then 'familia' else 'colegio' end,
      'kind', case when c.kind = 'announcement' then 'comunicado' else 'mensaje' end)), '[]'::jsonb) into res
  from upd u join familias.messages m on m.id = u.message_id
  join familias.conversations c on c.id = m.conversation_id
  left join public.profiles p on p.id = m.author_id;
  return res;
end $$;

-- Para la función moderate-messages: guarda el resultado del análisis.
create or replace function familias.moderation_result(p_msg uuid, p_ok boolean, p_flag boolean default false,
  p_category text default null, p_severity text default null, p_reason text default null, p_error text default null) returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if p_ok then
    if p_flag then
      insert into familias.message_flags (message_id, conversation_id, source, category, severity, reason)
      select m.id, m.conversation_id, 'ia',
             case when p_category in ('falta_de_respeto', 'agresion', 'amenaza', 'discriminacion', 'acoso') then p_category else 'otro' end,
             case when p_severity in ('baja', 'media', 'alta') then p_severity else 'media' end,
             left(p_reason, 500)
      from familias.messages m where m.id = p_msg
      on conflict do nothing;
    end if;
    update familias.moderation_queue set status = 'done', last_error = null, updated_at = now() where message_id = p_msg;
  else
    update familias.moderation_queue set status = case when attempts >= 3 then 'failed' else 'pending' end,
           last_error = left(coalesce(p_error, 'Error desconocido'), 500), updated_at = now() where message_id = p_msg;
  end if;
end $$;

-- Desde la app: cualquier persona del colegio que vea la conversación puede marcar un mensaje.
create or replace function familias.flag_message(p_msg uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare m familias.messages; r text := public.my_role(); fid uuid;
begin
  if r is null or r = 'familia' then raise exception 'Solo el personal del colegio puede marcar mensajes.'; end if;
  select * into m from familias.messages where id = p_msg;
  if m.id is null or not familias.can_see_conversation(m.conversation_id) then raise exception 'No encontramos ese mensaje.'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Contá brevemente por qué lo marcás.'; end if;
  insert into familias.message_flags (message_id, conversation_id, source, category, severity, reason, flagged_by)
  values (m.id, m.conversation_id, 'manual', 'otro', 'media', left(btrim(p_reason), 500), auth.uid())
  on conflict (message_id, source, flagged_by) do update
    set reason = excluded.reason, status = 'pendiente', reviewed_by = null, reviewed_at = null, created_at = now()
  returning id into fid;
  return fid;
end $$;

-- Dirección revisa una marca.
create or replace function familias.review_flag(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if public.my_role() is distinct from 'direccion' then raise exception 'Solo Dirección revisa los mensajes marcados.'; end if;
  if p_status not in ('pendiente', 'sin_problema', 'seguimiento') then raise exception 'Estado no válido.'; end if;
  update familias.message_flags
     set status = p_status, review_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
         reviewed_by = case when p_status = 'pendiente' then null else auth.uid() end,
         reviewed_at = case when p_status = 'pendiente' then null else now() end
   where id = p_id;
  if not found then raise exception 'No encontramos esa marca.'; end if;
end $$;

-- Panel de Dirección: mensajes marcados (pendientes primero).
create or replace function familias.flagged_messages(p_all boolean default false)
returns table (id uuid, message_id uuid, conversation_id uuid, subject text, title text, student_name text,
               author_name text, from_family boolean, body text, send_at timestamptz,
               source text, category text, severity text, reason text, flagged_by_name text,
               status text, review_note text, reviewed_by_name text, reviewed_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = familias, public as $$
  select f.id, f.message_id, f.conversation_id, c.subject,
         case when c.kind = 'announcement' then 'Comunicado'
              when c.family_id is null then 'Mensaje interno'
              else 'Familia ' || coalesce((select fa.name from familias.families fa where fa.id = c.family_id), '') end,
         (select st.full_name from public.students st where st.id = c.student_id),
         familias._name(m.author_id),
         coalesce((select p.role from public.profiles p where p.id = m.author_id), 'familia') = 'familia',
         left(m.body, 600), m.send_at,
         f.source, f.category, f.severity, f.reason, familias._name(f.flagged_by),
         f.status, f.review_note, familias._name(f.reviewed_by), f.reviewed_at, f.created_at
  from familias.message_flags f
  join familias.messages m on m.id = f.message_id
  join familias.conversations c on c.id = f.conversation_id
  where public.my_role() = 'direccion' and (p_all or f.status = 'pendiente')
  order by (f.status = 'pendiente') desc, (f.severity = 'alta') desc, f.created_at desc
  limit 300
$$;

drop trigger if exists audit on familias.message_flags;
create trigger audit after insert or update or delete on familias.message_flags
  for each row execute function public.audit();

revoke execute on function familias._queue_moderation(), familias.claim_moderation(integer),
  familias.moderation_result(uuid, boolean, boolean, text, text, text, text) from public, anon, authenticated;
grant execute on function familias.claim_moderation(integer), familias.moderation_result(uuid, boolean, boolean, text, text, text, text) to service_role;
revoke execute on function familias.flag_message(uuid, text), familias.review_flag(uuid, text, text), familias.flagged_messages(boolean) from public, anon;
grant execute on function familias.flag_message(uuid, text), familias.review_flag(uuid, text, text), familias.flagged_messages(boolean) to authenticated;
