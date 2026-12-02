-- Farmingdale – English Assessment & Tracking System 2027
-- 021: las docentes y Consulta también ven los comunicados a TODO el colegio (antes veían solo los de sus cursos).
-- Igual que 019 salvo la condición de docente/consulta.
create or replace function familias.can_see_conversation(p_conv uuid) returns boolean
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; r text := public.my_role();
begin
  select * into c from familias.conversations where id = p_conv;
  if c.id is null or r is null then return false; end if;
  if r = 'direccion' then return true; end if;
  if r = 'familia' then
    if c.kind = 'direct' then return c.family_id in (select familias.my_family_ids()); end if;
    return (c.audience is null or c.audience && array(select familias.my_courses()))
       and exists (select 1 from familias.messages m where m.conversation_id = c.id and m.status <> 'draft' and m.send_at <= now());
  end if;
  if exists (select 1 from familias.conv_staff s where s.conversation_id = c.id and s.user_id = auth.uid()) then return true; end if;
  if r = 'preceptoria' then return c.to_school or c.kind = 'announcement'; end if;
  if r in ('docente','consulta') and c.kind = 'announcement' then
    return (c.audience is null or c.audience && familias.teach_courses(false))
       and exists (select 1 from familias.messages m where m.conversation_id = c.id and m.status <> 'draft' and m.send_at <= now());
  end if;
  return false;
end $$;
