-- 045: restricciones de comunicación con un responsable (situaciones legales o padres separados).
-- Se cargan en Legajos → Responsables, por alumno y responsable, y las cumple la base:
--   · separate  ("Por separado"): recibe todo, en conversaciones aparte; no ve lo que contesta el otro.
--   · info_only ("Solo informativo"): comunicados, informes y portal; sin mensajes individuales ni escribir.
--   · none      ("Sin comunicación"): nada de ese alumno (mensajes, historial, comunicados, informes, portal, invitación).
-- Solo Dirección las carga o levanta; Dirección y Preceptoría ven el motivo; las docentes solo "no disponible".
-- Si dos responsables comparten la cuenta, vale la más estricta.

create table familias.guardian_restrictions (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.students(id) on delete cascade,
  guardian_id uuid not null references familias.guardians(id) on delete cascade,
  level       text not null check (level in ('separate','info_only','none')),
  reason      text not null check (length(trim(reason)) between 1 and 1000),
  valid_from  date not null,
  valid_to    date,
  doc_path    text,
  doc_name    text check (length(doc_name) <= 200),
  ended_at    timestamptz,
  ended_by    uuid references auth.users(id),
  created_by  uuid references auth.users(id), created_at timestamptz not null default now(),
  updated_by  uuid references auth.users(id), updated_at timestamptz not null default now(),
  check (valid_to is null or valid_to >= valid_from),
  check (doc_path is null or doc_path like 's/' || student_id::text || '/restr-%')
);
create unique index guardian_restrictions_one on familias.guardian_restrictions (student_id, guardian_id) where ended_at is null;
create index guardian_restrictions_guardian on familias.guardian_restrictions (guardian_id) where ended_at is null;
create trigger stamp before insert or update on familias.guardian_restrictions for each row execute function public.stamp_row();
create trigger audit after insert or update or delete on familias.guardian_restrictions for each row execute function public.audit();

alter table familias.guardian_restrictions enable row level security;
revoke all on familias.guardian_restrictions from anon, public, authenticated;
grant select on familias.guardian_restrictions to authenticated;   -- se escribe solo con set_restriction
create policy restr_select on familias.guardian_restrictions for select to authenticated using (familias.is_staff());
create policy dir_scope on familias.guardian_restrictions as restrictive for all to authenticated
  using (not public.dir_scoped() or public.dir_in_scope(public.student_course(student_id)));

-- El respaldo (archivos restr-…) lo sube y borra solo Dirección.
create policy "legajos: respaldo de restricción (subir)" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'legajos' or name not like 's/%/restr-%' or public.is_direccion());
create policy "legajos: respaldo de restricción (borrar)" on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'legajos' or name not like 's/%/restr-%' or public.is_direccion());

-- Marca de las conversaciones de informes compartidos (las ve quien tiene "Solo informativo").
alter table familias.conversations add column if not exists is_report boolean not null default false;
update familias.conversations c set is_report = true
 where c.kind = 'direct' and c.subject like 'Informe de %' and exists (
   select 1 from familias.messages m where m.conversation_id = c.id and m.attachments @> '[{"kind":"report"}]');

-- ============================================================
-- Reglas
-- ============================================================
create or replace function familias._today() returns date
language sql stable set search_path = familias as $$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

-- Restricción vigente de un responsable sobre un alumno (la más estricta de los que comparten su cuenta).
create or replace function familias.restriction_of(p_guardian uuid, p_student uuid) returns text
language sql stable security definer set search_path = familias, public as $$
  select coalesce((
    select r.level
    from familias.guardians me
    join familias.guardians g on g.id = me.id or g.user_id = me.user_id
    join familias.guardian_restrictions r on r.guardian_id = g.id and r.student_id = p_student and r.ended_at is null
    where me.id = p_guardian and r.valid_from <= familias._today() and (r.valid_to is null or r.valid_to >= familias._today())
    order by case r.level when 'none' then 1 when 'info_only' then 2 else 3 end
    limit 1), 'normal')
$$;

