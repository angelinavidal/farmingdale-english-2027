-- Farmingdale – English Assessment & Tracking System 2027
-- 014: Families & Attendance (esquema propio "familias"). Misma base y mismo login.
--
-- Después de aplicar:
--   1. Project Settings → API (Data API) → Exposed schemas: agregar "familias".
--   2. Volver a publicar la función admin-users (acepta el rol Preceptoría).
--
-- Reglas (decididas el 02/12/2026, ver Familias/BORRADOR_v1_familias.md):
--   · Rol nuevo "preceptoria": ve todos los cursos y alumnos (no las notas), carga la asistencia
--     del día completo y los datos de las familias, imprime los informes aprobados y los marca entregados.
--   · Asistencia: una fila por alumno y día SOLO para las excepciones (Ausente, Tarde, Retiro anticipado).
--     Sin fila = presente. "attendance_days" registra que el curso ya se tomó ese día.
--   · Padres y tutores: se cargan en bloque desde Excel (import_guardians) y se corrigen de a uno.
--     Un alumno puede estar en más de una familia (padres separados); los hermanos comparten familia.
--   · Las docentes y Consulta ven la asistencia de sus cursos (solo lectura) y, de las familias,
--     solo nombre, vínculo y teléfono (course_contacts). No ven DNI, email ni dirección.
--   · Informe mensual por alumno: la docente escribe el comentario y lo presenta; Dirección aprueba
--     u observa (como el Daily Plan). Al aprobar se guarda una foto (snapshot) de notas y asistencia.
--     Si la docente cambia un informe aprobado, vuelve a revisión.

-- ============================================================
-- Rol nuevo: Preceptoría
-- ============================================================
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('direccion','docente','consulta','impresion','preceptoria'));

create or replace function public.is_preceptoria() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'preceptoria', false)
$$;
revoke execute on function public.is_preceptoria() from anon, public;   -- 014b en Supabase
grant execute on function public.is_preceptoria() to authenticated;

-- Preceptoría ve cursos y alumnos de todo el colegio (no notas: esas tablas siguen con can_view_course).
create policy courses_select_preceptoria on public.courses for select to authenticated
  using (public.is_preceptoria());
create policy students_select_preceptoria on public.students for select to authenticated
  using (public.is_preceptoria());

create schema if not exists familias;
revoke all on schema familias from anon, public;
grant usage on schema familias to authenticated;

-- Dirección o Preceptoría.
create or replace function familias.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('direccion','preceptoria'), false)
$$;

