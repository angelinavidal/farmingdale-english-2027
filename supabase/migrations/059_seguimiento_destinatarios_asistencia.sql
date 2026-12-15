-- 059 · Agregar destinatarios a un mensaje, seguimiento de mensajes marcados y asistencia por nivel.

-- ============================================================
-- A. Sumar personal del colegio a una conversación: quien se agrega ve todo el hilo.
-- ============================================================
create or replace function familias.add_staff(p_conv uuid, p_staff uuid[]) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare c familias.conversations; r text := public.my_role(); n integer;
begin
  if r is null or r not in ('direccion', 'preceptoria', 'docente') then
    raise exception 'Solo el personal del colegio puede agregar destinatarios.'; end if;
  if not familias.can_see_conversation(p_conv) then raise exception 'No podés ver esta conversación.'; end if;
  select * into c from familias.conversations where id = p_conv;
  if c.kind <> 'direct' then raise exception 'A un comunicado no se le agregan destinatarios.'; end if;
  insert into familias.conv_staff (conversation_id, user_id)
  select p_conv, d.user_id from familias.staff_directory() d where d.user_id = any(coalesce(p_staff, '{}'))
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ============================================================
-- B. Seguimiento: queda abierto, con notas, hasta que Dirección lo cierra.
-- ============================================================
alter table familias.message_flags drop constraint if exists message_flags_status_check;
alter table familias.message_flags add constraint message_flags_status_check
  check (status in ('pendiente', 'sin_problema', 'seguimiento', 'cerrado'));

create table if not exists familias.flag_notes (
  id         uuid primary key default gen_random_uuid(),
  flag_id    uuid not null references familias.message_flags(id) on delete cascade,
  note       text not null check (length(btrim(note)) between 1 and 1000),
  created_by uuid references auth.users(id) on delete set null,
  author     text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists flag_notes_flag on familias.flag_notes (flag_id, created_at);
create index if not exists flag_notes_by on familias.flag_notes (created_by);
alter table familias.flag_notes enable row level security;
revoke all on familias.flag_notes from anon, authenticated;
grant select on familias.flag_notes to authenticated;
create policy flag_notes_select on familias.flag_notes for select to authenticated
  using ((select public.my_role()) = 'direccion');

create or replace function familias.add_flag_note(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if public.my_role() is distinct from 'direccion' then raise exception 'Solo Dirección escribe el seguimiento.'; end if;
  if coalesce(btrim(p_note), '') = '' then raise exception 'Escribí la nota.'; end if;
  if not exists (select 1 from familias.message_flags where id = p_id and status = 'seguimiento') then
    raise exception 'Ese mensaje no está en seguimiento.'; end if;
  insert into familias.flag_notes (flag_id, note, created_by, author)
  values (p_id, left(btrim(p_note), 1000), auth.uid(), familias._name(auth.uid()));
end $$;

create or replace function familias.review_flag(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = familias, public as $$
declare v_note text := nullif(left(btrim(coalesce(p_note, '')), 1000), '');
begin
  if public.my_role() is distinct from 'direccion' then raise exception 'Solo Dirección revisa los mensajes marcados.'; end if;
  if p_status not in ('pendiente', 'sin_problema', 'seguimiento', 'cerrado') then raise exception 'Estado no válido.'; end if;
  update familias.message_flags
     set status = p_status,
         review_note = case when p_status = 'cerrado' then review_note else v_note end,
         reviewed_by = case when p_status = 'pendiente' then null else auth.uid() end,
         reviewed_at = case when p_status = 'pendiente' then null else now() end
   where id = p_id;
  if not found then raise exception 'No encontramos esa marca.'; end if;
  if p_status = 'cerrado' and v_note is not null then
    insert into familias.flag_notes (flag_id, note, created_by, author)
    values (p_id, v_note, auth.uid(), familias._name(auth.uid()));
  end if;
end $$;

-- Sin "ver los revisados" el panel trae lo pendiente y los seguimientos abiertos.
create or replace function familias.flagged_messages(p_all boolean default false)
returns table (id uuid, message_id uuid, conversation_id uuid, subject text, title text, student_name text,
               author_name text, from_family boolean, body text, send_at timestamptz,
               source text, category text, severity text, reason text, flagged_by_name text,
               status text, review_note text, reviewed_by_name text, reviewed_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = familias, public as $$
  select f.id, f.message_id, f.conversation_id, c.subject,
         case when c.kind = 'announcement' then 'Comunicado'
              when c.family_id is null then 'Mensaje interno'
              else 'Familia ' || coalesce((select fa.name from familias.families fa where fa.id = c.family_id), '') end,
         (select st.full_name from public.students st where st.id = c.student_id),
         familias._name(m.author_id),
         coalesce((select p.role from public.profiles p where p.id = m.author_id), 'familia') = 'familia',
         left(m.body, 600), m.send_at,
         f.source, f.category, f.severity, f.reason, familias._name(f.flagged_by),
         f.status, f.review_note, familias._name(f.reviewed_by), f.reviewed_at, f.created_at
  from familias.message_flags f
  join familias.messages m on m.id = f.message_id
  join familias.conversations c on c.id = f.conversation_id
  where public.my_role() = 'direccion' and (p_all or f.status in ('pendiente', 'seguimiento'))
  order by (f.status = 'pendiente') desc, (f.status = 'seguimiento') desc, (f.severity = 'alta') desc, f.created_at desc
  limit 300
$$;

drop trigger if exists audit on familias.flag_notes;
create trigger audit after insert or update or delete on familias.flag_notes
  for each row execute function public.audit();

revoke execute on function familias.add_staff(uuid, uuid[]), familias.add_flag_note(uuid, text) from public, anon;
grant execute on function familias.add_staff(uuid, uuid[]), familias.add_flag_note(uuid, text) to authenticated;

-- ============================================================
-- C. Asistencia: en Jardín y Primaria la toman las docentes del curso; Preceptoría, solo en Secundaria.
-- ============================================================
create or replace function familias.can_take_attendance(p_course text) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select case public.my_role()
    when 'direccion' then true
    when 'preceptoria' then exists (select 1 from public.courses c where c.id = p_course and c.stage = 'secundaria')
    when 'docente' then exists (select 1 from public.courses c join public.course_access a on a.course_id = c.id
                                 where c.id = p_course and c.stage in ('jardin', 'primaria')
                                   and a.user_id = auth.uid() and a.can_edit)
    else false end
$$;
revoke execute on function familias.can_take_attendance(text) from public, anon;
grant execute on function familias.can_take_attendance(text) to authenticated;

drop policy if exists att_write on familias.attendance;
create policy att_insert on familias.attendance for insert to authenticated
  with check (familias.can_take_attendance(public.student_course(student_id)));
create policy att_update on familias.attendance for update to authenticated
  using (familias.can_take_attendance(public.student_course(student_id)))
  with check (familias.can_take_attendance(public.student_course(student_id)));
create policy att_delete on familias.attendance for delete to authenticated
  using (familias.can_take_attendance(public.student_course(student_id)));

drop policy if exists attdays_write on familias.attendance_days;
create policy attdays_insert on familias.attendance_days for insert to authenticated
  with check (familias.can_take_attendance(course_id));
create policy attdays_update on familias.attendance_days for update to authenticated
  using (familias.can_take_attendance(course_id)) with check (familias.can_take_attendance(course_id));
create policy attdays_delete on familias.attendance_days for delete to authenticated
  using (familias.can_take_attendance(course_id));