-- ¿La familia se comunica por separado (sobre ese alumno, o sobre cualquiera si es null)?
create or replace function familias.is_separated(p_family uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select exists (
    select 1 from familias.guardians g join familias.family_students fs on fs.family_id = g.family_id
    where g.family_id = p_family and (p_student is null or fs.student_id = p_student)
      and familias.restriction_of(g.id, fs.student_id) = 'separate')
$$;

-- ¿Puede ese responsable recibir un mensaje individual (o un informe) sobre ese alumno / la familia?
create or replace function familias.guardian_gets(p_guardian uuid, p_family uuid, p_student uuid, p_report boolean default false) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select case
    when p_student is not null then
      (select r <> 'none' and (r <> 'info_only' or p_report) from familias.restriction_of(p_guardian, p_student) r)
    else coalesce((select bool_or(familias.restriction_of(p_guardian, fs.student_id) not in ('none','info_only'))
                   from familias.family_students fs where fs.family_id = p_family), true)
  end
$$;

-- ¿Esa conversación directa le llega a ese responsable?
create or replace function familias.conv_reaches(c familias.conversations, p_guardian uuid) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select c.kind = 'direct'
     and exists (select 1 from familias.guardians g where g.id = p_guardian and g.family_id = c.family_id)
     and (c.guardian_ids is null or p_guardian = any(c.guardian_ids))
     and familias.guardian_gets(p_guardian, c.family_id, c.student_id, c.is_report)
     -- Una conversación de toda la familia, sin alumno, no la ve quien está sin comunicación por alguno de los hijos.
     and (c.student_id is not null or c.guardian_ids is not null or not exists (
           select 1 from familias.family_students fs where fs.family_id = c.family_id
             and familias.restriction_of(p_guardian, fs.student_id) = 'none'))
$$;

create or replace function familias.conv_family_users(p_conv uuid) returns uuid[]
language sql stable security definer set search_path = familias, public as $$
  select coalesce(array_agg(distinct g.user_id), '{}')
  from familias.conversations c
  join familias.guardians g on g.family_id = c.family_id and g.user_id is not null
  join public.profiles p on p.id = g.user_id and p.role = 'familia'
  where c.id = p_conv and familias.conv_reaches(c, g.id)
$$;

create or replace function familias.can_see_conversation(p_conv uuid) returns boolean
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; r text := public.my_role();
begin
  select * into c from familias.conversations where id = p_conv;
  if c.id is null or r is null then return false; end if;
  if r = 'direccion' then return true; end if;
  if r = 'familia' then
    if c.kind = 'direct' then
      return exists (select 1 from familias.guardians g where g.user_id = auth.uid() and familias.conv_reaches(c, g.id));
    end if;
    return (c.audience is null or c.audience && array(select familias.my_courses()))
       and exists (select 1 from familias.messages m where m.conversation_id = c.id and m.status <> 'draft' and m.send_at <= now());
  end if;
  -- Personal: solo si está entre los destinatarios (o la escribió).
  return c.created_by = auth.uid()
      or exists (select 1 from familias.conv_staff s where s.conversation_id = c.id and s.user_id = auth.uid());
end $$;

-- Por qué no se puede escribir en una conversación con una familia (null = se puede):
--   'nobody' = ya no le llega a nadie; 'shared' = la comparten responsables que ahora van por separado.
create or replace function familias.conv_block(p_conv uuid) returns text
language sql stable security definer set search_path = familias, public as $$
  select case
    when c.kind <> 'direct' or c.family_id is null then null
    when not exists (select 1 from familias.guardians g where g.family_id = c.family_id) then null
    when t.n = 0 then 'nobody'
    when t.n > 1 and familias.is_separated(c.family_id, c.student_id) then 'shared'
  end
  from familias.conversations c,
       lateral (select count(*) n from familias.guardians g where g.family_id = c.family_id and familias.conv_reaches(c, g.id)) t
  where c.id = p_conv
$$;

create or replace function familias.can_post(p_conv uuid) returns boolean
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; r text := public.my_role();
begin
  if not familias.can_see_conversation(p_conv) or r = 'consulta' then return false; end if;
  select * into c from familias.conversations where id = p_conv;
  if c.kind = 'announcement' then return r = 'direccion' or c.created_by = auth.uid(); end if;
  if familias.conv_block(p_conv) is not null then return false; end if;
  if r = 'familia' then
    return exists (select 1 from familias.guardians g where g.user_id = auth.uid() and familias.conv_reaches(c, g.id)
                   and (c.student_id is null or familias.restriction_of(g.id, c.student_id) <> 'info_only'));
  end if;
  return true;
end $$;

-- Un borrador o programado tampoco sale si la conversación quedó bloqueada.
create or replace function familias.publish_message(p_msg uuid, p_send_at timestamptz default null) returns void
language plpgsql security definer set search_path = familias, public as $$
declare m familias.messages;
begin
  select * into m from familias.messages where id = p_msg;
  if m.id is null or m.author_id is distinct from auth.uid() or m.status = 'sent' then raise exception 'No se puede enviar este mensaje.'; end if;
  if not familias.can_post(m.conversation_id) then raise exception 'No se puede enviar: hay una restricción en el legajo. Escribí un mensaje nuevo.'; end if;
  update familias.messages set
    status = case when p_send_at is not null and p_send_at > now() + interval '1 minute' then 'scheduled' else 'sent' end,
    send_at = case when p_send_at is not null and p_send_at > now() + interval '1 minute' then p_send_at else now() end
  where id = p_msg;
  perform familias._notify_message(p_msg);
end $$;

-- Portal: la familia no ve nada de un alumno sobre el que está "Sin comunicación".
create or replace function familias.my_students() returns setof uuid
language sql stable security definer set search_path = familias, public as $$
  select distinct fs.student_id
  from familias.guardians g
  join familias.family_students fs on fs.family_id = g.family_id
  where g.user_id = auth.uid() and coalesce(public.my_role() = 'familia', false)
    and familias.restriction_of(g.id, fs.student_id) <> 'none'
$$;

create or replace function familias._family_users_of(p_courses text[]) returns uuid[]
language sql stable security definer set search_path = familias, public as $$
  select coalesce(array_agg(distinct g.user_id), '{}')
  from familias.guardians g join familias.family_students fs on fs.family_id = g.family_id
  join public.students s on s.id = fs.student_id and s.active
  join public.profiles p on p.id = g.user_id and p.role = 'familia' and p.active
  where g.user_id is not null and (p_courses is null or s.course_id = any(p_courses))
    and familias.restriction_of(g.id, s.id) <> 'none'
$$;

create or replace function familias.report_recipients(p_student uuid)
returns table (guardian_id uuid, to_name text, email text)
language sql stable security definer set search_path = familias, public as $$
  select distinct on (lower(g.email)) g.id, g.first_name || ' ' || g.last_name, lower(g.email)
  from familias.family_students fs
  join familias.guardians g on g.family_id = fs.family_id
  where fs.student_id = p_student and g.receives_reports and g.email is not null
    and familias.restriction_of(g.id, p_student) <> 'none'
  order by lower(g.email), g.created_at
$$;

-- ============================================================
-- Escribir
-- ============================================================
create or replace function familias.start_conversation(p_subject text, p_body text, p_family uuid default null, p_student uuid default null,
  p_staff uuid[] default '{}', p_attachments jsonb default '[]', p_send_at timestamptz default null, p_draft boolean default false,
  p_guardians uuid[] default null) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare r text := public.my_role(); v_conv uuid; v_first uuid; u uuid; g uuid; v_staff uuid[] := coalesce(p_staff, '{}');
  v_guard uuid[]; v_ok uuid[]; v_sets jsonb := '[]'; v_set jsonb;
begin
  if r = 'familia' then
    if p_family is null then select f into p_family from familias.my_family_ids() f limit 1; end if;
    if p_family is null or p_family not in (select familias.my_family_ids()) then raise exception 'Familia inválida.'; end if;
    if cardinality(v_staff) = 0 then raise exception 'Elegí a quién del colegio le escribís.'; end if;
    if p_guardians is not null then raise exception 'La familia no elige tutores.'; end if;
    foreach u in array v_staff loop
      if not exists (select 1 from public.profiles p where p.id = u and p.active
                     and (p.role in ('direccion','preceptoria')
                          or (p.role = 'docente' and exists (select 1 from public.course_access a where a.user_id = u and a.course_id = any(familias.family_courses(p_family)))))) then
        raise exception 'Solo podés escribirle a Dirección, Preceptoría o a las docentes de tus hijos.';
      end if;
    end loop;
    -- Si en la familia hay alguna restricción, lo que escribe un responsable lo ve solo él (y el colegio).
    v_ok := array(select x.id from familias.guardians x where x.family_id = p_family and x.user_id = auth.uid()
                  and familias.guardian_gets(x.id, p_family, p_student, false));
    if cardinality(v_ok) = 0 then raise exception 'Tu cuenta no puede enviar mensajes. Consultá con el colegio.'; end if;
    if exists (select 1 from familias.guardians x join familias.family_students fs on fs.family_id = x.family_id
               where x.family_id = p_family and familias.restriction_of(x.id, fs.student_id) <> 'normal') then
      v_guard := v_ok;
    end if;
    v_sets := jsonb_build_array(to_jsonb(v_guard));
  elsif r in ('direccion','preceptoria','docente') then
    if p_family is not null then
      if not exists (select 1 from familias.families where id = p_family) then raise exception 'Familia inválida.'; end if;
      if r = 'docente' and not (familias.family_courses(p_family) && familias.teach_courses(false)) then
        raise exception 'Solo podés escribirle a las familias de tus cursos.';
      end if;
    end if;
    foreach u in array v_staff loop
      if not familias.is_member_staff(u) then raise exception 'Destinatario inválido.'; end if;
    end loop;
    if p_family is null and cardinality(array_remove(v_staff, auth.uid())) = 0 then raise exception 'Elegí al menos un destinatario.'; end if;
    v_staff := array_append(v_staff, auth.uid());
    if p_guardians is not null then
      if p_family is null then raise exception 'Elegí la familia de esos tutores.'; end if;
      v_guard := array(select distinct x from unnest(p_guardians) x where x is not null);
      if cardinality(v_guard) = 0 then raise exception 'Elegí al menos un tutor de la familia.'; end if;
      if exists (select 1 from unnest(v_guard) x where not exists (select 1 from familias.guardians gg where gg.id = x and gg.family_id = p_family)) then
        raise exception 'Ese tutor no es de la familia.';
      end if;
      if exists (select 1 from unnest(v_guard) x where not familias.guardian_gets(x, p_family, p_student, false)) then
        raise exception 'A ese responsable no se le pueden mandar mensajes (restricción en el legajo).';
      end if;
    end if;
    if p_family is not null and exists (select 1 from familias.guardians where family_id = p_family) then
      v_ok := array(select x.id from familias.guardians x where x.family_id = p_family
                    and (v_guard is null or x.id = any(v_guard)) and familias.guardian_gets(x.id, p_family, p_student, false));
      if cardinality(v_ok) = 0 then raise exception 'Ningún responsable de esa familia puede recibir este mensaje (restricción en el legajo).'; end if;
      if familias.is_separated(p_family, p_student) then
        foreach g in array v_ok loop v_sets := v_sets || jsonb_build_array(jsonb_build_array(g)); end loop;
      else
        -- Si le llega a todos los tutores, queda para toda la familia.
        if not exists (select 1 from familias.guardians x where x.family_id = p_family and not x.id = any(v_ok)) then v_ok := null; end if;
        v_sets := jsonb_build_array(to_jsonb(v_ok));
      end if;
    else
      v_sets := jsonb_build_array(null::jsonb);
    end if;
  else raise exception 'No tenés permiso para escribir mensajes.';
  end if;
  if p_student is not null and (p_family is null or not exists (select 1 from familias.family_students where family_id = p_family and student_id = p_student)) then
    raise exception 'El alumno no es de esa familia.';
  end if;
  perform familias.check_attachments(p_attachments, p_family);
  for v_set in select value from jsonb_array_elements(v_sets) loop
    insert into familias.conversations (kind, subject, family_id, student_id, to_school, created_by, guardian_ids)
    values ('direct', trim(p_subject), p_family, p_student, false, auth.uid(),
            case when jsonb_typeof(v_set) = 'array' then array(select x::uuid from jsonb_array_elements_text(v_set) x) end)
    returning id into v_conv;
    insert into familias.conv_staff (conversation_id, user_id) select distinct v_conv, x from unnest(v_staff) x on conflict do nothing;
    perform familias._add_message(v_conv, p_body, p_attachments, p_send_at, p_draft);
    v_first := coalesce(v_first, v_conv);
  end loop;
  return v_first;
end $$;

-- Informe compartido: nunca a quien está "Sin comunicación"; por separado, uno por responsable.
create or replace function familias._share_report(p_report uuid, p_author uuid) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare rep familias.monthly_reports; st public.students; f uuid; v_conv uuid; n int := 0; mes text; dep text;
  v_ok uuid[]; v_sets jsonb; v_set jsonb; g uuid;
begin
  select * into rep from familias.monthly_reports where id = p_report;
  if rep.id is null or rep.status <> 'Approved' then return 0; end if;
  select * into st from public.students where id = rep.student_id;
  mes := familias._mes(rep.month);
  dep := case when rep.department = 'es' then ' (Castellano)' else ' (Inglés)' end;
  for f in select family_id from familias.family_students where student_id = rep.student_id loop
    v_ok := array(select x.id from familias.guardians x where x.family_id = f and familias.guardian_gets(x.id, f, st.id, true));
    v_sets := '[]';
    if not exists (select 1 from familias.guardians where family_id = f) then
      v_sets := jsonb_build_array(null::jsonb);
    elsif cardinality(v_ok) > 0 and familias.is_separated(f, st.id) then
      foreach g in array v_ok loop v_sets := v_sets || jsonb_build_array(jsonb_build_array(g)); end loop;
    elsif cardinality(v_ok) > 0 then
      if not exists (select 1 from familias.guardians x where x.family_id = f and not x.id = any(v_ok)) then v_ok := null; end if;
      v_sets := jsonb_build_array(to_jsonb(v_ok));
    end if;
    for v_set in select value from jsonb_array_elements(v_sets) loop
      insert into familias.conversations (kind, subject, family_id, student_id, created_by, is_report, guardian_ids)
      values ('direct', 'Informe de ' || mes || dep || ' · ' || st.full_name, f, st.id, p_author, true,
              case when jsonb_typeof(v_set) = 'array' then array(select x::uuid from jsonb_array_elements_text(v_set) x) end)
      returning id into v_conv;
      if p_author is not null then insert into familias.conv_staff values (v_conv, p_author) on conflict do nothing; end if;
      insert into familias.messages (conversation_id, author_id, body, attachments, notified)
      values (v_conv, p_author, 'Les compartimos el informe mensual' || dep || ' de ' || mes || ' de ' || st.first_name || '.',
              jsonb_build_array(jsonb_build_object('kind', 'report', 'student_id', st.id, 'month', rep.month, 'department', rep.department, 'student_name', st.full_name)), true);
    end loop;
    if jsonb_array_length(v_sets) > 0 then n := n + 1; end if;
  end loop;
  if n > 0 then
    update familias.monthly_reports set shared_at = now() where id = rep.id;
  end if;
  return n;
end $$;

-- Familias de un curso: cada responsable dice si se le puede escribir. El motivo/nivel, solo Dirección y Preceptoría.
create or replace function familias.families_of_course(p_course text)
returns table (student_id uuid, student_name text, family_id uuid, family_name text, guardians text, with_app integer, guardian_list jsonb)
language sql stable security definer set search_path = familias, public as $$
  select s.id, s.full_name, f.id, f.name,
    (select string_agg(g.first_name || ' ' || g.last_name || ' (' || g.relation || ')', ', ') from familias.guardians g where g.family_id = f.id),
    (select count(*)::int from familias.guardians g where g.family_id = f.id and g.user_id is not null),
    coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.first_name || ' ' || g.last_name, 'relation', g.relation,
                                                  'with_app', g.user_id is not null,
                                                  'blocked', familias.restriction_of(g.id, s.id) in ('none','info_only'),
                                                  'separate', familias.is_separated(f.id, s.id),
                                                  'level', case when familias.is_staff() then familias.restriction_of(g.id, s.id) end)
                              order by g.relation, g.first_name)
              from familias.guardians g where g.family_id = f.id), '[]')
  from public.students s join familias.family_students fs on fs.student_id = s.id join familias.families f on f.id = fs.family_id
  where s.course_id = p_course and s.active
    and (familias.is_staff() or p_course = any(familias.teach_courses(false)))
    and (not public.dir_scoped() or public.dir_in_scope(p_course))
  order by s.last_name, s.first_name, f.name
