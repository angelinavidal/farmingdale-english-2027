-- 046: Admisiones (etapa 1): consultas, postulantes, entrevistas, vacantes y paso a legajo. Carga manual.
-- La ven Dirección (el directivo de nivel, solo su nivel) y Preceptoría. Resolver (admitido, lista de espera,
-- no admitido), el cupo, los ajustes y las notas confidenciales son solo de Dirección.

insert into public.app_sections (key) values ('admisiones') on conflict (key) do nothing;

create or replace function familias.adm_stage_ok(p_stage text) returns boolean
language sql stable security definer set search_path = public as $$
  select not public.dir_scoped()
      or exists (select 1 from public.act_heads where user_id = auth.uid() and (level = p_stage or level like p_stage || '\_%'))
$$;

-- Orden único de sala/grado/año, para saber a qué curso pasa cada alumno: Sala de 2 = 2 … 6° de Secundaria = 17.
create or replace function familias.adm_ord(p_stage text, p_level int) returns int
language sql immutable set search_path = familias as $$
  select p_level + case p_stage when 'jardin' then 0 when 'primaria' then 5 else 11 end
$$;

create table familias.admission_settings (
  id           int primary key default 1 check (id = 1),
  cycle        smallint not null default 2028 check (cycle between 2027 and 2100),
  reserve_days smallint not null default 7 check (reserve_days between 1 and 90),
  documents    text[] not null default array['DNI del alumno','DNI de los responsables','Partida de nacimiento','Carnet de vacunas',
                                             'Último boletín','Constancia o pase de la escuela anterior'],
  evaluations  text[] not null default array['Entrevista con la familia','Diagnóstico de inglés','Diagnóstico de Lengua y Matemática','Equipo de orientación'],
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
insert into familias.admission_settings default values;

create table familias.admission_vacancies (
  cycle    smallint not null,
  stage    text not null check (stage in ('jardin','primaria','secundaria')),
  level    smallint not null check (level between 1 and 6),
  capacity smallint not null default 0 check (capacity between 0 and 500),
  leaving  smallint not null default 0 check (leaving between 0 and 500),   -- alumnos actuales que avisaron que no siguen
  primary key (cycle, stage, level)
);

create table familias.admission_applicants (
  id            uuid primary key default gen_random_uuid(),
  cycle         smallint not null,
  stage         text not null check (stage in ('jardin','primaria','secundaria')),
  level         smallint not null,
  last_name     text not null check (length(trim(last_name)) between 1 and 80),
  first_name    text not null check (length(trim(first_name)) between 1 and 80),
  dni           text check (dni ~ '^[0-9]{6,9}$'),
  birth_date    date,
  nationality   text check (length(nationality) <= 60),
  address       text check (length(address) <= 200),
  city          text check (length(city) <= 80),
  prev_school   text check (length(prev_school) <= 120),
  english_level text check (length(english_level) <= 60),
  source        text check (length(source) <= 60),
  priority      text not null default 'none' check (priority in ('sibling','staff','alumni','none')),
  step          text not null default 'inquiry' check (step in ('inquiry','visit','application','evaluation','resolution','reserved','enrolled','withdrawn')),
  step_since    date not null default current_date,
  resolution    text check (resolution in ('admitted','waitlist','rejected')),
  reason        text check (length(reason) <= 1000),        -- motivo del rechazo o del desistimiento
  next_action   text check (length(next_action) <= 200),
  next_date     date,
  offered_until date,
  reserved_on   date,
  receipt       text check (length(receipt) <= 120),
  documents     text[] not null default '{}',               -- documentos recibidos
  notes         text check (length(notes) <= 2000),
  consent       boolean not null default false,
  student_id    uuid references public.students(id) on delete set null,
  created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now(),
  check ((stage = 'jardin' and level between 2 and 5) or (stage <> 'jardin' and level between 1 and 6))
);
create index admission_applicants_cycle on familias.admission_applicants (cycle, step);

create table familias.admission_guardians (
  id           uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references familias.admission_applicants(id) on delete cascade,
  last_name    text not null check (length(trim(last_name)) between 1 and 80),
  first_name   text not null check (length(trim(first_name)) between 1 and 80),
  relation     text not null default 'Tutor/a' check (length(trim(relation)) between 1 and 40),
  dni          text check (dni ~ '^[0-9]{6,9}$'),
  email        text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone        text check (length(phone) <= 40),
  created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
create index admission_guardians_applicant on familias.admission_guardians (applicant_id);

create table familias.admission_evaluations (
  id           uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references familias.admission_applicants(id) on delete cascade,
  kind         text not null check (length(trim(kind)) between 1 and 80),
  who          text check (length(who) <= 120),
  date         date,
  status       text not null default 'planned' check (status in ('planned','done','missed')),
  result       text check (length(result) <= 200),
  created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
create index admission_evaluations_applicant on familias.admission_evaluations (applicant_id);

-- Confidencial: apoyos / inclusión y notas de entrevista. Solo Dirección. No va al registro de cambios.
create table familias.admission_private (
  applicant_id    uuid primary key references familias.admission_applicants(id) on delete cascade,
  support_needs   text check (length(support_needs) <= 2000),
  interview_notes text check (length(interview_notes) <= 4000),
  created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);

-- Historial de cada postulante (lo escribe la base).
create table familias.admission_log (
  id           bigint generated always as identity primary key,
  applicant_id uuid not null references familias.admission_applicants(id) on delete cascade,
  at           timestamptz not null default now(),
  user_id      uuid,
  text         text not null
);

create or replace function familias.adm_step_name(s text) returns text language sql immutable set search_path = familias as $$
  select case s when 'inquiry' then 'Consulta' when 'visit' then 'Visita' when 'application' then 'Solicitud' when 'evaluation' then 'Evaluación y entrevistas'
    when 'resolution' then 'Resolución' when 'reserved' then 'Reserva de vacante' when 'enrolled' then 'Matriculado' else 'Desistió' end
$$;

create or replace function familias.adm_guard() returns trigger
language plpgsql security definer set search_path = familias, public as $$
declare dir boolean := coalesce(public.is_direccion(), false); enrolling boolean := coalesce(current_setting('farm.enrolling', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if new.step not in ('inquiry','visit','application','evaluation') then raise exception 'Una consulta nueva empieza antes de la resolución.'; end if;
    new.resolution := null; new.student_id := null; new.step_since := current_date;
    return new;
  end if;
  if enrolling then new.step_since := current_date; return new; end if;
  if new.student_id is distinct from old.student_id and new.student_id is not null then raise exception 'El alumno se crea al matricular.'; end if;
  if old.step = 'enrolled' and new.step <> 'enrolled' then raise exception 'Ya está matriculado.'; end if;
  if new.step = 'enrolled' and old.step <> 'enrolled' then raise exception 'Usá el botón Matricular.'; end if;
  if new.resolution is distinct from old.resolution then
    if auth.uid() is not null and not dir then raise exception 'Solo Dirección resuelve una admisión.'; end if;
    if new.resolution = 'rejected' and coalesce(trim(new.reason), '') = '' then raise exception 'Escribí el motivo de la no admisión.'; end if;
  end if;
  if new.step = 'reserved' and old.step <> 'reserved' then
    if new.resolution is distinct from 'admitted' then raise exception 'Primero Dirección tiene que admitirlo.'; end if;
    new.reserved_on := coalesce(new.reserved_on, current_date);
  end if;
  if new.step = 'withdrawn' and old.step <> 'withdrawn' and coalesce(trim(new.reason), '') = '' then raise exception 'Escribí por qué desistió.'; end if;
  if new.step <> old.step then new.step_since := current_date; end if;
  return new;
end $$;
create trigger a_guard before insert or update on familias.admission_applicants for each row execute function familias.adm_guard();

create or replace function familias.adm_history() returns trigger
language plpgsql security definer set search_path = familias, public as $$
declare t text;
begin
  if tg_op = 'INSERT' then t := 'Consulta cargada';
  elsif new.step <> old.step then t := 'Pasó a ' || familias.adm_step_name(new.step);
  elsif new.resolution is distinct from old.resolution then
    t := case new.resolution when 'admitted' then 'Admitido' when 'waitlist' then 'En lista de espera' when 'rejected' then 'No admitido' else 'Resolución quitada' end;
  else return new;
  end if;
  if tg_op = 'UPDATE' and new.step <> old.step and new.resolution is distinct from old.resolution then
    t := t || case new.resolution when 'admitted' then ' (admitido)' when 'waitlist' then ' (lista de espera)' when 'rejected' then ' (no admitido)' else '' end;
  end if;
  insert into familias.admission_log (applicant_id, user_id, text) values (new.id, auth.uid(), t);
  return new;
end $$;
create trigger history after insert or update on familias.admission_applicants for each row execute function familias.adm_history();

do $do$
declare t text;
begin
  foreach t in array array['admission_applicants','admission_guardians','admission_evaluations','admission_private'] loop
    execute format('create trigger stamp before insert or update on familias.%I for each row execute function public.stamp_row()', t);
  end loop;
  foreach t in array array['admission_applicants','admission_guardians','admission_evaluations'] loop
    execute format('create trigger audit after insert or update or delete on familias.%I for each row execute function public.audit()', t);
  end loop;
  foreach t in array array['admission_settings','admission_vacancies','admission_applicants','admission_guardians','admission_evaluations','admission_private','admission_log'] loop
    execute format('alter table familias.%I enable row level security', t);
    execute format('revoke all on familias.%I from anon, public, authenticated', t);
  end loop;
end $do$;

grant select, update on familias.admission_settings to authenticated;
create policy adm_set_select on familias.admission_settings for select to authenticated using (familias.is_staff());
create policy adm_set_update on familias.admission_settings for update to authenticated
  using (public.is_direccion() and not public.dir_scoped()) with check (public.is_direccion() and not public.dir_scoped());

grant select, insert, update on familias.admission_vacancies to authenticated;
create policy adm_vac_select on familias.admission_vacancies for select to authenticated using (familias.is_staff());
create policy adm_vac_insert on familias.admission_vacancies for insert to authenticated with check (public.is_direccion() and familias.adm_stage_ok(stage));
create policy adm_vac_update on familias.admission_vacancies for update to authenticated
  using (public.is_direccion() and familias.adm_stage_ok(stage)) with check (public.is_direccion() and familias.adm_stage_ok(stage));

grant select, insert, update, delete on familias.admission_applicants to authenticated;
create policy adm_app_select on familias.admission_applicants for select to authenticated using (familias.is_staff() and familias.adm_stage_ok(stage));
create policy adm_app_insert on familias.admission_applicants for insert to authenticated with check (familias.is_staff() and familias.adm_stage_ok(stage));
create policy adm_app_update on familias.admission_applicants for update to authenticated
  using (familias.is_staff() and familias.adm_stage_ok(stage)) with check (familias.is_staff() and familias.adm_stage_ok(stage));
create policy adm_app_delete on familias.admission_applicants for delete to authenticated
  using (public.is_direccion() and familias.adm_stage_ok(stage) and step <> 'enrolled');

-- Las tablas del postulante siguen sus permisos (la subconsulta ya aplica los de arriba).
grant select, insert, update, delete on familias.admission_guardians, familias.admission_evaluations to authenticated;
create policy adm_g_all on familias.admission_guardians for all to authenticated
  using (exists (select 1 from familias.admission_applicants a where a.id = applicant_id))
  with check (exists (select 1 from familias.admission_applicants a where a.id = applicant_id));
create policy adm_e_all on familias.admission_evaluations for all to authenticated
  using (exists (select 1 from familias.admission_applicants a where a.id = applicant_id))
  with check (exists (select 1 from familias.admission_applicants a where a.id = applicant_id));
grant select, insert, update on familias.admission_private to authenticated;
create policy adm_p_all on familias.admission_private for all to authenticated
  using (public.is_direccion() and exists (select 1 from familias.admission_applicants a where a.id = applicant_id))
  with check (public.is_direccion() and exists (select 1 from familias.admission_applicants a where a.id = applicant_id));
grant select on familias.admission_log to authenticated;
create policy adm_log_select on familias.admission_log for select to authenticated
  using (exists (select 1 from familias.admission_applicants a where a.id = applicant_id));

-- ============================================================
-- Vacantes por sala / grado / año de un ciclo
--   continuing: alumnos de hoy que ese año estarían en ese curso, menos los que avisaron que no siguen.
--   reserved:   reservas y matriculados que todavía no están como alumnos activos.
--   admitted:   admitidos que todavía no reservaron.   free = capacity - continuing - reserved - admitted.
-- ============================================================
create or replace function familias.admission_summary(p_cycle int)
returns table (stage text, level int, capacity int, leaving int, continuing int, reserved int, admitted int, free int, waitlist int)
language sql stable security definer set search_path = familias, public as $$
  with grid as (
    select 'jardin' st, g lv from generate_series(2,5) g
    union all select 'primaria', g from generate_series(1,6) g
    union all select 'secundaria', g from generate_series(1,6) g
  ), yr as (select coalesce(max(year), 2027)::int y from public.courses),
  cur as (
    select familias.adm_ord(c.stage, c.level) ord, count(*)::int n
    from public.students s join public.courses c on c.id = s.course_id where s.active group by 1
  ), app as (
    select a.stage st, a.level lv,
      count(*) filter (where a.step = 'reserved' or (a.step = 'enrolled' and not coalesce(s.active, false) and s.id is not null))::int reserved,
      count(*) filter (where a.resolution = 'admitted' and a.step not in ('reserved','enrolled','withdrawn'))::int admitted,
      count(*) filter (where a.resolution = 'waitlist' and a.step <> 'withdrawn')::int waitlist
    from familias.admission_applicants a left join public.students s on s.id = a.student_id
    where a.cycle = p_cycle group by 1, 2
  )
  select g.st, g.lv, coalesce(v.capacity, 0)::int, coalesce(v.leaving, 0)::int,
    greatest(coalesce(c.n, 0) - coalesce(v.leaving, 0), 0)::int,
    coalesce(a.reserved, 0), coalesce(a.admitted, 0),
    (coalesce(v.capacity, 0) - greatest(coalesce(c.n, 0) - coalesce(v.leaving, 0), 0) - coalesce(a.reserved, 0) - coalesce(a.admitted, 0))::int,
    coalesce(a.waitlist, 0)
  from grid g cross join yr
  left join familias.admission_vacancies v on v.cycle = p_cycle and v.stage = g.st and v.level = g.lv
  -- Solo pasan de año los que hoy están al menos en Sala de 2.
  left join cur c on c.ord = familias.adm_ord(g.st, g.lv) - (p_cycle - yr.y)
  left join app a on a.st = g.st and a.lv = g.lv
  where familias.is_staff() and familias.adm_stage_ok(g.st)
  order by familias.adm_ord(g.st, g.lv)
$$;

-- ============================================================
-- Matricular: crea (o completa) alumno, familia, responsables y legajo con lo ya cargado.
-- Si el ciclo es posterior al año en curso, el alumno queda inactivo hasta "Activar ingresante".
-- ============================================================
create or replace function familias.admission_enroll(p_id uuid, p_division text) returns uuid
language plpgsql security definer set search_path = familias, public as $$
declare a familias.admission_applicants; c public.courses; yr int; v_student uuid; v_family uuid; g familias.admission_guardians; v_guard uuid; sup text;
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría matriculan.'; end if;
  select * into a from familias.admission_applicants where id = p_id for update;
  if a.id is null or not familias.adm_stage_ok(a.stage) then raise exception 'Postulante inválido.'; end if;
  if a.step <> 'reserved' then raise exception 'Para matricular tiene que tener la vacante reservada.'; end if;
  select coalesce(max(year), 2027) into yr from public.courses;
  select * into c from public.courses where stage = a.stage and level = a.level and division = p_division and year = yr;
  if c.id is null then raise exception 'No existe ese curso y división.'; end if;
  if a.dni is not null and exists (select 1 from familias.student_records where dni = a.dni) then
    raise exception 'Ya hay un legajo con ese DNI.';
  end if;
  if exists (select 1 from public.students where course_id = c.id and last_name = trim(a.last_name) and first_name = trim(a.first_name)) then
    raise exception 'Ya hay un alumno con ese nombre en %.', c.name;
  end if;
  insert into public.students (course_id, last_name, first_name, active)
  values (c.id, trim(a.last_name), trim(a.first_name), a.cycle <= yr) returning id into v_student;

  -- Familia: si algún responsable ya está cargado (mismo DNI o email), es un hermano: se usa esa familia.
  select x.family_id into v_family from familias.guardians x join familias.admission_guardians y
      on y.applicant_id = a.id and ((y.dni is not null and x.dni = y.dni) or (y.email is not null and lower(x.email) = lower(y.email)))
   limit 1;
  if v_family is null and exists (select 1 from familias.admission_guardians where applicant_id = a.id) then
    insert into familias.families (name) values (trim(a.last_name)) returning id into v_family;
  end if;
  if v_family is not null then
    insert into familias.family_students (family_id, student_id) values (v_family, v_student) on conflict do nothing;
    for g in select * from familias.admission_guardians where applicant_id = a.id loop
      select x.id into v_guard from familias.guardians x
       where x.family_id = v_family and ((g.dni is not null and x.dni = g.dni) or (g.email is not null and lower(x.email) = lower(g.email))
             or (lower(x.last_name) = lower(g.last_name) and lower(x.first_name) = lower(g.first_name))) limit 1;
      if v_guard is null then
        insert into familias.guardians (family_id, last_name, first_name, relation, dni, email, phone, address, city)
        values (v_family, trim(g.last_name), trim(g.first_name), g.relation,
                case when exists (select 1 from familias.guardians where dni = g.dni) then null else g.dni end, g.email, g.phone, a.address, a.city);
      end if;
    end loop;
  end if;
  insert into familias.student_records (student_id, dni, birth_date, nationality, address, city, prev_school)
  values (v_student, a.dni, a.birth_date, a.nationality, a.address, a.city, a.prev_school);
  select support_needs into sup from familias.admission_private where applicant_id = a.id;
  if coalesce(trim(sup), '') <> '' then
    insert into familias.student_health (student_id, special_needs) values (v_student, left(sup, 1000));
  end if;
  perform set_config('farm.enrolling', 'on', true);
  update familias.admission_applicants set step = 'enrolled', student_id = v_student where id = a.id;
  perform set_config('farm.enrolling', '', true);
  return v_student;
end $$;

-- Al empezar el ciclo: el ingresante pasa a alumno activo.
create or replace function familias.admission_activate(p_id uuid) returns void
language plpgsql security definer set search_path = familias, public as $$
declare a familias.admission_applicants;
begin
  if not public.is_direccion() then raise exception 'Solo Dirección activa ingresantes.'; end if;
  select * into a from familias.admission_applicants where id = p_id;
  if a.id is null or a.student_id is null or not familias.adm_stage_ok(a.stage) then raise exception 'Postulante inválido.'; end if;
  update public.students set active = true where id = a.student_id;
end $$;

-- Registro de cambios: Admisiones va con Familias.
do $do$
declare d text; o text;
begin
  select pg_get_functiondef('public.audit_feed(int, int, uuid, text, boolean)'::regprocedure) into d; o := d;
  d := replace(d, '''guardian_restrictions'') then ''fam''', '''guardian_restrictions'',''admission_applicants'',''admission_guardians'',''admission_evaluations'') then ''fam''');
  d := replace(d, 'when ''guardian_restrictions'' then ''Legajos (restricciones)''', 'when ''guardian_restrictions'' then ''Legajos (restricciones)''
        when ''admission_applicants'' then ''Admisiones'' when ''admission_guardians'' then ''Admisiones (responsables)'' when ''admission_evaluations'' then ''Admisiones (evaluaciones)''');
  if d = o then raise exception 'No se encontró el texto a reemplazar en audit_feed'; end if;
  execute d;
end $do$;

revoke execute on function familias.adm_stage_ok(text), familias.adm_ord(text, int), familias.adm_step_name(text), familias.adm_guard(), familias.adm_history(),
  familias.admission_summary(int), familias.admission_enroll(uuid, text), familias.admission_activate(uuid) from anon, public, authenticated;
grant execute on function familias.adm_stage_ok(text), familias.admission_summary(int), familias.admission_enroll(uuid, text),
  familias.admission_activate(uuid) to authenticated;
