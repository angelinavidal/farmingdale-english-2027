-- 031: Actos escolares (tarjeta propia del inicio).
--
-- Quién hace qué:
--   · Directivos (rol Dirección). Cada uno tiene uno o más niveles (act_heads). Ve, crea y confirma solo los actos
--     de sus niveles. Un directivo SIN niveles asignados (dirección general) y el Super Administrador ven todos
--     y asignan los niveles a los demás.
--   · Responsables del acto (cualquier usuario activo del colegio): ven y editan solo los actos donde están,
--     cargan los pedidos a Mantenimiento (que se imprimen: Mantenimiento no usa la aplicación) y las tareas.
--   · El aviso a las familias lo escribe cualquiera de los dos, pero solo sale cuando un directivo del acto
--     lo revisa (con vista previa) y lo aprueba. Se publica como comunicado en Mensajes.
-- Todo vive en el esquema public (no hace falta exponer otro esquema en la Data API).

-- ---------- niveles ----------
create or replace function public.act_all_levels() returns text[]
language sql immutable as $$ select array['jardin','primaria_es','primaria_en','secundaria_es','secundaria_en'] $$;

create table public.act_heads (
  user_id uuid not null references public.profiles(id) on delete cascade,
  level   text not null check (level = any (public.act_all_levels())),
  primary key (user_id, level)
);

-- Dirección general: directivo sin niveles asignados, o Super Administrador.
create or replace function public.act_is_general() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super()
      or (public.is_direccion() and not exists (select 1 from public.act_heads where user_id = auth.uid()))
$$;
-- Niveles que maneja quien consulta (vacío si no es directivo).
create or replace function public.act_my_levels() returns text[]
language sql stable security definer set search_path = public as $$
  select case when public.act_is_general() then public.act_all_levels()
              when public.is_direccion() then coalesce((select array_agg(level order by level) from public.act_heads where user_id = auth.uid()), '{}')
              else '{}' end
$$;

alter table public.act_heads enable row level security;
revoke all on public.act_heads from anon, authenticated;
grant select, insert, delete on public.act_heads to authenticated;
create policy act_heads_select on public.act_heads for select to authenticated using (public.is_direccion());
create policy act_heads_insert on public.act_heads for insert to authenticated
  with check (public.act_is_general() and exists (select 1 from public.profiles p where p.id = user_id and p.role = 'direccion'));
create policy act_heads_delete on public.act_heads for delete to authenticated using (public.act_is_general());

-- ---------- lugares ----------
create table public.act_places (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 80),
  capacity   integer check (capacity is null or capacity between 0 and 100000),
  fixed      text check (length(fixed) <= 300),          -- lo que el lugar ya tiene (telón, proyector…)
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index act_places_name on public.act_places (lower(btrim(name)));

-- ---------- actos ----------
create table public.acts (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(btrim(title)) between 1 and 150),
  levels       text[] not null check (cardinality(levels) >= 1 and levels <@ public.act_all_levels()),
  date         date not null,
  start_time   time,
  end_time     time check (end_time is null or start_time is null or end_time >= start_time),
  setup_at     timestamptz,                               -- desde cuándo se arma
  place_id     uuid references public.act_places(id) on delete set null,
  place_note   text check (length(place_note) <= 150),     -- otro lugar o detalle
  participants text check (length(participants) <= 500),   -- cursos / grupos que participan (texto libre)
  audience     text[],                                    -- cursos cuyas familias reciben el aviso (null = todo el colegio)
  notes        text check (length(notes) <= 5000),
  status       text not null default 'borrador' check (status in ('borrador','confirmado','realizado','suspendido')),
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_by   uuid references auth.users(id),
  updated_at   timestamptz not null default now()
);
create index acts_date on public.acts (date);

create table public.act_people (
  act_id  uuid not null references public.acts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (act_id, user_id)
);
create index act_people_user on public.act_people (user_id);

