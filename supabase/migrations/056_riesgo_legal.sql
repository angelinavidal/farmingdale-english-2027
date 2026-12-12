-- 056 · Mensajes marcados: nueva categoría "riesgo legal o institucional".
-- Demandas, cartas documento, abogados, denuncias ante autoridades o medios, reclamos por accidentes
-- o lesiones, acusaciones contra el personal, reclamos de dinero: situaciones que ponen en riesgo al
-- colegio aunque el mensaje sea respetuoso.

alter table familias.message_flags drop constraint if exists message_flags_category_check;
alter table familias.message_flags add constraint message_flags_category_check
  check (category in ('falta_de_respeto', 'agresion', 'amenaza', 'discriminacion', 'acoso', 'riesgo_legal', 'otro'));

create or replace function familias.moderation_result(p_msg uuid, p_ok boolean, p_flag boolean default false,
  p_category text default null, p_severity text default null, p_reason text default null, p_error text default null) returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if p_ok then
    if p_flag then
      insert into familias.message_flags (message_id, conversation_id, source, category, severity, reason)
      select m.id, m.conversation_id, 'ia',
             case when p_category in ('falta_de_respeto', 'agresion', 'amenaza', 'discriminacion', 'acoso', 'riesgo_legal') then p_category else 'otro' end,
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
revoke execute on function familias.moderation_result(uuid, boolean, boolean, text, text, text, text) from public, anon, authenticated;
grant execute on function familias.moderation_result(uuid, boolean, boolean, text, text, text, text) to service_role;
