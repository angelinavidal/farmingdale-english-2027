-- Farmingdale – English Assessment & Tracking System 2027
-- 022: modificaciones pedidas el 02/12/2026.
--   A. Tema 2 automático: Dirección marca alumnos "configurados"; en las prácticas/exámenes con Tema 1 y Tema 2,
--      el sistema les asigna el Tema 2 (a los demás, el Tema 1). La docente lo ve pero no lo puede cambiar.
--   B. Mensajes con destinatarios: cada conversación la ven SOLO quienes eligió el remitente (personal del colegio y/o
--      una familia) y Dirección (que ve todo). Se pueden escribir mensajes internos entre el personal. Los comunicados
--      los ven las familias de los cursos elegidos y el personal que se copie.
--   C. Todo pasa por el sistema de mensajes (el único mail es la invitación de los padres):
--      · los informes aprobados se envían a la familia como mensaje (share_reports) y el envío mensual automático también;
--      · un evento nuevo con "avisar a las familias" publica un comunicado, y el recordatorio del día anterior también.
--   D. Exportar mensajes (Dirección).
--   E. Usuarios creados por Dirección con contraseña provisoria: deben cambiarla al entrar (must_change_password).

-- ============================================================
-- A. Alumnos configurados → Tema 2
-- ============================================================
alter table public.students add column configured boolean not null default false;
comment on column public.students.configured is 'Alumno configurado por Dirección: en las evaluaciones con dos temas hace el Tema 2.';

create or replace function public.student_theme(st uuid) returns smallint
language sql stable security definer set search_path = public as $$
  select case when coalesce((select configured from public.students where id = st), false) then 2 else 1 end::smallint
$$;

-- La nota de la práctica usa siempre el tema que le corresponde al alumno (el parámetro th queda por compatibilidad).
create or replace function public.practice_score(a uuid, st uuid, th smallint) returns numeric
language sql stable security definer set search_path = public as $$
  select case when count(*) > 0 and count(s.points) = count(*)
              then greatest(1, round(sum(s.points) / sum(i.max_points) * 10, 2)) end
  from public.assessment_items i
  left join public.item_scores s on s.item_id = i.id and s.student_id = st
  where i.assessment_id = a
    and i.theme = case when public.has_two_themes(a) then public.student_theme(st) else 1 end
$$;

-- El tema guardado en la nota lo pone el sistema (nadie lo elige a mano).
create or replace function public.force_theme() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.theme := case when public.has_two_themes(new.assessment_id) then public.student_theme(new.student_id)
                    when public.has_items(new.assessment_id) then 1 else null end;
  return new;
end $$;
create trigger a0_force_theme before insert or update on public.assessment_scores
  for each row execute function public.force_theme();

-- Si Dirección cambia un alumno a configurado (o lo saca), se recalculan sus prácticas con dos temas.
create or replace function public.on_configured_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select x.id from public.assessments x where x.course_id = new.course_id and public.has_two_themes(x.id) loop
    update public.assessment_scores set theme = null where assessment_id = a.id and student_id = new.id;   -- dispara el recálculo
    perform public.recalc_practice(a.id, new.id);
  end loop;
  return new;
end $$;
create trigger configured_change after update of configured on public.students
  for each row when (old.configured is distinct from new.configured) execute function public.on_configured_change();

-- Solo Dirección cambia "configurado" (la política de alumnos ya deja escribir solo a Dirección).

-- ============================================================
-- B. Mensajes con destinatarios elegidos
-- ============================================================
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'familias.conversations'::regclass and contype = 'c'
           and pg_get_constraintdef(oid) like '%family_id%' loop
    execute format('alter table familias.conversations drop constraint %I', c);
  end loop;
end $$;
-- Mensaje: con una familia o interno (solo personal). Comunicado: nunca con una familia puntual.
alter table familias.conversations add constraint conversations_kind_family check (kind = 'direct' or family_id is null);

-- Las conversaciones que iban a la "bandeja del colegio" pasan a tener como destinatarias a las preceptoras activas.
insert into familias.conv_staff (conversation_id, user_id)
select c.id, p.id from familias.conversations c cross join public.profiles p
where c.to_school and p.role = 'preceptoria' and p.active
on conflict do nothing;

