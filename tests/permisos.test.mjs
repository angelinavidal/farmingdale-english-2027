import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
const P = process.argv[2];
const db = new PGlite();
let fails = 0;
const ok = (c, m) => { console.log((c ? "OK   " : "FAIL ") + m); if (!c) fails++; };

await db.exec(`
create role anon; create role authenticated;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
grant usage on schema public to authenticated, anon;
-- Storage mínimo (como el de Supabase) para probar las políticas del bucket de planificación.
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, unique (bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated, anon; grant select, insert, update, delete on storage.objects to authenticated, anon;
`);
for (const f of ["supabase/migrations/001_esquema.sql", "supabase/migrations/002_permisos.sql", "supabase/migrations/003_alertas.sql", "supabase/migrations/004_nota_trimestral_automatica.sql", "supabase/migrations/005_practicas_por_items.sql", "supabase/migrations/006_endurecer_permisos.sql", "supabase/migrations/007_search_path.sql", "supabase/migrations/008_report_cards.sql", "supabase/migrations/009_report_comments.sql", "supabase/migrations/010_reading_descriptor.sql", "supabase/migrations/011_planificacion.sql", "supabase/migrations/012_recuperatorio.sql", "supabase/migrations/013_practicas_dos_temas.sql", "supabase/migrations/014_familias.sql", "datos/carga_alumnos_2027.sql"])
  await db.exec(readFileSync(`${P}/${f}`, "utf8"));

const U = { dir: "00000000-0000-0000-0000-000000000001", doc: "00000000-0000-0000-0000-000000000002",
            con: "00000000-0000-0000-0000-000000000003", nad: "00000000-0000-0000-0000-000000000004" };
for (const [k, id] of Object.entries(U)) await db.query(`insert into auth.users values ($1, $2)`, [id, k + "@x.com"]);
ok((await db.query(`select count(*)::int n from profiles where role is null and not active`)).rows[0].n === 4, "perfiles nacen sin rol e inactivos");
// Habilitación inicial (como lo haría la consola / la función con clave de servicio)
await db.exec(`update profiles set role='direccion', active=true where id='${U.dir}';
  update profiles set role='docente', active=true where id='${U.doc}';
  update profiles set role='consulta', active=true where id='${U.con}';`);

