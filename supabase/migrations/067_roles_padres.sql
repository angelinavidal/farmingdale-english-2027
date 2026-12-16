-- Roles: todos los usuarios usan roles personalizados, incluidos los padres.
-- 1) Un rol personalizado puede tener base "familia" (portal de padres).
alter table public.custom_roles drop constraint if exists custom_roles_base_role_check;
alter table public.custom_roles add constraint custom_roles_base_role_check
  check (base_role in ('direccion','docente','consulta','impresion','preceptoria','familia'));

create or replace function public.apply_custom_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.custom_role_id is distinct from old.custom_role_id and auth.uid() is not null and not public.is_direccion() then
    raise exception 'Solo Dirección puede cambiar roles o estado de usuarios';
  end if;
  if new.custom_role_id is not null then
    new.role := (select base_role from public.custom_roles where id = new.custom_role_id);
  end if;
  return new;
end $$;

-- 2) El rol "Padres" pasa a base familia, con las secciones del portal (el trigger de custom_roles actualiza a sus usuarios).
update public.custom_roles
   set base_role = 'familia',
       sections = array['familias','mensajes','fam_msg','fam_cal','fam_inf','fam_asis','fam_notas'],
       description = coalesce(description, 'Padre, madre o tutor: mensajes, notas y asistencia de sus hijos')
 where name = 'Padres';
delete from public.course_access a using public.profiles p where p.id = a.user_id and p.role = 'familia';

-- 3) Las familias que tenían el rol de siempre pasan al rol Padres.
update public.profiles set custom_role_id = (select id from public.custom_roles where name = 'Padres')
 where role = 'familia' and custom_role_id is null and exists (select 1 from public.custom_roles where name = 'Padres');