-- Personal que puede recibir mensajes.
create or replace function familias.is_member_staff(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = p_user and active and role in ('direccion','preceptoria','docente','consulta'))
$$;

create or replace function familias.can_see_conversation(p_conv uuid) returns boolean
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; r text := public.my_role();
begin
  select * into c from familias.conversations where id = p_conv;
  if c.id is null or r is null then return false; end if;
  if r = 'direccion' then return true; end if;
  if r = 'familia' then
    if c.kind = 'direct' then return c.family_id is not null and c.family_id in (select familias.my_family_ids()); end if;
    return (c.audience is null or c.audience && array(select familias.my_courses()))
       and exists (select 1 from familias.messages m where m.conversation_id = c.id and m.status <> 'draft' and m.send_at <= now());
  end if;
  -- Personal: solo si está entre los destinatarios (o la escribió).
  return c.created_by = auth.uid()
      or exists (select 1 from familias.conv_staff s where s.conversation_id = c.id and s.user_id = auth.uid());
end $$;

create or replace function familias.can_post(p_conv uuid) returns boolean
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; r text := public.my_role();
begin
  if not familias.can_see_conversation(p_conv) or r = 'consulta' then return false; end if;
  select * into c from familias.conversations where id = p_conv;
  if c.kind = 'announcement' then return r = 'direccion' or c.created_by = auth.uid(); end if;
  return true;
end $$;

-- ¿Dirección está copiada? (para el filtro "solo donde me copiaron")
create or replace function familias.am_member(p_conv uuid) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select exists (select 1 from familias.conversations c where c.id = p_conv and c.created_by = auth.uid())
      or exists (select 1 from familias.conv_staff s where s.conversation_id = p_conv and s.user_id = auth.uid())
$$;

drop function if exists familias.start_conversation(text, text, uuid, uuid, uuid, boolean, jsonb, timestamptz, boolean);
-- Nueva conversación: con una familia (p_family) y/o con personal del colegio (p_staff). La ven solo ellos y Dirección.
create or replace function familias.start_conversation(p_subject text, p_body text, p_family uuid default null, p_student uuid default null,
  p_staff uuid[] default '{}', p_attachments jsonb default '[]', p_send_at timestamptz default null, p_draft boolean default false) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare r text := public.my_role(); v_conv uuid; u uuid; v_staff uuid[] := coalesce(p_staff, '{}');
begin
  if r = 'familia' then
    if p_family is null then select f into p_family from familias.my_family_ids() f limit 1; end if;
    if p_family is null or p_family not in (select familias.my_family_ids()) then raise exception 'Familia inválida.'; end if;
    if cardinality(v_staff) = 0 then raise exception 'Elegí a quién del colegio le escribís.'; end if;
    -- La familia le escribe a Dirección, Preceptoría o a las docentes de sus hijos.
    foreach u in array v_staff loop
      if not exists (select 1 from public.profiles p where p.id = u and p.active
                     and (p.role in ('direccion','preceptoria')
                          or (p.role = 'docente' and exists (select 1 from public.course_access a where a.user_id = u and a.course_id = any(familias.family_courses(p_family)))))) then
        raise exception 'Solo podés escribirle a Dirección, Preceptoría o a las docentes de tus hijos.';
      end if;
    end loop;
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
  else raise exception 'No tenés permiso para escribir mensajes.';
  end if;
  if p_student is not null and (p_family is null or not exists (select 1 from familias.family_students where family_id = p_family and student_id = p_student)) then
    raise exception 'El alumno no es de esa familia.';
  end if;
  perform familias.check_attachments(p_attachments, p_family);
  insert into familias.conversations (kind, subject, family_id, student_id, to_school, created_by)
  values ('direct', trim(p_subject), p_family, p_student, false, auth.uid()) returning id into v_conv;
  insert into familias.conv_staff (conversation_id, user_id) select distinct v_conv, x from unnest(v_staff) x on conflict do nothing;
  perform familias._add_message(v_conv, p_body, p_attachments, p_send_at, p_draft);
  return v_conv;
