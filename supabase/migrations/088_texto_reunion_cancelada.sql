-- 088 · Nuevo texto del aviso de reunión cancelada.

create or replace function public._meeting_notify(p_id uuid, p_event text, p_note text default null)
returns void language plpgsql security definer set search_path = public, familias as $$
declare m public.meetings; v_conv uuid; v_fam uuid; v_kid text; v_staff text; v_when text; v_subj text; v_body text;
begin
  select * into m from public.meetings where id = p_id;
  select fs.family_id into v_fam from familias.family_students fs
    join familias.guardians g on g.family_id = fs.family_id
    where fs.student_id = m.student_id order by (g.user_id = m.requested_by) desc limit 1;
  if v_fam is null then return; end if;
  select first_name into v_kid from public.students where id = m.student_id;
  select coalesce(full_name, email) into v_staff from public.profiles where id = m.staff;
  v_when := (array['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'])[extract(isodow from m.day)::int]
    || ' ' || to_char(m.day, 'DD/MM') || ' a las ' || to_char(m.start_time, 'HH24:MI') || ' h';
  if p_event = 'reservada' then
    v_subj := 'Reunión reservada · ' || v_when;
    v_body := 'Pedimos una reunión con ' || v_staff || ' por ' || v_kid || ' para el ' || lower(left(v_when, 1)) || substr(v_when, 2) || '.'
      || E'\n\nMotivo: ' || m.reason;
  else
    v_subj := 'Reunión cancelada · ' || v_when;
    v_body := 'La reunión que tenían agendada con ' || v_staff || ' para el ' || lower(left(v_when, 1)) || substr(v_when, 2) || ' fue cancelada.'
      || coalesce(E'\n\n' || nullif(btrim(p_note), ''), '')
      || case when auth.uid() = m.staff then E'\n\nSi lo necesitan, pueden reservar otro horario desde el Inicio del portal.' else '' end;
  end if;
  begin
    if auth.uid() = m.staff then
      v_conv := familias.start_conversation(p_subject => v_subj, p_body => v_body, p_family => v_fam, p_student => m.student_id);
    else
      v_conv := familias.start_conversation(p_subject => v_subj, p_body => v_body, p_family => v_fam, p_student => m.student_id, p_staff => array[m.staff]);
    end if;
    -- Aviso automático: no lo revisa la IA ni se puede marcar.
    update familias.messages set automatic = true where conversation_id = v_conv;
    delete from familias.moderation_queue q using familias.messages x where x.id = q.message_id and x.conversation_id = v_conv;
  exception when others then null;
  end;
end $$;
revoke all on function public._meeting_notify(uuid, text, text) from public, anon, authenticated;
