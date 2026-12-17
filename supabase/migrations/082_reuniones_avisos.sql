-- 082 · Reuniones: aviso por Mensajes al reservar o cancelar, y sin turnos en días sin clase (familias.days_off).

create or replace function public.meeting_free_slots(p_staff uuid, p_days int default 21)
returns table(day date, start_time time, end_time time)
language sql stable security definer set search_path = public as $$
  with days as (
    select d::date as day from generate_series(current_date + 1, current_date + least(greatest(p_days, 1), 60), interval '1 day') d
    where not exists (select 1 from familias.days_off o where o.date = d::date)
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

-- Aviso en Mensajes (conversación entre la familia y el directivo). Si falla, la reserva o la cancelación igual quedan.
create or replace function public._meeting_notify(p_id uuid, p_event text)
returns void language plpgsql security definer set search_path = public, familias as $$
declare m public.meetings; v_fam uuid; v_kid text; v_staff text; v_when text; v_subj text; v_body text;
begin
  select * into m from public.meetings where id = p_id;
  select fs.family_id into v_fam from familias.family_students fs
    join familias.guardians g on g.family_id = fs.family_id
    where fs.student_id = m.student_id order by (g.user_id = m.requested_by) desc limit 1;
  if v_fam is null then return; end if;
  select first_name into v_kid from public.students where id = m.student_id;
  select coalesce(full_name, email) into v_staff from public.profiles where id = m.staff;
  v_when := (array['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'])[extract(isodow from m.day)::int] || ' ' || to_char(m.day, 'DD/MM') || ' a las ' || to_char(m.start_time, 'HH24:MI') || ' h';
  if p_event = 'reservada' then
    v_subj := 'Reunión reservada · ' || v_when;
    v_body := 'Pedimos una reunión con ' || v_staff || ' por ' || v_kid || ' para el ' || lower(left(v_when, 1)) || substr(v_when, 2) || '.'
      || E'\n\nMotivo: ' || m.reason;
  else
    v_subj := 'Reunión cancelada · ' || v_when;
    v_body := 'Se canceló la reunión con ' || v_staff || ' por ' || v_kid || ' del ' || lower(left(v_when, 1)) || substr(v_when, 2) || '.'
      || case when auth.uid() = m.staff then E'\n\nSi lo necesitan, pueden reservar otro horario desde el Inicio del portal.' else '' end;
  end if;
  begin
    if auth.uid() = m.staff then
      perform familias.start_conversation(p_subject => v_subj, p_body => v_body, p_family => v_fam, p_student => m.student_id);
    else
      perform familias.start_conversation(p_subject => v_subj, p_body => v_body, p_family => v_fam, p_student => m.student_id, p_staff => array[m.staff]);
    end if;
  exception when others then null;
  end;
end $$;
revoke all on function public._meeting_notify(uuid, text) from public, anon, authenticated;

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
  perform public._meeting_notify(v_id, 'reservada');
  return v_id;
end $$;

create or replace function public.meeting_cancel(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.meetings set status = 'cancelada', cancelled_by = auth.uid()
  where id = p_id and status = 'reservada' and (staff = auth.uid() or requested_by = auth.uid());
  if not found then raise exception 'No se pudo cancelar la reunión'; end if;
  perform public._meeting_notify(p_id, 'cancelada');
end $$;