end $$;

drop function if exists familias.send_announcement(text, text, text[], jsonb, timestamptz, boolean);
-- Comunicado a cursos (o a todo el colegio) con copia al personal elegido.
create or replace function familias.send_announcement(p_subject text, p_body text, p_courses text[] default null,
  p_attachments jsonb default '[]', p_send_at timestamptz default null, p_draft boolean default false, p_staff uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare r text := public.my_role(); v_conv uuid; u uuid;
begin
  if r in ('direccion','preceptoria') then null;
  elsif r = 'docente' then
    if p_courses is null or cardinality(p_courses) = 0 or not (p_courses <@ familias.teach_courses(true)) then
      raise exception 'Solo podés mandar comunicados a tus cursos.';
    end if;
  else raise exception 'No tenés permiso para mandar comunicados.';
  end if;
  if p_courses is not null and exists (select 1 from unnest(p_courses) x where x not in (select id from public.courses)) then
    raise exception 'Curso inválido.';
  end if;
  foreach u in array coalesce(p_staff, '{}') loop
    if not familias.is_member_staff(u) then raise exception 'Destinatario inválido.'; end if;
  end loop;
  perform familias.check_attachments(p_attachments, null);
  insert into familias.conversations (kind, subject, audience, created_by)
  values ('announcement', trim(p_subject), case when cardinality(p_courses) = 0 then null else p_courses end, auth.uid()) returning id into v_conv;
  insert into familias.conv_staff (conversation_id, user_id)
  select distinct v_conv, x from unnest(array_append(coalesce(p_staff, '{}'), auth.uid())) x on conflict do nothing;
  perform familias._add_message(v_conv, p_body, p_attachments, p_send_at, p_draft);
  return v_conv;
end $$;

-- Bandeja. p_only_mine (para Dirección): solo las conversaciones donde fue copiada o que escribió.
drop function if exists familias.inbox(text);
create or replace function familias.inbox(p_box text default 'inbox', p_only_mine boolean default false)
returns table (id uuid, kind text, subject text, title text, student_name text, last_at timestamptz, last_body text,
               last_author text, unread integer, has_attachments boolean, pending_id uuid, pending_at timestamptz, internal boolean)
language sql stable security definer set search_path = familias, public as $$
  with mine as (
    select c.* from familias.conversations c
    where familias.can_see_conversation(c.id) and (not p_only_mine or familias.am_member(c.id))
  ), vis as (
    select m.* from familias.messages m join mine c on c.id = m.conversation_id where familias.msg_visible(m)
  )
  select c.id, c.kind, c.subject,
    case when c.kind = 'announcement' then 'Comunicado · ' || familias._audience_label(c.audience)
         when public.my_role() = 'familia' then
           coalesce((select string_agg(familias._name(s.user_id), ', ' order by familias._name(s.user_id)) from familias.conv_staff s where s.conversation_id = c.id), 'Colegio')
         when c.family_id is null then
           'Interno · ' || coalesce((select string_agg(familias._name(s.user_id), ', ' order by familias._name(s.user_id)) from familias.conv_staff s
                                     where s.conversation_id = c.id and s.user_id <> auth.uid()), '')
         else 'Familia ' || (select name from familias.families where id = c.family_id) end,
    (select full_name from public.students where id = c.student_id),
    last.send_at, left(last.body, 160), familias._name(last.author_id),
    (select count(*)::int from vis v where v.conversation_id = c.id and v.status <> 'draft' and v.send_at <= now()
       and v.author_id is distinct from auth.uid()
       and v.send_at > coalesce((select r.read_at from familias.conv_reads r where r.conversation_id = c.id and r.user_id = auth.uid()), '-infinity')),
    exists (select 1 from vis v where v.conversation_id = c.id and jsonb_array_length(v.attachments) > 0),
    pend.id, pend.send_at, c.kind = 'direct' and c.family_id is null
  from mine c
  left join lateral (select * from vis v where v.conversation_id = c.id and ((v.status <> 'draft' and v.send_at <= now()) or p_box in ('scheduled','drafts'))
                     order by v.send_at desc limit 1) last on true
  left join lateral (select v.id, v.send_at from vis v where v.conversation_id = c.id
                       and v.status = case p_box when 'drafts' then 'draft' else 'scheduled' end
                       and (v.author_id = auth.uid() or (p_box = 'scheduled' and public.my_role() = 'direccion'))
                     order by v.send_at limit 1) pend on true
  where case p_box
          when 'inbox' then c.kind = 'direct' and exists (select 1 from vis v where v.conversation_id = c.id and v.status <> 'draft' and v.send_at <= now())
          when 'announcements' then c.kind = 'announcement' and exists (select 1 from vis v where v.conversation_id = c.id and v.status <> 'draft' and v.send_at <= now())
          when 'scheduled' then pend.id is not null
          when 'drafts' then pend.id is not null
          else false end
  order by coalesce(last.send_at, c.created_at) desc
$$;

-- Conversación: agrega los destinatarios (personal) y si es interna.
create or replace function familias.thread(p_conv uuid) returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
declare c familias.conversations; fam_users uuid[]; res jsonb; r text := public.my_role();
begin
  if not familias.can_see_conversation(p_conv) then raise exception 'No podés ver esta conversación.'; end if;
  select * into c from familias.conversations where id = p_conv;
  fam_users := case when c.kind = 'direct'
    then array(select distinct g.user_id from familias.guardians g join public.profiles p on p.id = g.user_id and p.role = 'familia' where g.family_id = c.family_id)
    else familias._family_users_of(c.audience) end;
  select jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'subject', c.subject, 'created_by', c.created_by, 'created_by_name', familias._name(c.created_by),
    'internal', c.kind = 'direct' and c.family_id is null,
    'audience', to_jsonb(c.audience), 'audience_label', familias._audience_label(c.audience),
    'family_id', c.family_id, 'family_name', (select name from familias.families where id = c.family_id),
    'student_id', c.student_id, 'student_name', (select full_name from public.students where id = c.student_id),
    'staff', coalesce((select jsonb_agg(familias._name(s.user_id) order by familias._name(s.user_id)) from familias.conv_staff s where s.conversation_id = c.id), '[]'),
    'staff_ids', coalesce((select jsonb_agg(s.user_id) from familias.conv_staff s where s.conversation_id = c.id), '[]'),
    'can_post', familias.can_post(c.id), 'am_member', familias.am_member(c.id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'author', familias._name(m.author_id), 'mine', m.author_id = auth.uid(),
        'from_family', exists (select 1 from public.profiles p where p.id = m.author_id and p.role = 'familia'),
        'body', m.body, 'attachments', m.attachments, 'status', m.status, 'send_at', m.send_at) order by m.send_at, m.created_at)
      from familias.messages m where m.conversation_id = c.id and familias.msg_visible(m)), '[]'),
    'reads', case when r = 'familia' then
        (select jsonb_build_object('school_read_at', max(rd.read_at)) from familias.conv_reads rd
          join public.profiles p on p.id = rd.user_id and p.role <> 'familia' where rd.conversation_id = c.id)
      else jsonb_build_object(
        'total', cardinality(fam_users),
        'read', (select count(*) from familias.conv_reads rd where rd.conversation_id = c.id and rd.user_id = any(fam_users)),
        'readers', coalesce((select jsonb_agg(jsonb_build_object('name', familias._name(rd.user_id), 'at', rd.read_at) order by rd.read_at)
                             from familias.conv_reads rd where rd.conversation_id = c.id and rd.user_id = any(fam_users)), '[]'),
        'staff_readers', coalesce((select jsonb_agg(jsonb_build_object('name', familias._name(rd.user_id), 'at', rd.read_at) order by rd.read_at)
                             from familias.conv_reads rd join familias.conv_staff s on s.conversation_id = rd.conversation_id and s.user_id = rd.user_id
                             where rd.conversation_id = c.id and rd.user_id <> auth.uid()), '[]'))
      end
  ) into res;
  return res;
