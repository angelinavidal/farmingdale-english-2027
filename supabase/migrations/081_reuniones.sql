-- 081 · Reuniones con Dirección.
-- Cada directivo define en qué días y horarios recibe a las familias; la familia elige un horario libre
-- con un directivo del área de su hijo (act_heads), escribiendo antes el motivo. El directivo lo ve en su agenda.

create table if not exists public.meeting_availability (
  id uuid primary key default gen_random_uuid(),
  staff uuid not null references public.profiles(id) on delete cascade,
  weekday int not null check (weekday between 1 and 5),       -- 1 lunes … 5 viernes
  start_time time not null,
  end_time time not null check (end_time > start_time),
  slot_minutes int not null default 30 check (slot_minutes between 10 and 120),
  created_at timestamptz not null default now()
);
create index if not exists meeting_availability_staff on public.meeting_availability(staff);

create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  staff uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  requested_by uuid not null references public.profiles(id),
  day date not null,
  start_time time not null,
  end_time time not null,
  reason text not null check (length(trim(reason)) >= 10),
  status text not null default 'reservada' check (status in ('reservada','cancelada','realizada')),
  cancelled_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create unique index if not exists meetings_slot_taken on public.meetings(staff, day, start_time) where status = 'reservada';

alter table public.meeting_availability enable row level security;
alter table public.meetings enable row level security;
-- Todo pasa por las funciones de abajo; Dirección puede leer su propia disponibilidad y sus reuniones.
drop policy if exists ma_own on public.meeting_availability;
create policy ma_own on public.meeting_availability for select using (staff = auth.uid());
drop policy if exists mt_own on public.meetings;
create policy mt_own on public.meetings for select using (staff = auth.uid() or requested_by = auth.uid());

do $$ begin
  if exists (select 1 from pg_proc where proname = 'audit' and pronamespace = 'public'::regnamespace) then
    drop trigger if exists audit_meetings on public.meetings;
    create trigger audit_meetings after insert or update or delete on public.meetings for each row execute function public.audit();
    drop trigger if exists audit_meeting_availability on public.meeting_availability;
    create trigger audit_meeting_availability after insert or update or delete on public.meeting_availability for each row execute function public.audit();
  end if;
end $$;

