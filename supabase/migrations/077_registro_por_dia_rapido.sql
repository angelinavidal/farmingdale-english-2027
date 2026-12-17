-- 077 · audit_feed rápido con filtros (popup de Actividad del legajo docente).
-- Con 450.000 filas en audit_log, el filtro por día y docente recorría toda la tabla (statement timeout).
-- 1) Pasa a plpgsql: el plan se arma con los valores reales, así "p_user is null or ..." usa el índice (user_id, at).
-- 2) El día se filtra por rango de "at" (aprovecha el índice) además de la fecha en hora de Buenos Aires.
-- Mismo resultado y mismos permisos (solo Dirección).

do $mig$
declare
  d text := pg_get_functiondef('public.audit_feed(integer,integer,uuid,text,boolean,date,text)'::regprocedure);
  body_start int;
begin
  d := replace(d, 'and (p_day is null or (l.at at time zone ''America/Argentina/Buenos_Aires'')::date = p_day)',
               'and (p_day is null or (l.at >= (p_day::timestamp at time zone ''America/Argentina/Buenos_Aires'')
                          and l.at < ((p_day + 1)::timestamp at time zone ''America/Argentina/Buenos_Aires'')))');
  d := replace(d, ' LANGUAGE sql', ' LANGUAGE plpgsql');
  d := replace(d, 'AS $function$', E'AS $function$\n#variable_conflict use_column\nbegin\nreturn query');
  d := regexp_replace(d, '\s*\$function\$\s*$', E';\nend\n$function$');
  if position('LANGUAGE plpgsql' in d) = 0 or position('return query' in d) = 0 or position('p_day + 1' in d) = 0 then
    raise exception 'audit_feed cambió: revisar la migración 077';
  end if;
  execute d;
end
$mig$;
