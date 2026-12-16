-- Historial del legajo más rápido: la condición con OR no usaba índices (recorría todo audit_log).
-- Ahora son dos búsquedas por índice (por alumno y por familia) unidas.
create index if not exists audit_log_family on public.audit_log ((coalesce(new_data, old_data)->>'family_id')) where table_name = 'guardians';

create or replace function familias.legajo_history(p_student uuid)
returns table(at timestamptz, who text, table_name text, action text, fields text)
language sql stable security definer set search_path = familias, public as $$
  with hits as (
    select l.* from public.audit_log l
     where coalesce(l.new_data, l.old_data)->>'student_id' = p_student::text
       and l.table_name in ('student_records','student_health','student_documents','authorized_pickups','student_guardians','guardian_restrictions','family_students')
    union all
    select l.* from public.audit_log l
     where l.table_name = 'guardians'
       and coalesce(l.new_data, l.old_data)->>'family_id' in (select family_id::text from familias.family_students where student_id = p_student)
  )
  select l.at, coalesce(nullif(p.full_name, ''), l.user_email, 'Sistema'), l.table_name, l.action,
    case when l.action = 'UPDATE' then
      (select string_agg(k, ',' order by k) from jsonb_object_keys(l.new_data) k
        where (l.old_data->k) is distinct from (l.new_data->k) and k !~ '(_by|_at)$') end
  from hits l left join public.profiles p on p.id = l.user_id
  where familias.is_staff()
    and not (l.action = 'UPDATE' and not exists (select 1 from jsonb_object_keys(l.new_data) k
              where (l.old_data->k) is distinct from (l.new_data->k) and k !~ '(_by|_at)$'))
  order by l.at desc, l.id desc limit 200
$$;
