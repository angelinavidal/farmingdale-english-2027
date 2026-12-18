-- 087 · Los avisos automáticos de reuniones con Dirección (reservada / cancelada) no los marca la IA ni el personal.

alter table familias.messages add column if not exists automatic boolean not null default false;

-- Los avisos que ya se mandaron.
update familias.messages m set automatic = true
from familias.conversations c
where c.id = m.conversation_id and c.subject ~ '^Reunión (reservada|cancelada) · '
  and m.id = (select x.id from familias.messages x where x.conversation_id = c.id order by x.created_at, x.send_at limit 1);
delete from familias.moderation_queue q using familias.messages m where m.id = q.message_id and m.automatic;
delete from familias.message_flags f using familias.messages m where m.id = f.message_id and m.automatic;

create or replace function public._meeting_notify(p_id uuid, p_event text, p_note text default null)
returns void language plpgsql security definer set search_path = public, familias as $$
declare m public.meetings; v_conv uuid; v_fam uuid; v_kid text; v_staff text; v_when text; v_subj text; v_body text;
begin
  select * into m from public.meetings where id = p_id;
  select fs.family_id into v_fam from familias.family_students fs
    join familias.guardians g on g.family_id = fs.family_id
    where fs.student_id = m.student_id order by (g.user_id = m.requested_by) desc limit 1;
  if v_fam is null then return; end if;
  select first_name into v_kid from public.students where id = m.student_id;
  select coalesce(full_name, email) into v_staff from public.profiles where id = m.staff;
  v_when := (array['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'])[extract(isodow from m.day)::int]
    || ' ' || to_char(m.day, 'DD/MM') || ' a las ' || to_char(m.start_time, 'HH24:MI') || ' h';
  if p_event = 'reservada' then
    v_subj := 'Reunión reservada · ' || v_when;
    v_body := 'Pedimos una reunión con ' || v_staff || ' por ' || v_kid || ' para el ' || lower(left(v_when, 1)) || substr(v_when, 2) || '.'
      || E'\n\nMotivo: ' || m.reason;
  else
    v_subj := 'Reunión cancelada · ' || v_when;
    v_body := 'Se canceló la reunión con ' || v_staff || ' por ' || v_kid || ' del ' || lower(left(v_when, 1)) || substr(v_when, 2) || '.'
      || coalesce(E'\n\n' || nullif(btrim(p_note), ''), '')
      || case when auth.uid() = m.staff then E'\n\nSi lo necesitan, pueden reservar otro horario desde el Inicio del portal.' else '' end;
  end if;
  begin
    if auth.uid() = m.staff then
      v_conv := familias.start_conversation(p_subject => v_subj, p_body => v_body, p_family => v_fam, p_student => m.student_id);
    else
      v_conv := familias.start_conversation(p_subject => v_subj, p_body => v_body, p_family => v_fam, p_student => m.student_id, p_staff => array[m.staff]);
    end if;
    -- Aviso automático: no lo revisa la IA ni se puede marcar.
    update familias.messages set automatic = true where conversation_id = v_conv;
    delete from familias.moderation_queue q using familias.messages x where x.id = q.message_id and x.conversation_id = v_conv;
  exception when others then null;
  end;
end $$;
revoke all on function public._meeting_notify(uuid, text, text) from public, anon, authenticated;

create or replace function familias._queue_moderation() returns trigger
language plpgsql security definer set search_path = familias, public as $$
begin
  if new.status = 'draft' or coalesce(btrim(new.body), '') = '' or new.automatic then return new; end if;
  if not coalesce((select ai_moderation from familias.settings where id = 1), false) then return new; end if;
  if coalesce((select is_report from familias.conversations where id = new.conversation_id), false) then return new; end if;
  insert into familias.moderation_queue (message_id) values (new.id) on conflict do nothing;
  return new;
end $$;

create or replace function familias.flag_message(p_msg uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare m familias.messages; r text := public.my_role(); fid uuid;
begin
  if r is null or r = 'familia' then raise exception 'Solo el personal del colegio puede marcar mensajes.'; end if;
  select * into m from familias.messages where id = p_msg;
  if m.id is null or not familias.can_see_conversation(m.conversation_id) then raise exception 'No encontramos ese mensaje.'; end if;
  if m.automatic then raise exception 'Los avisos automáticos no se marcan.'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Contá brevemente por qué lo marcás.'; end if;
  insert into familias.message_flags (message_id, conversation_id, source, category, severity, reason, flagged_by)
  values (m.id, m.conversation_id, 'manual', 'otro', 'media', left(btrim(p_reason), 500), auth.uid())
  on conflict (message_id, source, flagged_by) do update
    set reason = excluded.reason, status = 'pendiente', reviewed_by = null, reviewed_at = null, created_at = now()
  returning id into fid;
  return fid;
end $$;

-- La app esconde "Marcar para Dirección" en los avisos automáticos.
create or replace function familias.msg_authors(p_conv uuid) returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
begin
  if not familias.can_see_conversation(p_conv) then raise exception 'No podés ver esta conversación.'; end if;
  return jsonb_build_object(
    'authors', coalesce((select jsonb_object_agg(m.id, m.author_id) from familias.messages m
                         where m.conversation_id = p_conv and familias.msg_visible(m)), '{}'),
    'automatic', coalesce((select jsonb_agg(m.id) from familias.messages m where m.conversation_id = p_conv and m.automatic), '[]'),
    'staff', coalesce((select jsonb_object_agg(familias._name(s.user_id), s.user_id) from familias.conv_staff s where s.conversation_id = p_conv), '{}'),
    'created_by', (select created_by from familias.conversations where id = p_conv));
end $$;
