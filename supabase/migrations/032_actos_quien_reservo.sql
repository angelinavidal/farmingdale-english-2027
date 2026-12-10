-- 032: el aviso de lugar ocupado dice quién lo reservó (quien creó el acto), su nivel y su estado.
drop function if exists public.act_conflicts(uuid, uuid, date, time, time);
create or replace function public.act_conflicts(p_act uuid, p_place uuid, p_date date, p_start time, p_end time)
returns table (title text, start_time time, end_time time, levels text[], status text, created_by_name text)
language sql stable security definer set search_path = public as $$
  select a.title, a.start_time, a.end_time, a.levels, a.status,
         coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1))
  from public.acts a left join public.profiles p on p.id = a.created_by
  where public.act_access() is not null and p_place is not null
    and a.place_id = p_place and a.date = p_date and a.id is distinct from p_act and a.status <> 'suspendido'
    and (p_start is null or a.end_time is null or a.end_time > p_start)
    and (p_end is null or a.start_time is null or a.start_time < p_end)
  order by a.start_time nulls first
$$;
revoke execute on function public.act_conflicts(uuid, uuid, date, time, time) from anon, public;
grant execute on function public.act_conflicts(uuid, uuid, date, time, time) to authenticated;
