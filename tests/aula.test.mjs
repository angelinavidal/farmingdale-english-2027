// Pruebas de la migración 089 (Aula virtual): permisos, entregas, corrección y pase de notas. Uso: node aula.test.mjs ..
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "fs";
const P = process.argv[2] ?? "..";
const db = new PGlite();
let fails = 0;
const ok = (c, m) => { console.log((c ? "OK   " : "FAIL ") + m); if (!c) fails++; };
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
grant usage on schema public to authenticated, anon;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, created_at timestamptz default now(), unique (bucket_id, name));
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to authenticated, anon; grant select, insert, update, delete on storage.objects to authenticated, anon;
`);
// Todas las migraciones menos las que solo corren en Supabase (cron, vault).
const SKIP = ["016_envio_cron.sql", "018_portal_cron.sql", "020_mensajes_cron.sql", "022b_admin_supabase.sql", "055_mensajes_marcados_cron.sql"];
for (const f of readdirSync(`${P}/supabase/migrations`).filter((f) => f.endsWith(".sql") && !SKIP.includes(f)).sort()) {
  try { await db.exec(readFileSync(`${P}/supabase/migrations/${f}`, "utf8")); }
  catch (e) { console.log("ERROR en " + f + ": " + e.message); process.exit(1); }
}
const id = (n) => "00000000-0000-0000-0000-0000000000" + String(n).padStart(2, "0");
const U = { dir: id(1), doc: id(2), docEs: id(3), pre: id(4), fam: id(5), alu: id(6), alu2: id(7), otro: id(8) };
for (const [k, u] of Object.entries(U)) await db.query(`insert into auth.users values ($1, $2)`, [u, k + "@x.com"]);
await db.exec(`update profiles set role='direccion', active=true where id='${U.dir}';
  update profiles set role='docente', active=true where id in ('${U.doc}','${U.docEs}','${U.otro}');
  update profiles set role='preceptoria', active=true where id='${U.pre}';
  update profiles set role='familia', active=true where id='${U.fam}';
  update profiles set role='alumno', active=true where id in ('${U.alu}','${U.alu2}');
  insert into course_access (user_id, course_id, can_edit, department) values
    ('${U.doc}','S1A',true,'en'), ('${U.docEs}','S1A',true,'es'), ('${U.docEs}','J1A',true,'es'), ('${U.otro}','S2A',true,'en');
  insert into students (id, course_id, last_name, first_name) values
    ('10000000-0000-0000-0000-000000000001','S1A','Pérez','Ana'), ('10000000-0000-0000-0000-000000000002','S1A','Gómez','Luis'),
    ('10000000-0000-0000-0000-000000000003','S2A','Díaz','Eva'), ('10000000-0000-0000-0000-000000000004','J1A','Ruiz','Tomás');
  insert into familias.families (id, name) values ('20000000-0000-0000-0000-000000000001','Ruiz');
  insert into familias.family_students (family_id, student_id) values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004');
  insert into familias.guardians (family_id, first_name, last_name, user_id) values ('20000000-0000-0000-0000-000000000001','Marta','Ruiz','${U.fam}');`);
const ANA = "10000000-0000-0000-0000-000000000001", LUIS = "10000000-0000-0000-0000-000000000002", EVA = "10000000-0000-0000-0000-000000000003", TOMAS = "10000000-0000-0000-0000-000000000004";

async function as(user, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false); set role ${user ? "authenticated" : "anon"};`);
  try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { error: e.message }; } finally { await db.exec(`reset role;`); }
}
const val = async (u, sql, params) => { const r = await as(u, sql, params); if (r.error) console.log("   ↳ " + r.error); return r.rows ? Object.values(r.rows[0] ?? {})[0] : undefined; };
const SUBJ_EN = (await db.query(`select id from subjects where department='en' and 'secundaria' = any(stages) and grading='numeric' order by sort limit 1`)).rows[0].id;
const SUBJ_ES = "es_s_historia";
const save = (u, o) => as(u, `select public.aula_save_item($1,$2,$3,$4,$5,$6,$7::jsonb,$8::uuid[],$9,$10,$11,$12,$13::smallint,$14) id`,
  [o.id ?? null, o.course ?? "S1A", o.subject ?? SUBJ_EN, o.kind ?? "material", o.title ?? "Bienvenida", o.body ?? "Hola https://youtu.be/x",
   JSON.stringify(o.att ?? []), o.rec ?? null, o.status ?? "publicado", o.publish ?? null, o.due ?? null, o.gradable ?? false, o.term ?? null, o.comments ?? false]);

