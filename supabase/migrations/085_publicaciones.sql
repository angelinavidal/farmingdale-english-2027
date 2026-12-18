-- 085: Publicaciones (muro de noticias dentro de Mensajes, como "Publicaciones" de Fidu).
--   · Una publicación tiene título, texto, imágenes/PDF y un público: todo el colegio (audience null) o cursos
--     (la pantalla ofrece "Todo Jardín / Primaria / Secundaria" y cursos sueltos). Mismo criterio que el calendario:
--     la ven el personal del colegio y las familias con hijos en esos cursos.
--   · Publican Dirección y Preceptoría (cualquier público; el directivo de nivel solo su nivel, 047) y cada docente
--     a sus cursos. Se puede programar (publish_at) y fijar arriba (solo Dirección/Preceptoría).
--   · Me gusta, comentarios (se pueden desactivar por publicación) y guardados por usuario.
--   · Sin mail: las familias la ven en la pestaña Publicaciones (el único mail sigue siendo la invitación, 022).
-- Todo por funciones con permisos en la base.

create table familias.posts (
  id             uuid primary key default gen_random_uuid(),
  title          text check (length(title) <= 200),
  body           text not null default '' check (length(body) <= 20000),
  audience       text[],                                   -- cursos (null = todo el colegio)
  attachments    jsonb not null default '[]'::jsonb,       -- [{path,name,type,size}] en familias-adjuntos
  allow_comments boolean not null default true,
  pinned         boolean not null default false,
  publish_at     timestamptz not null default now(),
  created_by     uuid not null default auth.uid() references auth.users(id),
  created_at     timestamptz not null default now(),
  edited_at      timestamptz,
  check (length(trim(coalesce(title, ''))) > 0 or length(trim(body)) > 0 or jsonb_array_length(attachments) > 0)
);
create index posts_publish on familias.posts (publish_at desc);