end $$;

-- A quién puede escribirle una familia: Dirección, Preceptoría y las docentes de sus hijos.
create or replace function familias.my_contacts() returns jsonb
language sql stable security definer set search_path = familias, public as $$
  select jsonb_build_object(
    'families', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name)) from familias.families f where f.id in (select familias.my_family_ids())), '[]'),
    'teachers', coalesce((select jsonb_agg(jsonb_build_object('user_id', t.id, 'name', t.name, 'courses', t.courses, 'role', t.role) order by t.ord, t.name) from (
        select p.id, coalesce(nullif(p.full_name, ''), p.email) as name, p.role,
               case p.role when 'direccion' then 1 when 'preceptoria' then 2 else 3 end ord,
               case p.role when 'direccion' then 'Dirección' when 'preceptoria' then 'Preceptoría'
                 else (select string_agg(distinct c.name, ', ') from public.course_access a join public.courses c on c.id = a.course_id
                       where a.user_id = p.id and a.course_id in (select familias.my_courses())) end as courses
        from public.profiles p
        where p.active and (p.role in ('direccion','preceptoria')
              or (p.role = 'docente' and exists (select 1 from public.course_access a where a.user_id = p.id and a.course_id in (select familias.my_courses()))))) t), '[]'))
  where coalesce(public.my_role() = 'familia', false)
