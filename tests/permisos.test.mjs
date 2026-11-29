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
`);
for (const f of ["supabase/migrations/001_esquema.sql", "supabase/migrations/002_permisos.sql", "supabase/migrations/003_alertas.sql", "supabase/migrations/004_nota_trimestral_automatica.sql", "supabase/migrations/005_practicas_por_items.sql", "supabase/migrations/006_endurecer_permisos.sql", "supabase/migrations/007_search_path.sql", "supabase/migrations/008_report_cards.sql", "supabase/migrations/009_report_comments.sql", "supabase/migrations/010_reading_descriptor.sql", "datos/carga_alumnos_2027.sql"])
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