-- Ve los datos de un alumno: Dirección, Preceptoría o quien ve su curso.
create or replace function familias.can_view_student(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select familias.is_staff() or public.can_view_course(public.student_course(s))
$$;

-- ============================================================
-- Configuración y días sin clase
-- ============================================================
create table familias.settings (
  id            smallint primary key default 1 check (id = 1),
  late_weight   numeric(3,2) not null default 0.5 check (late_weight between 0 and 1),   -- llegada tarde
  early_weight  numeric(3,2) not null default 0.5 check (early_weight between 0 and 1),  -- retiro anticipado
  yearly_limit  numeric(5,2) not null default 20 check (yearly_limit > 0),               -- faltas por año
  warn_pct      smallint not null default 80 check (warn_pct between 1 and 100),         -- aviso al llegar a este %
  updated_by    uuid references auth.users(id),
  updated_at    timestamptz not null default now()
);
insert into familias.settings (id) values (1);

create table familias.days_off (
  date       date primary key,
  reason     text not null check (length(trim(reason)) between 1 and 120),
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);

-- ============================================================
-- Asistencia
-- ============================================================
create table familias.attendance (
  student_id uuid not null references public.students(id),
  date       date not null,
  status     text not null check (status in ('absent','late','early_leave')),
  justified  boolean not null default false,
  reason     text check (length(reason) <= 300),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  primary key (student_id, date)
);
create index attendance_date on familias.attendance (date);

-- El curso ya tomó asistencia ese día (aunque todos hayan estado presentes).
create table familias.attendance_days (
  course_id  text not null references public.courses(id),
  date       date not null,
  taken_by   uuid references auth.users(id),
  taken_at   timestamptz not null default now(),
  primary key (course_id, date)
);

-- Fines de semana y días sin clase no se cargan.
create or replace function familias.check_school_day() returns trigger
language plpgsql security definer set search_path = familias, public as $$
begin
  if extract(isodow from new.date) > 5 then
    raise exception 'El % es fin de semana: no hay clases.', to_char(new.date, 'DD/MM/YYYY');
  end if;
  if exists (select 1 from familias.days_off where date = new.date) then
    raise exception 'El % es un día sin clases.', to_char(new.date, 'DD/MM/YYYY');
  end if;
  if tg_table_name = 'attendance_days' then
    new.taken_by := auth.uid(); new.taken_at := now();
  end if;
  return new;
end $$;
create trigger school_day before insert or update on familias.attendance
  for each row execute function familias.check_school_day();
create trigger school_day before insert or update on familias.attendance_days
  for each row execute function familias.check_school_day();
create trigger stamp before insert or update on familias.attendance
  for each row execute function public.stamp_row();

-- Faltas que suma un registro de asistencia, según la configuración.
create or replace function familias.weight(st text) returns numeric
language sql stable security definer set search_path = familias, public as $$
  select case st when 'absent' then 1
                 when 'late' then (select late_weight from familias.settings where id = 1)
                 when 'early_leave' then (select early_weight from familias.settings where id = 1)
                 else 0 end
$$;

-- ============================================================
-- Familias, padres y tutores
-- ============================================================
create table familias.families (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 120),
  notes      text check (length(notes) <= 2000),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

create table familias.guardians (
  id               uuid primary key default gen_random_uuid(),
  family_id        uuid not null references familias.families(id) on delete cascade,
  last_name        text not null check (length(trim(last_name)) between 1 and 80),
  first_name       text not null check (length(trim(first_name)) between 1 and 80),
  relation         text not null default 'Tutor/a' check (length(trim(relation)) between 1 and 40),  -- Madre, Padre, Tutor/a, Abuela…
  dni              text check (dni ~ '^[0-9]{6,9}$'),         -- solo números
  email            text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone            text check (length(phone) <= 40),
  phone2           text check (length(phone2) <= 40),
  address          text check (length(address) <= 200),
  receives_reports boolean not null default true,
  emergency        boolean not null default false,
  can_pick_up      boolean not null default false,
  notes            text check (length(notes) <= 1000),
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  updated_by       uuid references auth.users(id),
  updated_at       timestamptz not null default now()
);
create unique index guardians_dni on familias.guardians (dni) where dni is not null;
create index guardians_family on familias.guardians (family_id);

create table familias.family_students (
  family_id  uuid not null references familias.families(id) on delete cascade,
  student_id uuid not null references public.students(id),
  primary key (family_id, student_id)
);
create index family_students_student on familias.family_students (student_id);

create trigger stamp before insert or update on familias.families
  for each row execute function public.stamp_row();
create trigger stamp before insert or update on familias.guardians
  for each row execute function public.stamp_row();

-- Contactos de un curso para las docentes: solo nombre, vínculo y teléfonos.
create or replace function familias.course_contacts(p_course text)
returns table (student_id uuid, guardian_id uuid, full_name text, relation text, phone text, phone2 text,
               emergency boolean, can_pick_up boolean)
language sql stable security definer set search_path = familias, public as $$
  select fs.student_id, g.id, g.last_name || ', ' || g.first_name, g.relation, g.phone, g.phone2, g.emergency, g.can_pick_up
  from familias.family_students fs
  join public.students s on s.id = fs.student_id
  join familias.guardians g on g.family_id = fs.family_id
  where s.course_id = p_course
    and (familias.is_staff() or public.can_view_course(p_course))
  order by s.last_name, s.first_name, g.emergency desc, g.last_name
$$;

-- ============================================================
-- Importación desde Excel
-- ============================================================
-- Texto comparable: minúsculas, sin acentos ni espacios repetidos.
create or replace function familias.norm(t text) returns text
language sql immutable set search_path = familias, public as $$
  select regexp_replace(lower(translate(trim(coalesce(t, '')),
    'ÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÂÊÎÔÛÑáéíóúàèìòùäëïöüâêîôûñ', 'AEIOUAEIOUAEIOUAEIOUNaeiouaeiouaeiouaeioun')), '\s+', ' ', 'g')
$$;

create or replace function familias.yes(t text, dflt boolean) returns boolean
language sql immutable set search_path = familias, public as $$
  select case when familias.norm(t) in ('si','s','x','yes','y','1','true','verdadero') then true
              when familias.norm(t) in ('no','n','0','false','falso') then false
              else dflt end
$$;

-- p_rows: [{ row, student, course, relation, last_name, first_name, dni, email, phone, phone2, address,
--            receives_reports, emergency, can_pick_up }]  (una fila por tutor y alumno; textos del Excel)
-- p_dry_run = true: devuelve el resultado fila por fila sin guardar nada (vista previa).
-- Busca al tutor por DNI, después por email, después por nombre dentro de la familia del alumno.
-- Si el tutor ya existe, el alumno se suma a su familia (así se agrupan los hermanos).
create or replace function familias.import_guardians(p_rows jsonb, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare
  r jsonb; out jsonb := '[]'::jsonb; res jsonb;
  v_row int; v_course text; v_student uuid; v_last text; v_first text; v_dni text; v_email text;
  g familias.guardians; v_family uuid; v_status text; v_msg text; sugg text;
  n_new int := 0; n_upd int := 0; n_err int := 0; n_fam int := 0;
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría pueden importar familias.'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Formato inválido.'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception 'Máximo 3000 filas por importación.'; end if;

  begin
    for r in select * from jsonb_array_elements(p_rows) loop
      v_row := nullif(r->>'row', '')::int;
      v_course := upper(regexp_replace(coalesce(r->>'course', ''), '\s', '', 'g'));
      v_last := trim(coalesce(r->>'last_name', '')); v_first := trim(coalesce(r->>'first_name', ''));
      v_dni := nullif(regexp_replace(coalesce(r->>'dni', ''), '\D', '', 'g'), '');
      v_email := nullif(lower(trim(coalesce(r->>'email', ''))), '');
      v_status := null; v_msg := null; g := null; v_family := null;

      select id into v_student from public.students
       where course_id = v_course and active and familias.norm(full_name) = familias.norm(r->>'student');
      if v_student is null then
        select string_agg(full_name, ' / ') into sugg from (
          select full_name from public.students
           where course_id = v_course and active
             and familias.norm(split_part(full_name, ',', 1)) = familias.norm(split_part(r->>'student', ',', 1))
           limit 3) x;
        v_status := 'error';
        v_msg := case when not exists (select 1 from public.courses where id = v_course) then 'Curso inexistente: ' || coalesce(nullif(r->>'course', ''), '(vacío)')
                      else 'Alumno no encontrado en ' || v_course || coalesce(' · ¿Quisiste decir ' || sugg || '?', '') end;
      elsif v_last = '' or v_first = '' then
        v_status := 'error'; v_msg := 'Falta apellido o nombre del tutor';
      elsif v_dni is not null and v_dni !~ '^[0-9]{6,9}$' then
        v_status := 'error'; v_msg := 'DNI inválido: ' || (r->>'dni');
      elsif v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
        v_status := 'error'; v_msg := 'Email inválido: ' || v_email;
      elsif length(v_last) > 80 or length(v_first) > 80 or length(trim(coalesce(r->>'relation', ''))) > 40
         or length(trim(coalesce(r->>'phone', ''))) > 40 or length(trim(coalesce(r->>'phone2', ''))) > 40
         or length(trim(coalesce(r->>'address', ''))) > 200 then
        v_status := 'error'; v_msg := 'Algún dato es demasiado largo (nombre 80, vínculo 40, teléfono 40, dirección 200 caracteres)';
      end if;

      if v_status is null then
        if v_dni is not null then select * into g from familias.guardians where dni = v_dni; end if;
        if g.id is null and v_email is not null then
          select * into g from familias.guardians where lower(email) = v_email order by created_at limit 1;
        end if;
        if g.id is null then
          select gg.* into g from familias.guardians gg
            join familias.family_students fs on fs.family_id = gg.family_id and fs.student_id = v_student
           where familias.norm(gg.last_name) = familias.norm(v_last) and familias.norm(gg.first_name) = familias.norm(v_first)
           limit 1;
        end if;
        if g.id is not null and v_dni is not null and g.dni = v_dni and familias.norm(g.last_name) <> familias.norm(v_last) then
          v_status := 'error';
          v_msg := 'El DNI ' || v_dni || ' ya es de ' || g.last_name || ', ' || g.first_name;
        end if;
      end if;

      if v_status is null then
        if g.id is not null then
          v_family := g.family_id;
          update familias.guardians set
            last_name = v_last, first_name = v_first,
            relation = coalesce(nullif(trim(r->>'relation'), ''), relation),
            dni = coalesce(v_dni, dni), email = coalesce(v_email, email),
            phone = coalesce(nullif(trim(r->>'phone'), ''), phone),
            phone2 = coalesce(nullif(trim(r->>'phone2'), ''), phone2),
            address = coalesce(nullif(trim(r->>'address'), ''), address),
            receives_reports = familias.yes(r->>'receives_reports', receives_reports),
            emergency = familias.yes(r->>'emergency', emergency),
            can_pick_up = familias.yes(r->>'can_pick_up', can_pick_up)
          where id = g.id;
          v_status := 'update'; n_upd := n_upd + 1;
          v_msg := 'Ya cargado: se actualizan sus datos';
        else
          select family_id into v_family from familias.family_students where student_id = v_student order by family_id limit 1;
          if v_family is null then
            insert into familias.families (name)
              values ((select last_name from public.students where id = v_student)) returning id into v_family;
            n_fam := n_fam + 1;
          end if;
          insert into familias.guardians (family_id, last_name, first_name, relation, dni, email, phone, phone2, address,
                                          receives_reports, emergency, can_pick_up)
          values (v_family, v_last, v_first, coalesce(nullif(trim(r->>'relation'), ''), 'Tutor/a'), v_dni, v_email,
                  nullif(trim(r->>'phone'), ''), nullif(trim(r->>'phone2'), ''), nullif(trim(r->>'address'), ''),
                  familias.yes(r->>'receives_reports', true), familias.yes(r->>'emergency', false), familias.yes(r->>'can_pick_up', false));
          v_status := 'new'; n_new := n_new + 1; v_msg := 'Tutor nuevo';
        end if;
        if not exists (select 1 from familias.family_students where family_id = v_family and student_id = v_student) then
          insert into familias.family_students (family_id, student_id) values (v_family, v_student);
          if v_status = 'update' then v_msg := 'Ya cargado: se suma este alumno a su familia (hermanos)'; end if;
        end if;
      else
        n_err := n_err + 1;
      end if;

      out := out || jsonb_build_object('row', v_row, 'status', v_status, 'message', v_msg, 'family_id', v_family);
    end loop;

    if p_dry_run then raise exception using errcode = 'P0001', message = '__familias_dry_run__'; end if;
  exception when sqlstate 'P0001' then
    if sqlerrm <> '__familias_dry_run__' then raise; end if;
  end;

  return jsonb_build_object('dry_run', p_dry_run, 'rows', out,
    'new', n_new, 'updated', n_upd, 'errors', n_err, 'new_families', n_fam);
end $$;

-- ============================================================
-- Informes mensuales
-- ============================================================
create table familias.monthly_reports (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references public.students(id),
  month          date not null check (extract(day from month) = 1),
  comment        text check (length(comment) <= 3000),
  status         text not null default 'Draft'
                 check (status in ('Draft','Under review','Changes requested','Approved')),
  review_comment text check (length(review_comment) <= 2000),
  reviewed_by    uuid references auth.users(id),
  reviewed_at    timestamptz,
  snapshot       jsonb,                                  -- notas y asistencia al momento de aprobar
  delivered_by   uuid references auth.users(id),
  delivered_at   timestamptz,
  created_by     uuid references auth.users(id),
  created_at     timestamptz not null default now(),
  updated_by     uuid references auth.users(id),
  updated_at     timestamptz not null default now(),
  unique (student_id, month)
);
create index monthly_reports_month on familias.monthly_reports (month);

-- Datos del informe (sin control de permisos: la usan report_data y el disparador de aprobación).
create or replace function familias._report_data(p_student uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
declare
  s public.students; m0 date := date_trunc('month', p_month)::date; m1 date; y0 date; v_term smallint;
  cfg familias.settings; school_days int; res jsonb;
begin
  m1 := (m0 + interval '1 month')::date;
  y0 := date_trunc('year', m0)::date;
  select * into s from public.students where id = p_student;
  if s.id is null then return null; end if;
  select * into cfg from familias.settings where id = 1;

  -- Trimestre del informe: el de las evaluaciones del mes; si no hay, el de la última anterior.
  select max(term) into v_term from public.assessments where course_id = s.course_id and date >= m0 and date < m1;
  if v_term is null then
    select term into v_term from public.assessments where course_id = s.course_id and date < m1 order by date desc limit 1;
  end if;
  v_term := coalesce(v_term, 1);

  select count(*) into school_days
  from generate_series(m0, least(m1 - 1, current_date), interval '1 day') d
  where extract(isodow from d) <= 5 and not exists (select 1 from familias.days_off o where o.date = d::date);

  select jsonb_build_object(
    'student', jsonb_build_object('id', s.id, 'full_name', s.full_name, 'course_id', s.course_id,
                                  'course', (select name from public.courses where id = s.course_id)),
    'month', to_char(m0, 'YYYY-MM-DD'),
    'term', v_term,
    'families', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name,
        'guardians', coalesce((select jsonb_agg(jsonb_build_object('name', g.last_name || ', ' || g.first_name, 'relation', g.relation)
                               order by g.last_name) from familias.guardians g where g.family_id = f.id and g.receives_reports), '[]'::jsonb))
        order by f.name)
      from familias.families f join familias.family_students fs on fs.family_id = f.id where fs.student_id = s.id), '[]'::jsonb),
    'evaluations', coalesce((select jsonb_agg(jsonb_build_object(
          'subject_id', a.subject_id, 'subject', sub.name, 'name', a.name, 'date', a.date,
          'score', sc.score, 'recovery_score', sc.recovery_score) order by sub.sort, a.date, a.name)
        from public.assessments a
        join public.subjects sub on sub.id = a.subject_id
        join public.assessment_scores sc on sc.assessment_id = a.id and sc.student_id = s.id
        where a.course_id = s.course_id and a.date >= m0 and a.date < m1
          and (sc.score is not null or sc.recovery_score is not null)), '[]'::jsonb),
    'term_grades', coalesce((select jsonb_agg(jsonb_build_object('subject_id', sub.id, 'subject', sub.name,
          'score', tg.score, 'in_official_avg', sub.in_official_avg) order by sub.sort)
        from public.subjects sub
        left join public.term_grades tg on tg.subject_id = sub.id and tg.student_id = s.id and tg.term = v_term), '[]'::jsonb),
    'official_avg', (select case when count(tg.score) = 4 then round(avg(tg.score), 2) end
        from public.term_grades tg join public.subjects sub on sub.id = tg.subject_id and sub.in_official_avg
        where tg.student_id = s.id and tg.term = v_term),
    'attendance', jsonb_build_object(
      'school_days', school_days,
      'absent', (select count(*) from familias.attendance where student_id = s.id and date >= m0 and date < m1 and status = 'absent'),
      'absent_justified', (select count(*) from familias.attendance where student_id = s.id and date >= m0 and date < m1 and status = 'absent' and justified),
      'late', (select count(*) from familias.attendance where student_id = s.id and date >= m0 and date < m1 and status = 'late'),
      'early_leave', (select count(*) from familias.attendance where student_id = s.id and date >= m0 and date < m1 and status = 'early_leave'),
      'month_total', (select coalesce(sum(familias.weight(status)), 0) from familias.attendance where student_id = s.id and date >= m0 and date < m1),
      'year_total', (select coalesce(sum(familias.weight(status)), 0) from familias.attendance where student_id = s.id and date >= y0 and date < m1),
      'yearly_limit', cfg.yearly_limit,
      'dates', coalesce((select jsonb_agg(jsonb_build_object('date', date, 'status', status, 'justified', justified) order by date)
        from familias.attendance where student_id = s.id and date >= m0 and date < m1), '[]'::jsonb))
  ) into res;
  return res;