create table familias.post_likes (
  post_id uuid not null references familias.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table familias.post_saves (
  post_id uuid not null references familias.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table familias.post_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references familias.posts(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id),
  body       text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index post_comments_post on familias.post_comments (post_id, created_at);

alter table familias.posts         enable row level security;
alter table familias.post_likes    enable row level security;
alter table familias.post_saves    enable row level security;
alter table familias.post_comments enable row level security;
-- Sin acceso directo: todo pasa por las funciones de abajo.
revoke all on familias.posts, familias.post_likes, familias.post_saves, familias.post_comments from anon, public, authenticated;

-- ---------- permisos ----------
-- Igual que los eventos del calendario (019) más el alcance del directivo de nivel (047).
create or replace function familias.can_edit_post(p_aud text[], p_owner uuid) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select familias.can_edit_event(p_aud, p_owner) and familias.aud_in_scope(p_aud)
$$;
create or replace function familias.can_see_post(p familias.posts) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select familias.can_see_event(p.audience)
     and (p.publish_at <= now() or p.created_by = auth.uid() or familias.can_edit_post(p.audience, p.created_by))
$$;

-- Nombre de quien escribe: personal (perfil) o responsable de la familia.
create or replace function familias._who(p_user uuid) returns text
language sql stable security definer set search_path = familias, public as $$
  select coalesce(
    (select g.first_name || ' ' || g.last_name from familias.guardians g where g.user_id = p_user limit 1),
    (select nullif(full_name, '') from public.profiles where id = p_user),
    'Usuario')
$$;

create or replace function familias._post_json(p familias.posts) returns jsonb
language sql stable security definer set search_path = familias, public as $$
  select jsonb_build_object(
    'id', p.id, 'title', p.title, 'body', p.body, 'audience', to_jsonb(p.audience),
    'audience_label', familias._audience_label(p.audience), 'attachments', p.attachments,
    'allow_comments', p.allow_comments, 'pinned', p.pinned, 'publish_at', p.publish_at,
    'scheduled', p.publish_at > now(), 'created_at', p.created_at, 'edited_at', p.edited_at,
    'author_id', p.created_by, 'author_name', familias._who(p.created_by),
    'author_role', (select role from public.profiles where id = p.created_by),
    'mine', p.created_by = auth.uid(), 'can_edit', familias.can_edit_post(p.audience, p.created_by),
    'likes', (select count(*) from familias.post_likes l where l.post_id = p.id),
    'liked', exists (select 1 from familias.post_likes l where l.post_id = p.id and l.user_id = auth.uid()),
    'saved', exists (select 1 from familias.post_saves s where s.post_id = p.id and s.user_id = auth.uid()),
    'comments', (select count(*) from familias.post_comments c where c.post_id = p.id))
$$;

-- Muro. p_tab: 'feed' (publicadas), 'mine' (mías, incluidas programadas), 'saved', 'scheduled' (programadas que puedo editar).
create or replace function familias.post_feed(p_tab text default 'feed', p_before timestamptz default null, p_limit int default 20)
returns jsonb language sql stable security definer set search_path = familias, public as $$
  select coalesce(jsonb_agg(familias._post_json(p) order by (p_tab = 'feed' and p.pinned) desc, p.publish_at desc), '[]'::jsonb)
  from (
    select p.* from familias.posts p
    where familias.can_see_post(p)
      and case p_tab
        when 'feed' then p.publish_at <= now()
        when 'mine' then p.created_by = auth.uid()
        when 'saved' then p.publish_at <= now() and exists (select 1 from familias.post_saves s where s.post_id = p.id and s.user_id = auth.uid())
        when 'scheduled' then p.publish_at > now() and familias.can_edit_post(p.audience, p.created_by)
        else false end
      and (p_before is null or p.publish_at < p_before)
    order by (p_tab = 'feed' and p.pinned) desc, p.publish_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ) p
$$;

-- Crear o editar (p_id null = nueva).
create or replace function familias.save_post(p_id uuid, p_title text, p_body text, p_audience text[], p_attachments jsonb,
  p_allow_comments boolean default true, p_pinned boolean default false, p_publish_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = familias, public as $$
declare v familias.posts; aud text[] := case when cardinality(p_audience) = 0 then null else p_audience end;
begin
  if coalesce(public.my_role(), '') not in ('direccion', 'preceptoria', 'docente') then raise exception 'No tenés permiso para publicar.'; end if;
  -- Directivo de nivel: "todo el colegio" es su nivel.
  if public.dir_scoped() and aud is null then aud := familias.scope_courses(); end if;
  if not familias.is_staff() then p_pinned := false; end if;
  if jsonb_typeof(coalesce(p_attachments, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_attachments, '[]'::jsonb)) > 10 then
    raise exception 'Máximo 10 adjuntos.';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_attachments, '[]'::jsonb)) a
             where not (a ? 'path') or not familias.can_read_attachment(a->>'path')) then
    raise exception 'Adjunto inválido.';
  end if;
  if p_id is null then
    if not familias.can_edit_post(aud, null) then raise exception 'Solo podés publicar para tus cursos.'; end if;
    insert into familias.posts (title, body, audience, attachments, allow_comments, pinned, publish_at)
    values (nullif(trim(p_title), ''), coalesce(trim(p_body), ''), aud, coalesce(p_attachments, '[]'::jsonb),
            coalesce(p_allow_comments, true), coalesce(p_pinned, false), greatest(coalesce(p_publish_at, now()), now()))
    returning * into v;
  else
    select * into v from familias.posts where id = p_id for update;
    if v.id is null or not familias.can_edit_post(v.audience, v.created_by) then raise exception 'No podés editar esta publicación.'; end if;
    if not familias.can_edit_post(aud, v.created_by) then raise exception 'Solo podés publicar para tus cursos.'; end if;
    update familias.posts set title = nullif(trim(p_title), ''), body = coalesce(trim(p_body), ''), audience = aud,
      attachments = coalesce(p_attachments, '[]'::jsonb), allow_comments = coalesce(p_allow_comments, true),
      pinned = coalesce(p_pinned, false),
      publish_at = case when v.publish_at <= now() then v.publish_at else greatest(coalesce(p_publish_at, now()), now()) end,
      edited_at = case when v.publish_at <= now() then now() end
    where id = p_id returning * into v;
  end if;
  return v.id;
end $$;

create or replace function familias.delete_post(p_id uuid) returns void
language plpgsql security definer set search_path = familias, public as $$
declare v familias.posts;
begin
  select * into v from familias.posts where id = p_id;
  if v.id is null or not familias.can_edit_post(v.audience, v.created_by) then raise exception 'No podés borrar esta publicación.'; end if;
  delete from familias.posts where id = p_id;
end $$;

