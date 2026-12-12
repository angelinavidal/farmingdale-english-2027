-- 053 · Mensajes de familias sin responder.
--
-- Una conversación con una familia queda "esperando respuesta" desde el primer mensaje de la
-- familia que no tiene después ninguna respuesta del colegio. Vence a las 24 horas hábiles:
-- no cuentan sábados, domingos ni los días sin clases cargados (familias.days_off).
-- Lo ve el personal de esa conversación (copiados o quien la creó) y Dirección (todas).

-- Suma horas hábiles a un momento (hora de Argentina).
create or replace function familias.business_due(p_from timestamptz, p_hours integer default 24) returns timestamptz
language plpgsql stable security definer set search_path = familias, public as $$
declare
  tz constant text := 'America/Argentina/Buenos_Aires';
  cur timestamp := p_from at time zone tz;
  rest interval := make_interval(hours => greatest(p_hours, 0));
  d date; eod timestamp; i int := 0;
begin
  if p_from is null then return null; end if;
  loop
    i := i + 1;
    exit when i > 400;            -- tope de seguridad (más de un año de feriados seguidos)
    d := cur::date;
    if extract(isodow from d) in (6, 7) or exists (select 1 from familias.days_off o where o.date = d) then
      cur := (d + 1)::timestamp;
      continue;
    end if;
    eod := (d + 1)::timestamp;
    if cur + rest <= eod then return (cur + rest) at time zone tz; end if;
    rest := rest - (eod - cur);
    cur := eod;
  end loop;
  return (cur + rest) at time zone tz;
end $$;

-- Conversaciones con familias que esperan respuesta del colegio, para quien consulta.
create or replace function familias.unanswered()
returns table (id uuid, title text, subject text, student_name text, waiting_since timestamptz, due_at timestamptz, overdue boolean, am_member boolean)
language sql stable security definer set search_path = familias, public as $$
  with me as (select public.my_role() as r, auth.uid() as uid),
  conv as (
    select c.*, (c.created_by = me.uid or exists (select 1 from familias.conv_staff s where s.conversation_id = c.id and s.user_id = me.uid)) as member
    from familias.conversations c, me
    where c.kind = 'direct' and c.family_id is not null and not coalesce(c.is_report, false)
      and me.r is not null and me.r <> 'familia'
  ),
  vis as (select * from conv, me where conv.member or me.r = 'direccion'),
  live as (
    select m.conversation_id, m.send_at, coalesce(p.role, 'familia') = 'familia' as fam
    from familias.messages m
    join vis c on c.id = m.conversation_id
    left join public.profiles p on p.id = m.author_id
    where m.status <> 'draft' and m.send_at <= now()
  ),
  w as (
    select l.conversation_id, min(l.send_at) as since
    from live l
    where l.fam and not exists (select 1 from live s where s.conversation_id = l.conversation_id and not s.fam and s.send_at > l.send_at)
    group by l.conversation_id
  )
  select c.id,
         'Familia ' || coalesce((select f.name from familias.families f where f.id = c.family_id), ''),
         c.subject,
         (select st.full_name from public.students st where st.id = c.student_id),
         w.since, d.due, d.due <= now(), c.member
  from w join vis c on c.id = w.conversation_id
  cross join lateral (select familias.business_due(w.since) as due) d
  order by w.since
$$;

revoke execute on function familias.business_due(timestamptz, integer), familias.unanswered() from public, anon;
grant execute on function familias.business_due(timestamptz, integer), familias.unanswered() to authenticated;
