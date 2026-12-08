-- 030: el Super Administrador no aparece en los listados de usuarios de Administrator.
--
-- Devuelve los usuarios que la aplicación no le muestra a quien consulta: el o los Super Administradores,
-- salvo que quien consulta sea uno de ellos (el Super Administrador sí se ve a sí mismo).
-- Es solo para la pantalla: los permisos de los datos no cambian (protect_super, de 025, sigue impidiendo
-- que otro usuario le cambie el rol, el email o lo desactive).
create or replace function public.hidden_users() returns setof uuid
language sql stable security definer set search_path = public as $$
  select s.user_id from public.super_admins s where not public.is_super()
$$;
revoke execute on function public.hidden_users() from anon, public;
grant execute on function public.hidden_users() to authenticated;
