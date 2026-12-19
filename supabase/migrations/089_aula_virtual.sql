-- 089: Aula virtual (modelo: tutoriales de Xhendra que pasó Pablo, 18/12/2026).
--   · Un aula = una materia de un curso (subjects × courses, según el nivel de la materia).
--   · El docente publica Material, Tarea o Evaluación: título, texto (los links se pueden tocar), hasta 10 adjuntos
--     de 20 MB, destinatarios (todo el curso o algunos alumnos), fecha de publicación (programable), fecha de entrega,
--     comentarios sí/no y si es calificable (nota 1 a 10). Se puede guardar como borrador.
--   · Los alumnos de Secundaria tienen usuario propio (rol 'alumno', students.user_id). En Primaria y Jardín la
--     familia ve el aula de su hijo y entrega por él. En Secundaria la familia también ve todo y puede entregar.
--   · Entregas: texto y adjuntos; el docente corrige con nota y devolución, o la devuelve para rehacer.
--   · La nota de una tarea o evaluación calificable pasa a Nexo: se crea una evaluación (public.assessments) en esa
--     materia y trimestre, y la nota va a assessment_scores (de ahí sale sola la nota trimestral, 004).
--   · El rol 'alumno' NO cuenta como rol del personal ni de familia: my_role() le devuelve null, así no ve nada del
--     resto de Nexo. Solo entra al aula por las funciones de abajo.
-- Todo por funciones (security definer); las tablas no se leen directo.

-- ---------- rol alumno ----------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('direccion','docente','consulta','impresion','preceptoria','familia','alumno'));

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active and role <> 'alumno'
$$;

alter table public.students add column if not exists user_id uuid unique references auth.users(id) on delete set null;

create or replace function public.aula_is_alumno() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'alumno')
$$;

-- ---------- tablas ----------
create table public.aula_items (
  id             uuid primary key default gen_random_uuid(),
  course_id      text not null references public.courses(id),
  subject_id     text not null references public.subjects(id),
  kind           text not null check (kind in ('material','tarea','evaluacion')),
  title          text not null check (length(trim(title)) between 1 and 200),
  body           text not null default '' check (length(body) <= 20000),
  attachments    jsonb not null default '[]'::jsonb,     -- [{path,name,type,size}] en el bucket "aula"
  recipients     uuid[],                                  -- alumnos (null = todo el curso)
  status         text not null default 'publicado' check (status in ('borrador','publicado')),
  publish_at     timestamptz not null default now(),
  due_at         timestamptz,
  gradable       boolean not null default false,
  term           smallint check (term between 1 and 3),
  allow_comments boolean not null default false,
  assessment_id  uuid references public.assessments(id) on delete set null,   -- evaluación de Nexo con las notas
  created_by     uuid not null default auth.uid() references auth.users(id),
  created_at     timestamptz not null default now(),
  edited_at      timestamptz,
  check (not gradable or (kind <> 'material' and term is not null))
);
create index aula_items_class on public.aula_items (course_id, subject_id, publish_at desc);

create table public.aula_submissions (
  item_id      uuid not null references public.aula_items(id) on delete cascade,
  student_id   uuid not null references public.students(id) on delete cascade,
  body         text not null default '' check (length(body) <= 20000),
  attachments  jsonb not null default '[]'::jsonb,
  status       text not null default 'entregada' check (status in ('entregada','devuelta','corregida')),
  submitted_at timestamptz,
  submitted_by uuid references auth.users(id),
  score        numeric(4,2) check (score between 1 and 10),
  feedback     text check (length(feedback) <= 5000),
  graded_by    uuid references auth.users(id),
  graded_at    timestamptz,
  primary key (item_id, student_id)
);
create index aula_submissions_student on public.aula_submissions (student_id);

