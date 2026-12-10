-- 044: Administración limitada para los directivos de nivel.
-- Un directivo de nivel (043) ve y gestiona solo:
--   · a sí mismo;
--   · docentes y Consulta con algún curso de su nivel y departamento, o sin cursos todavía (recién creados).
-- No ve ni toca a otros directivos, Preceptoría, Impresión ni familias. Solo asigna cursos de su nivel y solo
-- da roles Docente o Consulta. En el registro de cambios ve lo que hicieron él y esas personas.
-- La dirección general (sin niveles) y el Super Administrador siguen como antes.

-- Tener los 5 niveles marcados equivale a dirección general (ve y gestiona todo, también en Eventos).
create or replace function public.dir_scoped() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_direccion() and not public.is_super()
     and (select count(distinct level) from public.act_heads where user_id = auth.uid()) between 1 and 4
$$;
create or replace function public.act_is_general() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super()
      or (public.is_direccion() and (select count(distinct level) from public.act_heads where user_id = auth.uid()) in (0, 5))
$$;

create or replace function public.dir_can_manage(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case when not public.is_direccion() then false
              when not public.dir_scoped() then true
              else u = auth.uid() or exists (
                select 1 from public.profiles p where p.id = u and (p.role is null or p.role in ('docente','consulta'))
                  and (not exists (select 1 from public.course_access a where a.user_id = u)
                       or exists (select 1 from public.course_access a where a.user_id = u and public.dir_in_scope(a.course_id, a.department)))) end
$$;
revoke execute on function public.dir_can_manage(uuid) from anon, public;
grant execute on function public.dir_can_manage(uuid) to authenticated;

create policy dir_scope on public.profiles as restrictive for all to authenticated
  using (not public.dir_scoped() or public.dir_can_manage(id))
  with check (not public.dir_scoped() or id = auth.uid() or role is null or role in ('docente','consulta'));

-- El directivo de nivel no se cambia a sí mismo el rol ni el rol personalizado.
create or replace function public.dir_profile_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and public.dir_scoped() and new.id = auth.uid()
     and (new.role is distinct from old.role or new.custom_role_id is distinct from old.custom_role_id or new.active is distinct from old.active) then
    raise exception 'No podés cambiar tu propio rol.';
  end if;
  return new;
end $$;
revoke execute on function public.dir_profile_guard() from anon, authenticated, public;
create trigger dir_guard before update on public.profiles for each row execute function public.dir_profile_guard();

create policy dir_scope on public.course_access as restrictive for all to authenticated
  using (not public.dir_scoped() or (public.dir_in_scope(course_id, department) and (user_id = auth.uid() or public.dir_can_manage(user_id))))
  with check (not public.dir_scoped() or (public.dir_in_scope(course_id, department) and public.dir_can_manage(user_id)));

-- Registro de cambios: el directivo de nivel ve los cambios hechos por él y por las personas que gestiona.
do $do$
declare d text;
begin
  select pg_get_functiondef('public.audit_feed(int, int, uuid, text, boolean)'::regprocedure) into d;
  if position('where coalesce(public.my_role() = ''direccion'', false)' in d) = 0 then
    raise exception 'No se encontró la condición de Dirección en audit_feed';
  end if;
  d := replace(d, 'where coalesce(public.my_role() = ''direccion'', false)',
    'where coalesce(public.my_role() = ''direccion'', false) and (not public.dir_scoped() or l.user_id = auth.uid() or public.dir_can_manage(l.user_id))');
  execute d;
end $do$;