async function as(user, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false); set role ${user ? "authenticated" : "anon"};`);
  try { return { rows: (await db.query(sql, params)).rows }; }
  catch (e) { return { error: e.message }; }
  finally { await db.exec(`reset role;`); }
}

// Dirección asigna cursos
ok(!(await as(U.dir, `insert into course_access (user_id, course_id, can_edit) values ('${U.doc}','J1A',true), ('${U.con}','J2A',false)`)).error, "Dirección asigna cursos");
ok((await as(U.doc, `insert into course_access (user_id, course_id, can_edit) values ('${U.doc}','J2A',true)`)).error, "docente NO puede asignarse cursos");

ok((await as(U.dir, `select count(*)::int n from students`)).rows[0].n === 331, "Dirección ve 331 alumnos");
ok((await as(U.dir, `select count(*)::int n from courses`)).rows[0].n === 12, "Dirección ve 12 cursos");
ok((await as(U.doc, `select string_agg(id, ',') c from courses`)).rows[0].c === "J1A", "docente ve solo J1A");
ok((await as(U.doc, `select count(*)::int n from students`)).rows[0].n === 25, "docente ve sus 25 alumnos");
ok((await as(U.con, `select string_agg(id, ',') c from courses`)).rows[0].c === "J2A", "consulta ve solo J2A");
ok((await as(U.nad, `select count(*)::int n from students`)).rows[0].n === 0, "usuario sin rol no ve alumnos");
const anon = await as(null, `select count(*)::int n from students`);
ok(anon.error || anon.rows[0].n === 0, "sin login no ve nada");

// Evaluaciones
const a = await as(U.doc, `insert into assessments (course_id, subject_id, term, date, name, created_by) values ('J1A','reading',1,'2027-03-10','Dictado 1','${U.dir}') returning id, created_by`);
ok(!a.error && a.rows[0].created_by === U.doc, "docente crea evaluación; created_by no se puede falsificar");
const aid = a.rows?.[0]?.id;
ok((await as(U.doc, `insert into assessments (course_id, subject_id, term, date, name) values ('J2A','reading',1,'2027-03-10','X')`)).error, "docente NO crea en curso ajeno");
ok((await as(U.con, `insert into assessments (course_id, subject_id, term, date, name) values ('J2A','reading',1,'2027-03-10','X')`)).error, "consulta NO puede crear");
ok((await as(U.doc, `insert into assessments (course_id, subject_id, term, date, name) values ('J1A','reading',1,'2027-03-10','  ')`)).error, "nombre vacío rechazado");
const s1 = (await db.query(`select id from students where course_id='J1A' order by full_name limit 2`)).rows;
const s2 = (await db.query(`select id from students where course_id='J2A' limit 1`)).rows[0].id;
ok(!(await as(U.doc, `insert into assessment_scores (assessment_id, student_id, score, observation) values ($1,$2,8.5,'bien'),($1,$3,7,null)`, [aid, s1[0].id, s1[1].id])).error, "docente carga notas");
ok((await as(U.dir, `insert into assessment_scores (assessment_id, student_id, score) values ($1,$2,8)`, [aid, s2])).error, "nota a alumno de otro curso rechazada");
ok((await as(U.doc, `insert into assessment_scores (assessment_id, student_id, score) values ($1,$2,11) on conflict (assessment_id, student_id) do update set score=excluded.score`, [aid, s1[0].id])).error, "nota fuera de 1–10 rechazada");
ok((await as(U.doc, `update assessments set course_id='J2A' where id=$1`, [aid])).error, "no se puede mover evaluación de curso");
const conUpd = await as(U.con, `update assessment_scores set score=1 returning 1`);
ok(!conUpd.error && conUpd.rows.length === 0, "consulta no modifica notas");

// Notas trimestrales AUTOMÁTICAS = promedio de las evaluaciones del trimestre + promedio oficial
const st = s1[0].id;
const tg = async (sub, term = 1, who = st) => (await db.query(`select score from term_grades where student_id=$1 and subject_id=$2 and term=$3`, [who, sub, term])).rows[0]?.score ?? null;
async function evalFor(sub, score, name = "Prueba", term = 1) {
  const r = await as(U.doc, `insert into assessments (course_id, subject_id, term, date, name) values ('J1A',$1,$2,'2027-04-01',$3) returning id`, [sub, term, name]);
  await as(U.doc, `insert into assessment_scores (assessment_id, student_id, score) values ($1,$2,$3)`, [r.rows[0].id, st, score]);
  return r.rows[0].id;
}
ok(Number(await tg("reading")) === 8.5, "la nota trimestral se crea sola al cargar una evaluación (Reading 8,5)");
const r2 = await evalFor("reading", 9.5, "Dictado 2");
ok(Number(await tg("reading")) === 9, "con dos evaluaciones es el promedio (8,5 y 9,5 → 9)");
await evalFor("oral_work", 8);
await evalFor("use_of_english", 6); await evalFor("use_of_english", 8, "Práctica autónoma 1");
ok(Number(await tg("use_of_english")) === 7, "las Prácticas autónomas entran en el promedio (6 y 8 → 7)");
const wr = await evalFor("writing", 7.5);
const lit = await evalFor("literature", 2);
const wh = await evalFor("working_habits", 3);
const og = (await as(U.doc, `select official_avg, notas_cargadas from official_grades where student_id=$1 and term=1`, [st])).rows[0];
ok(Number(og.official_avg) === 7.88 && og.notas_cargadas == 4, `promedio oficial (8+7+9+7,5)/4 = ${og.official_avg} (sin Literature ni Working Habits)`);
const og2 = (await as(U.doc, `select official_avg from official_grades where student_id=$1 and term=1`, [s1[1].id])).rows[0];
ok(og2.official_avg === null, "sin las 4 notas no hay promedio");
ok((await as(U.con, `select count(*)::int n from official_grades`)).rows[0].n === 25 * 3, "consulta ve promedios solo de su curso");

await as(U.doc, `update term_grades set score=10, observation='Muy buen trimestre' where student_id=$1 and subject_id='oral_work' and term=1`, [st]);
const oral = (await db.query(`select score, observation from term_grades where student_id=$1 and subject_id='oral_work' and term=1`, [st])).rows[0];
ok(Number(oral.score) === 8 && oral.observation === "Muy buen trimestre", "la docente escribe la observación pero NO puede cambiar la nota a mano");
await as(U.dir, `update term_grades set score=10 where student_id=$1 and subject_id='oral_work' and term=1`, [st]);
ok(Number(await tg("oral_work")) === 8, "Dirección tampoco puede cambiar la nota a mano");
await as(U.doc, `insert into term_grades (student_id, subject_id, term, score) values ($1,'reading',3,10) on conflict do nothing`, [st]);
ok(await tg("reading", 3) === null, "insertar una nota trimestral sin evaluaciones no inventa la nota");
await as(U.doc, `delete from term_grades where student_id=$1 and subject_id='oral_work'`, [st]);
ok(Number(await tg("oral_work")) === 8, "nadie puede borrar una nota trimestral");
await as(U.doc, `update assessment_scores set score=7.5 where assessment_id=$1 and student_id=$2`, [r2, st]);
ok(Number(await tg("reading")) === 8, "al corregir una nota de evaluación se recalcula (8,5 y 7,5 → 8)");
await as(U.doc, `delete from assessments where id=$1`, [r2]);
ok(Number(await tg("reading")) === 8.5, "al borrar una evaluación se recalcula (vuelve a 8,5)");
const ab = await as(U.con, `update assessment_scores set score=1 where student_id=$1 returning 1`, [st]);
ok(Number(await tg("reading")) === 8.5, "consulta no puede alterar la nota trimestral");
ok((await as(U.doc, `select avg_score from assessment_averages where student_id=$1 and subject_id='reading'`, [st])).rows[0].avg_score == 8.5, "la vista de promedios coincide con la nota trimestral");

// Alertas de notas trimestrales <= 6 (solo Dirección)
const al = await as(U.dir, `select subject_id, score, pending from low_grade_alerts where student_id=$1 order by subject_id`, [st]);
ok(al.rows.length === 2 && al.rows.every(r => r.pending), "Dirección ve alertas pendientes (Literature 2, Working Habits 3)");
ok((await as(U.doc, `select count(*)::int n from low_grade_alerts`)).rows[0].n === 0, "docente no ve alertas");
ok((await as(U.con, `select count(*)::int n from low_grade_alerts`)).rows[0].n === 0, "consulta no ve alertas");
ok((await as(U.doc, `insert into alert_reviews (student_id, subject_id, term, reviewed_score) values ($1,'literature',1,2)`, [st])).error, "docente NO puede marcar alertas como vistas");
const rv = await as(U.dir, `insert into alert_reviews (student_id, subject_id, term, reviewed_score, reviewed_by) values ($1,'literature',1,2,'${U.doc}') returning reviewed_by`, [st]);
ok(!rv.error && rv.rows[0].reviewed_by === U.dir, "Dirección marca como vista; no se puede falsificar quién");
ok((await as(U.dir, `select pending from low_grade_alerts where student_id=$1 and subject_id='literature'`, [st])).rows[0].pending === false, "alerta vista deja de estar pendiente");
await as(U.doc, `update assessment_scores set score=5 where assessment_id=$1`, [lit]);
ok((await as(U.dir, `select pending from low_grade_alerts where student_id=$1 and subject_id='literature'`, [st])).rows[0].pending === true, "si la nota cambia y sigue <= 6, vuelve a pendiente");
await as(U.doc, `update assessment_scores set score=7 where assessment_id=$1`, [wh]);
ok((await as(U.dir, `select count(*)::int n from low_grade_alerts where student_id=$1`, [st])).rows[0].n === 1, "si la nota sube a más de 6, la alerta desaparece");
ok((await as(U.dir, `select count(*)::int n from low_grade_alerts where score = 6`)).rows[0].n === 0, "sin notas de 6 todavía");
await evalFor("reading", 6, "Prueba T2", 2);
ok((await as(U.dir, `select count(*)::int n from low_grade_alerts where score = 6`)).rows[0].n === 1, "un 6 justo también genera alerta");

// Prácticas autónomas por ítems (ej. de la planilla: /5 /8 /5 /8 /10 = /36; Pedro 3+6+4+7+10 = 30 → 8,33)
const pa = (await as(U.doc, `insert into assessments (course_id, subject_id, term, date, name) values ('J1A','literature',3,'2027-09-10','Práctica autónoma 1') returning id`)).rows[0].id;
const its = (await as(U.doc, `insert into assessment_items (assessment_id, position, name, max_points)
  select $1, p, n, m from (values (1,'Vocabulary',5),(2,'Listening',8),(3,'Reading comprehension',5),(4,'Wh Words',8),(5,'Writing',10)) v(p,n,m) returning id, position`, [pa])).rows
  .sort((a, b) => a.position - b.position).map(r => r.id);
ok(its.length === 5, "la docente crea la planilla con 5 ítems y sus puntajes");
const ps = async (who = st) => (await db.query(`select score from assessment_scores where assessment_id=$1 and student_id=$2`, [pa, who])).rows[0]?.score ?? null;
for (const [k, p] of [[0, 3], [1, 6], [2, 4], [3, 7]])
  await as(U.doc, `insert into item_scores (item_id, student_id, points) values ($1,$2,$3)`, [its[k], st, p]);
ok(await ps() === null, "con ítems sin cargar todavía no hay nota");
await as(U.doc, `insert into item_scores (item_id, student_id, points) values ($1,$2,10)`, [its[4], st]);
ok(Number(await ps()) === 8.33, `nota de la práctica = 30/36 × 10 = ${await ps()}`);
ok(Number(await tg("literature", 3)) === 8.33, "esa nota entra en la nota trimestral");
await as(U.doc, `update assessment_scores set score=10 where assessment_id=$1 and student_id=$2`, [pa, st]);
ok(Number(await ps()) === 8.33, "la nota de una práctica por ítems no se puede escribir a mano");
ok((await as(U.doc, `update item_scores set points=9 where item_id=$1 and student_id=$2`, [its[1], st])).error, "no se pueden cargar más puntos que el máximo del ítem (9 sobre /8)");
ok((await as(U.con, `update item_scores set points=1 where item_id=$1 returning 1`, [its[0]])).rows?.length === 0, "consulta no puede modificar puntajes");
ok((await as(U.dir, `insert into item_scores (item_id, student_id, points) values ($1,$2,1)`, [its[0], s2])).error, "no se puede puntuar a un alumno de otro curso");
ok((await as(U.doc, `update assessment_items set max_points=2 where id=$1`, [its[0]])).error, "no se puede bajar el máximo por debajo de un puntaje ya cargado");
await as(U.doc, `update assessment_items set max_points=20 where id=$1`, [its[4]]);
ok(Number(await ps()) === 6.52, `al cambiar un máximo se recalcula (30/46 × 10 = ${await ps()})`);
await as(U.doc, `delete from assessment_items where id=$1`, [its[4]]);
ok(Number(await ps()) === 7.69, `al borrar un ítem se recalcula (20/26 × 10 = ${await ps()})`);
for (const id of its.slice(0, 4)) await as(U.doc, `insert into item_scores (item_id, student_id, points) values ($1,$2,0)`, [id, s1[1].id]);
ok(Number(await ps(s1[1].id)) === 1, "con 0 puntos la nota es 1 (mínimo de la escala)");
await as(U.doc, `delete from item_scores where item_id=$1 and student_id=$2`, [its[0], st]);
ok(await ps() === null && await tg("literature", 3) === null, "si se borra un puntaje, la nota vuelve a quedar pendiente");
await as(U.doc, `delete from assessments where id=$1`, [pa]);
ok((await db.query(`select count(*)::int n from item_scores`)).rows[0].n === 0, "al borrar la práctica se borran sus ítems y puntajes");

// Prácticas con Tema 1 y Tema 2 (013): cada tema con sus ítems; cada alumno con su tema
const p2 = (await as(U.doc, `insert into assessments (course_id, subject_id, term, date, name) values ('J1A','use_of_english',2,'2027-06-10','Práctica autónoma 2') returning id`)).rows[0].id;
const t2 = (await as(U.doc, `insert into assessment_items (assessment_id, theme, position, max_points)
  select $1, t, p, m from (values (1,1,10),(1,2,10),(2,1,5),(2,2,5),(2,3,10)) v(t,p,m) returning id, theme, position`, [p2])).rows;
ok(t2.length === 5, "la práctica tiene ítems propios en el tema 1 (/20) y en el tema 2 (/20, en 3 ítems)");
ok((await as(U.doc, `insert into assessment_items (assessment_id, theme, position, max_points) values ($1,3,1,5)`, [p2])).error, "solo existen el tema 1 y el tema 2");
const itm = (t, p) => t2.find((r) => r.theme === t && r.position === p).id;
const p2s = async (who = st) => (await db.query(`select score, theme from assessment_scores where assessment_id=$1 and student_id=$2`, [p2, who])).rows[0] ?? {};
await as(U.doc, `insert into item_scores (item_id, student_id, points) values ($1,$3,8),($2,$3,9)`, [itm(1, 1), itm(1, 2), st]);
ok((await p2s()).score == null, "con dos temas, el alumno sin tema asignado no tiene nota");
ok(!(await as(U.doc, `insert into assessment_scores (assessment_id, student_id, theme) values ($1,$2,1)`, [p2, st])).error, "la docente le asigna el tema 1");
ok(Number((await p2s()).score) === 8.5, `nota con los ítems del tema 1: 17/20 × 10 = ${(await p2s()).score}`);
ok((await as(U.doc, `update assessment_scores set theme=3 where assessment_id=$1 and student_id=$2`, [p2, st])).error, "tema 3 rechazado");
await as(U.doc, `update assessment_scores set theme=2 where assessment_id=$1 and student_id=$2`, [p2, st]);
ok((await p2s()).score == null, "al pasarlo al tema 2 queda sin nota hasta cargar los ítems del tema 2");
await as(U.doc, `insert into item_scores (item_id, student_id, points) values ($1,$4,5),($2,$4,4),($3,$4,7)`, [itm(2, 1), itm(2, 2), itm(2, 3), st]);
ok(Number((await p2s()).score) === 8, `nota con los ítems del tema 2: 16/20 × 10 = ${(await p2s()).score}`);
await as(U.doc, `update assessment_items set max_points=25 where id=$1`, [itm(1, 1)]);
ok(Number((await p2s()).score) === 8, "cambiar un ítem del tema 1 no cambia la nota de un alumno del tema 2");
await as(U.doc, `insert into item_scores (item_id, student_id, points) values ($1,$2,5)`, [itm(2, 1), s1[1].id]);
await as(U.doc, `delete from item_scores where student_id=$1 and item_id=$2`, [st, itm(2, 3)]);
ok((await p2s()).theme === 2, "si la nota queda incompleta, el tema asignado se conserva");
ok((await as(U.con, `update assessment_scores set theme=1 where assessment_id=$1 returning 1`, [p2])).rows?.length === 0, "consulta no cambia temas");
await as(U.doc, `delete from assessment_items where assessment_id=$1 and theme=2`, [p2]);
ok(Number((await p2s(s1[1].id)).score ?? 0) === 0 && (await p2s()).score == null, "sin tema 2: los del tema 2 quedan sin nota");
await as(U.doc, `delete from assessments where id=$1`, [p2]);


// Recuperatorio (012): solo con nota < 7; para el promedio cuenta solo la del recuperatorio
const rcA = await evalFor("oral_work", 5, "Prueba U3", 3);
const rcB = await evalFor("oral_work", 9, "Prueba U4", 3);
ok(Number(await tg("oral_work", 3)) === 7, "sin recuperatorio: (5 + 9) / 2 = 7");
ok(!(await as(U.doc, `update assessment_scores set recovery_score=8 where assessment_id=$1 and student_id=$2`, [rcA, st])).error, "docente carga recuperatorio a quien sacó 5");
ok(Number(await tg("oral_work", 3)) === 8.5, "el promedio usa solo el recuperatorio: (8 + 9) / 2 = 8,5");
const keep = (await db.query(`select score, recovery_score from assessment_scores where assessment_id=$1 and student_id=$2`, [rcA, st])).rows[0];
ok(Number(keep.score) === 5 && Number(keep.recovery_score) === 8, "la nota original (5) queda guardada junto al recuperatorio");
ok((await as(U.doc, `select avg_score from assessment_averages where student_id=$1 and subject_id='oral_work' and term=3`, [st])).rows[0].avg_score == 8.5, "la vista de promedios también usa el recuperatorio");
ok((await as(U.doc, `update assessment_scores set recovery_score=8 where assessment_id=$1 and student_id=$2`, [rcB, st])).error, "no se puede cargar recuperatorio a quien sacó 9");
ok((await as(U.doc, `insert into assessment_scores (assessment_id, student_id, recovery_score) values ($1,$2,8)`, [rcA, s1[1].id])).error, "no se puede cargar recuperatorio sin nota original");
ok((await as(U.doc, `update assessment_scores set score=7 where assessment_id=$1 and student_id=$2`, [rcA, st])).error, "no se puede subir la original a 7 o más si tiene recuperatorio");
ok((await as(U.doc, `update assessment_scores set recovery_score=11 where assessment_id=$1 and student_id=$2`, [rcA, st])).error, "recuperatorio fuera de 1–10 rechazado");
const conRec = await as(U.con, `update assessment_scores set recovery_score=10 where assessment_id=$1 returning 1`, [rcA]);
ok(!conRec.error && conRec.rows.length === 0, "consulta no carga recuperatorios");
await as(U.doc, `update assessment_scores set recovery_score=4 where assessment_id=$1 and student_id=$2`, [rcA, st]);
ok(Number(await tg("oral_work", 3)) === 6.5, "el recuperatorio reemplaza aunque sea menor: (4 + 9) / 2 = 6,5");
await as(U.doc, `update assessment_scores set recovery_score=null where assessment_id=$1 and student_id=$2`, [rcA, st]);
ok(Number(await tg("oral_work", 3)) === 7, "al borrar el recuperatorio vuelve la nota original");
const audRec = await as(U.dir, `select count(*)::int n from audit_log where table_name='assessment_scores' and new_data->>'recovery_score' = '4.00'`);
ok(audRec.rows[0].n === 1, "el recuperatorio queda en el registro de cambios");

// Funciones internas cerradas (006)
ok((await as(U.doc, `select public.term_avg($1,'reading',1)`, [st])).error, "las funciones internas de cálculo no se pueden llamar desde la app");
ok((await as(null, `select public.is_direccion()`)).error, "sin login no se puede llamar ninguna función");

// Report Cards (008): valoraciones C/U/S/N por descriptor y trimestre
ok((await as(U.doc, `select count(*)::int n from report_descriptors`)).rows[0].n === 16, "la docente ve los 16 descriptores del Report Card");
ok(!(await as(U.doc, `insert into report_marks (student_id, descriptor_id, term, mark) values ($1,'ow1',1,'C'),($1,'ow2',1,'U')`, [st])).error, "la docente carga valoraciones en su curso");
ok((await as(U.doc, `insert into report_marks (student_id, descriptor_id, term, mark) values ($1,'ow1',1,'C')`, [s2])).error, "no puede cargar en un curso ajeno");
ok((await as(U.doc, `insert into report_marks (student_id, descriptor_id, term, mark) values ($1,'ue1',1,'X')`, [st])).error, "solo acepta C, U, S o N");
ok((await as(U.con, `update report_marks set mark='N' returning 1`)).rows?.length === 0, "consulta no modifica valoraciones");
ok((await as(U.con, `select count(*)::int n from report_marks`)).rows[0].n === 0, "consulta de otro curso no ve las valoraciones de J1A");
ok((await as(U.dir, `select count(*)::int n from report_marks`)).rows[0].n === 2, "Dirección ve las valoraciones");
ok((await as(U.doc, `update report_descriptors set text='x' where id='ow1' returning 1`)).rows?.length === 0, "la docente no puede cambiar los descriptores");
ok((await as(U.dir, `select count(*)::int n from audit_log where table_name='report_marks'`)).rows[0].n === 2, "las valoraciones quedan en el registro de cambios");

// Comments del Report Card (009)
ok((await as(U.doc, `insert into report_comments (student_id, term, comment) values ($1,1,'Buen trabajo en clase')`, [st])).error === undefined, "la docente escribe el comentario de su alumno");
ok((await as(U.doc, `insert into report_comments (student_id, term, comment) values ($1,1,'x')`, [s2])).error, "no puede comentar alumnos de otro curso");
ok((await as(U.con, `select count(*)::int n from report_comments`)).rows[0].n === 0, "consulta no ve comentarios de un curso que no tiene");
ok((await as(U.con, `update report_comments set comment='x' returning 1`)).rows?.length === 0, "consulta no modifica comentarios");
ok((await as(U.dir, `select comment from report_comments where student_id=$1 and term=1`, [st])).rows[0].comment === 'Buen trabajo en clase', "Dirección ve el comentario");
ok((await as(U.dir, `select count(*)::int n from audit_log where table_name='report_comments'`)).rows[0].n >= 1, "el comentario queda en el registro de cambios");
ok((await as(U.doc, `insert into report_comments (student_id, term, comment) values ($1,2,$2)`, [st, 'x'.repeat(2001)])).error, "el comentario admite hasta 2000 caracteres");

// Planificación (011): una por grado. La docente tiene J1A → edita todo Junior 1. Consulta ve todo.
const PU = "11111111-1111-1111-1111-111111111111", PU2 = "22222222-2222-2222-2222-222222222222";
ok(!(await as(U.doc, `insert into planificacion.units (id, grade, title, weeks, start_date) values ($1,1,'Our Planet',4,'2027-05-03')`, [PU])).error, "docente de J1A crea una unidad de Junior 1");
ok((await as(U.doc, `insert into planificacion.units (grade, title, weeks) values (2,'X',4)`)).error, "docente NO crea unidades de otro grado");
ok((await as(U.con, `insert into planificacion.units (grade, title, weeks) values (2,'X',4)`)).error, "consulta NO crea unidades");
ok(!(await as(U.dir, `insert into planificacion.units (id, grade, title, weeks) values ($1,3,'Animals',2)`, [PU2])).error, "Dirección crea unidades en cualquier grado");
ok((await as(U.doc, `update planificacion.units set grade=2 where id=$1`, [PU])).error, "una unidad no cambia de grado");
const wk = await as(U.doc, `insert into planificacion.week_plans (unit_id, week, data, review_status) values ($1,1,$2,'Approved') returning id, version, review_status, data`,
  [PU, JSON.stringify({ teacher: "Ana", status: "Draft", days: [{ submittedAt: "2020-01-01T00:00:00.000Z", submissionHistory: [{ at: "2020-01-01T00:00:00.000Z", day: "Monday" }], activities: [] }] })]);
ok(!wk.error && wk.rows[0].review_status === "Draft", "docente crea la semana; no puede aprobarse sola");
const WID = wk.rows?.[0]?.id;
const stampDay = wk.rows?.[0]?.data.days[0].submittedAt;
ok(stampDay && !stampDay.startsWith("2020") && wk.rows[0].data.days[0].submissionHistory[0].at === stampDay, "la hora de entrega la pone el servidor (no se puede antedatar)");
ok((await as(U.doc, `insert into planificacion.week_plans (unit_id, week, data) values ($1,5,'{}')`, [PU])).error, "no se planifica una semana que la unidad no tiene");
const upd = await as(U.doc, `update planificacion.week_plans set data = data || '{"teacher":"Ana y Laura"}', review_comment='ok' where id=$1 and version=1 returning version, review_comment`, [WID]);
ok(upd.rows?.[0]?.version === 2 && upd.rows[0].review_comment === null, "al cambiar el contenido sube la versión; la docente no escribe la revisión");
ok((await as(U.doc, `update planificacion.week_plans set data='{}' where id=$1 and version=1 returning 1`, [WID])).rows.length === 0, "con una versión vieja no se pisa el cambio de otra docente");
const rv2 = await as(U.dir, `update planificacion.week_plans set review_status='Changes requested', review_comment='Agregar listening' where id=$1 returning version, reviewed_by`, [WID]);
ok(rv2.rows?.[0]?.reviewed_by === U.dir && rv2.rows[0].version === 2, "Dirección revisa; la revisión no cambia la versión");
ok((await as(U.con, `select count(*)::int n from planificacion.week_plans`)).rows[0].n === 1, "consulta ve la planificación");
ok((await as(U.con, `update planificacion.week_plans set data='{}' returning 1`)).rows.length === 0, "consulta no modifica la planificación");
ok((await as(U.doc, `select count(*)::int n from planificacion.units`)).rows[0].n === 1, "la docente ve solo las unidades de su grado");
ok((await as(U.doc, `delete from planificacion.week_plans where id=$1 returning 1`, [WID])).rows.length === 0, "la docente no borra semanas");
ok(!(await as(U.doc, `insert into planificacion.timetables (grade, data) values (1, '{"0":{"A":["English","Art","English","PE"]}}')`)).error, "la docente define el horario de su grado");
ok((await as(U.doc, `insert into planificacion.timetables (grade, data) values (2, '{}')`)).error, "no define horarios de otro grado");
ok((await as(null, `select count(*) from planificacion.units`)).error, "sin login no se ve la planificación");
ok((await as(U.dir, `select count(*)::int n from audit_log where table_name='week_plans'`)).rows[0].n === 2, "registro: creación y revisión de la semana (no cada guardado)");
ok((await as(U.doc, `update planificacion.units set weeks=0 where id=$1`, [PU])).error, "una unidad tiene entre 1 y 30 semanas");

// Archivos de la planificación (bucket privado)
const put = (u, name) => as(u, `insert into storage.objects (bucket_id, name) values ('planificacion-adjuntos', $1) returning 1`, [name]);
ok((await put(U.doc, "app-privada/planificacion/index.html")).error, "una docente NO puede subir la aplicación (app-privada/)");
ok(!(await put(U.dir, "app-privada/planificacion/index.html")).error, "Dirección sube la aplicación");
ok(!(await put(U.doc, `1/${PU}/1/a0/img-x.jpg`)).error, "la docente sube imágenes a su grado");
ok((await put(U.doc, `2/x/1/a0/img-x.jpg`)).error, "no sube archivos a otro grado");
ok((await put(U.doc, `1/${PU}/1/a0/pagina.html`)).error, "no se suben páginas web como adjunto");
ok((await put(U.con, `1/${PU}/1/a0/x.pdf`)).error, "consulta no sube archivos");
ok((await as(U.con, `select count(*)::int n from storage.objects`)).rows[0].n === 2, "consulta ve la aplicación y los adjuntos");
ok((await as(U.nad, `select count(*)::int n from storage.objects`)).rows[0].n === 0, "usuario sin rol no ve archivos");
ok((await as(U.doc, `delete from storage.objects returning 1`)).rows.length === 0, "la docente no borra archivos");

// Solo JPG y PDF
ok((await put(U.doc, `1/${PU}/1/a0/foto.png`)).error, "no se aceptan PNG (solo JPG y PDF)");
ok((await put(U.doc, `1/${PU}/1/a0/doc.docx`)).error, "no se aceptan Word (solo JPG y PDF)");
ok(!(await put(U.doc, `1/${PU}/1/a0/ficha.pdf`)).error && !(await put(U.doc, `1/${PU}/1/a0/img-y.jpg`)).error, "se aceptan JPG y PDF");

// Impresión: marcas en la actividad, aprobación por día y perfil Impresión
U.imp = "00000000-0000-0000-0000-000000000005";
await db.query(`insert into auth.users values ($1, 'imp@x.com')`, [U.imp]);
ok(!(await as(U.dir, `update profiles set role='impresion', active=true where id='${U.imp}' returning 1`)).error, "Dirección crea un usuario con perfil Impresión");
const IMG = `1/${PU}/1/a0/img-y.jpg`, PDF = `1/${PU}/1/a0/ficha.pdf`;
const act = (title, extra = {}) => ({ id: "a", type: "Reading", title, html: `<p>Mirar</p><img data-sp="${IMG}">`, files: [{ name: "Ficha.pdf", path: PDF }], print: { [IMG]: 25, [PDF]: 1, "1/otro/viejo.jpg": 3 }, ...extra });
const plan5 = (t0 = "Picture discussion", t1 = "Writing") => JSON.stringify({ teacher: "Ana", days: [{ activities: [act(t0)] }, { activities: [act(t1, { print: {} })] }, { activities: [] }, { activities: [] }, { activities: [] }] });
const cur = async () => (await db.query(`select version, approved_days from planificacion.week_plans where id=$1`, [WID])).rows[0];
ok((await as(U.doc, `update planificacion.week_plans set data=$2 where id=$1 and version=$3 returning 1`, [WID, plan5(), (await cur()).version])).rows.length === 1, "la docente marca imágenes y PDF para imprimir, con copias");
const q = async (u = U.imp) => (await as(u, `select * from planificacion.print_queue()`)).rows ?? [];
ok((await q()).length === 0, "sin días aprobados, Impresión no ve nada");
await as(U.dir, `update planificacion.week_plans set approved_days='{0}' where id=$1`, [WID]);
const q1 = await q();
ok(q1.length === 2 && q1.some((r) => r.kind === "image" && r.copies === 25) && q1.some((r) => r.kind === "pdf" && r.name === "Ficha.pdf"), "Dirección aprueba el lunes: Impresión ve la imagen (25 copias) y el PDF");
ok(q1[0].day_date === "2027-05-03" || q1[0].day_date?.toISOString?.().startsWith("2027-05-03"), "con la fecha del día (lunes 03/05/2027)");
ok((await q(U.doc)).length === 0, "la docente no usa la lista de impresión");
await as(U.doc, `update planificacion.week_plans set approved_days='{0,1,2,3,4}' where id=$1`, [WID]);
ok(JSON.stringify((await cur()).approved_days) === "[0]", "la docente no puede aprobar días");
await as(U.doc, `update planificacion.week_plans set data=$2 where id=$1`, [WID, plan5("Picture discussion", "Writing 2")]);
ok(JSON.stringify((await cur()).approved_days) === "[0]", "si cambia otro día, el lunes sigue aprobado");
ok((await as(U.imp, `insert into planificacion.print_jobs (week_plan_id, path, copies, printed_by) values ($1,$2,25,$3) returning printed_by`, [WID, IMG, U.doc])).rows?.[0]?.printed_by === U.imp, "Impresión marca Impreso (no se puede falsificar quién)");
ok((await q()).find((r) => r.kind === "image").printed_by === "imp@x.com", "la lista muestra quién lo imprimió");
ok((await as(U.doc, `insert into planificacion.print_jobs (week_plan_id, path, copies) values ($1,$2,1)`, [WID, PDF])).error, "la docente no marca Impreso");
ok((await as(U.doc, `select count(*)::int n from planificacion.print_jobs`)).rows[0].n === 1, "la docente ve qué se imprimió");
ok((await as(U.imp, `select count(*)::int n from planificacion.week_plans`)).rows[0].n === 0 && (await as(U.imp, `select count(*)::int n from students`)).rows[0].n === 0, "Impresión no ve la planificación completa ni Evaluaciones");
ok((await as(U.imp, `select count(*)::int n from storage.objects where name like '1/%'`)).rows[0].n >= 2, "Impresión puede abrir los archivos");
ok((await put(U.imp, `1/${PU}/1/a0/z.pdf`)).error, "Impresión no sube archivos");
await as(U.doc, `update planificacion.week_plans set data=$2 where id=$1`, [WID, plan5("Picture talk", "Writing 2")]);
ok(JSON.stringify((await cur()).approved_days) === "[]" && (await q()).length === 0, "si la docente cambia el día aprobado, pierde la aprobación y sale de la lista");
await as(U.dir, `update planificacion.week_plans set review_status='Approved' where id=$1`, [WID]);
ok(JSON.stringify((await cur()).approved_days) === "[0,1,2,3,4]", "aprobar la semana aprueba los cinco días");
ok((await q(U.dir)).length === 2, "Dirección también ve la lista de impresión");

// ============================================================
// 014: Families & Attendance
// ============================================================
U.pre = "00000000-0000-0000-0000-000000000006";
await db.query(`insert into auth.users values ($1, 'pre@x.com')`, [U.pre]);
ok(!(await as(U.dir, `update profiles set role='preceptoria', active=true where id='${U.pre}' returning 1`)).error, "Dirección crea un usuario con perfil Preceptoría");
ok((await as(U.pre, `select count(*)::int n from students`)).rows[0].n === 331 && (await as(U.pre, `select count(*)::int n from courses`)).rows[0].n === 12, "Preceptoría ve todos los cursos y alumnos");
ok((await as(U.pre, `select count(*)::int n from assessments`)).rows[0].n === 0 && (await as(U.pre, `select count(*)::int n from term_grades`)).rows[0].n === 0, "Preceptoría NO ve notas");
ok((await as(U.pre, `select count(*)::int n from planificacion.week_plans`)).rows[0].n === 0, "Preceptoría NO ve la planificación");

// Asistencia (2027-04-01 es jueves, 2027-04-03 sábado)
const j1 = (await db.query(`select id from students where course_id='J1A' order by full_name limit 3`)).rows.map((r) => r.id);
const j2 = (await db.query(`select id from students where course_id='J2A' order by full_name limit 1`)).rows[0].id;
ok(!(await as(U.pre, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-01','absent'), ($2,'2027-04-01','late'), ($3,'2027-04-02','early_leave')`, j1)).error, "Preceptoría carga ausente, tarde y retiro");
const att = await as(U.pre, `insert into familias.attendance_days (course_id, date, taken_by) values ('J1A','2027-04-01','${U.doc}') returning taken_by`);
ok(att.rows?.[0]?.taken_by === U.pre, "Preceptoría marca el día tomado (no se falsifica quién)");
ok((await as(U.pre, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-03','absent')`, [j1[0]])).error, "no se carga asistencia un sábado");
ok(!(await as(U.pre, `insert into familias.days_off (date, reason) values ('2027-04-05','Feriado de prueba')`)).error, "Preceptoría carga un día sin clases");
ok((await as(U.pre, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-05','absent')`, [j1[0]])).error, "no se carga asistencia en un día sin clases");
ok((await as(U.pre, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-06','sick')`, [j1[0]])).error, "estado inválido rechazado");
ok((await as(U.doc, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-06','absent')`, [j1[0]])).error, "docente NO carga asistencia");
ok((await as(U.doc, `select count(*)::int n from familias.attendance`)).rows[0].n === 3, "docente ve la asistencia de su curso");
ok(!(await as(U.pre, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-06','absent')`, [j2])).error
   && (await as(U.doc, `select count(*)::int n from familias.attendance where student_id=$1`, [j2])).rows[0].n === 0, "docente NO ve la asistencia de otro curso");
ok((await as(U.con, `select count(*)::int n from familias.attendance`)).rows[0].n === 1, "consulta ve solo la asistencia de su curso");
ok((await as(U.nad, `select count(*)::int n from familias.attendance`)).rows[0].n === 0, "usuario sin rol no ve asistencia");
ok((await as(U.pre, `update familias.settings set yearly_limit=30 returning 1`)).rows?.length === 0, "Preceptoría NO cambia la configuración");
ok((await as(U.dir, `update familias.settings set late_weight=0.25 returning 1`)).rows?.length === 1, "Dirección cambia cuánto vale una llegada tarde");

// Importación desde Excel
const stu = (await db.query(`select full_name, course_id from students where id = any($1) order by full_name`, [j1])).rows;
const rows = [
  { row: 2, student: stu[0].full_name.toUpperCase(), course: "j1a", relation: "Madre", last_name: "Pérez", first_name: "Ana", dni: "28.456.112", email: "ana@x.com", phone: "11 5555-0101", emergency: "sí" },
  { row: 3, student: stu[1].full_name, course: "J1A", relation: "Madre", last_name: "Perez", first_name: "Ana", dni: "28456112" },
  { row: 4, student: stu[0].full_name, course: "J1A", relation: "Padre", last_name: "Gómez", first_name: "Luis", email: "luis@x.com", receives_reports: "no" },
  { row: 5, student: "Inventado, Nadie", course: "J1A", last_name: "X", first_name: "Y" },
  { row: 6, student: stu[2].full_name, course: "J1A", last_name: "Z", first_name: "W", email: "mal@" },
  { row: 7, student: stu[2].full_name, course: "J1A", last_name: "Otro", first_name: "Nombre", dni: "28456112" },
];
const imp = async (u, dry) => as(u, `select familias.import_guardians($1::jsonb, $2) r`, [JSON.stringify(rows), dry]);
ok((await imp(U.doc, true)).error, "docente NO importa familias");
const dry = (await imp(U.pre, true)).rows[0].r;
ok(dry.new === 2 && dry.updated === 1 && dry.errors === 3, "vista previa: 2 nuevos, 1 hermano, 3 errores");
ok((await db.query(`select count(*)::int n from familias.guardians`)).rows[0].n === 0, "la vista previa no guarda nada");
ok(dry.rows.find((r) => r.row === 7).message.includes("ya es de"), "DNI repetido con otro nombre: error");
const real = (await imp(U.pre, false)).rows[0].r;
ok(real.new === 2 && real.new_families === 1, "importación real: 2 tutores en 1 familia");
const fam = (await db.query(`select family_id, count(*)::int n from familias.family_students group by family_id`)).rows;
ok(fam.length === 1 && fam[0].n === 2, "los hermanos quedan en la misma familia");
ok((await db.query(`select dni from familias.guardians where first_name='Ana'`)).rows[0].dni === "28456112", "el DNI se guarda solo con números");
ok((await db.query(`select receives_reports from familias.guardians where first_name='Luis'`)).rows[0].receives_reports === false, "'Recibe informes: no' se respeta");
const again = (await imp(U.pre, false)).rows[0].r;
ok(again.new === 0 && (await db.query(`select count(*)::int n from familias.guardians`)).rows[0].n === 2, "volver a importar actualiza, no duplica");
ok((await as(U.doc, `select count(*)::int n from familias.guardians`)).rows[0].n === 0, "docente NO ve la tabla de tutores (DNI, email, dirección)");
const cc = (await as(U.doc, `select * from familias.course_contacts('J1A')`)).rows;
ok(cc.length === 4 && cc.every((r) => !("dni" in r) && !("email" in r)), "docente ve nombre, vínculo y teléfono de las familias de su curso");
ok((await as(U.doc, `select * from familias.course_contacts('J2A')`)).rows.length === 0, "docente NO ve contactos de otro curso");

// Informes mensuales (abril 2027)
const rp = async (u, sql, p = []) => as(u, sql, p);
const rid = (await rp(U.doc, `insert into familias.monthly_reports (student_id, month, comment, status, snapshot) values ($1,'2027-04-01','Muy buen mes','Approved','{"x":1}') returning id, status, snapshot`, [st])).rows?.[0];
ok(rid && rid.status === "Draft" && rid.snapshot === null, "la docente no puede crear un informe aprobado ni falsificar la foto");
ok((await rp(U.doc, `insert into familias.monthly_reports (student_id, month) values ($1,'2027-04-15')`, [st])).error, "el mes es siempre día 1");
ok((await rp(U.doc, `insert into familias.monthly_reports (student_id, month) values ($1,'2027-04-01')`, [j2])).error, "docente NO crea informes de otro curso");
const rd = (await rp(U.doc, `select familias.report_data($1,'2027-04-01') r`, [st])).rows[0].r;
ok(rd.evaluations.length > 0 && rd.attendance.absent === 1 && rd.families.length === 1 && rd.families[0].guardians.length === 1, "datos del informe: evaluaciones del mes, faltas y tutores que reciben informes");
ok((await rp(U.pre, `select familias.report_data($1,'2027-04-01') r`, [st])).error, "Preceptoría NO ve la vista previa con notas");
ok((await rp(U.doc, `update familias.monthly_reports set status='Approved' where id=$1`, [rid.id])).error, "la docente NO aprueba");
ok(!(await rp(U.doc, `update familias.monthly_reports set status='Under review' where id=$1`, [rid.id])).error, "la docente presenta el informe");
ok((await rp(U.pre, `update familias.monthly_reports set delivered_at=now() where id=$1`, [rid.id])).error, "no se entrega un informe sin aprobar");
await rp(U.dir, `update familias.monthly_reports set status='Changes requested', review_comment='Sumá Reading' where id=$1`, [rid.id]);
ok((await db.query(`select status from familias.monthly_reports where id=$1`, [rid.id])).rows[0].status === "Changes requested", "Dirección observa con comentario");
await rp(U.doc, `update familias.monthly_reports set comment='Muy buen mes. Mejoró en Reading.', status='Under review' where id=$1`, [rid.id]);
await rp(U.dir, `update familias.monthly_reports set status='Approved' where id=$1`, [rid.id]);
let rep = (await db.query(`select * from familias.monthly_reports where id=$1`, [rid.id])).rows[0];
ok(rep.status === "Approved" && rep.snapshot?.attendance?.absent === 1 && rep.reviewed_by === U.dir, "al aprobar se guarda la foto de notas y faltas");
await db.exec(`insert into familias.attendance (student_id, date, status) values ('${st}','2027-04-08','absent')`);
ok((await db.query(`select snapshot from familias.monthly_reports where id=$1`, [rid.id])).rows[0].snapshot.attendance.absent === 1, "la foto aprobada no cambia si después se carga otra falta");
ok((await rp(U.pre, `select snapshot from familias.monthly_reports where id=$1`, [rid.id])).rows[0].snapshot.evaluations.length > 0, "Preceptoría ve el informe aprobado para imprimirlo");
ok((await rp(U.pre, `update familias.monthly_reports set comment='x' where id=$1`, [rid.id])).error, "Preceptoría NO cambia el comentario");
const dl = await rp(U.pre, `update familias.monthly_reports set delivered_at='2000-01-01', delivered_by=$2 where id=$1 returning delivered_by, delivered_at`, [rid.id, U.doc]);
ok(dl.rows?.[0]?.delivered_by === U.pre && new Date(dl.rows[0].delivered_at).getFullYear() > 2000, "Preceptoría marca entregado (quién y cuándo los pone la base)");
await rp(U.doc, `update familias.monthly_reports set comment='Cambio después de aprobado' where id=$1`, [rid.id]);
rep = (await db.query(`select * from familias.monthly_reports where id=$1`, [rid.id])).rows[0];
ok(rep.status === "Under review" && rep.snapshot === null && rep.delivered_at === null, "si la docente cambia un informe aprobado, vuelve a revisión");
ok((await rp(U.con, `update familias.monthly_reports set comment='x' returning 1`)).rows?.length === 0 || (await rp(U.con, `update familias.monthly_reports set comment='x' returning 1`)).error, "consulta NO modifica informes");
ok((await rp(U.con, `select count(*)::int n from familias.monthly_reports`)).rows[0].n === 0, "consulta no ve informes de otros cursos");
ok((await as(U.dir, `select count(*)::int n from audit_log where table_name in ('attendance','guardians','monthly_reports')`)).rows[0].n > 0, "asistencia, tutores e informes quedan en el registro de cambios");

// Perfiles
ok((await as(U.doc, `update profiles set role='direccion' where id='${U.doc}'`)).error || (await db.query(`select role from profiles where id='${U.doc}'`)).rows[0].role === "docente", "docente NO puede subirse de rol");
ok((await as(U.doc, `select count(*)::int n from profiles`)).rows[0].n === 1, "docente solo ve su perfil");
ok((await as(U.dir, `update profiles set role='docente' where id='${U.dir}'`)).error, "Dirección no puede quitarse su propio rol");
// Desactivar docente → pierde acceso pero las notas quedan
const tgAntes = (await db.query(`select count(*)::int n from term_grades`)).rows[0].n;
await as(U.dir, `update profiles set active=false where id='${U.doc}'`);
ok((await as(U.doc, `select count(*)::int n from students`)).rows[0].n === 0, "docente desactivado no ve nada");
ok((await db.query(`select count(*)::int n from term_grades`)).rows[0].n === tgAntes, "las notas se conservan al desactivar");
const scoresAntes = (await db.query(`select count(*)::int n from assessment_scores`)).rows[0].n;
await as(U.dir, `delete from course_access where user_id='${U.doc}'`);
ok((await db.query(`select count(*)::int n from assessment_scores`)).rows[0].n > 0 && (await db.query(`select count(*)::int n from assessment_scores`)).rows[0].n === scoresAntes, "las notas se conservan al cambiar asignaciones");

// Auditoría
const log = await as(U.dir, `select table_name, action, user_email from audit_log where table_name='term_grades'`);
ok(log.rows.length > 0 && log.rows.every(r => ["doc@x.com", "dir@x.com"].includes(r.user_email)) && log.rows.some(r => r.user_email === "doc@x.com"), "registro de cambios con usuario (también en los recálculos)");
ok((await as(U.dir, `delete from audit_log returning 1`)).error || (await db.query(`select count(*)::int n from audit_log`)).rows[0].n > 0, "nadie borra el registro");
ok((await as(U.con, `select count(*)::int n from audit_log`)).rows[0].n === 0, "consulta no ve el registro");

console.log(fails ? `\n${fails} FALLAS` : "\nTodo OK");
process.exit(fails ? 1 : 0);