create table public.act_requests (
  id         uuid primary key default gen_random_uuid(),
  act_id     uuid not null references public.acts(id) on delete cascade,
  item       text not null check (length(btrim(item)) between 1 and 150),
  qty        text check (length(qty) <= 30),
  due_at     timestamptz,
  status     text not null default 'pendiente' check (status in ('pendiente','en_curso','hecho','problema')),
  note       text check (length(note) <= 500),
  position   integer not null default 0,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
create index act_requests_act on public.act_requests (act_id);

create table public.act_tasks (
  id         uuid primary key default gen_random_uuid(),
  act_id     uuid not null references public.acts(id) on delete cascade,
  title      text not null check (length(btrim(title)) between 1 and 200),
  user_id    uuid references public.profiles(id) on delete set null,
  due        date,
  done       boolean not null default false,
  position   integer not null default 0,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
create index act_tasks_act on public.act_tasks (act_id);

create table public.act_notices (
  id              uuid primary key default gen_random_uuid(),
  act_id          uuid not null references public.acts(id) on delete cascade,
  subject         text not null check (length(btrim(subject)) between 1 and 150),
  body            text not null check (length(btrim(body)) between 1 and 5000),
  audience        text[],                                 -- null = todo el colegio
  status          text not null default 'draft' check (status in ('draft','review','observed','sent')),
  observation     text check (length(observation) <= 1000),
  created_by      uuid references auth.users(id),
  created_at      timestamptz not null default now(),
  submitted_by    uuid references auth.users(id),
  submitted_at    timestamptz,
  reviewed_by     uuid references auth.users(id),
  reviewed_at     timestamptz,
  conversation_id uuid,
  updated_at      timestamptz not null default now()
);
create index act_notices_act on public.act_notices (act_id);

-- ---------- permisos ----------
create or replace function public.act_is_head(p_levels text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() and p_levels && public.act_my_levels()
$$;
create or replace function public.act_is_resp(p_act uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null and public.my_role() <> 'familia'
     and exists (select 1 from public.act_people where act_id = p_act and user_id = auth.uid())
$$;
create or replace function public.act_can_see(p_act uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.act_is_resp(p_act) or coalesce((select public.act_is_head(a.levels) from public.acts a where a.id = p_act), false)
$$;
create or replace function public.act_can_direct(p_act uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.act_is_head(a.levels) from public.acts a where a.id = p_act), false)
$$;
-- Para la tarjeta del inicio: 'head' (directivo), 'resp' (responsable de algún acto) o null.
create or replace function public.act_access() returns text
language sql stable security definer set search_path = public as $$
  select case when cardinality(public.act_my_levels()) > 0 then 'head'
              when public.my_role() is not null and public.my_role() <> 'familia'
                   and exists (select 1 from public.act_people where user_id = auth.uid()) then 'resp' end
$$;

alter table public.act_places   enable row level security;
alter table public.acts         enable row level security;
alter table public.act_people   enable row level security;
alter table public.act_requests enable row level security;
alter table public.act_tasks    enable row level security;
alter table public.act_notices  enable row level security;
revoke all on public.act_places, public.acts, public.act_people, public.act_requests, public.act_tasks, public.act_notices from anon, authenticated;

grant select, insert, update, delete on public.act_places to authenticated;
create policy act_places_select on public.act_places for select to authenticated using (public.act_access() is not null);
create policy act_places_write on public.act_places for all to authenticated using (public.is_direccion()) with check (public.is_direccion());

grant select, insert, update, delete on public.acts to authenticated;
create policy acts_select on public.acts for select to authenticated using (public.act_is_head(levels) or public.act_is_resp(id));
create policy acts_insert on public.acts for insert to authenticated with check (public.is_direccion() and levels <@ public.act_my_levels());
create policy acts_update on public.acts for update to authenticated
  using (public.act_is_head(levels) or public.act_is_resp(id)) with check (public.act_is_head(levels) or public.act_is_resp(id));
create policy acts_delete on public.acts for delete to authenticated using (public.act_is_head(levels));

grant select, insert, delete on public.act_people to authenticated;
create policy act_people_select on public.act_people for select to authenticated using (public.act_can_see(act_id));
create policy act_people_insert on public.act_people for insert to authenticated
  with check (public.act_can_direct(act_id)
              and exists (select 1 from public.profiles p where p.id = user_id and p.active and p.role is not null and p.role <> 'familia'));
create policy act_people_delete on public.act_people for delete to authenticated using (public.act_can_direct(act_id));

grant select, insert, update, delete on public.act_requests, public.act_tasks to authenticated;
create policy act_requests_all on public.act_requests for all to authenticated using (public.act_can_see(act_id)) with check (public.act_can_see(act_id));
create policy act_tasks_all on public.act_tasks for all to authenticated using (public.act_can_see(act_id)) with check (public.act_can_see(act_id));

grant select, insert, update, delete on public.act_notices to authenticated;
create policy act_notices_select on public.act_notices for select to authenticated using (public.act_can_see(act_id));
create policy act_notices_insert on public.act_notices for insert to authenticated with check (public.act_can_see(act_id));
-- Se edita y borra mientras no esté en revisión ni enviado (lo controla también el disparador).
create policy act_notices_update on public.act_notices for update to authenticated
  using (public.act_can_see(act_id) and status in ('draft','observed')) with check (public.act_can_see(act_id));
create policy act_notices_delete on public.act_notices for delete to authenticated
  using (public.act_can_see(act_id) and status in ('draft','observed'));

-- ---------- reglas (disparadores) ----------
create or replace function public.act_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare mine text[] := public.act_my_levels();
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
    if auth.uid() is not null then new.status := 'borrador'; end if;
  else
    new.created_by := old.created_by; new.created_at := old.created_at;
    if auth.uid() is not null then
      if not public.act_is_head(old.levels) then
        -- Responsables: todo menos niveles y estado.
        if new.levels is distinct from old.levels or new.status is distinct from old.status then
          raise exception 'Solo un directivo del nivel cambia el nivel o el estado del acto.';
        end if;
      elsif exists (select 1 from unnest(new.levels) x where x <> all (old.levels) and x <> all (mine))
         or exists (select 1 from unnest(old.levels) x where x <> all (new.levels) and x <> all (mine)) then
        raise exception 'Solo podés sumar o quitar tus propios niveles.';
      end if;
    end if;
  end if;
  if cardinality(new.audience) = 0 then new.audience := null; end if;
  if new.audience is not null and exists (select 1 from unnest(new.audience) x where x not in (select id from public.courses)) then
    raise exception 'Curso inválido.';
  end if;
  new.title := btrim(new.title);
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
create trigger guard before insert or update on public.acts for each row execute function public.act_guard();

create or replace function public.act_item_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.act_id is distinct from old.act_id then raise exception 'No se puede mover a otro acto.'; end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
create trigger stamp before insert or update on public.act_requests for each row execute function public.act_item_stamp();
create trigger stamp before insert or update on public.act_tasks for each row execute function public.act_item_stamp();

create or replace function public.act_notice_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
    if auth.uid() is not null then
      new.status := 'draft'; new.observation := null; new.submitted_by := null; new.submitted_at := null;
      new.reviewed_by := null; new.reviewed_at := null; new.conversation_id := null;
    end if;
  elsif auth.uid() is not null and current_setting('actos.review', true) is distinct from 'on' then
    -- Desde la aplicación solo se cambian asunto, texto y destinatarios; el estado cambia con las funciones.
    if new.act_id is distinct from old.act_id or new.status is distinct from old.status or new.observation is distinct from old.observation
       or new.submitted_by is distinct from old.submitted_by or new.submitted_at is distinct from old.submitted_at
       or new.reviewed_by is distinct from old.reviewed_by or new.reviewed_at is distinct from old.reviewed_at
       or new.conversation_id is distinct from old.conversation_id or new.created_by is distinct from old.created_by then
      raise exception 'El estado del aviso cambia al enviarlo a revisión o al aprobarlo.';
    end if;
  end if;
  if cardinality(new.audience) = 0 then new.audience := null; end if;
  if new.audience is not null and exists (select 1 from unnest(new.audience) x where x not in (select id from public.courses)) then
    raise exception 'Curso inválido.';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard before insert or update on public.act_notices for each row execute function public.act_notice_guard();

revoke execute on function public.act_guard(), public.act_item_stamp(), public.act_notice_guard() from anon, authenticated, public;

-- ---------- aviso a las familias: revisión ----------
-- Responsable (o directivo) lo manda a revisión.
create or replace function public.act_notice_submit(p_notice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n public.act_notices;
begin
  select * into n from public.act_notices where id = p_notice for update;
  if n.id is null or not public.act_can_see(n.act_id) then raise exception 'Aviso inexistente.'; end if;
  if n.status not in ('draft','observed') then raise exception 'Este aviso ya está en revisión o enviado.'; end if;
  perform set_config('actos.review', 'on', true);
  update public.act_notices set status = 'review', submitted_by = auth.uid(), submitted_at = now() where id = p_notice;
  perform set_config('actos.review', 'off', true);
end $$;

-- Directivo del acto: aprueba (se publica como comunicado) u observa (vuelve con un comentario).
create or replace function public.act_notice_review(p_notice uuid, p_approve boolean, p_observation text default null) returns uuid
language plpgsql security definer set search_path = public, familias as $$
declare n public.act_notices; v_conv uuid;
begin
  select * into n from public.act_notices where id = p_notice for update;
  if n.id is null or not public.act_can_see(n.act_id) then raise exception 'Aviso inexistente.'; end if;
  if not public.act_can_direct(n.act_id) then raise exception 'Solo un directivo del nivel aprueba el aviso.'; end if;
  if n.status = 'sent' then raise exception 'Este aviso ya se envió.'; end if;
  perform set_config('actos.review', 'on', true);
  if p_approve then
    v_conv := familias._post_announcement(auth.uid(), n.subject, n.body, n.audience, '[]'::jsonb);
    -- Quien lo escribió también lo ve en su bandeja de Mensajes.
    insert into familias.conv_staff (conversation_id, user_id)
    select v_conv, u from (values (n.created_by), (n.submitted_by)) v(u)
    where u is not null and familias.is_member_staff(u) on conflict do nothing;
    update public.act_notices set status = 'sent', observation = null, reviewed_by = auth.uid(), reviewed_at = now(), conversation_id = v_conv
      where id = p_notice;
  else
    if coalesce(btrim(p_observation), '') = '' then raise exception 'Escribí qué hay que corregir.'; end if;
    update public.act_notices set status = 'observed', observation = btrim(p_observation), reviewed_by = auth.uid(), reviewed_at = now()
      where id = p_notice;
  end if;
  perform set_config('actos.review', 'off', true);
  return v_conv;
end $$;

-- ---------- ayudas para la pantalla ----------
-- Personal activo (para elegir responsables), cursos y nombres de directivos con sus niveles.
create or replace function public.act_options() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.act_access() is null then null else jsonb_build_object(
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.email), 'role', p.role)
                                         order by coalesce(nullif(p.full_name, ''), p.email)), '[]')
              from public.profiles p
              where p.active and p.role is not null and p.role <> 'familia' and p.id not in (select * from public.hidden_users())),
    'courses', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.level, c.division), '[]') from public.courses c),
    'heads', (select coalesce(jsonb_agg(jsonb_build_object('user_id', h.user_id, 'level', h.level)), '[]') from public.act_heads h),
    'my_levels', to_jsonb(public.act_my_levels()),
    'general', public.act_is_general()) end
