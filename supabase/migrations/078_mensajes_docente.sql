-- Legajo docente: pestaña "Mensajes". Los mensajes de las conversaciones en las que el docente participa
-- (como autor o como integrante del personal), con búsqueda por texto. Dirección ve los de cualquiera;
-- cada docente, solo los suyos.
create or replace function familias.staff_messages(p_user uuid, p_q text default null, p_limit int default 50, p_offset int default 0)
returns table(conversation_id uuid, tipo text, asunto text, familia text, alumno text, fecha timestamptz, autor text, propio boolean, mensaje text, total bigint)
language sql stable security definer set search_path to 'familias', 'public' as $$
  with convs as (
    select c.* from familias.conversations c
    where (coalesce(public.my_role() = 'direccion', false) or p_user = auth.uid())
      and (exists (select 1 from familias.conv_staff s where s.conversation_id = c.id and s.user_id = p_user)
           or exists (select 1 from familias.messages m where m.conversation_id = c.id and m.author_id = p_user))
  ), rows as (
    select c.id, case when c.kind = 'announcement' then 'Comunicado' when c.family_id is null then 'Interno' else 'Mensaje' end tipo,
      c.subject, (select name from familias.families where id = c.family_id) familia,
      (select full_name from public.students where id = c.student_id) alumno,
      m.send_at, familias._name(m.author_id) autor, m.author_id = p_user propio, m.body
    from convs c join familias.messages m on m.conversation_id = c.id
    where m.status = 'sent'
  )
  select r.*, count(*) over () from rows r
  where coalesce(trim(p_q), '') = '' or concat_ws(' ', r.subject, r.familia, r.alumno, r.autor, r.body) ilike '%' || trim(p_q) || '%'
  order by r.send_at desc nulls last
  limit least(coalesce(p_limit, 50), 200) offset coalesce(p_offset, 0)
$$;
grant execute on function familias.staff_messages(uuid, text, int, int) to authenticated;
