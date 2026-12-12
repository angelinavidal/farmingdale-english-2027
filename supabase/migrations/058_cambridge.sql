-- 058 · Cambridge Exams: solapa de Student Assessment & Progress (Inglés).
-- La aplicación de Coordinación de Inglés (antes un HTML suelto que guardaba todo en el navegador)
-- ahora guarda cada cohorte en la base, compartida por Dirección y docentes.
--   · cambridge_cohorts: una fila por año (2026, 2027…) con todo el contenido de la cohorte en JSON
--     (agenda, mocks, alumnos inscriptos con resultados y asistencia, comunicaciones y materiales cargados).
--   · Bucket privado "cambridge":
--       oficial/<archivo>          → muestras oficiales de Cambridge (PDF, audio, zip). Solo las sube Dirección.
--       papers/<id>/<archivo>      → material que cargan las docentes para los mocks.
-- Leen: Dirección, docentes y consulta. Escriben: Dirección y docentes.

create table if not exists public.cambridge_cohorts (
  year        text primary key check (year ~ '^[0-9]{4}$'),
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);

create or replace function public.cambridge_can_view() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('direccion', 'docente', 'consulta'), false)
$$;
create or replace function public.cambridge_can_edit() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('direccion', 'docente'), false)
$$;
revoke all on function public.cambridge_can_view(), public.cambridge_can_edit() from public, anon;
grant execute on function public.cambridge_can_view(), public.cambridge_can_edit() to authenticated;

-- Quién y cuándo: lo pone la base, no el navegador.
create or replace function public.cambridge_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists cambridge_stamp on public.cambridge_cohorts;
create trigger cambridge_stamp before insert or update on public.cambridge_cohorts
  for each row execute function public.cambridge_stamp();

alter table public.cambridge_cohorts enable row level security;
revoke all on public.cambridge_cohorts from anon;
grant select, insert, update on public.cambridge_cohorts to authenticated;

create policy "cambridge: leer" on public.cambridge_cohorts for select to authenticated
  using (public.cambridge_can_view());
create policy "cambridge: crear" on public.cambridge_cohorts for insert to authenticated
  with check (public.cambridge_can_edit());
create policy "cambridge: guardar" on public.cambridge_cohorts for update to authenticated
  using (public.cambridge_can_edit()) with check (public.cambridge_can_edit());

-- Archivos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cambridge', 'cambridge', false, 52428800, null)   -- 50 MB por archivo, cualquier tipo (PDF, audio, zip, Word…)
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "cambridge: leer archivos" on storage.objects for select to authenticated
  using (bucket_id = 'cambridge' and public.cambridge_can_view());
create policy "cambridge: subir archivos" on storage.objects for insert to authenticated
  with check (bucket_id = 'cambridge' and (
    (name like 'papers/%' and public.cambridge_can_edit())
    or (name like 'oficial/%' and public.is_direccion())));
create policy "cambridge: reemplazar archivos" on storage.objects for update to authenticated
  using (bucket_id = 'cambridge' and ((name like 'papers/%' and public.cambridge_can_edit()) or public.is_direccion()))
  with check (bucket_id = 'cambridge' and ((name like 'papers/%' and public.cambridge_can_edit()) or (name like 'oficial/%' and public.is_direccion())));
create policy "cambridge: borrar archivos" on storage.objects for delete to authenticated
  using (bucket_id = 'cambridge' and ((name like 'papers/%' and public.cambridge_can_edit()) or public.is_direccion()));

-- Datos iniciales de la cohorte 2026 (los que traía el archivo de Coordinación) y 2027 vacía.
insert into public.cambridge_cohorts (year, data) values
('2026', jsonb_build_object(
  'speaking', 'Viernes 6/11 · desde las 8:00 · en el colegio',
  'written', 'Sábado 7/11 · en el colegio',
  'mocks', jsonb_build_array('8/6 · Speaking: desde el 17/6', '24/9 (3.º a 5.º) · 25/9 (6.º)'),
  'slots', jsonb_build_array('8:10–9:30', '9:30–11:15', '11:00–12:50', '12:20–14:40'),
  'note', 'Actualización del 6/11: citación comunicada a las 10:30 y salida estimada a las 12:00. Alcance por nivel pendiente de confirmar. Para A2 Key también consta una comunicación previa con citación 12:00, Listening 12:20, Reading & Writing 14:10 y salida aproximada 14:40. Verificar qué horario corresponde antes de comunicar.',
  'students', '[]'::jsonb, 'messages', '[]'::jsonb, 'papers', '[]'::jsonb)),
('2027', jsonb_build_object(
  'speaking', '', 'written', '', 'mocks', jsonb_build_array('', ''), 'slots', jsonb_build_array('', '', '', ''),
  'note', '', 'students', '[]'::jsonb, 'messages', '[]'::jsonb, 'papers', '[]'::jsonb))
on conflict (year) do nothing;
