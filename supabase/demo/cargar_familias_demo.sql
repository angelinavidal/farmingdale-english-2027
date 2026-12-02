-- Farmingdale – DATOS DE EJEMPLO para Families & Attendance (familias, mensajes, comunicados y calendario).
-- TODO ES FICTICIO: nombres, DNI, teléfonos, direcciones y mensajes inventados.
--   · Emails con dominio ".invalid" (reservado: nunca se puede mandar un mail ahí).
--   · Familias y tutores con notas "DEMO". Cuentas de ejemplo con "(demo)" en el nombre y SIN contraseña (nadie puede entrar).
--   · Se borra todo con supabase/demo/borrar_familias_demo.sql.
-- Se corre una sola vez en el SQL Editor (con permisos de administrador).

do $$
declare
  fn_f text[] := array['María','Laura','Carolina','Paula','Andrea','Lucía','Valeria','Florencia','Gabriela','Mariana','Natalia','Romina','Silvina','Verónica','Cecilia','Daniela','Julieta','Agustina','Soledad','Victoria','Eugenia','Lorena'];
  fn_m text[] := array['Diego','Martín','Pablo','Gustavo','Javier','Sergio','Federico','Hernán','Alejandro','Matías','Leandro','Nicolás','Sebastián','Fernando','Gonzalo','Marcelo','Ezequiel','Rodrigo','Andrés','Esteban','Mariano','Damián'];
  ln   text[] := array['Fernández','Rodríguez','González','López','Martínez','Pérez','Gómez','Díaz','Sánchez','Romero','Sosa','Álvarez','Torres','Ruiz','Ramírez','Flores','Acosta','Benítez','Medina','Herrera','Suárez','Aguirre','Giménez','Molina','Castro','Ortiz','Silva','Núñez','Luna','Juárez'];
  calles text[] := array['Av. del Libertador','Belgrano','San Martín','Mitre','Sarmiento','Rivadavia','Moreno','Alvear','Colón','Las Heras','Pueyrredón','Güemes','Paraná','Maipú'];
  g record; fam uuid; n int := 0; mom_first text; mom_last text; dad_first text; dad_last text; mail_dom text := '@familias-demo.invalid';
  -- cuentas de ejemplo
  u_pre uuid := gen_random_uuid(); u_doc uuid := gen_random_uuid();
  fam_users uuid[] := '{}'; u uuid; i int;
  fa uuid; fb uuid; fc uuid; fd uuid; fe uuid; ff uuid; fg uuid;   -- familias con cuenta (madres)
  ua uuid; ub uuid; uc uuid; ud uuid; ue uuid; uf uuid; ug uuid;
  ka uuid; kb uuid; kd uuid; ke1 uuid; ke2 uuid; kf uuid; kg uuid;
  c uuid; ann1 uuid; ann2 uuid; ann3 uuid;
  courses_doc text[] := array['J1A','J1B','J3A'];
