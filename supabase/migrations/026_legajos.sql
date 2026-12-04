-- 026: Legajos de alumnos (reemplazan la pestaña Familias). Ver Legajos/BORRADOR_v1_legajos.md.
-- Datos sensibles (salud y documentos): solo Dirección y Preceptoría.

alter table familias.families add column code integer generated always as identity unique;
alter table familias.guardians
  add column nationality text check (length(nationality) <= 60),
  add column occupation  text check (length(occupation) <= 80),
  add column company     text check (length(company) <= 80),
  add column city        text check (length(city) <= 80),
  add column postal_code text check (length(postal_code) <= 12);

-- Parentesco y roles de cada responsable PARA CADA alumno. Sin fila valen los del tutor.
create table familias.student_guardians (
  student_id  uuid not null references public.students(id) on delete cascade,
  guardian_id uuid not null references familias.guardians(id) on delete cascade,
  relation    text not null check (length(trim(relation)) between 1 and 40),
  financial   boolean not null default false,
  emergency   boolean not null default false,
  can_pick_up boolean not null default false,
  primary key (student_id, guardian_id)
);

create table familias.student_records (
  student_id      uuid primary key references public.students(id) on delete cascade,
  dni             text check (dni ~ '^[0-9]{6,9}$'),
  birth_date      date,
  birth_place     text check (length(birth_place) <= 100),
  nationality     text check (length(nationality) <= 60),
  gender          text check (gender in ('F','M','X')),
  address         text check (length(address) <= 200),
  city            text check (length(city) <= 80),
  postal_code     text check (length(postal_code) <= 12),
  phone           text check (length(phone) <= 40),
  email           text check (length(email) <= 120),
  academic_status text not null default 'active' check (academic_status in ('active','suspended','transferred','graduated','archived')),
  start_date      date,
  prev_school     text check (length(prev_school) <= 120),
  prev_grade      text check (length(prev_grade) <= 40),
  prev_address    text check (length(prev_address) <= 200),
  prev_phone      text check (length(prev_phone) <= 40),
  file_status     text not null default 'draft' check (file_status in ('draft','review','observed','approved')),
  review_note     text check (length(review_note) <= 1000),
  reviewed_by     uuid references auth.users(id),
  reviewed_at     timestamptz,
  created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);