$$;

-- ============================================================
-- Cargar y levantar (solo Dirección). p_level 'normal' = levantar.
-- ============================================================
create or replace function familias.set_restriction(p_student uuid, p_guardian uuid, p_level text, p_reason text default null,
  p_from date default null, p_to date default null, p_doc_path text default null, p_doc_name text default null) returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if not public.is_direccion() then raise exception 'Solo Dirección carga o levanta restricciones.'; end if;
  if public.dir_scoped() and not public.dir_in_scope(public.student_course(p_student)) then
    raise exception 'Ese alumno no es de tu nivel.';
  end if;
  if not exists (select 1 from familias.guardians g join familias.family_students fs on fs.family_id = g.family_id
                 where g.id = p_guardian and fs.student_id = p_student) then
    raise exception 'Ese responsable no es de la familia del alumno.';
  end if;
  if p_level not in ('normal','separate','info_only','none') then raise exception 'Nivel inválido.'; end if;
  if p_level <> 'normal' and coalesce(trim(p_reason), '') = '' then raise exception 'Escribí el motivo.'; end if;
  update familias.guardian_restrictions set ended_at = now(), ended_by = auth.uid()
   where student_id = p_student and guardian_id = p_guardian and ended_at is null;
  if p_level = 'normal' then return; end if;
  insert into familias.guardian_restrictions (student_id, guardian_id, level, reason, valid_from, valid_to, doc_path, doc_name)
  values (p_student, p_guardian, p_level, trim(p_reason), coalesce(p_from, familias._today()), p_to, p_doc_path, left(p_doc_name, 200));
  -- Quien queda sin comunicación con todos sus hijos pierde las invitaciones pendientes.
  update familias.invites i set status = 'cancelled', updated_at = now()
   where i.status in ('pending','failed') and i.guardian_id = p_guardian and familias.fully_blocked(p_guardian);
