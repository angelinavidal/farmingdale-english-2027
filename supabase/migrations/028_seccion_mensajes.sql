-- Farmingdale – English Assessment & Tracking System 2027
-- 028: Mensajes pasa a ser una tarjeta propia del inicio (Mensajes + Calendario), separada de Families & Attendance.
-- Nueva sección "mensajes" para el Super Administrador; arranca como estaba Families & Attendance.
insert into public.app_sections (key, enabled)
select 'mensajes', coalesce((select enabled from public.app_sections where key = 'familias'), true)
on conflict (key) do nothing;