end $$;

-- Vista previa del informe: Dirección y quien ve el curso (Preceptoría no ve notas: usa la foto aprobada).
create or replace function familias.report_data(p_student uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
begin
  if not (public.is_direccion() or public.can_view_course(public.student_course(p_student))) then
    raise exception 'No tenés permiso para ver este informe.';
  end if;
  return familias._report_data(p_student, p_month);
end $$;

-- Flujo del informe (como el Daily Plan):
--   Docente: escribe el comentario y lo presenta (Draft/Changes requested → Under review) o lo retira.
--            Si cambia el comentario de un informe aprobado, vuelve a "Under review".
--   Dirección: aprueba (se guarda la foto) u observa (Changes requested) con comentario.
--   Preceptoría: solo marca entregado un informe aprobado.
create or replace function familias.report_guard() returns trigger
language plpgsql security definer set search_path = familias, public as $$
declare
  dir boolean := public.is_direccion();
  teacher boolean := public.can_edit_course(public.student_course(new.student_id));
begin
  if tg_op = 'UPDATE' and (new.student_id <> old.student_id or new.month <> old.month) then
    raise exception 'Un informe no puede cambiar de alumno ni de mes.';
  end if;

  if dir then
    if tg_op = 'INSERT' or new.status is distinct from old.status or new.review_comment is distinct from old.review_comment then
      if new.status in ('Approved', 'Changes requested') then new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
    else
      new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
    end if;
    if new.status = 'Approved' and (tg_op = 'INSERT' or old.status <> 'Approved') then
      new.snapshot := familias._report_data(new.student_id, new.month);
      new.delivered_by := null; new.delivered_at := null;
    elsif new.status <> 'Approved' then
      new.snapshot := null; new.delivered_by := null; new.delivered_at := null;
    else
      new.snapshot := old.snapshot;
    end if;
  elsif teacher then
    if tg_op = 'INSERT' then
      if new.status not in ('Draft', 'Under review') then new.status := 'Draft'; end if;
      new.review_comment := null; new.reviewed_by := null; new.reviewed_at := null;
      new.snapshot := null; new.delivered_by := null; new.delivered_at := null;
    else
      new.review_comment := old.review_comment; new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
      new.snapshot := old.snapshot; new.delivered_by := old.delivered_by; new.delivered_at := old.delivered_at;
      if new.status is distinct from old.status
         and not (new.status = 'Under review' and old.status in ('Draft', 'Changes requested'))
         and not (new.status = 'Draft' and old.status = 'Under review') then
        raise exception 'Solo Dirección aprueba u observa informes.';
      end if;
      if old.status = 'Approved' and new.comment is distinct from old.comment then
        new.status := 'Under review'; new.snapshot := null; new.delivered_by := null; new.delivered_at := null;
      end if;
    end if;
  elsif public.is_preceptoria() and tg_op = 'UPDATE' then
    if new.comment is distinct from old.comment or new.status is distinct from old.status
       or new.review_comment is distinct from old.review_comment or new.snapshot is distinct from old.snapshot then
      raise exception 'Preceptoría solo puede marcar informes como entregados.';
    end if;
    if old.status <> 'Approved' then raise exception 'Solo se entregan informes aprobados por Dirección.'; end if;
    new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
    if new.delivered_at is not null and old.delivered_at is null then
      new.delivered_by := auth.uid(); new.delivered_at := now();
    elsif new.delivered_at is null then
      new.delivered_by := null;
    else
      new.delivered_by := old.delivered_by; new.delivered_at := old.delivered_at;
    end if;
  else
    raise exception 'No tenés permiso para modificar este informe.';
  end if;
  return new;
end $$;
create trigger guard before insert or update on familias.monthly_reports
  for each row execute function familias.report_guard();
create trigger stamp before insert or update on familias.monthly_reports
  for each row execute function public.stamp_row();

-- ============================================================
-- Registro de cambios
-- ============================================================
create trigger audit after insert or update or delete on familias.families        for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.guardians       for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.family_students for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.attendance      for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.monthly_reports for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.settings        for each row execute function public.audit();
create trigger audit after insert or update or delete on familias.days_off        for each row execute function public.audit();

-- ============================================================
-- Row Level Security
-- ============================================================
alter table familias.settings        enable row level security;
alter table familias.days_off        enable row level security;
alter table familias.attendance      enable row level security;
alter table familias.attendance_days enable row level security;
alter table familias.families        enable row level security;
alter table familias.guardians       enable row level security;
alter table familias.family_students enable row level security;
alter table familias.monthly_reports enable row level security;

-- Configuración y días sin clase: los ve cualquier usuario habilitado.
create policy settings_select on familias.settings for select to authenticated using (public.my_role() is not null);
create policy settings_update on familias.settings for update to authenticated
  using (public.is_direccion()) with check (public.is_direccion());
create policy daysoff_select on familias.days_off for select to authenticated using (public.my_role() is not null);
create policy daysoff_write on familias.days_off for all to authenticated
  using (familias.is_staff()) with check (familias.is_staff());

-- Asistencia: la carga Preceptoría (y Dirección); la ven además quienes ven el curso.
create policy att_select on familias.attendance for select to authenticated
  using (familias.can_view_student(student_id));
create policy att_write on familias.attendance for all to authenticated
  using (familias.is_staff()) with check (familias.is_staff());
create policy attdays_select on familias.attendance_days for select to authenticated
  using (familias.is_staff() or public.can_view_course(course_id));
create policy attdays_write on familias.attendance_days for all to authenticated
  using (familias.is_staff()) with check (familias.is_staff());

-- Familias: solo Dirección y Preceptoría (las docentes usan course_contacts).
create policy fam_all on familias.families for all to authenticated
  using (familias.is_staff()) with check (familias.is_staff());
create policy guard_all on familias.guardians for all to authenticated
  using (familias.is_staff()) with check (familias.is_staff());
create policy famst_all on familias.family_students for all to authenticated
  using (familias.is_staff()) with check (familias.is_staff());

-- Informes: los ven Dirección, Preceptoría y quienes ven el curso; los escriben la docente del curso
-- (con edición) y Dirección; Preceptoría solo los marca entregados (el disparador lo controla).
create policy rep_select on familias.monthly_reports for select to authenticated
  using (familias.can_view_student(student_id));
create policy rep_insert on familias.monthly_reports for insert to authenticated
  with check (public.is_direccion() or public.can_edit_course(public.student_course(student_id)));
create policy rep_update on familias.monthly_reports for update to authenticated
  using (familias.is_staff() or public.can_edit_course(public.student_course(student_id)))
  with check (familias.is_staff() or public.can_edit_course(public.student_course(student_id)));
create policy rep_delete on familias.monthly_reports for delete to authenticated
  using (public.is_direccion());

revoke all on all tables in schema familias from anon, public;
grant select, update on familias.settings to authenticated;
grant select, insert, update, delete on familias.days_off, familias.attendance, familias.attendance_days,
  familias.families, familias.guardians, familias.family_students, familias.monthly_reports to authenticated;

revoke execute on all functions in schema familias from anon, public, authenticated;
grant execute on function familias.is_staff(), familias.can_view_student(uuid), familias.weight(text),
  familias.course_contacts(text), familias.import_guardians(jsonb, boolean), familias.report_data(uuid, date),
  familias.norm(text), familias.yes(text, boolean) to authenticated;
