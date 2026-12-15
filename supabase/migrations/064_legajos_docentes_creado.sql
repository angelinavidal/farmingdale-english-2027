-- 064 · Legajos docentes: stamp_row() también completa created_by / created_at, que faltaban en staff_records
-- (al guardar daba «record "new" has no field "created_by"»).
alter table public.staff_records
  add column if not exists created_by uuid references auth.users(id),
  add column if not exists created_at timestamptz not null default now();
