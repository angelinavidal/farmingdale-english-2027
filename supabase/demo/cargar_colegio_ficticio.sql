-- Farmingdale – COLEGIO FICTICIO para mostrar el sistema (pedido de Pablo, 10/12/2026).
-- TODO ES INVENTADO: alumnos, padres, DNI, teléfonos, direcciones, coberturas médicas y legajos.
--   · Emails con dominio ".invalid" (reservado: nunca se puede mandar un mail ahí).
--   · Familias con notas "DEMO".
-- 700 alumnos: Jardín 100 (salas de 2 a 5, A y B), Primaria 300 (1° a 6°, A y B, 25 por curso),
-- Secundaria 300 (1° a 6° año, A y B, 25 por curso). Requiere la migración 035 (cursos de los tres niveles).
-- Se corre una sola vez con permisos de administrador, con la base de alumnos vacía.
-- Los disparadores (registro de cambios, sellos) se apagan durante la carga: no ensucia el registro.

set session_replication_role = replica;

do $$
declare
  fn_f text[] := array['Sofía','Martina','Catalina','Emma','Olivia','Isabella','Mía','Valentina','Delfina','Julieta','Lucía','Victoria','Alma','Josefina','Renata','Juana','Paulina','Agustina','Morena','Lola','Clara','Guadalupe','Malena','Abril','Camila','Pilar','Bianca','Francesca','Ámbar','Helena','Maite','Lara','Emilia','Ana','Zoe','Trinidad','Jazmín','Rosario','Sol','Mora'];
  fn_m text[] := array['Mateo','Benjamín','Santiago','Joaquín','Thiago','Bautista','Felipe','Lorenzo','Tomás','Juan Cruz','Francisco','Lautaro','Valentino','Facundo','Ignacio','Nicolás','Agustín','Bruno','Simón','Pedro','Máximo','Ramiro','Benicio','Gael','Dante','Lucas','Federico','Tobías','Emilio','Julián','Marcos','León','Ciro','Augusto','Gonzalo','Manuel','Santino','Vicente','Lisandro','Matías'];
  ad_f text[] := array['María','Laura','Carolina','Paula','Andrea','Lucía','Valeria','Florencia','Gabriela','Mariana','Natalia','Romina','Silvina','Verónica','Cecilia','Daniela','Julieta','Agustina','Soledad','Victoria','Eugenia','Lorena','Constanza','Mercedes','Inés','Belén','Luciana','Josefina','Jimena','Vanesa'];
  ad_m text[] := array['Diego','Martín','Pablo','Gustavo','Javier','Sergio','Federico','Hernán','Alejandro','Matías','Leandro','Nicolás','Sebastián','Fernando','Gonzalo','Marcelo','Ezequiel','Rodrigo','Andrés','Esteban','Mariano','Damián','Juan Pablo','Ignacio','Tomás','Guillermo','Ricardo','Facundo','Lucas','Maximiliano'];
  ln text[] := array['Fernández','Rodríguez','González','López','Martínez','Pérez','Gómez','Díaz','Sánchez','Romero','Sosa','Álvarez','Torres','Ruiz','Ramírez','Flores','Acosta','Benítez','Medina','Herrera','Suárez','Aguirre','Giménez','Molina','Castro','Ortiz','Silva','Núñez','Luna','Juárez',
    'Bianchi','Rossi','Ferrari','Russo','Colombo','Ricci','Marino','Greco','Bruno','Gallo','Conti','De Luca','Costa','Fontana','Moretti','Lombardi','Barbieri','Mancini','Rinaldi','Caruso',
    'Iturbe','Echeverría','Goñi','Urquiza','Larrañaga','Olaechea','Arrieta','Zubiría','Etcheverry','Bengoechea','O''Connor','Murphy','Kelly','Smith','Brown','Wilson','Mayer','Schmidt','Weber','Fischer',
    'Peralta','Cabrera','Ríos','Vera','Morales','Ledesma','Ponce','Villalba','Godoy','Correa','Paz','Quiroga','Navarro','Domínguez','Blanco','Rey','Cáceres','Ibarra','Figueroa','Vázquez'];
  cities text[] := array['Pilar','Pilar','Pilar','Del Viso','Escobar','Garín','Tortuguitas','Manzanares','Fátima','Villa Rosa','Derqui','Ingeniero Maschwitz'];
  cps text[] := array['1629','1629','1629','1669','1625','1619','1667','1629','1633','1631','1635','1623'];
  barrios text[] := array['Barrio Los Lagos','Barrio La Lomada','Club de Campo Mapuche','Barrio Santa Bárbara','Ayres del Pilar','Barrio Los Alcanforcitos','Barrio Pilar del Este','Barrio Lomas de Pilar','Barrio El Aljibe','Barrio La Delfina'];
  calles text[] := array['Av. Champagnat','Las Magnolias','Los Jacarandás','Ruta 25','Av. Caamaño','Chacabuco','Belgrano','San Martín','Las Acacias','Los Ceibos','Av. Tratado del Pilar','Pedro Lagrave','Ituzaingó','Rivadavia'];
  jobs_f text[] := array['Abogada','Contadora','Médica','Ingeniera','Docente','Arquitecta','Comerciante','Empleada administrativa','Diseñadora gráfica','Psicóloga','Odontóloga','Analista de sistemas','Gerente comercial','Veterinaria','Kinesióloga','Productora agropecuaria','Licenciada en Marketing','Farmacéutica','Escribana','Empresaria','Ama de casa'];
  jobs_m text[] := array['Abogado','Contador','Médico','Ingeniero','Docente','Arquitecto','Comerciante','Empleado administrativo','Diseñador gráfico','Psicólogo','Odontólogo','Analista de sistemas','Gerente comercial','Veterinario','Kinesiólogo','Productor agropecuario','Licenciado en Marketing','Farmacéutico','Escribano','Empresario','Piloto de avión'];
  firms text[] := array['Estudio propio','Hospital Austral','Banco Galicia','Mercado Libre','Accenture','Unilever','Toyota Argentina','Municipalidad de Pilar','Laboratorios Bagó','Arcor','Telecom','Sanatorio Las Lomas','Consultora independiente','Despegar','Grupo Techint','Cervecería Quilmes','Colegio San Agustín','Globant','Nestlé','Correo Argentino'];
  prepagas text[] := array['OSDE','Swiss Medical','Galeno','Medicus','Omint','Medifé','Sancor Salud','Hospital Italiano (Plan de Salud)'];
  obras text[] := array['OSECAC','IOMA','OSDEPYM','OSPE','Unión Personal','OSPACA'];
  centros text[] := array['Hospital Universitario Austral','Sanatorio Las Lomas','Clínica Pilar','Hospital Central de Pilar','Sanatorio Trinidad San Isidro','Hospital Italiano de San Justo'];
  alergias text[] := array['Penicilina','Maní y frutos secos','Lactosa (intolerancia)','Picadura de abeja','Polen (rinitis estacional)','Gluten (celiaquía)','Ibuprofeno','Huevo'];
  medic text[] := array['Salbutamol (asma) en caso de crisis','Antihistamínico diario en primavera','Levotiroxina 25 mcg por la mañana','Insulina (diabetes tipo 1): control antes del almuerzo'];
  especiales text[] := array['Usa anteojos: sentarse adelante','Acompañamiento psicopedagógico externo','Dislexia: más tiempo en evaluaciones escritas','TDAH: indicaciones cortas y pausas activas','Hipoacusia leve en oído izquierdo'];
  escuelas text[] := array['Colegio San Agustín','Northfield School','Colegio Pilgrims','Jardín Pimpollitos','Colegio del Pilar','St. Mary''s School','Colegio Lincoln','Escuela N° 12 de Pilar','Colegio Los Robles','Instituto San Luis Gonzaga'];
  bt text[] := array['O+','O+','O+','A+','A+','B+','AB+','O-','A-','B-'];
  cuidadores text[] := array['Abuela','Abuelo','Tía','Tío','Niñera','Padrino','Madrina','Chofer de transporte'];
  slots text[] := '{}';
  c record; i int; n int;
  fam uuid; mom uuid; dad uuid; tut uuid;
  ff text; mf text; ml text; df text; dl text; addr text; ci int; city text; cp text; phone_m text; phone_d text;
  shape float; nkids int; k int; slot text; st uuid; sex text; s_first text; s_last text; age int; lvl int; stg text;
  yr int; bdate date; start_y int; r float; fstat text;
  fam_n int := 0;
  pick_t text;