-- Directivo: guarda su disponibilidad completa (reemplaza la anterior).
create or replace function public.meeting_set_availability(p_rows jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_direccion() then raise exception 'Solo Dirección define horarios de reunión'; end if;
  delete from public.meeting_availability where staff = auth.uid();
  insert into public.meeting_availability(staff, weekday, start_time, end_time, slot_minutes)
  select auth.uid(), (r->>'weekday')::int, (r->>'start')::time, (r->>'end')::time, coalesce((r->>'minutes')::int, 30)
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r;
end $$;

-- Directivos del área de un alumno (los que tienen horarios cargados primero).
create or replace function public.meeting_directors(p_student uuid)
returns table(staff uuid, full_name text, areas text, has_slots boolean)
language sql stable security definer set search_path = public, familias as $$
  select p.id, coalesce(p.full_name, p.email),
         string_agg(distinct case h.level when 'jardin' then 'Jardín' when 'primaria_en' then 'Primaria Inglés'
           when 'primaria_es' then 'Primaria Castellano' when 'secundaria_en' then 'Secundaria Inglés'
           when 'secundaria_es' then 'Secundaria Castellano' else h.level end, ' · '),
         exists (select 1 from public.meeting_availability a where a.staff = p.id)
  from public.students s
  join public.courses c on c.id = s.course_id
  join public.act_heads h on (case when c.stage = 'jardin' then h.level = 'jardin' else h.level like c.stage || '\_%' end)
  join public.profiles p on p.id = h.user_id and p.active and p.role = 'direccion'
  where s.id = p_student
    and (p_student in (select familias.my_students()) or public.is_direccion())
  group by p.id, p.full_name, p.email
  order by 4 desc, 2
$$;

-- Horarios libres de un directivo en las próximas semanas (desde mañana).
create or replace function public.meeting_free_slots(p_staff uuid, p_days int default 21)
returns table(day date, start_time time, end_time time)
language sql stable security definer set search_path = public as $$
  with days as (
    select d::date as day from generate_series(current_date + 1, current_date + least(greatest(p_days, 1), 60), interval '1 day') d
  ), slots as (
    select dd.day, (a.start_time + make_interval(mins => n * a.slot_minutes))::time as st,
           (a.start_time + make_interval(mins => (n + 1) * a.slot_minutes))::time as et, a.end_time
    from days dd
    join public.meeting_availability a on a.staff = p_staff and a.weekday = extract(isodow from dd.day)
    cross join lateral generate_series(0, (extract(epoch from (a.end_time - a.start_time)) / 60 / a.slot_minutes)::int - 1) n
  )
  select s.day, s.st, s.et from slots s
  where s.et <= s.end_time and s.et > s.st
    and not exists (select 1 from public.meetings m where m.staff = p_staff and m.day = s.day and m.status = 'reservada'
                    and m.start_time < s.et and m.end_time > s.st)
  order by 1, 2
$$;

-- Familia: reserva con motivo obligatorio.
create or replace function public.meeting_book(p_student uuid, p_staff uuid, p_day date, p_start time, p_reason text)
returns uuid language plpgsql security definer set search_path = public, familias as $$
declare v_end time; v_id uuid;
begin
  if p_student not in (select familias.my_students()) then raise exception 'Ese alumno no está en tu familia'; end if;
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Contá el motivo de la reunión (al menos 10 letras)'; end if;
  if not exists (select 1 from public.meeting_directors(p_student) d where d.staff = p_staff) then
    raise exception 'Ese directivo no es del área de tu hijo/a'; end if;
  select f.end_time into v_end from public.meeting_free_slots(p_staff, 60) f where f.day = p_day and f.start_time = p_start;
  if v_end is null then raise exception 'Ese horario ya no está disponible. Elegí otro.'; end if;
  insert into public.meetings(staff, student_id, requested_by, day, start_time, end_time, reason)
  values (p_staff, p_student, auth.uid(), p_day, p_start, v_end, trim(p_reason)) returning id into v_id;
  return v_id;
end $$;

-- Cancelar: la familia que la pidió o el directivo.
create or replace function public.meeting_cancel(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.meetings set status = 'cancelada', cancelled_by = auth.uid()
  where id = p_id and status = 'reservada' and (staff = auth.uid() or requested_by = auth.uid());
  if not found then raise exception 'No se pudo cancelar la reunión'; end if;
end $$;

-- Reuniones propias: el directivo ve su agenda; la familia, las que pidió.
create or replace function public.meeting_list(p_from date default current_date)
returns table(id uuid, day date, start_time time, end_time time, reason text, status text,
              staff uuid, staff_name text, student_id uuid, student_name text, course_name text,
              requested_by uuid, requester_name text, requester_email text, mine_as_staff boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.day, m.start_time, m.end_time, m.reason, m.status,
         m.staff, coalesce(ps.full_name, ps.email), m.student_id, s.full_name, c.name,
         m.requested_by, coalesce(pr.full_name, pr.email), pr.email, m.staff = auth.uid()
  from public.meetings m
  join public.students s on s.id = m.student_id
  left join public.courses c on c.id = s.course_id
  join public.profiles ps on ps.id = m.staff
  join public.profiles pr on pr.id = m.requested_by
  where (m.staff = auth.uid() or m.requested_by = auth.uid()) and m.day >= p_from
  order by m.day, m.start_time
$$;

revoke all on function public.meeting_set_availability(jsonb), public.meeting_directors(uuid), public.meeting_free_slots(uuid, int),
  public.meeting_book(uuid, uuid, date, time, text), public.meeting_cancel(uuid), public.meeting_list(date) from public, anon;
grant execute on function public.meeting_set_availability(jsonb), public.meeting_directors(uuid), public.meeting_free_slots(uuid, int),
  public.meeting_book(uuid, uuid, date, time, text), public.meeting_cancel(uuid), public.meeting_list(date) to authenticated;
grant select on public.meeting_availability, public.meetings to authenticated;
