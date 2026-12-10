-- 042: en el informe mensual de Castellano el curso se llama "Primaria 4A" / "Secundaria 2B" (no Junior / Senior).
create or replace function public.course_label(p_course text, p_dept text) returns text
language sql stable security definer set search_path = public as $$
  select case when p_dept = 'es' and c.stage = 'primaria' then 'Primaria ' || c.level || c.division
              when p_dept = 'es' and c.stage = 'secundaria' then 'Secundaria ' || c.level || c.division
              else c.name end
  from public.courses c where c.id = p_course
$$;
revoke execute on function public.course_label(text, text) from anon, public;
grant execute on function public.course_label(text, text) to authenticated;

do $do$
declare d text;
begin
  select pg_get_functiondef('familias._report_data_d(uuid, date, text)'::regprocedure) into d;
  if position('''course'', (select name from public.courses where id = s.course_id)' in d) = 0 then
    raise exception 'No se encontró el nombre del curso en _report_data_d';
  end if;
  d := replace(d, '''course'', (select name from public.courses where id = s.course_id)', '''course'', public.course_label(s.course_id, p_dept)');
  execute d;
end $do$;