create table public.aula_comments (
  id         uuid primary key default gen_random_uuid(),
  item_id    uuid not null references public.aula_items(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id),
  body       text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index aula_comments_item on public.aula_comments (item_id, created_at);

create table public.aula_favs (
  item_id uuid not null references public.aula_items(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  primary key (item_id, user_id)
);

alter table public.aula_items enable row level security;
alter table public.aula_submissions enable row level security;
alter table public.aula_comments enable row level security;
alter table public.aula_favs enable row level security;
revoke all on public.aula_items, public.aula_submissions, public.aula_comments, public.aula_favs from anon, public, authenticated;

insert into public.app_sections (key, enabled) values ('aula', true) on conflict (key) do nothing;

-- ---------- permisos ----------
create or replace function public.aula_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.app_sections where key = 'aula'), true)
$$;
-- La materia corresponde al nivel del curso.
create or replace function public.aula_class_ok(c text, s text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.courses x join public.subjects y on y.id = s
                 where x.id = c and (y.stages is null or x.stage = any (y.stages)))
$$;
-- Publica y corrige: Dirección (dentro de su nivel) y el docente del curso en ese departamento.
create or replace function public.aula_can_manage(c text, s text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('direccion','docente'), false) and public.aula_class_ok(c, s)
     and public.can_edit_course(c) and public.can_edit_dept(c, public.subject_dept(s))
