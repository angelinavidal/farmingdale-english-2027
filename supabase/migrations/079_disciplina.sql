-- 079: Disciplina de alumnos.
-- Escalera: llamadas de atención → amonestación → suspensión de X días → suspensión definitiva
-- (con la rematriculación del año siguiente sujeta a aprobación del director del área).
-- Los topes se configuran en Ajustes (public.discipline_settings, una sola fila).
-- El docente registra llamadas y PROPONE amonestaciones; Dirección (o el directivo del nivel) confirma,
-- convierte llamadas en amonestación, suspende y anula. Preceptoría registra y ve todo.
-- Todo se escribe por funciones (security definer); las tablas solo se leen.

create table if not exists public.discipline_settings (
  id boolean primary key default true check (id),
  calls_per_warning   int not null default 3 check (calls_per_warning between 1 and 20),
  warnings_per_suspension int not null default 3 check (warnings_per_suspension between 1 and 20),
  suspension_days     int not null default 2 check (suspension_days between 1 and 30),
  warnings_to_expel   int not null default 9 check (warnings_to_expel between 1 and 60),
  reset_yearly        boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.discipline_settings default values on conflict do nothing;

create table if not exists public.discipline_records (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  course_id text not null references public.courses(id),
  school_year int not null,
  kind text not null check (kind in ('llamada','amonestacion','suspension','definitiva')),
  status text not null default 'confirmada' check (status in ('propuesta','confirmada','rechazada','anulada')),
  severity text check (severity in ('leve','moderada','grave')),
  occurred_on date not null default current_date,
  subject text,                       -- materia o clase
  description text not null default '',
  from_calls boolean not null default false,   -- amonestación que salió de juntar llamadas
  days int,                           -- suspensión: días
  starts_on date,                     -- suspensión: desde
  used_in uuid references public.discipline_records(id) on delete set null,  -- llamada/amonestación ya computada
  family_notified boolean not null default false,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  decision_note text
);
create index if not exists discipline_records_student on public.discipline_records (student_id, school_year);
create index if not exists discipline_records_status on public.discipline_records (status) where status = 'propuesta';

create table if not exists public.reenrollment_holds (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  school_year int not null,           -- año de la sanción; condiciona la matrícula de school_year + 1
  status text not null default 'pendiente' check (status in ('pendiente','aprobada','rechazada')),
  reason uuid references public.discipline_records(id) on delete set null,
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  unique (student_id, school_year)
);

alter table public.discipline_settings enable row level security;
alter table public.discipline_records enable row level security;
alter table public.reenrollment_holds enable row level security;

-- ¿Puede gestionar la disciplina de este curso? Dirección dentro de su nivel (o dirección general).
create or replace function public.disc_can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_direccion() and (not public.dir_scoped() or public.dir_in_scope(c)), false)
$$;
-- ¿Puede ver la disciplina del curso? Gestión, Preceptoría, o docentes del curso.
create or replace function public.disc_can_view(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.disc_can_manage(c) or coalesce(public.my_role() = 'preceptoria', false) or public.can_view_course(c)
$$;
create or replace function public.disc_year() returns int
language sql stable security definer set search_path = public, familias as $$
  select coalesce((select school_year from familias.settings limit 1), extract(year from now())::int)
$$;

drop policy if exists disc_settings_read on public.discipline_settings;
create policy disc_settings_read on public.discipline_settings for select to authenticated using (true);
drop policy if exists disc_settings_write on public.discipline_settings;
create policy disc_settings_write on public.discipline_settings for update to authenticated
  using (public.is_direccion() and not public.dir_scoped()) with check (public.is_direccion() and not public.dir_scoped());

-- El docente ve las faltas de sus cursos que cargó él o que están confirmadas; gestión y Preceptoría, todas.
drop policy if exists disc_read on public.discipline_records;
create policy disc_read on public.discipline_records for select to authenticated using (
  public.disc_can_manage(course_id) or coalesce(public.my_role() = 'preceptoria', false)
  or (public.can_view_course(course_id) and (created_by = auth.uid() or status = 'confirmada')));
drop policy if exists disc_hold_read on public.reenrollment_holds;
create policy disc_hold_read on public.reenrollment_holds for select to authenticated using (
  exists (select 1 from public.students s where s.id = student_id and public.disc_can_view(s.course_id)));

grant select on public.discipline_settings, public.discipline_records, public.reenrollment_holds to authenticated;
grant update on public.discipline_settings to authenticated;

drop trigger if exists audit on public.discipline_records;
create trigger audit after insert or update or delete on public.discipline_records for each row execute function public.audit();
drop trigger if exists audit on public.reenrollment_holds;
create trigger audit after insert or update or delete on public.reenrollment_holds for each row execute function public.audit();
drop trigger if exists audit on public.discipline_settings;
create trigger audit after insert or update or delete on public.discipline_settings for each row execute function public.audit();

-- ---------- registrar una falta ----------
-- Llamada: queda confirmada. Amonestación: confirmada si la carga gestión; si no, propuesta.
create or replace function public.discipline_add(p_student uuid, p_kind text, p_severity text, p_occurred date,
  p_subject text, p_description text, p_notify boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.students; v_id uuid; v_status text;
begin
  select * into s from public.students where id = p_student;
  if s.id is null then raise exception 'Alumno inexistente.'; end if;
  if p_kind not in ('llamada','amonestacion') then raise exception 'Tipo de falta inválido.'; end if;
  if not (public.disc_can_manage(s.course_id) or coalesce(public.my_role() = 'preceptoria', false) or public.can_edit_course(s.course_id)) then
    raise exception 'No podés registrar faltas de este curso.'; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'Describí lo ocurrido.'; end if;
  v_status := case when p_kind = 'llamada' or public.disc_can_manage(s.course_id) then 'confirmada' else 'propuesta' end;
  insert into public.discipline_records (student_id, course_id, school_year, kind, status, severity, occurred_on, subject, description,
    decided_by, decided_at)
  values (s.id, s.course_id, public.disc_year(), p_kind, v_status, p_severity, coalesce(p_occurred, current_date), nullif(trim(p_subject), ''), trim(p_description),
    case when v_status = 'confirmada' and p_kind = 'amonestacion' then auth.uid() end, case when v_status = 'confirmada' and p_kind = 'amonestacion' then now() end)
  returning id into v_id;
  -- Aviso a la familia por Mensajes (solo si la falta ya está confirmada; la propuesta se avisa al confirmarla).
  if p_notify and v_status = 'confirmada' then perform public._disc_notify(v_id); end if;
  if p_notify and v_status = 'propuesta' then update public.discipline_records set decision_note = 'avisar' where id = v_id; end if;
  return v_id;
end $$;

create or replace function public._disc_notify(p_id uuid) returns void
language plpgsql security definer set search_path = public, familias as $$
declare r public.discipline_records; v_fam uuid; v_name text; v_kind text; v_body text;
begin
  select * into r from public.discipline_records where id = p_id;
  select fs.family_id into v_fam from familias.family_students fs where fs.student_id = r.student_id limit 1;
  if v_fam is null then return; end if;
  select first_name into v_name from public.students where id = r.student_id;
  v_kind := case r.kind when 'llamada' then 'una llamada de atención' when 'amonestacion' then 'una amonestación'
                        when 'suspension' then 'una suspensión de ' || r.days || ' día' || case when r.days = 1 then '' else 's' end
                        else 'la suspensión definitiva' end;
  v_body := 'Estimada familia: les informamos que ' || v_name || ' recibió ' || v_kind || ' el ' || to_char(r.occurred_on, 'DD/MM/YYYY')
    || coalesce(' (' || r.subject || ')', '') || '.' || E'\n\n' || r.description
    || case when r.kind = 'suspension' and r.starts_on is not null then E'\n\nLa suspensión rige desde el ' || to_char(r.starts_on, 'DD/MM/YYYY') || '.' else '' end
    || case when r.kind = 'definitiva' then E'\n\nLa matriculación para el próximo ciclo lectivo queda sujeta a la aprobación expresa de la Dirección del área.' else '' end
    || E'\n\nQuedamos a disposición para conversarlo.';
  begin
    perform familias.start_conversation(p_subject => 'Disciplina: ' || initcap(replace(v_kind, 'una ', '')), p_body => v_body,
      p_family => v_fam, p_student => r.student_id);
    update public.discipline_records set family_notified = true where id = p_id;
  exception when others then null;   -- si no se puede mandar el aviso, la falta igual queda registrada
  end;
end $$;

-- ---------- decisiones de gestión ----------
create or replace function public.discipline_decide(p_id uuid, p_confirm boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.discipline_records;
begin
  select * into r from public.discipline_records where id = p_id for update;
  if r.id is null or r.status <> 'propuesta' then raise exception 'La falta no está pendiente.'; end if;
  if not public.disc_can_manage(r.course_id) then raise exception 'Solo Dirección confirma amonestaciones.'; end if;
  update public.discipline_records set status = case when p_confirm then 'confirmada' else 'rechazada' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '') where id = p_id;
  if p_confirm and r.decision_note = 'avisar' then perform public._disc_notify(p_id); end if;
end $$;

create or replace function public.discipline_void(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.discipline_records;
begin
  select * into r from public.discipline_records where id = p_id for update;
  if r.id is null or r.status = 'anulada' then raise exception 'No se puede anular.'; end if;
  if not public.disc_can_manage(r.course_id) then raise exception 'Solo Dirección anula sanciones.'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Indicá el motivo.'; end if;
  update public.discipline_records set status = 'anulada', decided_by = auth.uid(), decided_at = now(), decision_note = trim(p_note) where id = p_id;
  update public.discipline_records set used_in = null where used_in = p_id;   -- lo que había computado vuelve a contar
  if r.kind = 'definitiva' then delete from public.reenrollment_holds where reason = p_id and status = 'pendiente'; end if;
end $$;

-- Cuentas de un alumno en el año (lo que todavía no se usó para el paso siguiente).
create or replace function public.discipline_counts(p_student uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with cfg as (select * from public.discipline_settings), s as (select * from public.students where id = p_student),
  r as (select d.* from public.discipline_records d, cfg where d.student_id = p_student and d.status = 'confirmada'
          and (not cfg.reset_yearly or d.school_year = public.disc_year()))
  select jsonb_build_object(
    'calls_free', (select count(*) from r where kind = 'llamada' and used_in is null),
    'calls', (select count(*) from r where kind = 'llamada'),
    'warnings_free', (select count(*) from r where kind = 'amonestacion' and used_in is null),
    'warnings', (select count(*) from r where kind = 'amonestacion'),
    'suspensions', (select count(*) from r where kind = 'suspension'),
    'expelled', exists (select 1 from r where kind = 'definitiva'),
    'proposed', (select count(*) from public.discipline_records where student_id = p_student and status = 'propuesta'))
  where exists (select 1 from s where public.disc_can_view(s.course_id))
$$;

-- Llamadas → amonestación.
create or replace function public.discipline_convert_calls(p_student uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.students; n int; v_id uuid; cfg public.discipline_settings;
begin
  select * into s from public.students where id = p_student;
  if not public.disc_can_manage(s.course_id) then raise exception 'Solo Dirección.'; end if;
  select * into cfg from public.discipline_settings;
  select count(*) into n from public.discipline_records where student_id = p_student and kind = 'llamada' and status = 'confirmada' and used_in is null
    and (not cfg.reset_yearly or school_year = public.disc_year());
  if n < cfg.calls_per_warning then raise exception 'Todavía no llegó a % llamadas de atención.', cfg.calls_per_warning; end if;
  insert into public.discipline_records (student_id, course_id, school_year, kind, status, severity, description, from_calls, decided_by, decided_at)
  values (s.id, s.course_id, public.disc_year(), 'amonestacion', 'confirmada', 'moderada',
    'Por acumulación de ' || cfg.calls_per_warning || ' llamadas de atención.', true, auth.uid(), now()) returning id into v_id;
  update public.discipline_records set used_in = v_id where id in (
    select id from public.discipline_records where student_id = p_student and kind = 'llamada' and status = 'confirmada' and used_in is null
      and (not cfg.reset_yearly or school_year = public.disc_year()) order by occurred_on, created_at limit cfg.calls_per_warning);
  return v_id;
end $$;

-- Amonestaciones → suspensión de X días (o definitiva si llegó al tope).
create or replace function public.discipline_suspend(p_student uuid, p_days int, p_starts date, p_definitive boolean default false,
  p_note text default null, p_notify boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.students; n int; total int; v_id uuid; cfg public.discipline_settings;
begin
  select * into s from public.students where id = p_student;
  if not public.disc_can_manage(s.course_id) then raise exception 'Solo Dirección.'; end if;
  select * into cfg from public.discipline_settings;
  select count(*) filter (where used_in is null), count(*) into n, total from public.discipline_records
    where student_id = p_student and kind = 'amonestacion' and status = 'confirmada' and (not cfg.reset_yearly or school_year = public.disc_year());
  if p_definitive and total < cfg.warnings_to_expel then raise exception 'Todavía no llegó a % amonestaciones.', cfg.warnings_to_expel; end if;
  if not p_definitive and n < cfg.warnings_per_suspension then raise exception 'Todavía no llegó a % amonestaciones sin computar.', cfg.warnings_per_suspension; end if;
  insert into public.discipline_records (student_id, course_id, school_year, kind, status, severity, occurred_on, description, days, starts_on, decided_by, decided_at)
  values (s.id, s.course_id, public.disc_year(), case when p_definitive then 'definitiva' else 'suspension' end, 'confirmada', 'grave', current_date,
    coalesce(nullif(trim(p_note), ''), case when p_definitive then 'Suspensión definitiva por acumulación de ' || total || ' amonestaciones.'
      else 'Suspensión por acumulación de ' || cfg.warnings_per_suspension || ' amonestaciones.' end),
    case when p_definitive then null else greatest(coalesce(p_days, cfg.suspension_days), 1) end, coalesce(p_starts, current_date), auth.uid(), now())
  returning id into v_id;
  if p_definitive then
    insert into public.reenrollment_holds (student_id, school_year, reason) values (s.id, public.disc_year(), v_id)
      on conflict (student_id, school_year) do update set status = 'pendiente', reason = excluded.reason, decided_by = null, decided_at = null;
  else
    update public.discipline_records set used_in = v_id where id in (
      select id from public.discipline_records where student_id = p_student and kind = 'amonestacion' and status = 'confirmada' and used_in is null
        and (not cfg.reset_yearly or school_year = public.disc_year()) order by occurred_on, created_at limit cfg.warnings_per_suspension);
  end if;
  if p_notify then perform public._disc_notify(v_id); end if;
  return v_id;
end $$;

-- Rematriculación condicionada: decide el director del área (Dirección con el curso en su nivel).
create or replace function public.reenrollment_decide(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare h public.reenrollment_holds; c text;
begin
  select * into h from public.reenrollment_holds where id = p_id for update;
  select course_id into c from public.students where id = h.student_id;
  if h.id is null or not public.disc_can_manage(c) then raise exception 'Solo el director del área decide la rematriculación.'; end if;
  update public.reenrollment_holds set status = case when p_approve then 'aprobada' else 'rechazada' end,
    decided_by = auth.uid(), decided_at = now(), note = nullif(trim(p_note), '') where id = p_id;
end $$;

-- Pendientes para Dirección: propuestas y alumnos que llegaron a un tope.
create or replace function public.discipline_pending() returns table(student_id uuid, full_name text, course_id text, action text, detail text, record_id uuid)
language sql stable security definer set search_path = public as $$
  with cfg as (select * from public.discipline_settings),
  r as (select d.* from public.discipline_records d, cfg where d.status = 'confirmada' and (not cfg.reset_yearly or d.school_year = public.disc_year())),
  agg as (select r.student_id,
      count(*) filter (where kind = 'llamada' and used_in is null) calls,
      count(*) filter (where kind = 'amonestacion' and used_in is null) wfree,
      count(*) filter (where kind = 'amonestacion') wtot,
      bool_or(kind = 'definitiva') expelled
    from r group by r.student_id)
  select x.* from (
    select d.student_id, s.full_name, s.course_id, 'confirmar'::text,
      'Amonestación propuesta por ' || coalesce((select full_name from public.profiles where id = d.created_by), 'un docente') || ': ' || left(d.description, 140), d.id
      from public.discipline_records d join public.students s on s.id = d.student_id where d.status = 'propuesta'
    union all
    select a.student_id, s.full_name, s.course_id, 'convertir', a.calls || ' llamadas de atención → corresponde 1 amonestación', null
      from agg a join public.students s on s.id = a.student_id, cfg where a.calls >= cfg.calls_per_warning
    union all
    select a.student_id, s.full_name, s.course_id, 'definitiva', a.wtot || ' amonestaciones → corresponde la suspensión definitiva', null
      from agg a join public.students s on s.id = a.student_id, cfg where a.wtot >= cfg.warnings_to_expel and not coalesce(a.expelled, false)
    union all
    select a.student_id, s.full_name, s.course_id, 'suspender', a.wfree || ' amonestaciones → corresponde una suspensión de ' || cfg.suspension_days || ' días', null
      from agg a join public.students s on s.id = a.student_id, cfg where a.wfree >= cfg.warnings_per_suspension
        and not (a.wtot >= cfg.warnings_to_expel) and not coalesce(a.expelled, false)
  ) x where public.disc_can_manage(x.course_id) or coalesce(public.my_role() = 'preceptoria', false)
  order by x.course_id, x.full_name
$$;

grant execute on function public.discipline_add(uuid, text, text, date, text, text, boolean), public.discipline_decide(uuid, boolean, text),
  public.discipline_void(uuid, text), public.discipline_counts(uuid), public.discipline_convert_calls(uuid),
  public.discipline_suspend(uuid, int, date, boolean, text, boolean), public.reenrollment_decide(uuid, boolean, text),
  public.discipline_pending(), public.disc_can_manage(text), public.disc_can_view(text), public.disc_year() to authenticated;
revoke execute on function public._disc_notify(uuid) from public, anon, authenticated;