// ---------- el rol alumno no ve el resto de Nexo ----------
await as(U.dir, `select public.aula_link_student($1, $2)`, [ANA, U.alu]);
ok((await val(U.dir, `select user_id::text from students where id=$1`, [ANA])) === U.alu, "Dirección vincula la cuenta de Ana (Secundaria)");
ok(!!(await as(U.dir, `select public.aula_link_student($1, $2)`, [TOMAS, U.alu2])).error, "un alumno de Primaria NO puede tener usuario");
ok(!!(await as(U.doc, `select public.aula_link_student($1, $2)`, [LUIS, U.alu2])).error, "un docente NO vincula cuentas");
// 090: 6.º grado de Primaria también tiene usuario y ve las materias de Inglés y de Castellano; 5.º no.
await db.exec(`insert into students (id, course_id, last_name, first_name) values
  ('10000000-0000-0000-0000-000000000006','J6A','Sosa','Sol'), ('10000000-0000-0000-0000-000000000005','J5A','Vega','Bruno')`);
const SOL = "10000000-0000-0000-0000-000000000006", BRUNO = "10000000-0000-0000-0000-000000000005";
ok(!(await as(U.dir, `select public.aula_link_student($1, $2)`, [SOL, U.alu2])).error, "Dirección vincula la cuenta de un alumno de 6.º grado");
const solCl = await val(U.alu2, `select public.aula_classes()`);
ok(solCl?.some((c) => c.department === "en") && solCl?.some((c) => c.department === "es"), "el alumno de 6.º ve materias de Inglés y de Castellano");
ok((await val(U.dir, `select jsonb_array_length(public.aula_student_accounts('J6A'))`)) === 1, "6.º grado aparece en Usuarios de alumnos");
ok(!!(await as(U.dir, `select public.aula_link_student($1, $2)`, [BRUNO, U.otro])).error, "un alumno de 5.º grado NO puede tener usuario");
await as(U.dir, `select public.aula_link_student($1, $2, false)`, [SOL, U.alu2]);
ok((await val(U.alu, `select public.my_role()`)) === null, "para el resto de Nexo el alumno no tiene rol");
ok((await val(U.alu, `select count(*)::int from students`)) === 0, "el alumno no ve la lista de alumnos");
ok((await val(U.alu, `select count(*)::int from assessments`)) === 0, "el alumno no ve evaluaciones de Nexo");
const me = await val(U.alu, `select public.aula_me()`);
ok(me?.students?.length === 1 && me.students[0].id === ANA, "el alumno se ve a sí mismo en el aula");

// ---------- aulas ----------
const dc = await val(U.doc, `select public.aula_classes()`);
ok(dc.length > 0 && dc.every((c) => c.course_id === "S1A" && c.department === "en"), "docente de Inglés ve solo las materias de Inglés de S1A");
const dce = await val(U.docEs, `select public.aula_classes()`);
ok(dce.some((c) => c.course_id === "J1A") && dce.every((c) => c.department === "es"), "docente de Castellano ve S1A y J1A, solo Castellano");
ok((await val(U.alu, `select public.aula_classes()`)).every((c) => c.student_id === ANA && c.course_id === "S1A"), "el alumno ve las materias de su curso");
ok((await val(U.fam, `select public.aula_classes()`)).every((c) => c.student_id === TOMAS), "la familia ve las materias de su hijo (Primaria)");