create table familias.student_health (
  student_id      uuid primary key references public.students(id) on delete cascade,
  coverage_type   text check (coverage_type in ('Medicina Prepaga','Obra Social','Hospital Público')),
  coverage_name   text check (length(coverage_name) <= 80),
  member_number   text check (length(member_number) <= 60),
  blood_type      text check (blood_type in ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  medical_center  text check (length(medical_center) <= 120),
  center_address  text check (length(center_address) <= 200),
  family_doctor   text check (length(family_doctor) <= 120),
  insurer_phone   text check (length(insurer_phone) <= 40),
  emergency_phone text check (length(emergency_phone) <= 40),
  allergies       text check (length(allergies) <= 1000),
  medication      text check (length(medication) <= 1000),
  special_needs   text check (length(special_needs) <= 1000),
  created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);

create table familias.authorized_pickups (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  first_name text not null check (length(trim(first_name)) between 1 and 80),
  last_name  text not null check (length(trim(last_name)) between 1 and 80),
  dni        text not null check (dni ~ '^[0-9]{6,9}$'),
  phone      text check (length(phone) <= 40),
  relation   text not null check (length(trim(relation)) between 1 and 40),
  valid_from date,
  valid_to   date,
  notes      text check (length(notes) <= 500),
  created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now(),
  check (valid_from is null or valid_to is null or valid_to >= valid_from)
);

-- Lista provisoria (la del relevamiento, sin "Datos Resp. Económico"). Se edita en Ajustes.
create table familias.document_types (
  key      text primary key default gen_random_uuid()::text,
  name     text not null check (length(trim(name)) between 1 and 80),
  required boolean not null default false,
  sort     integer not null default 100
);
insert into familias.document_types (key, name, required, sort) values
  ('dni_front','DNI del Alumno (Frente)',true,1), ('dni_back','DNI del Alumno (Dorso)',true,2),
  ('birth_cert','Partida de Nacimiento',true,3), ('image_permit','Permiso de Imagen',true,4),
  ('rules_signed','Reglamento Firmado',true,5), ('vaccines','Carnet de Vacunación',true,6),
  ('no_debt','Libre Deuda (Institución Anterior)',true,7), ('guardian_dni','DNI del Responsable',false,8),
  ('health_cert','Certificado de Salud',false,9), ('prev_report','Boletín de Calificaciones Ant.',false,10),
  ('prev_cert','Certificado de Escuela Anterior',false,11), ('photo','Foto Carnet',false,12),
  ('intl_cert','Certificados Internacionales',false,13), ('extra','Documentación Adicional',false,14),
  ('other','Otro',false,15);

create table familias.student_documents (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  type_key   text not null references familias.document_types(key),
  path       text not null unique,
  file_name  text not null check (length(file_name) between 1 and 200),
  created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now(),
  check (path like 's/' || student_id::text || '/%')
);
create index student_documents_student on familias.student_documents (student_id);

create trigger stamp before insert or update on familias.student_records    for each row execute function public.stamp_row();
create trigger stamp before insert or update on familias.student_health     for each row execute function public.stamp_row();
create trigger stamp before insert or update on familias.authorized_pickups for each row execute function public.stamp_row();
create trigger stamp before insert or update on familias.student_documents  for each row execute function public.stamp_row();

-- Completitud: campos obligatorios cargados y lista de pendientes (s = sección 0..4).
create or replace function familias._legajo(p_ids uuid[])
returns table (student_id uuid, done int, total int, pct int, pending jsonb, docs_done int, docs_total int, file_status text)
language sql stable security definer set search_path = familias, public as $$
  with st as (
    select s.id, r.dni, r.birth_date, r.start_date, coalesce(r.file_status, 'draft') fs, h.coverage_type, h.emergency_phone
    from public.students s
    left join familias.student_records r on r.student_id = s.id
    left join familias.student_health h on h.student_id = s.id
    where s.id = any(p_ids)
  ), g as (
    select fs.student_id sid, count(*) n,
           bool_and(coalesce(trim(gg.phone), '') <> '') phones,
           bool_or(coalesce(sg.emergency, gg.emergency)) emerg
    from familias.family_students fs
    join familias.guardians gg on gg.family_id = fs.family_id
    left join familias.student_guardians sg on sg.student_id = fs.student_id and sg.guardian_id = gg.id
    where fs.student_id = any(p_ids)
    group by fs.student_id
  ), chk as (
    select st.id sid, st.fs, c.s, c.label, c.ok, c.doc, c.ord
    from st left join g on g.sid = st.id
    cross join lateral (
      values (0, 'DNI del alumno', st.dni is not null, false, 1),
             (0, 'Fecha de nacimiento', st.birth_date is not null, false, 2),
             (0, 'Nombre', true, false, 0), (0, 'Apellido', true, false, 0),
             (1, 'Responsable del alumno', g.n is not null, false, 3),
             (1, 'Teléfono de los responsables', coalesce(g.phones, false), false, 4),
             (1, 'Contacto de emergencia', coalesce(g.emerg, false), false, 5),
             (2, 'Tipo de cobertura médica', st.coverage_type is not null, false, 6),
             (2, 'Teléfono de emergencia', coalesce(trim(st.emergency_phone), '') <> '', false, 7),
             (4, 'Curso', true, false, 200), (4, 'Fecha de inicio de clases', st.start_date is not null, false, 201)
      union all
      select 3, t.name, exists (select 1 from familias.student_documents d where d.student_id = st.id and d.type_key = t.key), true, 100 + t.sort
      from familias.document_types t where t.required
    ) c(s, label, ok, doc, ord)
  )
  select sid, count(*) filter (where ok)::int, count(*)::int,
         floor(100.0 * count(*) filter (where ok) / count(*))::int,
         coalesce(jsonb_agg(jsonb_build_object('s', s, 'label', label) order by ord) filter (where not ok), '[]'::jsonb),
         count(*) filter (where doc and ok)::int, count(*) filter (where doc)::int, min(fs)
  from chk group by sid
$$;

create or replace function familias.legajo_summary(p_ids uuid[])
returns table (student_id uuid, done int, total int, pct int, pending jsonb, docs_done int, docs_total int, file_status text)
language sql stable security definer set search_path = familias, public as $$
  select * from familias._legajo(p_ids) where familias.is_staff()
$$;

-- Borrador → En revisión (70 % o más) → Aprobado / Observado (solo Dirección).
create or replace function familias.record_guard() returns trigger
language plpgsql security definer set search_path = familias, public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    new.file_status := 'draft'; new.review_note := null; new.reviewed_by := null; new.reviewed_at := null;
    return new;
  end if;
  if new.student_id <> old.student_id then raise exception 'No se puede cambiar el alumno del legajo.'; end if;
  if new.file_status = old.file_status then
    new.review_note := old.review_note; new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
    return new;
  end if;
  if new.file_status = 'review' then
    if old.file_status not in ('draft','observed') then raise exception 'El legajo no está para enviar a revisión.'; end if;
    if (select l.pct from familias._legajo(array[new.student_id]) l) < 70 then
      raise exception 'Para enviar a revisión el legajo tiene que estar al 70 %% o más.';
    end if;
    new.reviewed_by := null; new.reviewed_at := null;
  elsif new.file_status in ('approved','observed') then
    if not public.is_direccion() then raise exception 'Solo Dirección aprueba u observa legajos.'; end if;
    if old.file_status <> 'review' then raise exception 'El legajo no está en revisión.'; end if;
    if new.file_status = 'observed' and coalesce(trim(new.review_note), '') = '' then raise exception 'Escribí la observación.'; end if;
    new.reviewed_by := auth.uid(); new.reviewed_at := now();
  end if;
  return new;
end $$;
create trigger guard before insert or update on familias.student_records
  for each row execute function familias.record_guard();

create or replace function familias.set_file_status(p_student uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría.'; end if;
  insert into familias.student_records (student_id) values (p_student) on conflict (student_id) do nothing;
  update familias.student_records set file_status = p_status, review_note = nullif(trim(p_note), '') where student_id = p_student;
end $$;

-- Historial de un legajo (Preceptoría no lee audit_log directamente).
create or replace function familias.legajo_history(p_student uuid)
returns table (at timestamptz, who text, table_name text, action text, fields text)
language sql stable security definer set search_path = familias, public as $$
  select l.at, coalesce(nullif(p.full_name, ''), l.user_email, 'Sistema'), l.table_name, l.action,
    case when l.action = 'UPDATE' then
      (select string_agg(k, ',' order by k) from jsonb_object_keys(l.new_data) k
        where (l.old_data->k) is distinct from (l.new_data->k) and k !~ '(_by|_at)$') end
  from public.audit_log l left join public.profiles p on p.id = l.user_id
  where familias.is_staff()
    and l.table_name in ('student_records','student_health','student_documents','authorized_pickups','student_guardians','family_students','guardians')
    and (coalesce(l.new_data, l.old_data)->>'student_id' = p_student::text
      or (l.table_name = 'guardians' and coalesce(l.new_data, l.old_data)->>'family_id' in
            (select family_id::text from familias.family_students where student_id = p_student)))
    and not (l.action = 'UPDATE' and not exists (select 1 from jsonb_object_keys(l.new_data) k
              where (l.old_data->k) is distinct from (l.new_data->k) and k !~ '(_by|_at)$'))
  order by l.at desc, l.id desc limit 200
$$;

-- Contactos para las docentes: ahora con los roles de cada alumno.
create or replace function familias.course_contacts(p_course text)
returns table (student_id uuid, guardian_id uuid, full_name text, relation text, phone text, phone2 text,
               emergency boolean, can_pick_up boolean)
language sql stable security definer set search_path = familias, public as $$
  select fs.student_id, g.id, g.last_name || ', ' || g.first_name, coalesce(sg.relation, g.relation), g.phone, g.phone2,
         coalesce(sg.emergency, g.emergency), coalesce(sg.can_pick_up, g.can_pick_up)
  from familias.family_students fs
  join public.students s on s.id = fs.student_id
  join familias.guardians g on g.family_id = fs.family_id
  left join familias.student_guardians sg on sg.student_id = fs.student_id and sg.guardian_id = g.id
  where s.course_id = p_course
    and (familias.is_staff() or public.can_view_course(p_course))
  order by s.last_name, s.first_name, 7 desc, g.last_name
$$;

create trigger audit after insert or update or delete on familias.student_guardians for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.student_records for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.student_health for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.authorized_pickups for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.student_documents for each row execute function public.audit();
alter table familias.student_guardians enable row level security;
revoke all on familias.student_guardians from anon, public;
grant select, insert, update, delete on familias.student_guardians to authenticated;
create policy student_guardians_all on familias.student_guardians for all to authenticated using (familias.is_staff()) with check (familias.is_staff());
alter table familias.student_records enable row level security;
revoke all on familias.student_records from anon, public;
grant select, insert, update, delete on familias.student_records to authenticated;
create policy student_records_all on familias.student_records for all to authenticated using (familias.is_staff()) with check (familias.is_staff());
alter table familias.student_health enable row level security;
revoke all on familias.student_health from anon, public;
grant select, insert, update, delete on familias.student_health to authenticated;
create policy student_health_all on familias.student_health for all to authenticated using (familias.is_staff()) with check (familias.is_staff());
alter table familias.authorized_pickups enable row level security;
revoke all on familias.authorized_pickups from anon, public;
grant select, insert, update, delete on familias.authorized_pickups to authenticated;
create policy authorized_pickups_all on familias.authorized_pickups for all to authenticated using (familias.is_staff()) with check (familias.is_staff());
alter table familias.document_types enable row level security;
revoke all on familias.document_types from anon, public;
grant select, insert, update, delete on familias.document_types to authenticated;
alter table familias.student_documents enable row level security;
revoke all on familias.student_documents from anon, public;
grant select, insert, update, delete on familias.student_documents to authenticated;
create policy student_documents_all on familias.student_documents for all to authenticated using (familias.is_staff()) with check (familias.is_staff());
create policy doctypes_select on familias.document_types for select to authenticated using (familias.is_staff());
create policy doctypes_write on familias.document_types for all to authenticated
  using (public.is_direccion()) with check (public.is_direccion());

revoke execute on function familias._legajo(uuid[]), familias.record_guard() from anon, public, authenticated;
revoke execute on function familias.legajo_summary(uuid[]), familias.set_file_status(uuid, text, text), familias.legajo_history(uuid) from anon, public;
grant execute on function familias.legajo_summary(uuid[]), familias.set_file_status(uuid, text, text), familias.legajo_history(uuid) to authenticated;

-- Archivos: bucket privado, solo Dirección y Preceptoría.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('legajos', 'legajos', false, 10485760, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy "legajos: leer" on storage.objects for select to authenticated using (bucket_id = 'legajos' and familias.is_staff());
create policy "legajos: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'legajos' and familias.is_staff() and name ~* '^s/[0-9a-f-]{36}/[^/]+\.(pdf|jpe?g|png)$');
create policy "legajos: borrar" on storage.objects for delete to authenticated using (bucket_id = 'legajos' and familias.is_staff());

-- Registro de cambios (023/024): las tablas nuevas van al área Families.
create or replace function public.audit_feed(p_limit int default 100, p_offset int default 0,
  p_user uuid default null, p_area text default null, p_people_only boolean default true)
returns table (id bigint, at timestamptz, who text, action text, table_name text, area text,
               place text, item text, changes jsonb)
language sql stable security definer set search_path = public, familias, planificacion as $$
  with base as (
    select l.*, coalesce(l.new_data, l.old_data) d,
      case when l.table_name in ('profiles','course_access') then 'admin'
           when l.table_name in ('families','guardians','family_students','attendance','monthly_reports','settings','days_off',
                                 'events','conversations','invites','email_queue',
                                 'student_guardians','student_records','student_health','authorized_pickups','student_documents') then 'fam'
           when l.table_name in ('units','timetables','week_plans','print_jobs') then 'plan'
           else 'eval' end ar
    from public.audit_log l
    where coalesce(public.my_role() = 'direccion', false)
      and (p_user is null or l.user_id = p_user)
      and (not p_people_only or l.user_id is not null)
  ), pick as (
    select * from base b where p_area is null or b.ar = p_area
    order by b.at desc, b.id desc limit greatest(1, least(p_limit, 500)) offset greatest(p_offset, 0)
  ), r as (
    select p.*,
      case p.table_name when 'assessments' then (p.d->>'id')::uuid
                        when 'assessment_scores' then (p.d->>'assessment_id')::uuid
                        when 'assessment_items' then (p.d->>'assessment_id')::uuid
                        when 'item_scores' then (select ai.assessment_id from public.assessment_items ai where ai.id = (p.d->>'item_id')::uuid) end a_id,
      case when p.table_name = 'students' then (p.d->>'id')::uuid
           when p.d ? 'student_id' then (p.d->>'student_id')::uuid
           when p.table_name in ('families','guardians') then
             (select fs.student_id from familias.family_students fs
               where fs.family_id = (case when p.table_name = 'families' then p.d->>'id' else p.d->>'family_id' end)::uuid limit 1) end s_id
    from pick p
  )
  select r.id, r.at,
    coalesce(nullif(pr.full_name, ''), r.user_email, 'Sistema'),
    r.action, r.table_name, r.ar,
    -- Dónde
    concat_ws(' · ', c.name,
      case r.table_name
        when 'assessments' then 'Evaluaciones' when 'assessment_scores' then 'Evaluaciones' when 'assessment_items' then 'Evaluaciones'
        when 'item_scores' then 'Evaluaciones' when 'term_grades' then 'Notas del Trimestre' when 'students' then 'Alumnos'
        when 'report_marks' then 'Report Cards' when 'report_comments' then 'Report Cards'
        when 'profiles' then 'Usuarios' when 'course_access' then 'Usuarios (cursos asignados)'
        when 'attendance' then 'Asistencia' when 'days_off' then 'Asistencia (días sin clase)' when 'settings' then 'Ajustes'
        when 'families' then 'Familias' when 'guardians' then 'Familias' when 'family_students' then 'Familias'
        when 'monthly_reports' then 'Informes mensuales' when 'events' then 'Calendario' when 'conversations' then 'Mensajes'
        when 'invites' then 'App familias' when 'email_queue' then 'Envíos por mail'
        when 'units' then 'Unidades' when 'week_plans' then 'Planificación semanal' when 'timetables' then 'Horarios'
        when 'print_jobs' then 'Impresión'
        when 'student_records' then 'Legajos' when 'student_health' then 'Legajos (salud)' when 'student_documents' then 'Legajos (documentos)'
        when 'authorized_pickups' then 'Legajos (retiro)' when 'student_guardians' then 'Legajos (responsables)' else r.table_name end),
    -- Qué
    case r.table_name
      when 'assessments' then concat_ws(' · ', sub.name, 'T' || (r.d->>'term'), r.d->>'name')
      when 'assessment_scores' then concat_ws(' · ', s.full_name, coalesce(a.name, '(evaluación borrada)'), sub.name)
      when 'item_scores' then concat_ws(' · ', s.full_name, a.name, 'ítem ' || (select ai.name from public.assessment_items ai where ai.id = (r.d->>'item_id')::uuid))
      when 'assessment_items' then concat_ws(' · ', a.name, 'ítem ' || (r.d->>'name'))
      when 'term_grades' then concat_ws(' · ', s.full_name, sub.name, 'T' || (r.d->>'term'))
      when 'students' then coalesce(s.full_name, concat_ws(', ', r.d->>'last_name', r.d->>'first_name'))
      when 'report_marks' then concat_ws(' · ', s.full_name, 'T' || (r.d->>'term'),
                                         left((select rd.text from public.report_descriptors rd where rd.id = r.d->>'descriptor_id'), 80))
      when 'report_comments' then concat_ws(' · ', s.full_name, 'comentario T' || (r.d->>'term'))
      when 'profiles' then coalesce(nullif(r.d->>'full_name', ''), r.d->>'email')
      when 'course_access' then (select coalesce(nullif(x.full_name, ''), x.email) from public.profiles x where x.id = (r.d->>'user_id')::uuid)
      when 'attendance' then concat_ws(' · ', s.full_name, to_char((r.d->>'date')::date, 'DD/MM/YYYY'))
      when 'days_off' then concat_ws(' · ', to_char((r.d->>'date')::date, 'DD/MM/YYYY'), r.d->>'reason')
      when 'settings' then 'Cómputo de faltas y envíos'
      when 'families' then 'Familia ' || (r.d->>'name')
      when 'guardians' then concat_ws(' ', r.d->>'first_name', r.d->>'last_name')
                            || coalesce(' (familia ' || (select f.name from familias.families f where f.id = (r.d->>'family_id')::uuid) || ')', '')
      when 'family_students' then concat_ws(' · ', 'Familia ' || (select f.name from familias.families f where f.id = (r.d->>'family_id')::uuid), s.full_name)
      when 'monthly_reports' then concat_ws(' · ', s.full_name, familias._mes((r.d->>'month')::date))
      when 'events' then r.d->>'title'
      when 'conversations' then r.d->>'subject'
      when 'invites' then r.d->>'email'
      when 'email_queue' then r.d->>'email'
      when 'units' then concat_ws(' · ', r.d->>'grade', r.d->>'title')
      when 'week_plans' then concat_ws(' · ', (select u.grade || ' · ' || u.title from planificacion.units u where u.id = (r.d->>'unit_id')::uuid), 'semana ' || (r.d->>'week'))
      when 'timetables' then 'Horario ' || (r.d->>'grade')
      when 'student_records' then s.full_name
      when 'student_health' then s.full_name
      when 'student_documents' then concat_ws(' · ', s.full_name, r.d->>'file_name')
      when 'authorized_pickups' then concat_ws(' · ', s.full_name, (r.d->>'last_name') || ', ' || (r.d->>'first_name'))
      when 'student_guardians' then s.full_name
      else null end,
    -- Qué cambió: en una modificación, los campos distintos (antes → después); al crear/borrar, los valores principales.
    case when r.action = 'UPDATE' then
      (select coalesce(jsonb_agg(jsonb_build_object('f', k,
                'a', case when k in ('data','attachments','objectives','contents','description') then null else r.old_data->k end,
                'b', case when k in ('data','attachments','objectives','contents','description') then null else r.new_data->k end,
                'big', k in ('data','attachments','objectives','contents','description')) order by k), '[]'::jsonb)
       from jsonb_object_keys(r.new_data) k
       where (r.old_data->k) is distinct from (r.new_data->k)
         and not (k ~ '(_by|_at|_id)$' or k in ('id','snapshot','attempts','version') or (r.table_name = 'students' and k = 'full_name')))
    else
      (select coalesce(jsonb_agg(jsonb_build_object('f', k, case when r.action = 'DELETE' then 'a' else 'b' end, r.d->k) order by k), '[]'::jsonb)
       from jsonb_object_keys(r.d) k
       where k in ('score','recovery_score','theme','points','mark','comment','status','justified','reason','role','active','can_edit',
                   'date','max_points','starts_at','email','relation','configured','review_status','observation')
         and r.d->k is not null and r.d->>k <> '')
    end
  from r
  left join public.profiles pr on pr.id = r.user_id
  left join public.assessments a on a.id = r.a_id
  left join public.students s on s.id = r.s_id
  left join public.courses c on c.id = coalesce(a.course_id, s.course_id, r.d->>'course_id')
  left join public.subjects sub on sub.id = coalesce(a.subject_id::text, r.d->>'subject_id')
  order by r.at desc, r.id desc
$$;