$$;

-- Personal del colegio (para elegir destinatarios). Lo ve el personal que escribe.
create or replace function familias.staff_directory()
returns table (user_id uuid, name text, role text, courses text)
language sql stable security definer set search_path = familias, public as $$
  select p.id, coalesce(nullif(p.full_name, ''), p.email), p.role,
         (select string_agg(a.course_id, ', ' order by a.course_id) from public.course_access a where a.user_id = p.id)
  from public.profiles p
  where p.active and p.role in ('direccion','preceptoria','docente','consulta')
    and coalesce(public.my_role() in ('direccion','preceptoria','docente'), false)
  order by case p.role when 'direccion' then 1 when 'preceptoria' then 2 when 'docente' then 3 else 4 end, 2
$$;

-- ============================================================
-- C. Todo por mensajes: informes y eventos
-- ============================================================
alter table familias.monthly_reports add column shared_at timestamptz;

-- Nombres en castellano (sin depender del idioma del servidor).
create or replace function familias._mes(d date) returns text
language sql immutable set search_path = familias, public as $$
  select (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from d)::int]
      || ' ' || extract(year from d)::int
$$;

-- Comparte un informe aprobado con cada familia del alumno, como mensaje de p_author. Devuelve cuántas familias.
create or replace function familias._share_report(p_report uuid, p_author uuid) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare rep familias.monthly_reports; st public.students; f uuid; v_conv uuid; n int := 0; mes text;
begin
  select * into rep from familias.monthly_reports where id = p_report;
  if rep.id is null or rep.status <> 'Approved' then return 0; end if;
  select * into st from public.students where id = rep.student_id;
  mes := familias._mes(rep.month);
  for f in select family_id from familias.family_students where student_id = rep.student_id loop
    insert into familias.conversations (kind, subject, family_id, student_id, created_by)
    values ('direct', 'Informe de ' || mes || ' · ' || st.full_name, f, st.id, p_author) returning id into v_conv;
    if p_author is not null then insert into familias.conv_staff values (v_conv, p_author) on conflict do nothing; end if;
    insert into familias.messages (conversation_id, author_id, body, attachments, notified)
    values (v_conv, p_author, 'Les compartimos el informe mensual de ' || mes || ' de ' || st.first_name || '.',
            jsonb_build_array(jsonb_build_object('kind', 'report', 'student_id', st.id, 'month', rep.month, 'student_name', st.full_name)), true);
    n := n + 1;
  end loop;
  if n > 0 then
    update familias.monthly_reports set shared_at = now() where id = rep.id;
  end if;
  return n;
end $$;