begin
  if exists (select 1 from public.students) then raise exception 'La base de alumnos no está vacía.'; end if;
  perform setseed(0.2027);

  -- Lugares por curso: Jardín 12/13 por sala (100), Primaria y Secundaria 25 por curso (300 y 300).
  for c in select id, stage, level from public.courses order by stage, level, division loop
    n := case when c.stage = 'jardin' then case when c.id in ('K2A','K3A','K4B','K5B') then 13 else 12 end else 25 end;
    for i in 1..n loop slots := slots || c.id; end loop;
  end loop;
  -- Mezcla los lugares
  select array_agg(x order by random()) into slots from unnest(slots) x;

  i := 1;
  while i <= array_length(slots, 1) loop
    fam_n := fam_n + 1;
    -- Padres
    ml := ln[1 + floor(random() * array_length(ln, 1))::int];
    dl := ln[1 + floor(random() * array_length(ln, 1))::int];
    mf := ad_f[1 + floor(random() * array_length(ad_f, 1))::int];
    df := ad_m[1 + floor(random() * array_length(ad_m, 1))::int];
    ci := 1 + floor(random() * array_length(cities, 1))::int; city := cities[ci]; cp := cps[ci];
    addr := case when random() < 0.55
      then barrios[1 + floor(random() * array_length(barrios, 1))::int] || ', lote ' || (10 + floor(random() * 480))::int
      else calles[1 + floor(random() * array_length(calles, 1))::int] || ' ' || (100 + floor(random() * 3800))::int end;
    phone_m := '+54 9 11 ' || lpad((1000 + floor(random() * 8999))::int::text, 4, '0') || '-' || lpad(floor(random() * 9999)::int::text, 4, '0');
    phone_d := '+54 9 11 ' || lpad((1000 + floor(random() * 8999))::int::text, 4, '0') || '-' || lpad(floor(random() * 9999)::int::text, 4, '0');
    shape := random();   -- 0–0.85 ambos padres · 0.85–0.93 solo madre · 0.93–0.97 solo padre · resto abuela tutora + madre
    insert into familias.families (name, notes)
    values (case when shape < 0.85 then dl || ' – ' || ml when shape < 0.93 then ml when shape < 0.97 then dl else ml end,
            'DEMO · familia ficticia' || case when shape >= 0.85 and shape < 0.97 then ' · padres separados, vive con ' || case when shape < 0.93 then 'la madre' else 'el padre' end else '' end)
    returning id into fam;
    mom := null; dad := null; tut := null;
    if shape < 0.93 or shape >= 0.97 then
      insert into familias.guardians (family_id, last_name, first_name, relation, dni, email, phone, phone2, address, receives_reports, emergency, can_pick_up,
                                      nationality, occupation, company, city, postal_code, notes)
      values (fam, ml, mf, 'Madre', (22000000 + floor(random() * 18000000))::int::text,
              lower(translate(mf || '.' || ml, 'áéíóúñÁÉÍÓÚÑ'' ', 'aeiounAEIOUN')) || fam_n || '@familias-demo.invalid',
              phone_m, case when random() < 0.3 then '(0230) 44' || lpad(floor(random() * 99999)::int::text, 5, '0') end, addr || ', ' || city, true, true, true,
              case when random() < 0.93 then 'Argentina' else (array['Uruguaya','Chilena','Brasileña','Española','Italiana'])[1 + floor(random() * 5)::int] end,
              jobs_f[1 + floor(random() * array_length(jobs_f, 1))::int], firms[1 + floor(random() * array_length(firms, 1))::int], city, cp, 'DEMO')
      returning id into mom;
    end if;
    if shape < 0.85 or (shape >= 0.93 and shape < 0.97) then
      insert into familias.guardians (family_id, last_name, first_name, relation, dni, email, phone, address, receives_reports, emergency, can_pick_up,
                                      nationality, occupation, company, city, postal_code, notes)
      values (fam, dl, df, 'Padre', (20000000 + floor(random() * 18000000))::int::text,
              lower(translate(df || '.' || dl, 'áéíóúñÁÉÍÓÚÑ'' ', 'aeiounAEIOUN')) || fam_n || '@familias-demo.invalid',
              phone_d, addr || ', ' || city, true, shape >= 0.93, true,
              case when random() < 0.93 then 'Argentina' else (array['Uruguaya','Chilena','Paraguaya','Española','Italiana'])[1 + floor(random() * 5)::int] end,
              jobs_m[1 + floor(random() * array_length(jobs_m, 1))::int], firms[1 + floor(random() * array_length(firms, 1))::int], city, cp, 'DEMO')
      returning id into dad;
    end if;
    if shape >= 0.97 then
      insert into familias.guardians (family_id, last_name, first_name, relation, dni, email, phone, address, receives_reports, emergency, can_pick_up,
                                      nationality, occupation, city, postal_code, notes)
      values (fam, ml, ad_f[1 + floor(random() * array_length(ad_f, 1))::int], 'Abuela (tutora)', (9000000 + floor(random() * 9000000))::int::text,
              'abuela.' || lower(translate(ml, 'áéíóúñÁÉÍÓÚÑ'' ', 'aeiounAEIOUN')) || fam_n || '@familias-demo.invalid',
              '+54 9 11 ' || lpad((1000 + floor(random() * 8999))::int::text, 4, '0') || '-' || lpad(floor(random() * 9999)::int::text, 4, '0'),
              addr || ', ' || city, true, true, true, 'Argentina', 'Jubilada', city, cp, 'DEMO · tutora legal')
      returning id into tut;
    end if;

    -- Hijos: 1 (76 %), 2 (19 %) o 3 (5 %)
    r := random(); nkids := case when r < 0.76 then 1 when r < 0.95 then 2 else 3 end;
    for k in 1..nkids loop
      exit when i > array_length(slots, 1);
      slot := slots[i]; i := i + 1;
      select co.stage, co.level into stg, lvl from public.courses co where co.id = slot;
      sex := case when random() < 0.5 then 'F' else 'M' end;
      s_first := case when sex = 'F' then fn_f[1 + floor(random() * array_length(fn_f, 1))::int] else fn_m[1 + floor(random() * array_length(fn_m, 1))::int] end;
      if random() < 0.25 then
        s_first := s_first || ' ' || case when sex = 'F' then fn_f[1 + floor(random() * array_length(fn_f, 1))::int] else fn_m[1 + floor(random() * array_length(fn_m, 1))::int] end;
      end if;
      s_last := case when dad is null and tut is null then ml when dad is null then ml when random() < 0.4 then dl || ' ' || ml else dl end;
      insert into public.students (course_id, last_name, first_name) values (slot, s_last, s_first) returning id into st;
      insert into familias.family_students (family_id, student_id) values (fam, st);
      if mom is not null then insert into familias.student_guardians values (st, mom, 'Madre', dad is null, true, true); end if;
      if dad is not null then insert into familias.student_guardians values (st, dad, 'Padre', true, mom is null, true); end if;
      if tut is not null then insert into familias.student_guardians values (st, tut, 'Abuela (tutora legal)', true, true, true); end if;

      -- Legajo
      age := case stg when 'jardin' then lvl when 'primaria' then 5 + lvl else 11 + lvl end;   -- edad que cumple en 2027
      bdate := make_date(2027 - age, 1, 1) + floor(random() * 365)::int;
      start_y := case when random() < 0.82 then greatest(2027 - age + 2, 2014) else 2027 - floor(random() * 3)::int end;
      start_y := least(start_y, 2027);
      r := random();
      fstat := case when r < 0.55 then 'approved' when r < 0.70 then 'review' when r < 0.95 then 'draft' else 'observed' end;
      insert into familias.student_records (student_id, dni, birth_date, birth_place, nationality, gender, address, city, postal_code, phone, email,
        academic_status, start_date, prev_school, prev_grade, file_status, review_note, reviewed_at)
      values (st, (40000000 + (2027 - age - 1990) * 800000 + floor(random() * 700000))::int::text, bdate,
              (array['Pilar','Ciudad de Buenos Aires','San Isidro','Escobar','Vicente López','Tigre','Córdoba','Rosario','Montevideo'])[1 + floor(random() * 9)::int],
              case when random() < 0.96 then 'Argentina' else (array['Uruguaya','Chilena','Española','Estadounidense'])[1 + floor(random() * 4)::int] end,
              sex, addr, city, cp, coalesce(phone_m, phone_d),
              case when stg = 'secundaria' and lvl >= 3 then lower(translate(split_part(s_first, ' ', 1) || '.' || split_part(s_last, ' ', 1), 'áéíóúñÁÉÍÓÚÑ'' ', 'aeiounAEIOUN')) || floor(random() * 99)::int || '@alumnos-demo.invalid' end,
              'active', make_date(start_y, 3, 1),
              case when start_y > 2027 - age + 2 or (stg <> 'jardin' and random() < 0.2) then escuelas[1 + floor(random() * array_length(escuelas, 1))::int] end,
              case when start_y > 2027 - age + 2 then case stg when 'jardin' then 'Sala de ' || (lvl - 1) when 'primaria' then (lvl - 1) || '° grado' else (lvl - 1) || '° año' end end,
              fstat, case when fstat = 'observed' then (array['Falta el certificado de vacunas actualizado.','Revisar el DNI: no coincide con la partida de nacimiento.','Falta la firma del padre en la autorización de salida.'])[1 + floor(random() * 3)::int] end,
              case when fstat in ('approved','observed') then now() - (floor(random() * 60) || ' days')::interval end);

      r := random();
      insert into familias.student_health (student_id, coverage_type, coverage_name, member_number, blood_type, medical_center, center_address,
        family_doctor, insurer_phone, emergency_phone, allergies, medication, special_needs)
      values (st, case when r < 0.7 then 'Medicina Prepaga' when r < 0.95 then 'Obra Social' else 'Hospital Público' end,
              case when r < 0.7 then prepagas[1 + floor(random() * array_length(prepagas, 1))::int] when r < 0.95 then obras[1 + floor(random() * array_length(obras, 1))::int] end,
              case when r < 0.95 then lpad(floor(random() * 99999999)::int::text, 8, '0') || '/' || lpad((1 + floor(random() * 4))::int::text, 2, '0') end,
              bt[1 + floor(random() * array_length(bt, 1))::int],
              centros[1 + floor(random() * array_length(centros, 1))::int], case when random() < 0.5 then 'Av. Juan D. Perón 1500, Pilar' else 'Panamericana km 49,5, Pilar' end,
              'Dr/a. ' || ad_f[1 + floor(random() * array_length(ad_f, 1))::int] || ' ' || ln[1 + floor(random() * array_length(ln, 1))::int] || ' (pediatra)',
              '0810-' || (100 + floor(random() * 899))::int || '-' || (1000 + floor(random() * 8999))::int, coalesce(phone_m, phone_d),
              case when random() < 0.12 then alergias[1 + floor(random() * array_length(alergias, 1))::int] end,
              case when random() < 0.05 then medic[1 + floor(random() * array_length(medic, 1))::int] end,
              case when random() < 0.04 then especiales[1 + floor(random() * array_length(especiales, 1))::int] end);

      -- Autorizados a retirar (además de los padres): 0, 1 o 2
      for n in 1..(case when random() < 0.35 then 0 when random() < 0.75 then 1 else 2 end) loop
        pick_t := cuidadores[1 + floor(random() * array_length(cuidadores, 1))::int];
        insert into familias.authorized_pickups (student_id, first_name, last_name, dni, phone, relation, valid_from, valid_to, notes)
        values (st, case when pick_t in ('Abuelo','Tío','Padrino','Chofer de transporte') then ad_m[1 + floor(random() * array_length(ad_m, 1))::int] else ad_f[1 + floor(random() * array_length(ad_f, 1))::int] end,
                case when pick_t in ('Niñera','Chofer de transporte') then ln[1 + floor(random() * array_length(ln, 1))::int] else (array[ml, dl])[1 + floor(random() * 2)::int] end,
                (case when pick_t in ('Abuela','Abuelo') then 6000000 else 18000000 end + floor(random() * 20000000))::int::text,
                '+54 9 11 ' || lpad((1000 + floor(random() * 8999))::int::text, 4, '0') || '-' || lpad(floor(random() * 9999)::int::text, 4, '0'),
                pick_t, '2027-03-01', case when pick_t = 'Chofer de transporte' then date '2027-12-20' end,
                case when pick_t = 'Chofer de transporte' then 'Transporte escolar ' || (array['Los Pinos','Pilar Kids','El Trébol'])[1 + floor(random() * 3)::int] end);
      end loop;
    end loop;
  end loop;
end $$;

set session_replication_role = origin;