$$;
-- Personal que solo mira: Preceptoría, Consulta y docentes sin edición.
create or replace function public.aula_staff_view(c text, s text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.aula_class_ok(c, s) and (public.aula_can_manage(c, s)
     or coalesce(public.my_role() = 'preceptoria', false)
     or (coalesce(public.my_role() in ('direccion','docente','consulta'), false)
         and public.can_view_course(c) and public.can_view_dept(c, public.subject_dept(s))))
$$;
-- Alumnos que ve el usuario como alumno (él mismo) o como familia (sus hijos).
create or replace function public.aula_my_students() returns setof uuid
language sql stable security definer set search_path = public, familias as $$
  select id from public.students where user_id = auth.uid() and active and public.aula_is_alumno()
  union
  select s from familias.my_students() s
$$;
-- Un alumno ve un contenido publicado, ya visible, de su curso y dirigido a él.
create or replace function public.aula_student_sees(i public.aula_items, p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select i.status = 'publicado' and i.publish_at <= now()
     and exists (select 1 from public.students st where st.id = p_student and st.course_id = i.course_id and st.active)
     and (i.recipients is null or p_student = any (i.recipients))
$$;
create or replace function public.aula_can_see(i public.aula_items) returns boolean
language sql stable security definer set search_path = public as $$
  select public.aula_on() and (
    public.aula_can_manage(i.course_id, i.subject_id)
    or (i.status = 'publicado' and public.aula_staff_view(i.course_id, i.subject_id))
    or exists (select 1 from public.aula_my_students() m where public.aula_student_sees(i, m)))
$$;

-- Trimestre de una fecha según el ciclo lectivo (057); sin fechas cargadas: mar–may 1, jun–ago 2, sep–feb 3.
create or replace function public.aula_term_of(d date) returns smallint
language sql stable security definer set search_path = public, familias as $$
  select coalesce(
    (select case when d between t1_start and t1_end then 1 when d between t2_start and t2_end then 2
                 when d between t3_start and t3_end then 3 end from familias.settings limit 1),
    case when extract(month from d) between 3 and 5 then 1 when extract(month from d) between 6 and 8 then 2 else 3 end)::smallint
$$;

-- ---------- quién es quién ----------
create or replace function public.aula_who(p_user uuid) returns text
language sql stable security definer set search_path = public, familias as $$
  select coalesce(
    (select st.first_name || ' ' || st.last_name from public.students st where st.user_id = p_user limit 1),
    (select g.first_name || ' ' || g.last_name from familias.guardians g where g.user_id = p_user limit 1),
    (select nullif(full_name, '') from public.profiles where id = p_user), 'Usuario')
$$;

-- Mis aulas.
--   Personal: las materias de sus cursos (docente: los departamentos que tiene asignados; Dirección: su nivel).
--   Alumno / familia: las materias del curso de cada hijo.
create or replace function public.aula_classes() returns jsonb
language plpgsql stable security definer set search_path = public, familias as $$
declare r jsonb;
begin
  if not public.aula_on() then return '[]'::jsonb; end if;
  if public.my_role() in ('direccion','docente','consulta','preceptoria') then
    select coalesce(jsonb_agg(x order by x->>'stage_sort', x->>'course_id', x->>'sort'), '[]'::jsonb) into r from (
      select jsonb_build_object('course_id', c.id, 'course_name', c.name, 'stage', c.stage,
        'stage_sort', case c.stage when 'jardin' then 1 when 'primaria' then 2 else 3 end,
        'subject_id', s.id, 'subject_name', s.name, 'department', s.department, 'sort', lpad(s.sort::text, 5, '0'),
        'grading', s.grading, 'can_edit', public.aula_can_manage(c.id, s.id),
        'items', (select count(*) from public.aula_items i where i.course_id = c.id and i.subject_id = s.id and i.status = 'publicado'),
        'to_grade', (select count(*) from public.aula_items i join public.aula_submissions b on b.item_id = i.id
                     where i.course_id = c.id and i.subject_id = s.id and b.status = 'entregada')) x
      from public.courses c join public.subjects s on (s.stages is null or c.stage = any (s.stages))
      where public.aula_staff_view(c.id, s.id)
        and (public.my_role() <> 'docente' or exists (select 1 from public.course_access a
             where a.user_id = auth.uid() and a.course_id = c.id and a.department = s.department))
    ) t;
    return r;
  end if;
  select coalesce(jsonb_agg(x order by x->>'student_name', x->>'sort'), '[]'::jsonb) into r from (
    select jsonb_build_object('student_id', st.id, 'student_name', st.first_name || ' ' || st.last_name,
      'course_id', c.id, 'course_name', c.name, 'stage', c.stage,
      'subject_id', s.id, 'subject_name', s.name, 'department', s.department, 'sort', lpad(s.sort::text, 5, '0'),
      'items', (select count(*) from public.aula_items i where i.course_id = c.id and i.subject_id = s.id and public.aula_student_sees(i, st.id)),
      'pending', (select count(*) from public.aula_items i where i.course_id = c.id and i.subject_id = s.id and i.kind <> 'material'
                  and public.aula_student_sees(i, st.id)
                  and not exists (select 1 from public.aula_submissions b where b.item_id = i.id and b.student_id = st.id and b.status <> 'devuelta'))) x
    from public.aula_my_students() m join public.students st on st.id = m
    join public.courses c on c.id = st.course_id
    join public.subjects s on (s.stages is null or c.stage = any (s.stages))
  ) t;
  return r;
end $$;

create or replace function public._aula_item_json(i public.aula_items, p_student uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'course_id', i.course_id, 'subject_id', i.subject_id, 'kind', i.kind,
    'title', i.title, 'body', i.body, 'attachments', i.attachments, 'recipients', to_jsonb(i.recipients),
    'status', i.status, 'publish_at', i.publish_at, 'scheduled', i.publish_at > now(), 'due_at', i.due_at,
    'gradable', i.gradable, 'term', i.term, 'allow_comments', i.allow_comments,
    'created_at', i.created_at, 'edited_at', i.edited_at, 'author_name', public.aula_who(i.created_by),
    'can_edit', public.aula_can_manage(i.course_id, i.subject_id),
    'fav', exists (select 1 from public.aula_favs f where f.item_id = i.id and f.user_id = auth.uid()),
    'comments', (select count(*) from public.aula_comments c where c.item_id = i.id),
    'submitted', (select count(*) from public.aula_submissions b where b.item_id = i.id and b.status <> 'devuelta'),
    'to_grade', (select count(*) from public.aula_submissions b where b.item_id = i.id and b.status = 'entregada'),
    'targets', case when i.recipients is null then (select count(*) from public.students st where st.course_id = i.course_id and st.active)
                    else cardinality(i.recipients) end,
    'mine', case when p_student is null then null else
      (select jsonb_build_object('status', b.status, 'body', b.body, 'attachments', b.attachments, 'submitted_at', b.submitted_at,
              'submitted_by', public.aula_who(b.submitted_by), 'score', b.score, 'feedback', b.feedback, 'graded_at', b.graded_at)
       from public.aula_submissions b where b.item_id = i.id and b.student_id = p_student) end)
$$;

-- Contenidos de un aula. p_student: el hijo (familia) o el propio alumno; null para el personal.
create or replace function public.aula_items_of(p_course text, p_subject text, p_student uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if p_student is not null and p_student not in (select public.aula_my_students()) then raise exception 'Alumno no disponible.'; end if;
  if p_student is null and not public.aula_staff_view(p_course, p_subject) then raise exception 'No tenés acceso a esta aula.'; end if;
  return (select coalesce(jsonb_agg(public._aula_item_json(i, p_student) order by i.publish_at desc), '[]'::jsonb)
    from public.aula_items i
    where i.course_id = p_course and i.subject_id = p_subject
      and case when p_student is null then public.aula_can_see(i) else public.aula_student_sees(i, p_student) end);
end $$;

-- Pendientes de entrega (alumno / familia): tareas y evaluaciones visibles sin entregar o devueltas.
create or replace function public.aula_pending(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if p_student not in (select public.aula_my_students()) then raise exception 'Alumno no disponible.'; end if;
  return (select coalesce(jsonb_agg(public._aula_item_json(i, p_student) || jsonb_build_object('subject_name', s.name)
            order by i.due_at nulls last, i.publish_at), '[]'::jsonb)
    from public.aula_items i join public.subjects s on s.id = i.subject_id
    where i.kind <> 'material' and public.aula_student_sees(i, p_student)
      and not exists (select 1 from public.aula_submissions b where b.item_id = i.id and b.student_id = p_student and b.status <> 'devuelta'));
end $$;

-- Crear o editar (p_id null = nuevo).
create or replace function public.aula_save_item(p_id uuid, p_course text, p_subject text, p_kind text, p_title text, p_body text,
  p_attachments jsonb, p_recipients uuid[], p_status text, p_publish_at timestamptz, p_due_at timestamptz,
  p_gradable boolean, p_term smallint, p_allow_comments boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare v public.aula_items; rec uuid[] := case when cardinality(p_recipients) = 0 then null else p_recipients end;
        att jsonb := coalesce(p_attachments, '[]'::jsonb);
begin
  if not public.aula_on() then raise exception 'El aula virtual no está habilitada.'; end if;
  if not public.aula_can_manage(p_course, p_subject) then raise exception 'Solo podés publicar en tus materias y cursos.'; end if;
  if p_kind not in ('material','tarea','evaluacion') then raise exception 'Tipo inválido.'; end if;
  if p_gradable and p_kind = 'material' then raise exception 'Un material no lleva nota.'; end if;
  if p_gradable and (select grading from public.subjects where id = p_subject) <> 'numeric' then
    raise exception 'Esta materia no lleva nota numérica.';
  end if;
  if p_gradable and p_term is null then raise exception 'Elegí el trimestre de la nota.'; end if;
  if p_due_at is not null and p_due_at < coalesce(p_publish_at, now()) then raise exception 'La entrega no puede ser antes de la publicación.'; end if;
  if jsonb_typeof(att) <> 'array' or jsonb_array_length(att) > 10 then raise exception 'Máximo 10 adjuntos.'; end if;
  if rec is not null and exists (select 1 from unnest(rec) r where not exists
       (select 1 from public.students st where st.id = r and st.course_id = p_course)) then
    raise exception 'Hay destinatarios que no son del curso.';
  end if;
  if p_id is not null then
    select * into v from public.aula_items where id = p_id for update;
    if v.id is null or not public.aula_can_manage(v.course_id, v.subject_id) then raise exception 'No podés editar este contenido.'; end if;
    if v.course_id <> p_course or v.subject_id <> p_subject then raise exception 'No se puede mover a otra aula.'; end if;
  end if;
  -- Adjuntos: subidos por uno mismo (carpeta u/<id>/) o ya presentes en el contenido.
  if exists (select 1 from jsonb_array_elements(att) a where not (a ? 'path')
             or not (a->>'path' like 'u/' || auth.uid() || '/%' or coalesce(v.attachments, '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('path', a->>'path'))))
  then raise exception 'Adjunto inválido.'; end if;
  if p_id is null then
    insert into public.aula_items (course_id, subject_id, kind, title, body, attachments, recipients, status, publish_at, due_at,
      gradable, term, allow_comments)
    values (p_course, p_subject, p_kind, trim(p_title), coalesce(p_body, ''), att, rec, coalesce(p_status, 'publicado'),
      greatest(coalesce(p_publish_at, now()), now()), p_due_at, coalesce(p_gradable, false),
      case when p_gradable then p_term end, coalesce(p_allow_comments, false))
    returning * into v;
  else
    if v.assessment_id is not null and not coalesce(p_gradable, false) then
      raise exception 'Ya tiene notas pasadas a Nexo: no se puede dejar de calificar.';
    end if;
    update public.aula_items set kind = p_kind, title = trim(p_title), body = coalesce(p_body, ''), attachments = att,
      recipients = rec, status = coalesce(p_status, 'publicado'),
      publish_at = case when v.status = 'publicado' and v.publish_at <= now() then v.publish_at
                        else greatest(coalesce(p_publish_at, now()), now()) end,
      due_at = p_due_at, gradable = coalesce(p_gradable, false), term = case when p_gradable then p_term end,
      allow_comments = coalesce(p_allow_comments, false),
      edited_at = case when v.status = 'publicado' and v.publish_at <= now() then now() end
    where id = p_id returning * into v;
    if v.assessment_id is not null then
      update public.assessments set name = v.title, term = v.term,
        date = coalesce(v.due_at, v.publish_at)::date where id = v.assessment_id;
    end if;
  end if;
  return v.id;
end $$;

-- Borrar: las notas que ya pasaron a Nexo quedan en Evaluación y Seguimiento.
create or replace function public.aula_delete_item(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.aula_items;
begin
  select * into v from public.aula_items where id = p_id;
  if v.id is null or not public.aula_can_manage(v.course_id, v.subject_id) then raise exception 'No podés borrar este contenido.'; end if;
  delete from public.aula_items where id = p_id;
end $$;

create or replace function public.aula_toggle_fav(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v public.aula_items;
begin
  select * into v from public.aula_items where id = p_id;
  if v.id is null or not public.aula_can_see(v) then raise exception 'Contenido no disponible.'; end if;
  delete from public.aula_favs where item_id = p_id and user_id = auth.uid();
  if found then return false; end if;
  insert into public.aula_favs (item_id) values (p_id);
  return true;
end $$;

-- ---------- entregas ----------
-- El alumno (o su familia) entrega. Se puede cambiar hasta que el docente la corrige.
create or replace function public.aula_submit(p_item uuid, p_student uuid, p_body text, p_attachments jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v public.aula_items; b public.aula_submissions; att jsonb := coalesce(p_attachments, '[]'::jsonb);
begin
  if p_student not in (select public.aula_my_students()) then raise exception 'Alumno no disponible.'; end if;
  select * into v from public.aula_items where id = p_item;
  if v.id is null or not public.aula_student_sees(v, p_student) then raise exception 'Contenido no disponible.'; end if;
  if v.kind = 'material' then raise exception 'Un material no se entrega.'; end if;
  if length(trim(coalesce(p_body, ''))) = 0 and jsonb_array_length(att) = 0 then raise exception 'La entrega está vacía.'; end if;
  if jsonb_typeof(att) <> 'array' or jsonb_array_length(att) > 10 then raise exception 'Máximo 10 adjuntos.'; end if;
  select * into b from public.aula_submissions where item_id = p_item and student_id = p_student for update;
  if b.status = 'corregida' then raise exception 'Ya está corregida: no se puede cambiar.'; end if;
  if exists (select 1 from jsonb_array_elements(att) a where not (a ? 'path')
             or not (a->>'path' like 'u/' || auth.uid() || '/%' or coalesce(b.attachments, '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('path', a->>'path'))))
  then raise exception 'Adjunto inválido.'; end if;
  insert into public.aula_submissions (item_id, student_id, body, attachments, status, submitted_at, submitted_by)
  values (p_item, p_student, coalesce(p_body, ''), att, 'entregada', now(), auth.uid())
  on conflict (item_id, student_id) do update set body = excluded.body, attachments = excluded.attachments,
    status = 'entregada', submitted_at = now(), submitted_by = auth.uid();
end $$;

-- Entregas de un contenido (personal): todos los destinatarios, hayan entregado o no.
create or replace function public.aula_submissions_of(p_item uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v public.aula_items;
begin
  select * into v from public.aula_items where id = p_item;
  if v.id is null or not public.aula_staff_view(v.course_id, v.subject_id) then raise exception 'No tenés acceso.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('student_id', st.id, 'student_name', st.full_name,
      'status', coalesce(b.status, 'pendiente'), 'body', b.body, 'attachments', coalesce(b.attachments, '[]'::jsonb),
      'submitted_at', b.submitted_at, 'submitted_by', case when b.submitted_by is not null then public.aula_who(b.submitted_by) end,
      'late', b.submitted_at > v.due_at, 'score', b.score, 'feedback', b.feedback, 'graded_at', b.graded_at)
      order by st.full_name), '[]'::jsonb)
    from public.students st left join public.aula_submissions b on b.item_id = v.id and b.student_id = st.id
    where st.course_id = v.course_id and st.active and (v.recipients is null or st.id = any (v.recipients)));
end $$;

-- Corregir (p_status 'corregida') o devolver para rehacer ('devuelta'). Con nota y calificable: pasa a Nexo.
create or replace function public.aula_grade(p_item uuid, p_student uuid, p_score numeric, p_feedback text, p_status text default 'corregida')
returns void language plpgsql security definer set search_path = public as $$
declare v public.aula_items; aid uuid;
begin
  select * into v from public.aula_items where id = p_item for update;
  if v.id is null or not public.aula_can_manage(v.course_id, v.subject_id) then raise exception 'No podés corregir en esta aula.'; end if;
  if v.kind = 'material' then raise exception 'Un material no se corrige.'; end if;
  if p_status not in ('corregida','devuelta') then raise exception 'Estado inválido.'; end if;
  if not exists (select 1 from public.students st where st.id = p_student and st.course_id = v.course_id
                 and (v.recipients is null or st.id = any (v.recipients))) then raise exception 'El alumno no es destinatario.'; end if;
  if p_score is not null and not v.gradable then raise exception 'Este contenido no lleva nota.'; end if;
  if p_score is not null and (p_score < 1 or p_score > 10) then raise exception 'La nota va de 1 a 10.'; end if;
  if p_status = 'devuelta' then p_score := null; end if;
  insert into public.aula_submissions (item_id, student_id, status, score, feedback, graded_by, graded_at)
  values (p_item, p_student, p_status, p_score, nullif(trim(p_feedback), ''), auth.uid(), now())
  on conflict (item_id, student_id) do update set status = excluded.status, score = excluded.score,
    feedback = excluded.feedback, graded_by = auth.uid(), graded_at = now();
  if v.gradable then
    aid := v.assessment_id;
    if aid is null and p_score is not null then
      insert into public.assessments (course_id, subject_id, term, date, name)
      values (v.course_id, v.subject_id, v.term, coalesce(v.due_at, v.publish_at)::date, v.title) returning id into aid;
      update public.aula_items set assessment_id = aid where id = v.id;
    end if;
    if aid is not null then
      if p_score is null then
        delete from public.assessment_scores where assessment_id = aid and student_id = p_student;
      else
        insert into public.assessment_scores (assessment_id, student_id, score, observation)
        values (aid, p_student, p_score, 'Aula virtual')
        on conflict (assessment_id, student_id) do update set score = excluded.score;
      end if;
    end if;
  end if;
end $$;

-- ---------- comentarios ----------
create or replace function public.aula_comments_of(p_item uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'created_at', c.created_at,
           'author_name', public.aula_who(c.user_id), 'mine', c.user_id = auth.uid(),
           'staff', coalesce((select role from public.profiles where id = c.user_id) not in ('familia','alumno'), false),
           'can_delete', c.user_id = auth.uid() or public.aula_can_manage(i.course_id, i.subject_id))
         order by c.created_at), '[]'::jsonb)
  from public.aula_items i join public.aula_comments c on c.item_id = i.id
  where i.id = p_item and public.aula_can_see(i)
$$;
create or replace function public.aula_add_comment(p_item uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v public.aula_items; cid uuid;
begin
  select * into v from public.aula_items where id = p_item;
  if v.id is null or not public.aula_can_see(v) or v.status <> 'publicado' or v.publish_at > now() then raise exception 'Contenido no disponible.'; end if;
  if not v.allow_comments then raise exception 'Este contenido no admite comentarios.'; end if;
  if coalesce(public.my_role(), '') in ('impresion','consulta') then raise exception 'No podés comentar.'; end if;
  insert into public.aula_comments (item_id, body) values (p_item, trim(p_body)) returning id into cid;
  return cid;
end $$;
create or replace function public.aula_delete_comment(p_comment uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.aula_comments c using public.aula_items i
  where c.id = p_comment and i.id = c.item_id and (c.user_id = auth.uid() or public.aula_can_manage(i.course_id, i.subject_id));
  if not found then raise exception 'No podés borrar este comentario.'; end if;
end $$;

-- ---------- cuentas de alumnos (Secundaria) ----------
-- Lista para Dirección: alumnos de Secundaria de su nivel y su usuario, si tienen.
create or replace function public.aula_student_accounts(p_course text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_direccion() and public.can_view_course(p_course)) then raise exception 'Solo Dirección.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('student_id', st.id, 'student_name', st.full_name,
      'user_id', st.user_id, 'email', p.email, 'active', p.active, 'must_change_password', p.must_change_password)
      order by st.full_name), '[]'::jsonb)
    from public.students st join public.courses c on c.id = st.course_id
    left join public.profiles p on p.id = st.user_id
    where st.course_id = p_course and c.stage = 'secundaria' and st.active);
end $$;
-- Vincula (o desvincula) la cuenta de un alumno. La cuenta la crea la función admin-users (rol alumno).
create or replace function public.aula_link_student(p_student uuid, p_user uuid, p_link boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_direccion() and public.can_edit_course(public.student_course(p_student))) then raise exception 'Solo Dirección.'; end if;
  if not exists (select 1 from public.students st join public.courses c on c.id = st.course_id where st.id = p_student and c.stage = 'secundaria') then
    raise exception 'Solo los alumnos de Secundaria tienen usuario.';
  end if;
  if p_link then
    if not exists (select 1 from public.profiles where id = p_user and role = 'alumno') then raise exception 'La cuenta tiene que ser de alumno.'; end if;
    if exists (select 1 from public.students where user_id = p_user and id <> p_student) then raise exception 'Esa cuenta ya es de otro alumno.'; end if;
    update public.students set user_id = p_user where id = p_student;
  else
    update public.students set user_id = null where id = p_student and user_id = p_user;
  end if;
end $$;
-- Datos del alumno que entra (nombre y curso).
create or replace function public.aula_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('students', coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.first_name || ' ' || st.last_name,
           'course_id', st.course_id, 'course_name', c.name) order by st.first_name), '[]'::jsonb), 'on', public.aula_on())
  from public.aula_my_students() m join public.students st on st.id = m join public.courses c on c.id = st.course_id
$$;

-- ---------- archivos: bucket privado "aula" (20 MB por archivo) ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('aula', 'aula', false, 20971520) on conflict (id) do nothing;

create or replace function public.aula_can_read_file(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_path like 'u/' || auth.uid() || '/%'
    or exists (select 1 from public.aula_items i where i.attachments @> jsonb_build_array(jsonb_build_object('path', p_path))
               and public.aula_can_see(i))
    or exists (select 1 from public.aula_submissions b join public.aula_items i on i.id = b.item_id
               where b.attachments @> jsonb_build_array(jsonb_build_object('path', p_path))
                 and (public.aula_staff_view(i.course_id, i.subject_id) or b.student_id in (select public.aula_my_students())))
$$;
create policy "aula: leer archivo" on storage.objects for select to authenticated
  using (bucket_id = 'aula' and public.aula_can_read_file(name));
create policy "aula: subir archivo" on storage.objects for insert to authenticated
  with check (bucket_id = 'aula' and (public.my_role() in ('direccion','docente','familia') or public.aula_is_alumno())
              and name like 'u/' || auth.uid() || '/%');
create policy "aula: borrar archivo propio" on storage.objects for delete to authenticated
  using (bucket_id = 'aula' and name like 'u/' || auth.uid() || '/%');

create trigger audit after insert or update or delete on public.aula_items for each row execute function public.audit();
create trigger audit after insert or update or delete on public.aula_submissions for each row execute function public.audit();

-- ---------- permisos de funciones ----------
revoke execute on function public.aula_is_alumno(), public.aula_on(), public.aula_class_ok(text, text),
  public.aula_can_manage(text, text), public.aula_staff_view(text, text), public.aula_my_students(),
  public.aula_student_sees(public.aula_items, uuid), public.aula_can_see(public.aula_items), public.aula_who(uuid),
  public._aula_item_json(public.aula_items, uuid), public.aula_can_read_file(text) from anon, public, authenticated;
grant execute on function public.aula_can_read_file(text), public.aula_is_alumno() to authenticated;
revoke execute on function public.aula_term_of(date), public.aula_classes(), public.aula_items_of(text, text, uuid),
  public.aula_pending(uuid),
  public.aula_save_item(uuid, text, text, text, text, text, jsonb, uuid[], text, timestamptz, timestamptz, boolean, smallint, boolean),
  public.aula_delete_item(uuid), public.aula_toggle_fav(uuid), public.aula_submit(uuid, uuid, text, jsonb),
  public.aula_submissions_of(uuid), public.aula_grade(uuid, uuid, numeric, text, text),
  public.aula_comments_of(uuid), public.aula_add_comment(uuid, text), public.aula_delete_comment(uuid),
  public.aula_student_accounts(text), public.aula_link_student(uuid, uuid, boolean), public.aula_me() from anon, public;
grant execute on function public.aula_term_of(date), public.aula_classes(), public.aula_items_of(text, text, uuid),
  public.aula_pending(uuid),
  public.aula_save_item(uuid, text, text, text, text, text, jsonb, uuid[], text, timestamptz, timestamptz, boolean, smallint, boolean),
  public.aula_delete_item(uuid), public.aula_toggle_fav(uuid), public.aula_submit(uuid, uuid, text, jsonb),
  public.aula_submissions_of(uuid), public.aula_grade(uuid, uuid, numeric, text, text),
  public.aula_comments_of(uuid), public.aula_add_comment(uuid, text), public.aula_delete_comment(uuid),
  public.aula_student_accounts(text), public.aula_link_student(uuid, uuid, boolean), public.aula_me() to authenticated;