create or replace function familias.toggle_post_like(p_id uuid) returns boolean
language plpgsql security definer set search_path = familias, public as $$
declare v familias.posts;
begin
  select * into v from familias.posts where id = p_id;
  if v.id is null or not familias.can_see_post(v) or v.publish_at > now() then raise exception 'Publicación no disponible.'; end if;
  delete from familias.post_likes where post_id = p_id and user_id = auth.uid();
  if found then return false; end if;
  insert into familias.post_likes (post_id) values (p_id);
  return true;
end $$;

create or replace function familias.toggle_post_save(p_id uuid) returns boolean
language plpgsql security definer set search_path = familias, public as $$
declare v familias.posts;
begin
  select * into v from familias.posts where id = p_id;
  if v.id is null or not familias.can_see_post(v) then raise exception 'Publicación no disponible.'; end if;
  delete from familias.post_saves where post_id = p_id and user_id = auth.uid();
  if found then return false; end if;
  insert into familias.post_saves (post_id) values (p_id);
  return true;
end $$;

create or replace function familias.post_comments_of(p_id uuid) returns jsonb
language sql stable security definer set search_path = familias, public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'created_at', c.created_at,
           'author_name', familias._who(c.user_id), 'mine', c.user_id = auth.uid(),
           'from_family', coalesce((select role from public.profiles where id = c.user_id) = 'familia', false),
           'can_delete', c.user_id = auth.uid() or familias.can_edit_post(p.audience, p.created_by))
         order by c.created_at), '[]'::jsonb)
  from familias.posts p join familias.post_comments c on c.post_id = p.id
  where p.id = p_id and familias.can_see_post(p)
$$;

create or replace function familias.add_post_comment(p_id uuid, p_body text) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare v familias.posts; cid uuid;
begin
  select * into v from familias.posts where id = p_id;
  if v.id is null or not familias.can_see_post(v) or v.publish_at > now() then raise exception 'Publicación no disponible.'; end if;
  if not v.allow_comments then raise exception 'Esta publicación no admite comentarios.'; end if;
  if coalesce(public.my_role(), '') in ('impresion', 'consulta') then raise exception 'No podés comentar.'; end if;
  insert into familias.post_comments (post_id, body) values (p_id, trim(p_body)) returning id into cid;
  return cid;
end $$;

create or replace function familias.delete_post_comment(p_comment uuid) returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  delete from familias.post_comments c using familias.posts p
  where c.id = p_comment and p.id = c.post_id
    and (c.user_id = auth.uid() or familias.can_edit_post(p.audience, p.created_by));
  if not found then raise exception 'No podés borrar este comentario.'; end if;
end $$;

-- Las imágenes y PDF de las publicaciones se pueden leer con los mismos permisos que la publicación.
do $do$
declare d text; o text;
begin
  select pg_get_functiondef('familias.can_read_attachment(text)'::regprocedure) into d; o := d;
  d := replace(d, '    or exists (select 1 from familias.events e',
    '    or exists (select 1 from familias.posts p where p.attachments @> jsonb_build_array(jsonb_build_object(''path'', p_path))
               and familias.can_see_post(p))
    or exists (select 1 from familias.events e');
  if d = o then raise exception 'No se encontró el texto a reemplazar en can_read_attachment'; end if;
  execute d;
end $do$;

create trigger audit after insert or update or delete on familias.posts for each row execute function public.audit();

revoke execute on function familias.can_see_post(familias.posts), familias._who(uuid), familias._post_json(familias.posts) from anon, public, authenticated;
revoke execute on function familias.can_edit_post(text[], uuid), familias.post_feed(text, timestamptz, int),
  familias.save_post(uuid, text, text, text[], jsonb, boolean, boolean, timestamptz), familias.delete_post(uuid),
  familias.toggle_post_like(uuid), familias.toggle_post_save(uuid), familias.post_comments_of(uuid),
  familias.add_post_comment(uuid, text), familias.delete_post_comment(uuid) from anon, public;
grant execute on function familias.can_edit_post(text[], uuid), familias.post_feed(text, timestamptz, int),
  familias.save_post(uuid, text, text, text[], jsonb, boolean, boolean, timestamptz), familias.delete_post(uuid),
  familias.toggle_post_like(uuid), familias.toggle_post_save(uuid), familias.post_comments_of(uuid),
  familias.add_post_comment(uuid, text), familias.delete_post_comment(uuid) to authenticated;
