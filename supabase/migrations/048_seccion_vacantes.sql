-- 048: Vacantes pasa a ser una tarjeta propia del inicio, separada de Admisiones.
-- Nueva sección "vacantes" para el Super Administrador; arranca como estaba Admisiones.
insert into public.app_sections (key, enabled)
select 'vacantes', coalesce((select enabled from public.app_sections where key = 'admisiones'), true)
on conflict (key) do nothing;