-- Enviar informes aprobados a las familias (Dirección o Preceptoría). p_resend = volver a mandar los ya enviados.
create or replace function familias.share_reports(p_report_ids uuid[], p_resend boolean default false) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare rep familias.monthly_reports; n_rep int := 0; n_fam int := 0; n_skip int := 0; n_notapp int := 0; no_fam text[] := '{}'; k int;
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría envían informes a las familias.'; end if;
  for rep in select * from familias.monthly_reports where id = any(coalesce(p_report_ids, '{}')) loop
    if rep.status <> 'Approved' then n_notapp := n_notapp + 1; continue; end if;
    if rep.shared_at is not null and not p_resend then n_skip := n_skip + 1; continue; end if;
    k := familias._share_report(rep.id, auth.uid());
    if k = 0 then no_fam := no_fam || (select full_name from public.students where id = rep.student_id);
    else n_rep := n_rep + 1; n_fam := n_fam + k; end if;
  end loop;
  return jsonb_build_object('reports', n_rep, 'families', n_fam, 'already_sent', n_skip, 'not_approved', n_notapp, 'no_family', to_jsonb(no_fam));
end $$;

-- Envío automático del mes: ahora por mensaje (lo firma quien aprobó el informe).
create or replace function familias.auto_monthly() returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare cfg familias.settings; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; r record; n int := 0;
begin
  select * into cfg from familias.settings where id = 1;
  if not cfg.auto_send or extract(day from hoy) <> cfg.auto_send_day then return jsonb_build_object('skipped', true); end if;
  for r in select x.id, x.reviewed_by from familias.monthly_reports x join public.students s on s.id = x.student_id and s.active
           where x.month = (date_trunc('month', hoy) - interval '1 month')::date and x.status = 'Approved' and x.shared_at is null loop
    n := n + familias._share_report(r.id, r.reviewed_by);
  end loop;
  return jsonb_build_object('families', n);
end $$;

-- Publica un comunicado (sin usuario: lo firma p_author). Lo usan los eventos.
create or replace function familias._post_announcement(p_author uuid, p_subject text, p_body text, p_courses text[], p_att jsonb) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare v_conv uuid;
begin
  insert into familias.conversations (kind, subject, audience, created_by)
  values ('announcement', left(trim(p_subject), 150), p_courses, p_author) returning id into v_conv;
  if p_author is not null then insert into familias.conv_staff values (v_conv, p_author) on conflict do nothing; end if;
  insert into familias.messages (conversation_id, author_id, body, attachments, notified)
  values (v_conv, p_author, p_body, coalesce(p_att, '[]'), true);
  return v_conv;
end $$;