end $$;

-- ¿Está "Sin comunicación" con todos los alumnos de su familia?
create or replace function familias.fully_blocked(p_guardian uuid) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select coalesce(bool_and(familias.restriction_of(g.id, fs.student_id) = 'none'), false)
  from familias.guardians g join familias.family_students fs on fs.family_id = g.family_id
  where g.id = p_guardian
$$;

-- No se puede invitar (ni reintentar) a quien está sin comunicación.
create or replace function familias.invite_guard() returns trigger
language plpgsql security definer set search_path = familias, public as $$
begin
  if new.status in ('pending','sending') and familias.fully_blocked(new.guardian_id) then
    raise exception 'No se puede invitar a un responsable sin comunicación (restricción en el legajo).';
  end if;
  return new;
end $$;
create trigger restriction_guard before insert or update of status on familias.invites
  for each row execute function familias.invite_guard();

create or replace function familias.queue_invites(p_guardian_ids uuid[], p_resend boolean default false) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare g familias.guardians; n_q int := 0; n_noemail int := 0; n_has int := 0; n_pend int := 0; n_res int := 0;
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría invitan familias.'; end if;
  for g in select * from familias.guardians where id = any(coalesce(p_guardian_ids, '{}')) loop
    if familias.fully_blocked(g.id) then n_res := n_res + 1;
    elsif g.email is null then n_noemail := n_noemail + 1;
    elsif g.user_id is not null and not p_resend then n_has := n_has + 1;
    elsif exists (select 1 from familias.invites i where lower(i.email) = lower(g.email) and i.status in ('pending','sending')) then n_pend := n_pend + 1;
    else
      insert into familias.invites (guardian_id, email, queued_by) values (g.id, lower(g.email), auth.uid());
      n_q := n_q + 1;
    end if;
  end loop;
  return jsonb_build_object('queued', n_q, 'no_email', n_noemail, 'already_active', n_has, 'already_pending', n_pend, 'restricted', n_res);
