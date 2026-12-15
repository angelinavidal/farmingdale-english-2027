-- 061 · Admisiones: varios hijos en una misma consulta y más datos de la madre y el padre.
alter table familias.admission_applicants add column family_group uuid;   -- hermanos cargados juntos
create index admission_applicants_family on familias.admission_applicants (family_group) where family_group is not null;
alter table familias.admission_guardians
  add column phone2     text check (length(phone2) <= 40),
  add column occupation text check (length(occupation) <= 80),   -- a qué se dedica
  add column company    text check (length(company) <= 80),      -- dónde trabaja
  add column address    text check (length(address) <= 200);     -- solo si no vive con los hijos

-- Alta de una consulta con uno o más hijos, todo junto o nada. Corre con los permisos de quien la carga.
create or replace function familias.admission_new(p_cycle int, p_children jsonb, p_adults jsonb, p_common jsonb) returns uuid
language plpgsql set search_path = familias, public as $$
declare c jsonb; v_id uuid; v_first uuid; v_group uuid;
begin
  if coalesce(jsonb_array_length(p_children), 0) = 0 then raise exception 'Cargá al menos un hijo o hija.'; end if;
  if coalesce(jsonb_array_length(p_adults), 0) = 0 then raise exception 'Cargá al menos un adulto responsable.'; end if;
  if jsonb_array_length(p_children) > 1 then v_group := gen_random_uuid(); end if;
  for c in select * from jsonb_array_elements(p_children) loop
    v_id := gen_random_uuid();
    insert into familias.admission_applicants (id, cycle, stage, level, first_name, last_name, dni, birth_date, address, city, priority, source, notes, consent, family_group)
    values (v_id, p_cycle, c->>'stage', (c->>'level')::int, c->>'first_name', c->>'last_name', c->>'dni', (c->>'birth_date')::date,
            p_common->>'address', p_common->>'city', coalesce(p_common->>'priority', 'none'), p_common->>'source', p_common->>'notes',
            coalesce((p_common->>'consent')::boolean, false), v_group);
    insert into familias.admission_guardians (applicant_id, first_name, last_name, relation, dni, email, phone, phone2, occupation, company, address)
    select v_id, x->>'first_name', x->>'last_name', coalesce(x->>'relation', 'Tutor/a'), x->>'dni', x->>'email', x->>'phone', x->>'phone2',
           x->>'occupation', x->>'company', x->>'address'
    from jsonb_array_elements(p_adults) x;
    v_first := coalesce(v_first, v_id);
  end loop;
  return v_first;
end $$;

-- Otro hijo de una familia que ya consultó: copia responsables y domicilio.
create or replace function familias.admission_add_sibling(p_id uuid, p_child jsonb) returns uuid
language plpgsql set search_path = familias, public as $$
declare a familias.admission_applicants; v_id uuid := gen_random_uuid(); v_group uuid;
begin
  select * into a from familias.admission_applicants where id = p_id;
  if a.id is null then raise exception 'Postulante inválido.'; end if;
  v_group := coalesce(a.family_group, gen_random_uuid());
  if a.family_group is null then update familias.admission_applicants set family_group = v_group where id = a.id; end if;
  insert into familias.admission_applicants (id, cycle, stage, level, first_name, last_name, dni, birth_date, address, city, priority, source, consent, family_group)
  values (v_id, a.cycle, p_child->>'stage', (p_child->>'level')::int, p_child->>'first_name', p_child->>'last_name', p_child->>'dni',
          (p_child->>'birth_date')::date, a.address, a.city, a.priority, a.source, a.consent, v_group);
  insert into familias.admission_guardians (applicant_id, first_name, last_name, relation, dni, email, phone, phone2, occupation, company, address)
  select v_id, first_name, last_name, relation, dni, email, phone, phone2, occupation, company, address
  from familias.admission_guardians where applicant_id = a.id;
  return v_id;
end $$;
revoke execute on function familias.admission_new(int, jsonb, jsonb, jsonb), familias.admission_add_sibling(uuid, jsonb) from public, anon;
grant execute on function familias.admission_new(int, jsonb, jsonb, jsonb), familias.admission_add_sibling(uuid, jsonb) to authenticated;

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
                coalesce(g.address, a.address), case when g.address is null then a.city end);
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