create or replace function familias._event_text(e familias.events) returns text
language sql stable security definer set search_path = familias, public as $$
  select (array['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'])[extract(dow from e.starts_at at time zone 'America/Argentina/Buenos_Aires')::int + 1]
      || ' ' || to_char(e.starts_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM')
      || case when e.all_day then '' else ' · ' || to_char(e.starts_at at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI') || ' h' end
      || coalesce(' · ' || e.location, '')
      || coalesce(E'\n\n' || e.description, '')
$$;

-- "Avisar a las familias ahora" publica un comunicado con el evento.
create or replace function familias.event_notify() returns trigger
language plpgsql security definer set search_path = familias, public as $$
begin
  if new.notify then
    perform familias._post_announcement(new.created_by, 'Nuevo evento: ' || new.title, familias._event_text(new), new.audience, new.attachments);
  end if;
  return new;
end $$;

-- Recordatorio del día anterior: también es un comunicado.
create or replace function familias.enqueue_event_reminders() returns integer
language plpgsql security definer set search_path = familias, public as $$
declare e familias.events; n int := 0; manana date := (now() at time zone 'America/Argentina/Buenos_Aires')::date + 1;
begin
  for e in select * from familias.events where remind and not reminded
           and (starts_at at time zone 'America/Argentina/Buenos_Aires')::date = manana loop
    perform familias._post_announcement(e.created_by, 'Recordatorio: mañana ' || e.title, familias._event_text(e), e.audience, e.attachments);
    update familias.events set reminded = true where id = e.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ============================================================
-- D. Exportar mensajes (Dirección): una conversación o todas
-- ============================================================
create or replace function familias.export_messages(p_conv uuid default null)
returns table (conversation_id uuid, tipo text, asunto text, familia text, alumno text, destinatarios text, fecha timestamptz,
               autor text, mensaje text, adjuntos text, estado text)
language sql stable security definer set search_path = familias, public as $$
  select c.id, case when c.kind = 'announcement' then 'Comunicado' when c.family_id is null then 'Interno' else 'Mensaje' end,
    c.subject, (select name from familias.families where id = c.family_id), (select full_name from public.students where id = c.student_id),
    case when c.kind = 'announcement' then familias._audience_label(c.audience) || ' · ' else '' end
      || coalesce((select string_agg(familias._name(s.user_id), ', ') from familias.conv_staff s where s.conversation_id = c.id), ''),
    m.send_at, familias._name(m.author_id), m.body,
    (select string_agg(coalesce(a->>'name', case a->>'kind' when 'report' then 'Informe ' || (a->>'month') when 'attendance' then 'Asistencia ' || (a->>'month') end), ' | ')
       from jsonb_array_elements(m.attachments) a),
    case m.status when 'sent' then 'Enviado' when 'scheduled' then 'Programado' else 'Borrador' end
  from familias.conversations c join familias.messages m on m.conversation_id = c.id
  where coalesce(public.my_role() = 'direccion', false) and (p_conv is null or c.id = p_conv)
  order by c.created_at, m.send_at
$$;

-- ============================================================
-- E. Contraseña provisoria
-- ============================================================
alter table public.profiles add column must_change_password boolean not null default false;
create or replace function public.password_changed() returns void
language sql security definer set search_path = public as $$
  update public.profiles set must_change_password = false where id = auth.uid()
$$;
-- Vincula una cuenta nueva de familia con los tutores que tienen ese email (lo usa admin-users).
create or replace function familias.link_family_user(p_user uuid, p_email text) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare n int;
begin
  update familias.guardians set user_id = p_user where lower(email) = lower(p_email) and (user_id is null or user_id = p_user);
  get diagnostics n = row_count; return n;
end $$;

-- ============================================================
-- Permisos de funciones
-- ============================================================
revoke execute on all functions in schema familias from anon, public, authenticated;
grant execute on function familias.is_staff(), familias.can_view_student(uuid), familias.weight(text),
  familias.course_contacts(text), familias.import_guardians(jsonb, boolean), familias.report_data(uuid, date),
  familias.norm(text), familias.yes(text, boolean),
  familias.queue_reports(uuid[], boolean), familias.queue_month(date, text, boolean),
  familias.cancel_emails(uuid[]), familias.retry_emails(uuid[]), familias.test_email_data(uuid),
  familias.my_students(), familias.my_courses(), familias.my_home(), familias.my_reports(uuid),
  familias.queue_invites(uuid[], boolean), familias.cancel_invites(uuid[]), familias.retry_invites(uuid[]),
  familias.guardian_access(uuid[]),
  familias.my_family_ids(), familias.teach_courses(boolean), familias.is_school_staff(), familias.is_member_staff(uuid),
  familias.can_see_conversation(uuid), familias.can_post(uuid), familias.am_member(uuid),
  familias.can_see_event(text[]), familias.can_edit_event(text[], uuid), familias.can_read_attachment(text),
  familias.start_conversation(text, text, uuid, uuid, uuid[], jsonb, timestamptz, boolean),
  familias.send_announcement(text, text, text[], jsonb, timestamptz, boolean, uuid[]),
  familias.post_message(uuid, text, jsonb, timestamptz, boolean), familias.publish_message(uuid, timestamptz),
  familias.delete_message(uuid), familias.mark_read(uuid), familias.inbox(text, boolean), familias.thread(uuid),
  familias.my_contacts(), familias.staff_directory(), familias.families_of_course(text),
  familias.share_reports(uuid[], boolean), familias.export_messages(uuid) to authenticated;
revoke execute on function public.student_theme(uuid), public.force_theme(), public.on_configured_change() from anon, public;
grant execute on function public.student_theme(uuid) to authenticated;
revoke execute on function public.password_changed() from anon, public;
grant execute on function public.password_changed() to authenticated;
