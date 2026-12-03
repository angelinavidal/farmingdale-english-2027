-- 025: Super Administrador y secciones habilitadas.
--
-- El Super Administrador se nombra a mano en el SQL Editor (su email no va en el repo, que es público):
--   insert into public.super_admins (user_id) select id from auth.users where email = '<email>';
--
-- app_sections controla qué secciones MUESTRA la aplicación al resto. No cambia los permisos de los datos:
-- esos siguen siendo los de cada rol.

create table public.super_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
-- Sin políticas: desde la aplicación nadie la lee ni la escribe.
alter table public.super_admins enable row level security;
revoke all on public.super_admins from anon, authenticated;

create or replace function public.is_super() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.super_admins s join public.profiles p on p.id = s.user_id
                 where s.user_id = auth.uid() and p.active)
$$;
revoke execute on function public.is_super() from anon, public;
grant execute on function public.is_super() to authenticated;

-- Para la función admin-users (clave de servicio).
create or replace function public.is_super_user(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.super_admins where user_id = p_user)
$$;
revoke execute on function public.is_super_user(uuid) from anon, authenticated, public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.is_super_user(uuid) to service_role;
  end if;
end $$;

create table public.app_sections (
  key        text primary key,
  enabled    boolean not null default true,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.app_sections (key) values
  ('evaluaciones'), ('planificacion'), ('familias'), ('admin'),
  ('fam_msg'), ('fam_cal'), ('fam_asis'), ('fam_fam'), ('fam_inf'), ('fam_app'), ('fam_imp'), ('fam_cfg');

alter table public.app_sections enable row level security;
revoke all on public.app_sections from anon, authenticated;
grant select on public.app_sections to authenticated;
grant update (enabled) on public.app_sections to authenticated;
create policy app_sections_select on public.app_sections for select to authenticated using (true);
create policy app_sections_update on public.app_sections for update to authenticated
  using (public.is_super()) with check (public.is_super());

create or replace function public.stamp_section() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
create trigger stamp before update on public.app_sections for each row execute function public.stamp_section();
revoke execute on function public.stamp_section() from anon, authenticated, public;

-- Otro usuario (aunque sea Dirección) no puede cambiarle el rol, el email ni desactivar al Super Administrador.
create or replace function public.protect_super() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and auth.uid() <> old.id and public.is_super_user(old.id) then
    if tg_op = 'DELETE' then raise exception 'No se puede eliminar al Super Administrador.'; end if;
    if new.role is distinct from old.role or new.active is distinct from old.active or new.email is distinct from old.email then
      raise exception 'Solo el Super Administrador puede modificar su usuario.';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function public.protect_super() from anon, authenticated, public;
create trigger protect_super before update or delete on public.profiles
  for each row execute function public.protect_super();