$$;

-- Otros actos en el mismo lugar y día con horario que se pisa (aunque no los vea: solo título y horario).
create or replace function public.act_conflicts(p_act uuid, p_place uuid, p_date date, p_start time, p_end time)
returns table (title text, start_time time, end_time time, levels text[])
language sql stable security definer set search_path = public as $$
  select a.title, a.start_time, a.end_time, a.levels from public.acts a
  where public.act_access() is not null and p_place is not null
    and a.place_id = p_place and a.date = p_date and a.id is distinct from p_act and a.status <> 'suspendido'
    and (p_start is null or a.end_time is null or a.end_time > p_start)
    and (p_end is null or a.start_time is null or a.start_time < p_end)
  order by a.start_time nulls first
$$;

-- Historial de un acto (de public.audit_log).
create or replace function public.act_history(p_act uuid)
returns table (at timestamptz, who text, table_name text, action text, old_data jsonb, new_data jsonb)
language sql stable security definer set search_path = public as $$
  select l.at, coalesce(nullif(pr.full_name, ''), l.user_email, 'Sistema'), l.table_name, l.action, l.old_data, l.new_data
  from public.audit_log l left join public.profiles pr on pr.id = l.user_id
  where public.act_can_see(p_act)
    and l.table_name in ('acts','act_people','act_requests','act_tasks','act_notices')
    and coalesce(l.new_data, l.old_data)->>(case when l.table_name = 'acts' then 'id' else 'act_id' end) = p_act::text
  order by l.at desc limit 200
