-- Padres sin email: Dirección vincula una cuenta de padres con el responsable del legajo (o lo desvincula).
create or replace function familias.link_guardian(p_guardian uuid, p_user uuid, p_link boolean default true)
returns void language plpgsql security definer set search_path = familias, public as $$
begin
  if not public.is_direccion() then raise exception 'Solo Dirección.'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'familia') then
    raise exception 'La cuenta tiene que tener un rol de padres.';
  end if;
  if p_link then
    if exists (select 1 from familias.guardians where id = p_guardian and user_id is not null and user_id <> p_user) then
      raise exception 'Ese responsable ya tiene otra cuenta.';
    end if;
    update familias.guardians set user_id = p_user where id = p_guardian;
  else
    update familias.guardians set user_id = null where id = p_guardian and user_id = p_user;
  end if;
  if not found then raise exception 'No se encontró ese responsable.'; end if;
end $$;
revoke all on function familias.link_guardian(uuid, uuid, boolean) from public, anon;
grant execute on function familias.link_guardian(uuid, uuid, boolean) to authenticated;