end $$;

-- ============================================================
-- Retoques a funciones que ya existen
-- ============================================================
do $do$
declare d text; o text;
  procedure_missing constant text := 'No se encontró el texto a reemplazar en ';
begin
  -- Hilo: por qué no se puede responder (para el colegio).
  select pg_get_functiondef('familias.thread(uuid)'::regprocedure) into d; o := d;
  d := replace(d, '''can_post'', familias.can_post(c.id),', '''can_post'', familias.can_post(c.id), ''block'', case when r <> ''familia'' then familias.conv_block(c.id) end,');
  if d = o then raise exception '%thread', procedure_missing; end if;
  execute d;
  -- Bandeja: si va a un solo responsable, se ve a cuál.
  select pg_get_functiondef('familias.inbox(text, boolean)'::regprocedure) into d; o := d;
  d := replace(d, 'else ''Familia '' || (select name from familias.families where id = c.family_id) end,',
    'else ''Familia '' || (select name from familias.families where id = c.family_id)
             || coalesce('' · '' || (select string_agg(g.first_name || '' ('' || g.relation || '')'', '', '') from familias.guardians g where g.id = any(c.guardian_ids)), '''') end,');
  if d = o then raise exception '%inbox', procedure_missing; end if;
  execute d;
  -- Informe mensual: no figura como destinatario quien está sin comunicación.
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'familias' and p.prosrc like '%g.family_id = f.id and g.receives_reports%' limit 1;
  o := d;
  d := replace(d, 'g.family_id = f.id and g.receives_reports', 'g.family_id = f.id and g.receives_reports and familias.restriction_of(g.id, s.id) <> ''none''');
  if d is null or d = o then raise exception '%report_data', procedure_missing; end if;
  execute d;
  -- Historial del legajo y registro de cambios.
  select pg_get_functiondef('familias.legajo_history(uuid)'::regprocedure) into d; o := d;
  d := replace(d, '''student_guardians'',''family_students''', '''student_guardians'',''guardian_restrictions'',''family_students''');
  if d = o then raise exception '%legajo_history', procedure_missing; end if;
  execute d;
  select pg_get_functiondef('public.audit_feed(int, int, uuid, text, boolean)'::regprocedure) into d; o := d;
  d := replace(d, '''student_documents'') then ''fam''', '''student_documents'',''guardian_restrictions'') then ''fam''');
  d := replace(d, 'when ''student_guardians'' then ''Legajos (responsables)''', 'when ''student_guardians'' then ''Legajos (responsables)'' when ''guardian_restrictions'' then ''Legajos (restricciones)''');
  d := replace(d, 'when ''student_guardians'' then s.full_name', 'when ''student_guardians'' then s.full_name
      when ''guardian_restrictions'' then s.full_name');
  if d = o then raise exception '%audit_feed', procedure_missing; end if;
  execute d;
end $do$;

-- ============================================================
-- Permisos
-- ============================================================
revoke execute on function familias._today(), familias.restriction_of(uuid, uuid), familias.is_separated(uuid, uuid),
  familias.guardian_gets(uuid, uuid, uuid, boolean), familias.conv_reaches(familias.conversations, uuid),
  familias.conv_block(uuid), familias.fully_blocked(uuid), familias.invite_guard() from anon, public, authenticated;
revoke execute on function familias.set_restriction(uuid, uuid, text, text, date, date, text, text) from anon, public;
grant execute on function familias.set_restriction(uuid, uuid, text, text, date, date, text, text) to authenticated;
