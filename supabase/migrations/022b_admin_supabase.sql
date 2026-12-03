-- 022b (SOLO en Supabase): la función admin-users (clave de servicio) vincula la cuenta nueva de una familia con sus tutores.
grant execute on function familias.link_family_user(uuid, text) to service_role;
