-- Legajo docente: pestaña "Documentos Inst." (documentos institucionales de cada docente).
-- Dirección carga y borra; el docente ve los suyos.
create table if not exists public.staff_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  path text not null unique,
  file_name text not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
create index if not exists staff_documents_user on public.staff_documents(user_id, created_at desc);
create trigger stamp before insert or update on public.staff_documents for each row execute function public.stamp_row();
create trigger audit after insert or update or delete on public.staff_documents for each row execute function public.audit();
alter table public.staff_documents enable row level security;
create policy staff_documents_select on public.staff_documents for select to authenticated
  using (public.is_direccion() or user_id = auth.uid());
create policy staff_documents_insert on public.staff_documents for insert to authenticated with check (public.is_direccion());
create policy staff_documents_update on public.staff_documents for update to authenticated using (public.is_direccion()) with check (public.is_direccion());
create policy staff_documents_delete on public.staff_documents for delete to authenticated using (public.is_direccion());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('legajos-docentes', 'legajos-docentes', false, 10485760, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "legajos-docentes: leer" on storage.objects for select to authenticated
  using (bucket_id = 'legajos-docentes' and (public.is_direccion() or (storage.foldername(name))[2] = auth.uid()::text));
create policy "legajos-docentes: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'legajos-docentes' and public.is_direccion() and name ~* '^d/[0-9a-f-]{36}/[^/]+\.(pdf|jpe?g|png)$');
create policy "legajos-docentes: borrar" on storage.objects for delete to authenticated
  using (bucket_id = 'legajos-docentes' and public.is_direccion());