$$;

-- Duplicar un acto (con pedidos y tareas, sin avisos) para otra fecha. Queda en borrador.
create or replace function public.act_duplicate(p_act uuid, p_date date, p_title text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.acts; v uuid;
begin
  select * into a from public.acts where id = p_act;
  if a.id is null or not public.act_is_head(a.levels) then raise exception 'Solo un directivo del nivel duplica el acto.'; end if;
  if not (a.levels <@ public.act_my_levels()) then raise exception 'El acto tiene niveles que no son tuyos.'; end if;
  insert into public.acts (title, levels, date, start_time, end_time, setup_at, place_id, place_note, participants, audience, notes)
  values (coalesce(nullif(btrim(p_title), ''), a.title), a.levels, p_date, a.start_time, a.end_time,
          case when a.setup_at is null then null else a.setup_at + (p_date - a.date) * interval '1 day' end,
          a.place_id, a.place_note, a.participants, a.audience, a.notes) returning id into v;
  insert into public.act_people (act_id, user_id) select v, user_id from public.act_people where act_id = p_act;
  insert into public.act_requests (act_id, item, qty, due_at, note, position)
  select v, item, qty, case when due_at is null then null else due_at + (p_date - a.date) * interval '1 day' end, null, position
  from public.act_requests where act_id = p_act;
  insert into public.act_tasks (act_id, title, user_id, due, position)
  select v, title, user_id, case when due is null then null else due + (p_date - a.date) end, position from public.act_tasks where act_id = p_act;
  return v;
end $$;

revoke execute on function public.act_is_general(), public.act_my_levels(), public.act_is_head(text[]), public.act_is_resp(uuid),
  public.act_can_see(uuid), public.act_can_direct(uuid), public.act_access(), public.act_notice_submit(uuid),
  public.act_notice_review(uuid, boolean, text), public.act_options(), public.act_conflicts(uuid, uuid, date, time, time),
  public.act_history(uuid), public.act_duplicate(uuid, date, text) from anon, public;
grant execute on function public.act_is_general(), public.act_my_levels(), public.act_is_head(text[]), public.act_is_resp(uuid),
  public.act_can_see(uuid), public.act_can_direct(uuid), public.act_access(), public.act_notice_submit(uuid),
  public.act_notice_review(uuid, boolean, text), public.act_options(), public.act_conflicts(uuid, uuid, date, time, time),
  public.act_history(uuid), public.act_duplicate(uuid, date, text) to authenticated;

-- ---------- registro de cambios ----------
create trigger audit after insert or update or delete on public.acts for each row execute function public.audit();
create trigger audit after insert or update or delete on public.act_people for each row execute function public.audit();
create trigger audit after insert or update or delete on public.act_requests for each row execute function public.audit();
create trigger audit after insert or update or delete on public.act_tasks for each row execute function public.audit();
create trigger audit after insert or update or delete on public.act_notices for each row execute function public.audit();
create trigger audit after insert or update or delete on public.act_places for each row execute function public.audit();
create trigger audit after insert or delete on public.act_heads for each row execute function public.audit();

-- Registro de cambios de Administrator: los actos tienen su propia área.
create or replace function public.audit_feed(p_limit int default 100, p_offset int default 0,
  p_user uuid default null, p_area text default null, p_people_only boolean default true)
returns table (id bigint, at timestamptz, who text, action text, table_name text, area text,
               place text, item text, changes jsonb)
language sql stable security definer set search_path = public, familias, planificacion as $$
  with base as (
    select l.*, coalesce(l.new_data, l.old_data) d,
      case when l.table_name in ('profiles','course_access','custom_roles') then 'admin'
           when l.table_name in ('families','guardians','family_students','attendance','monthly_reports','settings','days_off',
                                 'events','conversations','invites','email_queue',
                                 'student_guardians','student_records','student_health','authorized_pickups','student_documents') then 'fam'
           when l.table_name in ('units','timetables','week_plans','print_jobs') then 'plan'
           when l.table_name in ('acts','act_people','act_requests','act_tasks','act_notices','act_places','act_heads') then 'actos'
           else 'eval' end ar
    from public.audit_log l
    where coalesce(public.my_role() = 'direccion', false)
      and (p_user is null or l.user_id = p_user)
      and (not p_people_only or l.user_id is not null)
  ), pick as (
    select * from base b where p_area is null or b.ar = p_area
    order by b.at desc, b.id desc limit greatest(1, least(p_limit, 500)) offset greatest(p_offset, 0)
  ), r as (
    select p.*,
      case p.table_name when 'assessments' then (p.d->>'id')::uuid
                        when 'assessment_scores' then (p.d->>'assessment_id')::uuid
                        when 'assessment_items' then (p.d->>'assessment_id')::uuid
                        when 'item_scores' then (select ai.assessment_id from public.assessment_items ai where ai.id = (p.d->>'item_id')::uuid) end a_id,
      case when p.table_name = 'students' then (p.d->>'id')::uuid
           when p.d ? 'student_id' then (p.d->>'student_id')::uuid
           when p.table_name in ('families','guardians') then
             (select fs.student_id from familias.family_students fs
               where fs.family_id = (case when p.table_name = 'families' then p.d->>'id' else p.d->>'family_id' end)::uuid limit 1) end s_id
    from pick p
  )
  select r.id, r.at,
    coalesce(nullif(pr.full_name, ''), r.user_email, 'Sistema'),
    r.action, r.table_name, r.ar,
    -- Dónde
    concat_ws(' · ', c.name,
      case r.table_name
        when 'assessments' then 'Evaluaciones' when 'assessment_scores' then 'Evaluaciones' when 'assessment_items' then 'Evaluaciones'
        when 'item_scores' then 'Evaluaciones' when 'term_grades' then 'Notas del Trimestre' when 'students' then 'Alumnos'
        when 'report_marks' then 'Report Cards' when 'report_comments' then 'Report Cards'
        when 'profiles' then 'Usuarios' when 'custom_roles' then 'Super Administrador (roles)' when 'course_access' then 'Usuarios (cursos asignados)'
        when 'attendance' then 'Asistencia' when 'days_off' then 'Asistencia (días sin clase)' when 'settings' then 'Ajustes'
        when 'families' then 'Familias' when 'guardians' then 'Familias' when 'family_students' then 'Familias'
        when 'monthly_reports' then 'Informes mensuales' when 'events' then 'Calendario' when 'conversations' then 'Mensajes'
        when 'invites' then 'App familias' when 'email_queue' then 'Envíos por mail'
        when 'units' then 'Unidades' when 'week_plans' then 'Planificación semanal' when 'timetables' then 'Horarios'
        when 'print_jobs' then 'Impresión'
        when 'student_records' then 'Legajos' when 'student_health' then 'Legajos (salud)' when 'student_documents' then 'Legajos (documentos)'
        when 'authorized_pickups' then 'Legajos (retiro)' when 'student_guardians' then 'Legajos (responsables)'
        when 'acts' then 'Actos escolares' when 'act_people' then 'Actos (responsables)' when 'act_requests' then 'Actos (pedidos a Mantenimiento)'
        when 'act_tasks' then 'Actos (tareas)' when 'act_notices' then 'Actos (aviso a las familias)' when 'act_places' then 'Actos (lugares)'
        when 'act_heads' then 'Actos (niveles de los directivos)' else r.table_name end),
    -- Qué
    case r.table_name
      when 'assessments' then concat_ws(' · ', sub.name, 'T' || (r.d->>'term'), r.d->>'name')
      when 'assessment_scores' then concat_ws(' · ', s.full_name, coalesce(a.name, '(evaluación borrada)'), sub.name)
      when 'item_scores' then concat_ws(' · ', s.full_name, a.name, 'ítem ' || (select ai.name from public.assessment_items ai where ai.id = (r.d->>'item_id')::uuid))
      when 'assessment_items' then concat_ws(' · ', a.name, 'ítem ' || (r.d->>'name'))
      when 'term_grades' then concat_ws(' · ', s.full_name, sub.name, 'T' || (r.d->>'term'))
      when 'students' then coalesce(s.full_name, concat_ws(', ', r.d->>'last_name', r.d->>'first_name'))
      when 'report_marks' then concat_ws(' · ', s.full_name, 'T' || (r.d->>'term'),
                                         left((select rd.text from public.report_descriptors rd where rd.id = r.d->>'descriptor_id'), 80))
      when 'report_comments' then concat_ws(' · ', s.full_name, 'comentario T' || (r.d->>'term'))
      when 'profiles' then coalesce(nullif(r.d->>'full_name', ''), r.d->>'email')
      when 'custom_roles' then 'Rol ' || (r.d->>'name')
      when 'course_access' then (select coalesce(nullif(x.full_name, ''), x.email) from public.profiles x where x.id = (r.d->>'user_id')::uuid)
      when 'attendance' then concat_ws(' · ', s.full_name, to_char((r.d->>'date')::date, 'DD/MM/YYYY'))
      when 'days_off' then concat_ws(' · ', to_char((r.d->>'date')::date, 'DD/MM/YYYY'), r.d->>'reason')
      when 'settings' then 'Cómputo de faltas y envíos'
      when 'families' then 'Familia ' || (r.d->>'name')
      when 'guardians' then concat_ws(' ', r.d->>'first_name', r.d->>'last_name')
                            || coalesce(' (familia ' || (select f.name from familias.families f where f.id = (r.d->>'family_id')::uuid) || ')', '')
      when 'family_students' then concat_ws(' · ', 'Familia ' || (select f.name from familias.families f where f.id = (r.d->>'family_id')::uuid), s.full_name)
      when 'monthly_reports' then concat_ws(' · ', s.full_name, familias._mes((r.d->>'month')::date))
      when 'events' then r.d->>'title'
      when 'conversations' then r.d->>'subject'
      when 'invites' then r.d->>'email'
      when 'email_queue' then r.d->>'email'
      when 'units' then concat_ws(' · ', r.d->>'grade', r.d->>'title')
      when 'week_plans' then concat_ws(' · ', (select u.grade || ' · ' || u.title from planificacion.units u where u.id = (r.d->>'unit_id')::uuid), 'semana ' || (r.d->>'week'))
      when 'timetables' then 'Horario ' || (r.d->>'grade')
      when 'student_records' then s.full_name
      when 'student_health' then s.full_name
      when 'student_documents' then concat_ws(' · ', s.full_name, r.d->>'file_name')
      when 'authorized_pickups' then concat_ws(' · ', s.full_name, (r.d->>'last_name') || ', ' || (r.d->>'first_name'))
      when 'student_guardians' then s.full_name
      when 'acts' then r.d->>'title'
      when 'act_places' then r.d->>'name'
      when 'act_heads' then concat_ws(' · ', (select coalesce(nullif(x.full_name, ''), x.email) from public.profiles x where x.id = (r.d->>'user_id')::uuid), r.d->>'level')
      when 'act_people' then concat_ws(' · ', (select t.title from public.acts t where t.id = (r.d->>'act_id')::uuid),
                                      (select coalesce(nullif(x.full_name, ''), x.email) from public.profiles x where x.id = (r.d->>'user_id')::uuid))
      when 'act_requests' then concat_ws(' · ', (select t.title from public.acts t where t.id = (r.d->>'act_id')::uuid), r.d->>'item')
      when 'act_tasks' then concat_ws(' · ', (select t.title from public.acts t where t.id = (r.d->>'act_id')::uuid), r.d->>'title')
      when 'act_notices' then concat_ws(' · ', (select t.title from public.acts t where t.id = (r.d->>'act_id')::uuid), r.d->>'subject')
      else null end,
    -- Qué cambió: en una modificación, los campos distintos (antes → después); al crear/borrar, los valores principales.
    case when r.action = 'UPDATE' then
      (select coalesce(jsonb_agg(jsonb_build_object('f', k,
                'a', case when k in ('data','attachments','objectives','contents','description') then null else r.old_data->k end,
                'b', case when k in ('data','attachments','objectives','contents','description') then null else r.new_data->k end,
                'big', k in ('data','attachments','objectives','contents','description')) order by k), '[]'::jsonb)
       from jsonb_object_keys(r.new_data) k
       where (r.old_data->k) is distinct from (r.new_data->k)
         and not (k ~ '(_by|_at|_id)$' or k in ('id','snapshot','attempts','version') or (r.table_name = 'students' and k = 'full_name')))
    else
      (select coalesce(jsonb_agg(jsonb_build_object('f', k, case when r.action = 'DELETE' then 'a' else 'b' end, r.d->k) order by k), '[]'::jsonb)
       from jsonb_object_keys(r.d) k
       where k in ('score','recovery_score','theme','points','mark','comment','status','justified','reason','role','active','can_edit',
                   'date','max_points','starts_at','email','relation','configured','review_status','observation')
         and r.d->k is not null and r.d->>k <> '')
    end
  from r
  left join public.profiles pr on pr.id = r.user_id
  left join public.assessments a on a.id = r.a_id
  left join public.students s on s.id = r.s_id
  left join public.courses c on c.id = coalesce(a.course_id, s.course_id, r.d->>'course_id')
  left join public.subjects sub on sub.id = coalesce(a.subject_id::text, r.d->>'subject_id')
  order by r.at desc, r.id desc
$$;

-- ---------- sección para el Super Administrador ----------
insert into public.app_sections (key, enabled) values ('actos', true) on conflict (key) do nothing;
