-- Mensajes fijados: cada usuario puede fijar hasta 3 conversaciones arriba de su bandeja.
create table if not exists familias.conv_pins (
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  conversation_id uuid not null references familias.conversations(id) on delete cascade,
  pinned_at       timestamptz not null default now(),
  primary key (user_id, conversation_id)
);
alter table familias.conv_pins enable row level security;
grant select, insert, delete on familias.conv_pins to authenticated;
create policy pins_own on familias.conv_pins for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function familias.conv_pins_limit() returns trigger
language plpgsql security definer set search_path = familias, public as $$
begin
  perform pg_advisory_xact_lock(hashtext('conv_pins:' || new.user_id::text));
  if (select count(*) from familias.conv_pins where user_id = new.user_id) >= 3 then
    raise exception 'Podés fijar hasta 3 mensajes. Desfijá uno para fijar otro.';
  end if;
  return new;
end $$;
create trigger conv_pins_limit before insert on familias.conv_pins for each row execute function familias.conv_pins_limit();