// ---------- publicar ----------
const m1 = await save(U.doc, { kind: "material", title: "Bienvenida", comments: true });
ok(!m1.error, "docente publica un material en su aula");
const mid = m1.rows?.[0]?.id;
ok(!!(await save(U.doc, { subject: SUBJ_ES })).error, "docente de Inglés NO publica en una materia de Castellano");
ok(!!(await save(U.doc, { course: "S2A" })).error, "docente NO publica en un curso ajeno");
ok(!!(await save(U.pre, {})).error, "Preceptoría NO publica");
ok(!!(await save(U.alu, {})).error, "el alumno NO publica");
ok(!!(await save(U.doc, { kind: "material", gradable: true, term: 1 })).error, "un material no puede ser calificable");
ok(!!(await save(U.doc, { kind: "tarea", gradable: true })).error, "calificable sin trimestre: rechazado");
ok(!!(await save(U.doc, { att: [{ path: `u/${U.otro}/x.pdf`, name: "x.pdf" }] })).error, "adjunto de la carpeta de otro: rechazado");
ok(!!(await save(U.doc, { rec: [EVA] })).error, "destinatario de otro curso: rechazado");
const due = new Date(Date.now() + 7 * 864e5).toISOString();
const t1 = await save(U.doc, { kind: "tarea", title: "TP Roma", gradable: true, term: 2, due, att: [{ path: `u/${U.doc}/tp.pdf`, name: "tp.pdf" }] });
ok(!t1.error, "docente publica una tarea calificable con adjunto y fecha de entrega");
const tid = t1.rows?.[0]?.id;
const solo = (await save(U.doc, { kind: "tarea", title: "Solo Luis", rec: [LUIS] })).rows?.[0]?.id;
const prog = (await save(U.doc, { kind: "tarea", title: "Programada", publish: new Date(Date.now() + 3 * 864e5).toISOString() })).rows?.[0]?.id;
const borr = (await save(U.doc, { kind: "material", title: "Borrador", status: "borrador" })).rows?.[0]?.id;

const anaItems = await val(U.alu, `select public.aula_items_of('S1A',$1,$2)`, [SUBJ_EN, ANA]);
const titles = anaItems.map((i) => i.title);
ok(titles.includes("Bienvenida") && titles.includes("TP Roma"), "Ana ve el material y la tarea");
ok(!titles.includes("Solo Luis"), "Ana NO ve una tarea dirigida solo a Luis");
ok(!titles.includes("Programada"), "Ana NO ve lo programado antes de la fecha");
ok(!titles.includes("Borrador"), "Ana NO ve borradores");
ok(!!(await as(U.alu, `select public.aula_items_of('S1A',$1,$2)`, [SUBJ_EN, LUIS])).error, "Ana NO puede pedir el aula como si fuera Luis");
ok(!!(await as(U.alu, `select public.aula_items_of('S1A',$1,null)`, [SUBJ_EN])).error, "Ana NO ve la vista del docente");
const staffTitles = (await val(U.doc, `select public.aula_items_of('S1A',$1,null)`, [SUBJ_EN])).map((i) => i.title);
ok(["Solo Luis", "Programada", "Borrador"].every((t) => staffTitles.includes(t)), "el docente ve todo lo suyo (borradores y programados)");
const preTitles = (await val(U.pre, `select public.aula_items_of('S1A',$1,null)`, [SUBJ_EN])).map((i) => i.title);
ok(preTitles.includes("TP Roma") && !preTitles.includes("Borrador"), "Preceptoría ve lo publicado, no los borradores");
ok(!!(await as(U.otro, `select public.aula_items_of('S1A',$1,null)`, [SUBJ_EN])).error, "un docente de otro curso NO ve el aula");
ok((await val(U.alu, `select public.aula_can_read_file($1)`, [`u/${U.doc}/tp.pdf`])) === true, "Ana puede abrir el adjunto de la tarea");
ok((await val(U.fam, `select public.aula_can_read_file($1)`, [`u/${U.doc}/tp.pdf`])) === false, "otra familia NO puede abrir ese adjunto");
const pend = await val(U.alu, `select public.aula_pending($1)`, [ANA]);
ok(pend.length === 1 && pend[0].title === "TP Roma", "Pendientes de entrega de Ana: TP Roma");

// ---------- comentarios ----------
ok(!(await as(U.alu, `select public.aula_add_comment($1,'Muy bueno')`, [mid])).error, "Ana comenta el material (comentarios activados)");
ok(!!(await as(U.alu, `select public.aula_add_comment($1,'x')`, [tid])).error, "NO se puede comentar si están desactivados");
ok((await val(U.doc, `select jsonb_array_length(public.aula_comments_of($1))`, [mid])) === 1, "el docente ve el comentario");

