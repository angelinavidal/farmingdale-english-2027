-- 036: tarjetas de Castellano (etapa 1): Familias y Asistencia y Administración en español.
-- Misma información que Families & Attendance y Administrator. Solo las ven los roles personalizados que las incluyen
-- (las elige el Super Administrador).
insert into public.app_sections (key, enabled) values ('familias_es', true), ('admin_es', true) on conflict (key) do nothing;
