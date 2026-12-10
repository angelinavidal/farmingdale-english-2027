-- 034: Planilla de elementos para los pedidos a Mantenimiento.
-- Lista del colegio (sillas, fundas, telón…). En cada evento se tildan los que se usan y se pone la cantidad:
-- cada elemento tildado es un pedido (act_requests con item_id). Quien usa Eventos agrega elementos a la lista;
-- Dirección los renombra, ordena o desactiva (no se borran: quedan en los eventos que ya los usaron).

create table public.act_items (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 80),
  active     boolean not null default true,
  position   integer not null default 0,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index act_items_name on public.act_items (lower(btrim(name)));

alter table public.act_items enable row level security;
revoke all on public.act_items from anon, authenticated;
grant select, insert, update, delete on public.act_items to authenticated;
create policy act_items_select on public.act_items for select to authenticated using (public.act_access() is not null);
create policy act_items_insert on public.act_items for insert to authenticated with check (public.act_access() is not null);
create policy act_items_update on public.act_items for update to authenticated using (public.is_direccion()) with check (public.is_direccion());
create policy act_items_delete on public.act_items for delete to authenticated using (public.is_direccion());

create or replace function public.act_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(new.name);
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
    if auth.uid() is not null and not public.is_direccion() then new.active := true; end if;
    if new.position = 0 then new.position := coalesce((select max(position) from public.act_items), 0) + 1; end if;
  else
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  return new;
end $$;
revoke execute on function public.act_items_guard() from anon, authenticated, public;
create trigger guard before insert or update on public.act_items for each row execute function public.act_items_guard();
create trigger audit after insert or update or delete on public.act_items for each row execute function public.audit();

insert into public.act_items (name, position)
select n, i from unnest(array['Sillas','Fundas de silla','Mesas','Manteles','Telón','Proyector','Pantalla','Equipo de sonido',
  'Micrófonos inalámbricos','Atril','Tarima','Banderas de ceremonia','Mástil','Decoración','Alargues / zapatillas',
  'Iluminación','Gazebo','Vallas']) with ordinality t(n, i);

-- Pedido que viene de la planilla: un elemento por evento.
alter table public.act_requests add column item_id uuid references public.act_items(id) on delete set null;
create unique index act_requests_item on public.act_requests (act_id, item_id) where item_id is not null;

-- Duplicar también copia el vínculo con la planilla.
create or replace function public.act_duplicate(p_act uuid, p_date date, p_title text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.acts; v uuid;
begin
  select * into a from public.acts where id = p_act;
  if a.id is null or not public.act_is_head(a.levels) then raise exception 'Solo un directivo del nivel duplica el evento.'; end if;
  if not (a.levels <@ public.act_my_levels()) then raise exception 'El evento tiene niveles que no son tuyos.'; end if;
  insert into public.acts (title, levels, date, start_time, end_time, setup_at, place_id, place_note, participants, audience, notes)
  values (coalesce(nullif(btrim(p_title), ''), a.title), a.levels, p_date, a.start_time, a.end_time,
          case when a.setup_at is null then null else a.setup_at + (p_date - a.date) * interval '1 day' end,
          a.place_id, a.place_note, a.participants, a.audience, a.notes) returning id into v;
  insert into public.act_people (act_id, user_id) select v, user_id from public.act_people where act_id = p_act;
  insert into public.act_requests (act_id, item, item_id, qty, due_at, note, position)
  select v, item, item_id, qty, case when due_at is null then null else due_at + (p_date - a.date) * interval '1 day' end, null, position
  from public.act_requests where act_id = p_act;
  insert into public.act_tasks (act_id, title, user_id, due, position)
  select v, title, user_id, case when due is null then null else due + (p_date - a.date) end, position from public.act_tasks where act_id = p_act;
  return v;
end $$;

-- Registro de cambios: la planilla va al área Eventos Escolares.
do $do$
declare d text;
begin
  select pg_get_functiondef('public.audit_feed(int, int, uuid, text, boolean)'::regprocedure) into d;
  d := replace(d, '''act_places'',''act_heads'') then ''actos''', '''act_places'',''act_heads'',''act_items'') then ''actos''');
  d := replace(d, 'when ''act_heads'' then ''Eventos (niveles de los directivos)''',
                  'when ''act_heads'' then ''Eventos (niveles de los directivos)'' when ''act_items'' then ''Eventos (planilla de elementos)''');
  d := replace(d, 'when ''act_places'' then r.d->>''name''', 'when ''act_places'' then r.d->>''name'' when ''act_items'' then r.d->>''name''');
  execute d;
end $do$;
