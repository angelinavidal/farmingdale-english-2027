-- 037: el Historial del legajo y el de cada evento buscan en el registro de cambios por tabla y alumno/evento.
-- Con cientos de miles de filas (notas de prueba) la búsqueda sin índice superaba el tiempo máximo.
create index if not exists audit_log_table_at on public.audit_log (table_name, at desc);
create index if not exists audit_log_student on public.audit_log ((coalesce(new_data, old_data)->>'student_id'));
create index if not exists audit_log_act on public.audit_log ((coalesce(new_data, old_data)->>'act_id')) where table_name like 'act%';
