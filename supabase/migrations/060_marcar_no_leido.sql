-- 060 · Marcar una conversación como no leída (solo para quien lo hace; no cambia el "Leído por").
alter table familias.conv_reads add column if not exists marked_unread boolean not null default false;

-- Al volver a leerla o responder (cambia read_at) la marca se apaga.
create or replace function familias._clear_unread() returns trigger
language plpgsql set search_path = familias, public as $$
begin
  if new.read_at is distinct from old.read_at then new.marked_unread := false; end if;
  return new;
end $$;
drop trigger if exists clear_unread on familias.conv_reads;
create trigger clear_unread before update on familias.conv_reads for each row execute function familias._clear_unread();

create or replace function familias.mark_unread(p_conv uuid) returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if not familias.can_see_conversation(p_conv) then raise exception 'No podés ver esta conversación.'; end if;
  insert into familias.conv_reads (conversation_id, user_id, marked_unread) values (p_conv, auth.uid(), true)
  on conflict (conversation_id, user_id) do update set marked_unread = true;
end $$;
revoke execute on function familias.mark_unread(uuid), familias._clear_unread() from public, anon;
grant execute on function familias.mark_unread(uuid) to authenticated;

-- La bandeja ya fue ajustada sobre la marcha (045): se cambia solo el contador de la versión vigente.
do $patch$
declare d text;
        inicio constant text := '(select count(*)::int from vis v where v.conversation_id = c.id';
        fin constant text := '''-infinity'')),';
        a integer; b integer;
begin
  select pg_get_functiondef('familias.inbox(text, boolean)'::regprocedure) into d;
  a := position(inicio in d);
  if a = 0 then raise exception '060: no se encontró el contador de no leídos'; end if;
  b := position(fin in substr(d, a));
  if b = 0 then raise exception '060: no se encontró el final del contador'; end if;
  b := a + b - 1 + length(fin) - 1;   -- posición de la coma final
  d := substr(d, 1, a - 1) || 'greatest(' || substr(d, a, b - a)
       || ', coalesce((select r.marked_unread::int from familias.conv_reads r where r.conversation_id = c.id and r.user_id = auth.uid()), 0))'
       || substr(d, b);
  execute d;
end $patch$;
