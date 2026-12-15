-- 062 · Admisiones: el alta guarda el colegio del que viene cada hijo.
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
    insert into familias.admission_applicants (id, cycle, stage, level, first_name, last_name, dni, birth_date, prev_school, address, city, priority, source, notes, consent, family_group)
    values (v_id, p_cycle, c->>'stage', (c->>'level')::int, c->>'first_name', c->>'last_name', c->>'dni', (c->>'birth_date')::date, c->>'prev_school',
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
  insert into familias.admission_applicants (id, cycle, stage, level, first_name, last_name, dni, birth_date, prev_school, address, city, priority, source, consent, family_group)
  values (v_id, a.cycle, p_child->>'stage', (p_child->>'level')::int, p_child->>'first_name', p_child->>'last_name', p_child->>'dni',
          (p_child->>'birth_date')::date, p_child->>'prev_school', a.address, a.city, a.priority, a.source, a.consent, v_group);
  insert into familias.admission_guardians (applicant_id, first_name, last_name, relation, dni, email, phone, phone2, occupation, company, address)
  select v_id, first_name, last_name, relation, dni, email, phone, phone2, occupation, company, address
  from familias.admission_guardians where applicant_id = a.id;
  return v_id;
end $$;
