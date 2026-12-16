-- 073: al matricular, los responsables quedan vinculados a cada hijo (emergencia y retiro).
-- Los hermanos se matriculan juntos desde la app; la familia se comparte por family_group.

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

  -- Familia: si ya se matriculó un hermano de la misma consulta, o algún responsable ya está cargado (mismo DNI o email), se usa esa familia.
  select fs.family_id into v_family from familias.admission_applicants h join familias.family_students fs on fs.student_id = h.student_id
   where a.family_group is not null and h.family_group = a.family_group and h.id <> a.id limit 1;
  if v_family is null then
    select x.family_id into v_family from familias.guardians x join familias.admission_guardians y
        on y.applicant_id = a.id and ((y.dni is not null and x.dni = y.dni) or (y.email is not null and lower(x.email) = lower(y.email)))
     limit 1;
  end if;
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
        insert into familias.guardians (family_id, last_name, first_name, relation, dni, email, phone, phone2, occupation, company, address, city)
        values (v_family, trim(g.last_name), trim(g.first_name), g.relation,
                case when exists (select 1 from familias.guardians where dni = g.dni) then null else g.dni end, g.email, g.phone, g.phone2, g.occupation, g.company,
                coalesce(g.address, a.address), case when g.address is null then a.city end)
        returning id into v_guard;
      end if;
      -- Cada responsable queda vinculado al hijo: contacto de emergencia y autorizado a retirar.
      insert into familias.student_guardians (student_id, guardian_id, relation, emergency, can_pick_up)
      values (v_student, v_guard, coalesce(nullif(trim(g.relation), ''), 'Otro'), true, true)
      on conflict (student_id, guardian_id) do nothing;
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