begin
  if exists (select 1 from familias.families where notes like 'DEMO%') then
    raise exception 'Los datos de ejemplo ya están cargados (borrarlos primero con borrar_familias_demo.sql).';
  end if;
  perform setseed(0.2027);

  -- ============================================================
  -- Familias: una por alumno, salvo hasta 30 grupos de hermanos (mismo apellido, cursos distintos)
  -- ============================================================
  create temp table demo_st on commit drop as
    select id, course_id, last_name, first_name, last_name as sur from public.students where active;   -- apellido completo ("De Tullio", no "De")
  create temp table demo_grp on commit drop as
    with multi as (select sur from demo_st group by sur having count(distinct course_id) > 1 order by sur limit 30),
         pick as (select distinct on (d.sur, d.course_id) d.id, d.sur, d.course_id from demo_st d join multi m using (sur) order by d.sur, d.course_id, d.first_name)
    select id, 'S:' || sur as k from (select p.*, row_number() over (partition by sur order by course_id) rn from pick p) x where rn <= 3;
  insert into demo_grp select id, 'U:' || id from demo_st where id not in (select id from demo_grp);

  for g in select k, min(s.sur) sur, array_agg(s.id order by s.course_id) kids
           from demo_grp d join demo_st s using (id) group by k order by min(s.sur), k loop
    n := n + 1;
    dad_last := g.sur; dad_first := fn_m[1 + floor(random() * array_length(fn_m, 1))::int];
    mom_last := ln[1 + floor(random() * array_length(ln, 1))::int]; mom_first := fn_f[1 + floor(random() * array_length(fn_f, 1))::int];
    insert into familias.families (name, notes) values (dad_last || ' – ' || mom_last, 'DEMO — datos ficticios') returning id into fam;
    insert into familias.family_students (family_id, student_id) select fam, unnest(g.kids);
    insert into familias.guardians (family_id, last_name, first_name, relation, dni, email, phone, address, receives_reports, emergency, can_pick_up, notes)
    values (fam, mom_last, mom_first, 'Madre', (20000000 + n * 13)::text,
            replace(familias.norm(mom_first || '.' || mom_last), ' ', '') || n || mail_dom,
            '11 15' || lpad((1000 + floor(random() * 8999))::int::text, 4, '0') || '-' || lpad((floor(random() * 9999))::int::text, 4, '0'),
            calles[1 + floor(random() * array_length(calles, 1))::int] || ' ' || (100 + floor(random() * 3900))::int || ', Escobar',
            true, true, true, 'DEMO');
    if random() > 0.1 then   -- 1 de cada 10 familias tiene un solo tutor cargado
      insert into familias.guardians (family_id, last_name, first_name, relation, dni, email, phone, receives_reports, emergency, can_pick_up, notes)
      values (fam, dad_last, dad_first, 'Padre', (21000000 + n * 17)::text,
              case when random() > 0.15 then replace(familias.norm(dad_first || '.' || dad_last), ' ', '') || n || mail_dom end,
              '11 15' || lpad((1000 + floor(random() * 8999))::int::text, 4, '0') || '-' || lpad((floor(random() * 9999))::int::text, 4, '0'),
              random() > 0.2, false, true, 'DEMO');
    end if;
  end loop;

  -- ============================================================
  -- Cuentas de ejemplo (sin contraseña: no se puede entrar con ellas)
  -- ============================================================
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                          created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', u_pre, 'authenticated', 'authenticated', 'preceptoria' || mail_dom, '', now(),
          '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''),
         ('00000000-0000-0000-0000-000000000000', u_doc, 'authenticated', 'authenticated', 'docente' || mail_dom, '', now(),
          '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  update public.profiles set role = 'preceptoria', active = true, full_name = 'Silvia Ferraro (demo)' where id = u_pre;
  update public.profiles set role = 'docente', active = true, full_name = 'Laura Bianchi (demo)' where id = u_doc;
  insert into public.course_access (user_id, course_id, can_edit) select u_doc, unnest(courses_doc), true;

  -- Siete familias con cuenta (la madre): cinco con hijos en los cursos de la docente demo, una de hermanos y una más.
  select f.id into fe from familias.families f where f.notes like 'DEMO%'
    and (select count(*) from familias.family_students x where x.family_id = f.id) >= 2
    and exists (select 1 from familias.family_students x join public.students s on s.id = x.student_id where x.family_id = f.id and s.course_id = any(courses_doc))
    order by f.name limit 1;
  for i in 1..6 loop
    select f.id into fam from familias.families f join familias.family_students x on x.family_id = f.id join public.students s on s.id = x.student_id
     where f.notes like 'DEMO%' and s.course_id = courses_doc[1 + (i % 3)] and f.id <> fe
       and f.id not in (select g2.family_id from familias.guardians g2 where g2.user_id is not null)
       and (select count(*) from familias.family_students y where y.family_id = f.id) = 1
     order by s.last_name offset i limit 1;
    u := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                            created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', g2.email, '', now(),
           '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
    from familias.guardians g2 where g2.family_id = fam and g2.relation = 'Madre';
    update public.profiles p set role = 'familia', active = true, full_name = g2.first_name || ' ' || g2.last_name || ' (demo)'
      from familias.guardians g2 where p.id = u and g2.family_id = fam and g2.relation = 'Madre';
    update familias.guardians set user_id = u where family_id = fam and relation = 'Madre';
    case i when 1 then fa := fam; ua := u; when 2 then fb := fam; ub := u; when 3 then fc := fam; uc := u;
           when 4 then fd := fam; ud := u; when 5 then ff := fam; uf := u; else fg := fam; ug := u; end case;
  end loop;
  u := gen_random_uuid();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                          created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', g2.email, '', now(),
         '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
  from familias.guardians g2 where g2.family_id = fe and g2.relation = 'Madre';
  update public.profiles p set role = 'familia', active = true, full_name = g2.first_name || ' ' || g2.last_name || ' (demo)'
    from familias.guardians g2 where p.id = u and g2.family_id = fe and g2.relation = 'Madre';
  update familias.guardians set user_id = u where family_id = fe and relation = 'Madre';
  ue := u;
  select student_id into ka from familias.family_students where family_id = fa limit 1;
  select student_id into kb from familias.family_students where family_id = fb limit 1;
  select student_id into kd from familias.family_students where family_id = fd limit 1;
  select student_id into kf from familias.family_students where family_id = ff limit 1;
  select student_id into kg from familias.family_students where family_id = fg limit 1;
  select min(student_id::text)::uuid, max(student_id::text)::uuid into ke1, ke2 from familias.family_students where family_id = fe;

  -- ============================================================
  -- Conversaciones de ejemplo
  -- ============================================================
  -- 1. Preceptoría → familia A: ausencias (con resumen de asistencia adjunto) y respuesta.
  insert into familias.conversations (kind, subject, family_id, student_id, to_school, created_by, created_at)
  values ('direct', 'Ausencias de esta semana', fa, ka, true, u_pre, now() - interval '2 days') returning id into c;
  insert into familias.conv_staff values (c, u_pre);
  insert into familias.messages (conversation_id, author_id, body, attachments, send_at, notified) values
    (c, u_pre, 'Hola, buen día. Les escribimos porque ' || (select first_name from public.students where id = ka) || ' faltó el lunes y el martes. ¿Está todo bien? Si tienen certificado, pueden mandarlo por acá.',
       jsonb_build_array(jsonb_build_object('kind', 'attendance', 'student_id', ka, 'month', '2026-11-01', 'student_name', (select full_name from public.students where id = ka))), now() - interval '2 days', true),
    (c, ua, '¡Hola! Sí, estuvo con angina. Ya está mucho mejor y mañana vuelve. Llevo el certificado a la mañana.', '[]', now() - interval '2 days' + interval '3 hours', true),
    (c, u_pre, 'Perfecto, muchas gracias. ¡Que siga mejorando!', '[]', now() - interval '1 day 20 hours', true);
  insert into familias.conv_reads values (c, u_pre, now() - interval '1 day 20 hours'), (c, ua, now() - interval '1 day 10 hours');

  -- 2. Familia B → docente: consulta por la tarea (respondida).
  insert into familias.conversations (kind, subject, family_id, student_id, to_school, created_by, created_at)
  values ('direct', 'Consulta sobre la tarea de inglés', fb, kb, false, ub, now() - interval '1 day 6 hours') returning id into c;
  insert into familias.conv_staff values (c, u_doc);
  insert into familias.messages (conversation_id, author_id, body, send_at, notified) values
    (c, ub, 'Hola Laura, ¿la tarea de la unidad 6 es para el jueves o para el viernes? ' || (select first_name from public.students where id = kb) || ' no se acuerda. ¡Gracias!', now() - interval '1 day 6 hours', true),
    (c, u_doc, 'Hola, es para el viernes: las actividades 3 y 4 de la página 52. Si tiene dudas, que me pregunte en clase.', now() - interval '1 day 2 hours', true);
  insert into familias.conv_reads values (c, u_doc, now() - interval '1 day 2 hours'), (c, ub, now() - interval '20 hours');

  -- 3. Familia C → colegio: cambio de quién retira (sin leer todavía por el colegio).
  insert into familias.conversations (kind, subject, family_id, to_school, created_by, created_at)
  values ('direct', 'Retiro del viernes', fc, true, uc, now() - interval '3 hours') returning id into c;
  insert into familias.messages (conversation_id, author_id, body, send_at, notified) values
    (c, uc, 'Buenas tardes. El viernes a la salida lo retira la abuela, Norma Benítez (DNI 12.345.678). ¿Tengo que completar alguna autorización?', now() - interval '3 hours', true);
  insert into familias.conv_reads values (c, uc, now() - interval '3 hours');

  -- 4. Docente → familia D: felicitaciones (la familia respondió).
  insert into familias.conversations (kind, subject, family_id, student_id, to_school, created_by, created_at)
  values ('direct', 'Muy buen avance en Reading', fd, kd, false, u_doc, now() - interval '4 days') returning id into c;
  insert into familias.conv_staff values (c, u_doc);
  insert into familias.messages (conversation_id, author_id, body, send_at, notified) values
    (c, u_doc, 'Hola familia: quería contarles que ' || (select first_name from public.students where id = kd) || ' viene mejorando muchísimo en lectura. Lee con más fluidez y participa mucho en clase. ¡Felicitaciones!', now() - interval '4 days', true),
    (c, ud, '¡Qué lindo leer esto! Muchas gracias por contarnos y por el acompañamiento.', now() - interval '3 days 18 hours', true);
  insert into familias.conv_reads values (c, u_doc, now() - interval '3 days 12 hours'), (c, ud, now() - interval '3 days 18 hours');

  -- 5. Preceptoría → familia E (hermanos): reunión.
  insert into familias.conversations (kind, subject, family_id, to_school, created_by, created_at)
  values ('direct', 'Reunión con Dirección', fe, true, u_pre, now() - interval '1 day') returning id into c;
  insert into familias.conv_staff values (c, u_pre);
  insert into familias.messages (conversation_id, author_id, body, send_at, notified) values
    (c, u_pre, 'Hola, ¿cómo están? Dirección quiere invitarlos a una breve reunión para conversar sobre el cierre del año de '
       || (select first_name from public.students where id = ke1) || ' y ' || (select first_name from public.students where id = ke2) || '. ¿Les queda bien el martes 9 a las 8:15?', now() - interval '1 day', true),
    (c, ue, 'Sí, perfecto. El martes 8:15 estamos. Gracias.', now() - interval '18 hours', true);
  insert into familias.conv_reads values (c, ue, now() - interval '18 hours');

  -- 6. Familia F → colegio: certificado (sin leer por el colegio).
  insert into familias.conversations (kind, subject, family_id, student_id, to_school, created_by, created_at)
  values ('direct', 'Certificado médico', ff, kf, true, uf, now() - interval '50 minutes') returning id into c;
  insert into familias.messages (conversation_id, author_id, body, send_at, notified) values
    (c, uf, 'Hola, ' || (select first_name from public.students where id = kf) || ' no va a ir mañana porque tiene turno con el pediatra. Después les mando el certificado.', now() - interval '50 minutes', true);
  insert into familias.conv_reads values (c, uf, now() - interval '50 minutes');

  -- 7. Docente → familia G: material (la familia todavía no lo leyó).
  insert into familias.conversations (kind, subject, family_id, student_id, to_school, created_by, created_at)
  values ('direct', 'Material para el jueves', fg, kg, false, u_doc, now() - interval '5 hours') returning id into c;
  insert into familias.conv_staff values (c, u_doc);
  insert into familias.messages (conversation_id, author_id, body, send_at, notified) values
    (c, u_doc, 'Hola, para la clase del jueves ' || (select first_name from public.students where id = kg) || ' tiene que traer una foto familiar impresa para la actividad de vocabulario. ¡Gracias!', now() - interval '5 hours', true);
  insert into familias.conv_reads values (c, u_doc, now() - interval '5 hours');

  -- 8. Programado: recordatorio para mañana a la mañana (familia A).
  insert into familias.conversations (kind, subject, family_id, student_id, to_school, created_by, created_at)
  values ('direct', 'Recordatorio: entrega del certificado', fa, ka, true, u_pre, now()) returning id into c;
  insert into familias.conv_staff values (c, u_pre);
  insert into familias.messages (conversation_id, author_id, body, status, send_at) values
    (c, u_pre, 'Buen día, les recordamos acercar hoy el certificado médico a Preceptoría. ¡Gracias!', 'scheduled', date_trunc('day', now()) + interval '1 day 11 hours');

  -- ============================================================
  -- Comunicados
  -- ============================================================
  insert into familias.conversations (kind, subject, audience, created_by, created_at)
  values ('announcement', 'Acto de fin de año', null, u_pre, now() - interval '3 days') returning id into ann1;
  insert into familias.conv_staff values (ann1, u_pre);
  insert into familias.messages (conversation_id, author_id, body, send_at, notified) values
    (ann1, u_pre, 'Estimadas familias: el viernes 11 de diciembre a las 10 h los esperamos en el SUM para el acto de fin de año. Los chicos vienen con el uniforme de gala. ¡Los esperamos!', now() - interval '3 days', true);
  insert into familias.conv_reads select ann1, x, now() - interval '2 days' from unnest(array[ua, ub, ud, ue]) x;

  insert into familias.conversations (kind, subject, audience, created_by, created_at)
  values ('announcement', 'Salida educativa al museo', array['J1A','J1B'], u_doc, now() - interval '1 day 4 hours') returning id into ann2;
  insert into familias.conv_staff values (ann2, u_doc);
  insert into familias.messages (conversation_id, author_id, body, send_at, notified) values
    (ann2, u_doc, 'Hola familias de Junior 1: el miércoles 9 visitamos el Museo de Ciencias Naturales (de 9 a 12:30). Necesitamos la autorización firmada hasta el lunes. Los chicos llevan vianda y agua.', now() - interval '1 day 4 hours', true);

  insert into familias.conversations (kind, subject, audience, created_by, created_at)
  values ('announcement', 'Último día de clases y entrega de boletines', null, u_pre, now() - interval '6 hours') returning id into ann3;
  insert into familias.conv_staff values (ann3, u_pre);
  insert into familias.messages (conversation_id, author_id, body, send_at, notified) values
    (ann3, u_pre, 'Les recordamos que el último día de clases es el viernes 18 de diciembre. La entrega de boletines será el miércoles 16 de 8 a 12 h. Pueden retirarlos madre, padre o tutor.', now() - interval '6 hours', true);

  -- ============================================================
  -- Calendario
  -- ============================================================
  insert into familias.days_off (date, reason) values ('2026-12-08', 'Feriado · Inmaculada Concepción') on conflict (date) do nothing;
  -- Sin usuario (SQL Editor) el disparador pondría created_by vacío: se apaga mientras se cargan los ejemplos.
  alter table familias.events disable trigger guard;
  insert into familias.events (title, starts_at, ends_at, all_day, location, description, audience, notify, remind, created_by) values
    ('Reunión de padres · Junior 3A', '2026-12-04 18:00-03', '2026-12-04 19:00-03', false, 'Biblioteca', 'Cierre del año y presentación del proyecto de inglés.', array['J3A'], false, true, u_doc),
    ('Salida al museo · Junior 1', '2026-12-09 09:00-03', '2026-12-09 12:30-03', false, 'Museo de Ciencias Naturales', 'Traer vianda y agua. Autorización firmada hasta el lunes.', array['J1A','J1B'], false, true, u_doc),
    ('Acto de fin de año', '2026-12-11 10:00-03', '2026-12-11 11:30-03', false, 'SUM', 'Uniforme de gala.', null, false, true, u_pre),
    ('Entrega de boletines', '2026-12-16 12:00-03', null, true, null, 'De 8 a 12 h. Retiran madre, padre o tutor.', null, false, true, u_pre),
    ('Último día de clases', '2026-12-18 12:00-03', null, true, null, null, null, false, true, u_pre);
  alter table familias.events enable trigger guard;

  raise notice 'Familias de ejemplo: %', n;
end $$;