// ---------- entregar ----------
ok(!!(await as(U.alu, `select public.aula_submit($1,$2,'',null)`, [tid, ANA])).error, "entrega vacía: rechazada");
ok(!(await as(U.alu, `select public.aula_submit($1,$2,'Mi respuesta',$3::jsonb)`, [tid, ANA, JSON.stringify([{ path: `u/${U.alu}/r.pdf`, name: "r.pdf" }])])).error, "Ana entrega la tarea con un archivo");
ok(!!(await as(U.alu, `select public.aula_submit($1,$2,'x',null)`, [solo, ANA])).error, "Ana NO entrega una tarea que no es para ella");
ok(!!(await as(U.alu, `select public.aula_submit($1,$2,'x',null)`, [mid, ANA])).error, "un material no se entrega");
ok(!!(await as(U.alu, `select public.aula_submit($1,$2,'x',null)`, [tid, LUIS])).error, "Ana NO entrega por Luis");
ok((await val(U.doc, `select public.aula_can_read_file($1)`, [`u/${U.alu}/r.pdf`])) === true, "el docente abre el archivo de la entrega");
ok((await val(U.alu2, `select public.aula_can_read_file($1)`, [`u/${U.alu}/r.pdf`])) === false, "otro alumno NO abre esa entrega");
ok((await val(U.alu, `select jsonb_array_length(public.aula_pending($1))`, [ANA])) === 0, "después de entregar ya no está en pendientes");
const subs = await val(U.doc, `select public.aula_submissions_of($1)`, [tid]);
ok(subs.length === 2 && subs.find((s) => s.student_id === ANA).status === "entregada" && subs.find((s) => s.student_id === LUIS).status === "pendiente", "el docente ve quién entregó y quién no");
ok(!!(await as(U.alu, `select public.aula_submissions_of($1)`, [tid])).error, "Ana NO ve las entregas de los demás");

// ---------- devolver y corregir ----------
ok(!(await as(U.doc, `select public.aula_grade($1,$2,null,'Falta la pregunta 3','devuelta')`, [tid, ANA])).error, "el docente la devuelve para rehacer");
ok((await val(U.alu, `select jsonb_array_length(public.aula_pending($1))`, [ANA])) === 1, "devuelta: vuelve a pendientes");
await as(U.alu, `select public.aula_submit($1,$2,'Ahora completa',null)`, [tid, ANA]);
ok(!!(await as(U.pre, `select public.aula_grade($1,$2,8,'',  'corregida')`, [tid, ANA])).error, "Preceptoría NO corrige");
ok(!!(await as(U.doc, `select public.aula_grade($1,$2,11,'', 'corregida')`, [tid, ANA])).error, "nota fuera de 1–10: rechazada");
ok(!!(await as(U.doc, `select public.aula_grade($1,$2,8,'', 'corregida')`, [mid, ANA])).error, "un material no se corrige");
ok(!(await as(U.doc, `select public.aula_grade($1,$2,8.5,'Muy bien','corregida')`, [tid, ANA])).error, "el docente corrige con 8,5");
const aid = (await db.query(`select assessment_id::text a from aula_items where id=$1`, [tid])).rows[0]?.a;
ok(!!aid, "se creó la evaluación en Nexo");
const ass = (await as(U.dir, `select a.name, a.term, a.subject_id, a.course_id, a.source, s.score::float sc from assessments a join assessment_scores s on s.assessment_id=a.id where a.id=$1 and s.student_id=$2`, [aid, ANA])).rows?.[0];
ok(ass?.name === "TP Roma" && ass.term === 2 && ass.subject_id === SUBJ_EN && ass.sc === 8.5, "la nota 8,5 está en Evaluación y Seguimiento (TP Roma, 2.º trimestre)");
ok(ass?.source === "aula", "la evaluación queda marcada como del aula virtual (091)");
ok(Number(await val(U.dir, `select score from term_grades where student_id=$1 and subject_id=$2 and term=2`, [ANA, SUBJ_EN])) === 8.5, "y cuenta para la nota trimestral");
ok(!!(await as(U.alu, `select public.aula_submit($1,$2,'cambio',null)`, [tid, ANA])).error, "corregida: Ana ya no puede cambiar la entrega");
const mine = (await val(U.alu, `select public.aula_items_of('S1A',$1,$2)`, [SUBJ_EN, ANA])).find((i) => i.id === tid).mine;
ok(Number(mine.score) === 8.5 && mine.feedback === "Muy bien", "Ana ve su nota y la devolución");
ok(!(await as(U.doc, `select public.aula_grade($1,$2,4,'No entregó','corregida')`, [tid, LUIS])).error, "se puede poner nota a quien no entregó");
ok(!(await as(U.doc, `select public.aula_save_item($1,'S1A',$2,'tarea','TP Roma (corregido)','',null,null,'publicado',null,$3,true,3::smallint,false)`, [tid, SUBJ_EN, due])).error, "editar la tarea");
ok((await val(U.dir, `select name || '/' || term from assessments where id=$1`, [aid])) === "TP Roma (corregido)/3", "el nombre y el trimestre se actualizan en Nexo");
ok(!!(await as(U.doc, `select public.aula_save_item($1,'S1A',$2,'tarea','TP Roma','',null,null,'publicado',null,$3,false,null,false)`, [tid, SUBJ_EN, due])).error, "con notas pasadas NO se puede quitar 'calificable'");
ok(!!(await as(U.doc, `select public.aula_save_item($1,'S2A',$2,'tarea','x','',null,null,'publicado',null,null,false,null,false)`, [tid, SUBJ_EN])).error, "NO se puede mover a otra aula");

