-- 076 · Registro de cambios filtrado por día y sección (popup de "Actividad" en el legajo docente).
-- audit_feed suma dos parámetros opcionales: p_day (día en hora de Buenos Aires) y p_table (tabla).
-- Sigue siendo solo para Dirección (misma condición de siempre).
-- Se toma la definición vigente en la base y se le agregan los filtros, para no pisar cambios previos.

do $mig$
declare
  d text := pg_get_functiondef('public.audit_feed(integer,integer,uuid,text,boolean)'::regprocedure);
begin
  d := replace(d, 'p_people_only boolean DEFAULT true)',
               'p_people_only boolean DEFAULT true, p_day date DEFAULT NULL::date, p_table text DEFAULT NULL::text)');
  d := replace(d, 'and (p_user is null or l.user_id = p_user)',
               'and (p_user is null or l.user_id = p_user)
      and (p_day is null or (l.at at time zone ''America/Argentina/Buenos_Aires'')::date = p_day)
      and (p_table is null or l.table_name = p_table)');
  if position('p_day is null' in d) = 0 or position('p_table text' in d) = 0 then
    raise exception 'audit_feed cambió: revisar la migración 076';
  end if;
  drop function public.audit_feed(integer,integer,uuid,text,boolean);
  execute d;
end
$mig$;

revoke all on function public.audit_feed(integer,integer,uuid,text,boolean,date,text) from public, anon;
grant execute on function public.audit_feed(integer,integer,uuid,text,boolean,date,text) to authenticated;
