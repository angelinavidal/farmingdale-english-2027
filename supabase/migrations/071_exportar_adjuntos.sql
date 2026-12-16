-- Exportar todo (ZIP): export_messages devuelve también los adjuntos de cada mensaje (ruta del archivo,
-- o informe / asistencia generados), para descargarlos junto con la planilla. Solo Dirección.
drop function if exists familias.export_messages(uuid);
create function familias.export_messages(p_conv uuid default null)
returns table (conversation_id uuid, tipo text, asunto text, familia text, alumno text, destinatarios text, fecha timestamptz,
               autor text, mensaje text, adjuntos text, estado text, archivos jsonb)
language sql stable security definer set search_path = familias, public as $$
  select c.id, case when c.kind = 'announcement' then 'Comunicado' when c.family_id is null then 'Interno' else 'Mensaje' end,
    c.subject, (select name from familias.families where id = c.family_id), (select full_name from public.students where id = c.student_id),
    case when c.kind = 'announcement' then familias._audience_label(c.audience) || ' · ' else '' end
      || coalesce((select string_agg(familias._name(s.user_id), ', ') from familias.conv_staff s where s.conversation_id = c.id), ''),
    m.send_at, familias._name(m.author_id), m.body,
    (select string_agg(coalesce(a->>'name', case a->>'kind' when 'report' then 'Informe ' || (a->>'month') when 'attendance' then 'Asistencia ' || (a->>'month') end), ' | ')
       from jsonb_array_elements(m.attachments) a),
    case m.status when 'sent' then 'Enviado' when 'scheduled' then 'Programado' else 'Borrador' end,
    coalesce(m.attachments, '[]'::jsonb)
  from familias.conversations c join familias.messages m on m.conversation_id = c.id
  where coalesce(public.my_role() = 'direccion', false) and (p_conv is null or c.id = p_conv)
  order by c.created_at, m.send_at
$$;
revoke execute on function familias.export_messages(uuid) from anon, public;
grant execute on function familias.export_messages(uuid) to authenticated;