// ---------- familia (Primaria) ----------
const tj = (await save(U.docEs, { course: "J1A", subject: "es_p_sociales", kind: "tarea", title: "Láminas", gradable: true, term: 1 })).rows?.[0]?.id;
ok(!!tj, "docente de Castellano publica en Primaria");
ok(!(await as(U.fam, `select public.aula_submit($1,$2,'Foto de la lámina',null)`, [tj, TOMAS])).error, "la familia entrega por Tomás");
ok((await val(U.docEs, `select public.aula_submissions_of($1)`, [tj]))[0].submitted_by === "Marta Ruiz", "se ve quién entregó (la mamá)");
ok(!!(await as(U.alu, `select public.aula_items_of('J1A','es_p_sociales',$1)`, [TOMAS])).error, "Ana NO ve el aula de Tomás");

// ---------- borrar ----------
ok(!!(await as(U.otro, `select public.aula_delete_item($1)`, [tid])).error, "un docente ajeno NO borra");
ok(!(await as(U.doc, `select public.aula_delete_item($1)`, [tid])).error, "el docente borra la tarea");
ok((await val(U.dir, `select count(*)::int from assessment_scores where assessment_id=$1`, [aid])) === 2, "las notas quedan en Nexo aunque se borre la tarea");

// ---------- 092: códigos de activación ----------
const cc = await val(U.doc, `select public.aula_course_code('S1A')`);
ok(cc?.code?.length === 6, "el docente de S1A muestra el código del curso");
ok((await val(U.doc, `select public.aula_course_code('S1A')`))?.code === cc.code, "mientras está vigente, es el mismo código");
ok(!!(await as(U.otro, `select public.aula_course_code('S1A')`)).error, "un docente de otro curso NO da el código de S1A");
ok(!!(await as(U.docEs, `select public.aula_course_code('J1A')`)).error, "Jardín no tiene códigos (no tiene usuarios)");
ok(!!(await as(U.fam, `select public.aula_course_code('S1A')`)).error, "la familia NO da códigos de curso");
ok(!!(await as(null, `select code from public.aula_codes`)).error, "nadie lee la tabla de códigos sin pasar por la función");
ok(!!(await as(U.doc, `select code from public.aula_codes`)).error, "ni siquiera el docente lee la tabla de códigos");
ok((await val(U.doc, `select public.aula_student_code($1)`, [LUIS]))?.code?.length === 6, "el docente da un código personal a Luis");
ok(!!(await as(U.otro, `select public.aula_student_code($1)`, [LUIS])).error, "un docente ajeno NO da códigos personales");
ok(!!(await as(U.fam, `select public.aula_student_code($1)`, [LUIS])).error, "una familia NO da códigos para un alumno que no es suyo");
ok((await val(U.doc, `select jsonb_array_length(public.aula_student_accounts('S1A'))`)) >= 2, "el docente ve la lista de usuarios de su curso");
ok(!!(await as(U.otro, `select public.aula_student_accounts('S1A')`)).error, "un docente ajeno NO ve la lista de S1A");
ok((await val(U.fam, `select jsonb_array_length(public.aula_family_children())`)) === 0, "la familia de un alumno de Jardín no ve activaciones");

// ---------- sección apagada ----------
await db.exec(`update app_sections set enabled=false where key='aula'`);
ok((await val(U.alu, `select jsonb_array_length(public.aula_classes())`)) === 0, "con el aula apagada no se ve nada");
await db.exec(`update app_sections set enabled=true where key='aula'`);

console.log(fails ? `\n${fails} fallas` : "\nTodo OK");
process.exit(fails ? 1 : 0);
