-- 047: lo que manda un directivo de nivel llega solo a su nivel.
--   · "Todo el colegio" para él es "todo su nivel" (comunicados y eventos del calendario).
--   · No puede elegir cursos de otro nivel, editar eventos ni sumar mensajes a comunicados que exceden su nivel,
--     ni escribirle a una familia sin hijos en su nivel.
-- La dirección general (sin niveles o con los 5), el Super Administrador y Preceptoría siguen igual.

create or replace function familias.scope_courses() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id order by id), '{}') from public.courses where public.dir_in_scope(id)
$$;

create or replace function familias.aud_in_scope(p_aud text[]) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select not public.dir_scoped() or coalesce(p_aud <@ familias.scope_courses() and cardinality(p_aud) > 0, false)
$$;

-- Comunicados: el destino se ajusta o se rechaza según el nivel.
do $do$
declare d text; o text;
begin
  select pg_get_functiondef('familias.send_announcement(text, text, text[], jsonb, timestamptz, boolean, uuid[])'::regprocedure) into d; o := d;
  d := replace(d, 'if r in (''direccion'',''preceptoria'') then null;',
    'if r = ''direccion'' and public.dir_scoped() then
    if p_courses is null or cardinality(p_courses) = 0 then p_courses := familias.scope_courses(); end if;
    if not familias.aud_in_scope(p_courses) then raise exception ''Solo podés mandar comunicados a los cursos de tu nivel.''; end if;
  elsif r in (''direccion'',''preceptoria'') then null;');
  if d = o then raise exception 'No se encontró el texto a reemplazar en send_announcement'; end if;
  execute d;

  select pg_get_functiondef('familias.can_post(uuid)'::regprocedure) into d; o := d;
  d := replace(d, 'return r = ''direccion'' or c.created_by = auth.uid();',
    'return c.created_by = auth.uid() or (r = ''direccion'' and familias.aud_in_scope(c.audience));');
  if d = o then raise exception 'No se encontró el texto a reemplazar en can_post'; end if;
  execute d;

  select pg_get_functiondef('familias.start_conversation(text, text, uuid, uuid, uuid[], jsonb, timestamptz, boolean, uuid[])'::regprocedure) into d; o := d;
  d := replace(d, 'then raise exception ''Familia inválida.''; end if;
      if r = ''docente''',
    'then raise exception ''Familia inválida.''; end if;
      if r = ''direccion'' and public.dir_scoped() and not (familias.family_courses(p_family) && familias.scope_courses()) then
        raise exception ''Esa familia no tiene alumnos en tu nivel.'';
      end if;
      if r = ''docente''');
  if d = o then raise exception 'No se encontró el texto a reemplazar en start_conversation'; end if;
  execute d;
end $do$;

-- Calendario: "todo el colegio" se guarda como los cursos del nivel; lo que excede el nivel no se toca.
create or replace function familias.event_scope() returns trigger
language plpgsql security definer set search_path = familias, public as $$
begin
  if public.dir_scoped() and (new.audience is null or cardinality(new.audience) = 0) then
    new.audience := familias.scope_courses();
  end if;
  return new;
end $$;
create trigger a_scope before insert or update on familias.events for each row execute function familias.event_scope();
create policy events_scope_insert on familias.events as restrictive for insert to authenticated with check (familias.aud_in_scope(audience));
create policy events_scope_update on familias.events as restrictive for update to authenticated
  using (familias.aud_in_scope(audience)) with check (familias.aud_in_scope(audience));
create policy events_scope_delete on familias.events as restrictive for delete to authenticated using (familias.aud_in_scope(audience));

-- Si el destino es un nivel completo, se lee "Todo Primaria" en vez de la lista de cursos.
create or replace function familias._audience_label(p_aud text[]) returns text
language sql stable security definer set search_path = familias, public as $$
  with st as (select distinct stage from public.courses where id = any(p_aud))
  select case
    when p_aud is null then 'Todo el colegio'
    when cardinality(p_aud) > 1 and not exists (select 1 from public.courses c where c.stage in (select stage from st) and not c.id = any(p_aud))
      then 'Todo ' || (select string_agg(case stage when 'jardin' then 'Jardín' when 'primaria' then 'Primaria' else 'Secundaria' end, ' y '
                                         order by case stage when 'jardin' then 0 when 'primaria' then 1 else 2 end) from st)
    else (select string_agg(name, ', ' order by case stage when 'jardin' then 0 when 'primaria' then 1 else 2 end, level, division) from public.courses where id = any(p_aud))
  end
$$;

revoke execute on function familias.scope_courses(), familias.event_scope() from anon, public, authenticated;
revoke execute on function familias.aud_in_scope(text[]) from anon, public;
grant execute on function familias.aud_in_scope(text[]) to authenticated;
