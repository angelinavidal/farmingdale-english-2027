-- Farmingdale – BORRA los datos de ejemplo cargados con cargar_familias_demo.sql:
-- familias y tutores "DEMO", sus conversaciones, los comunicados y eventos de las cuentas (demo),
-- y las cuentas de ejemplo (emails @familias-demo.invalid). No toca alumnos, notas ni usuarios reales.
-- Se corre en el SQL Editor (con permisos de administrador).
begin;
create temp table demo_users on commit drop as
  select id from auth.users where email like '%@familias-demo.invalid';
delete from familias.conversations
 where created_by in (select id from demo_users)
    or family_id in (select id from familias.families where notes like 'DEMO%');
delete from familias.events where created_by in (select id from demo_users);
delete from familias.notifications where user_id in (select id from demo_users);
delete from familias.families where notes like 'DEMO%';          -- borra también sus tutores y vínculos con alumnos
delete from familias.days_off where date = '2026-12-08' and reason = 'Feriado · Inmaculada Concepción';
delete from auth.users where id in (select id from demo_users);  -- borra también sus perfiles y cursos asignados
commit;
