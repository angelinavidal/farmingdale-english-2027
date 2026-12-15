import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "fs";
const P = process.argv[2];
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
-- Storage mínimo (como el de Supabase) para probar las políticas del bucket de planificación.
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, unique (bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated, anon; grant select, insert, update, delete on storage.objects to authenticated, anon;
`);
for (const f of ["supabase/migrations/001_esquema.sql", "supabase/migrations/002_permisos.sql", "supabase/migrations/003_alertas.sql", "supabase/migrations/004_nota_trimestral_automatica.sql", "supabase/migrations/005_practicas_por_items.sql", "supabase/migrations/006_endurecer_permisos.sql", "supabase/migrations/007_search_path.sql", "supabase/migrations/008_report_cards.sql", "supabase/migrations/009_report_comments.sql", "supabase/migrations/010_reading_descriptor.sql", "supabase/migrations/011_planificacion.sql", "supabase/migrations/012_recuperatorio.sql", "supabase/migrations/013_practicas_dos_temas.sql", "supabase/migrations/014_familias.sql", "supabase/migrations/015_envio_informes.sql", "supabase/migrations/017_portal_familias.sql", "supabase/migrations/019_mensajes.sql", "supabase/migrations/021_comunicados_generales.sql", "supabase/migrations/022_modificaciones_dic.sql", "supabase/migrations/023_registro_detallado.sql", "supabase/migrations/024_registro_sin_link.sql", "supabase/migrations/025_super_admin.sql", "supabase/migrations/026_legajos.sql", "supabase/migrations/027_mensajes_tutores.sql", "supabase/migrations/028_seccion_mensajes.sql", "supabase/migrations/029_roles_personalizados.sql", "supabase/migrations/030_super_oculto.sql", "supabase/migrations/031_actos.sql", "supabase/migrations/032_actos_quien_reservo.sql", "supabase/migrations/033_eventos_escolares.sql", "supabase/migrations/034_planilla_elementos.sql", "supabase/migrations/035_niveles_cursos.sql", "supabase/migrations/036_tarjetas_castellano.sql", "supabase/migrations/037_indices_historial.sql", "supabase/migrations/038_castellano_evaluacion.sql", "supabase/migrations/039_planificacion_castellano.sql", "supabase/migrations/040_informe_mensual_castellano.sql", "supabase/migrations/041_jardin_solo_castellano.sql", "supabase/migrations/042_cursos_castellano.sql", "supabase/migrations/043_alcance_directivos.sql", "supabase/migrations/044_admin_por_nivel.sql", "supabase/migrations/045_restricciones_comunicacion.sql", "supabase/migrations/046_admisiones.sql", "supabase/migrations/047_alcance_comunicados.sql", "supabase/migrations/048_seccion_vacantes.sql", "supabase/migrations/049_permisos_rapidos.sql", "supabase/migrations/050_mail_sin_app.sql", "supabase/migrations/051_ajustes_velocidad.sql", "supabase/migrations/052_plan_comentarios.sql", "supabase/migrations/053_mensajes_sin_responder.sql", "supabase/migrations/054_mensajes_marcados.sql", "supabase/migrations/056_riesgo_legal.sql", "supabase/migrations/057_ciclo_lectivo.sql", "supabase/migrations/058_cambridge.sql", "supabase/migrations/059_seguimiento_destinatarios_asistencia.sql", "supabase/migrations/060_marcar_no_leido.sql", "supabase/migrations/061_admisiones_hermanos_padres.sql", "supabase/migrations/062_admisiones_colegio_origen.sql", "datos/carga_alumnos_2027.sql"])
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
ok((await as(U.dir, `select count(*)::int n from courses`)).rows[0].n === 32, "Dirección ve 32 cursos (Jardín, Primaria y Secundaria)");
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

// Prácticas con Tema 1 y Tema 2 (013 + 022): cada tema con sus ítems; el tema lo define Dirección (configurados = Tema 2)
const p2 = (await as(U.doc, `insert into assessments (course_id, subject_id, term, date, name) values ('J1A','use_of_english',2,'2027-06-10','Práctica autónoma 2') returning id`)).rows[0].id;
const t2 = (await as(U.doc, `insert into assessment_items (assessment_id, theme, position, max_points)
  select $1, t, p, m from (values (1,1,10),(1,2,10),(2,1,5),(2,2,5),(2,3,10)) v(t,p,m) returning id, theme, position`, [p2])).rows;
ok(t2.length === 5, "la práctica tiene ítems propios en el tema 1 (/20) y en el tema 2 (/20, en 3 ítems)");
ok((await as(U.doc, `insert into assessment_items (assessment_id, theme, position, max_points) values ($1,3,1,5)`, [p2])).error, "solo existen el tema 1 y el tema 2");
const itm = (t, p) => t2.find((r) => r.theme === t && r.position === p).id;
const p2s = async (who = st) => (await db.query(`select score, theme from assessment_scores where assessment_id=$1 and student_id=$2`, [p2, who])).rows[0] ?? {};
await as(U.doc, `insert into item_scores (item_id, student_id, points) values ($1,$3,8),($2,$3,9)`, [itm(1, 1), itm(1, 2), st]);
ok(Number((await p2s()).score) === 8.5 && (await p2s()).theme === 1, `alumno no configurado: Tema 1 automático, 17/20 × 10 = ${(await p2s()).score}`);
await as(U.doc, `update assessment_scores set theme=2 where assessment_id=$1 and student_id=$2`, [p2, st]);
ok((await p2s()).theme === 1, "la docente no puede cambiar el tema");
ok(!(await as(U.dir, `update students set configured=true where id=$1`, [st])).error && (await p2s()).theme === 2, "Dirección lo configura: pasa al Tema 2 solo");
ok((await p2s()).score == null, "en el Tema 2 queda sin nota hasta cargar los ítems del tema 2");
await as(U.doc, `insert into item_scores (item_id, student_id, points) values ($1,$4,5),($2,$4,4),($3,$4,7)`, [itm(2, 1), itm(2, 2), itm(2, 3), st]);
ok(Number((await p2s()).score) === 8, `nota con los ítems del tema 2: 16/20 × 10 = ${(await p2s()).score}`);
await as(U.doc, `update assessment_items set max_points=25 where id=$1`, [itm(1, 1)]);
ok(Number((await p2s()).score) === 8, "cambiar un ítem del tema 1 no cambia la nota de un alumno del tema 2");
await as(U.doc, `delete from item_scores where student_id=$1 and item_id=$2`, [st, itm(2, 3)]);
ok((await p2s()).theme === 2 && (await p2s()).score == null, "si la nota queda incompleta, sigue en el Tema 2");
ok((await as(U.con, `update assessment_scores set theme=1 where assessment_id=$1 returning 1`, [p2])).rows?.length === 0, "consulta no cambia temas");
await as(U.doc, `delete from assessment_items where assessment_id=$1 and theme=2`, [p2]);
ok((await p2s()).theme === 1 && (await p2s()).score != null, "sin ítems del tema 2, todos hacen el Tema 1");
await as(U.dir, `update students set configured=false where id=$1`, [st]);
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
ok((await as(U.pre, `select count(*)::int n from students`)).rows[0].n === 331 && (await as(U.pre, `select count(*)::int n from courses`)).rows[0].n === 32, "Preceptoría ve todos los cursos y alumnos");
ok((await as(U.pre, `select count(*)::int n from assessments`)).rows[0].n === 0 && (await as(U.pre, `select count(*)::int n from term_grades`)).rows[0].n === 0, "Preceptoría NO ve notas");
ok((await as(U.pre, `select count(*)::int n from planificacion.week_plans`)).rows[0].n === 0, "Preceptoría NO ve la planificación");

// Asistencia (2027-04-01 es jueves, 2027-04-03 sábado)
const j1 = (await db.query(`select id from students where course_id='J1A' order by full_name limit 3`)).rows.map((r) => r.id);
const j2 = (await db.query(`select id from students where course_id='J2A' order by full_name limit 1`)).rows[0].id;
ok((await as(U.pre, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-01','absent')`, [j1[0]])).error, "Preceptoría NO carga asistencia en Primaria");
ok((await as(U.pre, `insert into familias.attendance_days (course_id, date) values ('J1A','2027-04-01')`)).error, "Preceptoría NO marca el día en Primaria");
ok(!(await as(U.pre, `insert into familias.attendance_days (course_id, date) values ('S1A','2027-04-01')`)).error, "Preceptoría toma la asistencia en Secundaria");
ok(!(await as(U.doc, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-01','absent'), ($2,'2027-04-01','late'), ($3,'2027-04-02','early_leave')`, j1)).error, "la docente del curso de Primaria carga ausente, tarde y retiro");
const att = await as(U.doc, `insert into familias.attendance_days (course_id, date, taken_by) values ('J1A','2027-04-01','${U.pre}') returning taken_by`);
ok(att.rows?.[0]?.taken_by === U.doc, "la docente marca el día tomado (no se falsifica quién)");
ok((await as(U.pre, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-03','absent')`, [j1[0]])).error, "no se carga asistencia un sábado");
ok(!(await as(U.pre, `insert into familias.days_off (date, reason) values ('2027-04-05','Feriado de prueba')`)).error, "Preceptoría carga un día sin clases");
ok((await as(U.pre, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-05','absent')`, [j1[0]])).error, "no se carga asistencia en un día sin clases");
ok((await as(U.pre, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-06','sick')`, [j1[0]])).error, "estado inválido rechazado");
ok((await as(U.con, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-06','absent')`, [j1[0]])).error, "perfil Consulta NO carga asistencia");
ok((await as(U.doc, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-06','absent')`, [j2])).error, "docente NO carga asistencia de un curso que no es suyo");
ok((await as(U.doc, `select count(*)::int n from familias.attendance`)).rows[0].n === 3, "docente ve la asistencia de su curso");
ok(!(await as(U.dir, `insert into familias.attendance (student_id, date, status) values ($1,'2027-04-06','absent')`, [j2])).error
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

// ============================================================
// 015: envío de informes por mail
// ============================================================
const sys = async (sql, p = []) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); return (await db.query(sql, p)).rows; };
await rp(U.dir, `update familias.monthly_reports set status='Approved' where id=$1`, [rid.id]);
const qr = async (u, ids, resend = false) => as(u, `select familias.queue_reports($1::uuid[], $2) r`, [ids, resend]);
ok((await qr(U.doc, [rid.id])).error, "docente NO envía informes por mail");
let mq = (await qr(U.pre, [rid.id])).rows[0].r;
ok(mq.queued === 1, "se encola un mail por tutor con email y 'Recibe informes' (Luis no recibe)");
ok((await qr(U.pre, [rid.id])).rows[0].r.already_pending === 1, "no se encola dos veces el mismo mail");
ok((await as(U.doc, `select count(*)::int n from familias.email_queue`)).rows[0].n === 0, "docente NO ve la cola (direcciones de mail)");
ok((await as(U.pre, `select count(*)::int n from familias.email_queue`)).rows[0].n === 1, "Preceptoría ve la cola");
ok((await as(U.pre, `insert into familias.email_queue (report_id, email) values ($1, 'x@x.com')`, [rid.id])).error, "nadie escribe la cola directo");
ok((await as(U.pre, `select familias.claim_emails(10)`)).error, "un usuario NO puede tomar la cola (solo el servidor)");
let cl = (await sys(`select familias.claim_emails(10) r`))[0].r;
ok(cl.emails.length === 1 && cl.emails[0].email === "ana@x.com" && cl.emails[0].report.snapshot?.student, "el servidor toma el mail con la foto del informe");
ok((await sys(`select familias.claim_emails(10) r`))[0].r.emails.length === 0, "un mail tomado no se toma dos veces");
await sys(`select familias.email_result($1, true, null, 'msg-1')`, [cl.emails[0].id]);
ok((await sys(`select status, sent_at from familias.email_queue where id=$1`, [cl.emails[0].id]))[0].status === "sent", "queda como enviado");
ok((await sys(`select delivered_at from familias.monthly_reports where id=$1`, [rid.id]))[0].delivered_at !== null, "al enviarse, el informe queda entregado");
mq = (await qr(U.pre, [rid.id])).rows[0].r;
ok(mq.queued === 0 && mq.already_sent === 1, "un informe ya enviado no se repite");
ok((await qr(U.dir, [rid.id], true)).rows[0].r.queued === 1, "Reenviar lo vuelve a poner en la cola");
await sys(`update familias.settings set daily_limit = 1`);
ok((await sys(`select familias.claim_emails(10) r`))[0].r.emails.length === 0, "se respeta el límite diario");
await sys(`update familias.settings set daily_limit = 280`);
for (let i = 0; i < 3; i++) { const c = (await sys(`select familias.claim_emails(10) r`))[0].r.emails; if (c[0]) await sys(`select familias.email_result($1, false, 'Buzón lleno')`, [c[0].id]); }
const fl = await sys(`select id, status, attempts, last_error from familias.email_queue where status <> 'sent'`);
ok(fl.length === 1 && fl[0].status === "failed" && fl[0].attempts === 3 && fl[0].last_error === "Buzón lleno", "después de 3 intentos fallidos queda con error");
ok((await as(U.pre, `select familias.retry_emails($1::uuid[]) n`, [[fl[0].id]])).rows[0].n === 1, "Preceptoría reintenta los que fallaron");
ok((await as(U.doc, `select familias.cancel_emails($1::uuid[]) n`, [[fl[0].id]])).error, "docente NO cancela mails");
await rp(U.doc, `update familias.monthly_reports set comment='Corrección después de enviar' where id=$1`, [rid.id]);
await sys(`select familias.claim_emails(10)`);
ok((await sys(`select status from familias.email_queue where id=$1`, [fl[0].id]))[0].status === "cancelled", "si el informe deja de estar aprobado, el mail pendiente no sale");
ok((await qr(U.pre, [rid.id])).rows[0].r.not_approved === 1, "no se encolan informes sin aprobar");
ok((await as(U.pre, `select familias.queue_month('2027-04-01', 'J1A') r`)).rows[0].r.queued === 0, "enviar el mes toma solo los aprobados");
await sys(`update familias.settings set auto_send = false`);
ok((await sys(`select familias.auto_monthly() r`))[0].r.skipped === true, "con el envío automático apagado no se encola nada");
ok((await as(U.pre, `select familias.auto_monthly()`)).error, "un usuario NO dispara el envío automático");
ok((await as(U.pre, `update familias.settings set auto_send=true returning 1`)).rows?.length === 0, "Preceptoría NO cambia el envío automático");

// ============================================================
// 017: portal de familias
// ============================================================
await rp(U.dir, `update familias.monthly_reports set status='Approved' where id=$1`, [rid.id]);
await rp(U.dir, `update familias.monthly_reports set review_comment='Nota interna' where id=$1`, [rid.id]);
const anaId = (await sys(`select id from familias.guardians where first_name='Ana'`))[0].id;
const luisId = (await sys(`select id from familias.guardians where first_name='Luis'`))[0].id;
ok((await as(U.doc, `select familias.queue_invites($1::uuid[]) r`, [[anaId]])).error, "docente NO invita familias");
let inv = (await as(U.pre, `select familias.queue_invites($1::uuid[]) r`, [[anaId, luisId]])).rows[0].r;
ok(inv.queued === 2, "Preceptoría invita a los tutores con email");
ok((await as(U.pre, `select familias.queue_invites($1::uuid[]) r`, [[anaId]])).rows[0].r.already_pending === 1, "no se invita dos veces a la vez");
ok((await as(U.pre, `select familias.claim_invites(10)`)).error, "un usuario NO toma la cola de invitaciones");
await sys(`update familias.settings set invite_hourly_limit = 1`);
let ci = (await sys(`select familias.claim_invites(10) r`))[0].r;
ok(ci.invites.length === 1 && ci.invites[0].email === "ana@x.com", "se toma una invitación por vez según el límite por hora");
// La función crea la cuenta (como inviteUserByEmail) y registra el resultado.
U.fam = "00000000-0000-0000-0000-000000000007";
await db.query(`insert into auth.users (id, email) values ($1, 'ana@x.com')`, [U.fam]);
await sys(`select familias.invite_result($1, true, $2)`, [ci.invites[0].id, U.fam]);
ok((await sys(`select role, active from profiles where id=$1`, [U.fam]))[0].role === "familia", "la cuenta queda habilitada como Familia");
ok((await sys(`select user_id from familias.guardians where id=$1`, [anaId]))[0].user_id === U.fam, "el tutor queda vinculado a la cuenta");
ok((await sys(`select familias.claim_invites(10) r`))[0].r.invites.length === 0, "con el límite por hora alcanzado no se manda otra");
await sys(`update familias.settings set invite_hourly_limit = 25`);
ci = (await sys(`select familias.claim_invites(10) r`))[0].r;
// Luis tiene el email de una docente: no se convierte una cuenta del colegio en cuenta de familia.
await sys(`select familias.invite_result($1, true, $2)`, [ci.invites[0].id, U.doc]);
ok((await sys(`select role from profiles where id=$1`, [U.doc]))[0].role === "docente"
   && (await sys(`select status from familias.invites where id=$1`, [ci.invites[0].id]))[0].status === "failed", "un email de usuario del colegio no se usa para una familia");

const famKids = (await as(U.fam, `select id from students order by full_name`)).rows.map((r) => r.id);
ok(famKids.length === 2 && famKids.includes(st), "la familia ve solo a sus dos hijos");
ok((await as(U.fam, `select string_agg(id, ',') c from courses`)).rows[0].c === "J1A", "la familia ve solo el curso de sus hijos");
ok((await as(U.fam, `select count(*)::int n from assessments`)).rows[0].n === 0 && (await as(U.fam, `select count(*)::int n from term_grades`)).rows[0].n === 0
   && (await as(U.fam, `select count(*)::int n from assessment_scores`)).rows[0].n === 0, "la familia NO ve notas sueltas");
ok((await as(U.fam, `select count(*)::int n from planificacion.week_plans`)).rows[0].n === 0, "la familia NO ve la planificación");
const famAtt = (await as(U.fam, `select distinct student_id from familias.attendance`)).rows.map((r) => r.student_id);
ok(famAtt.length > 0 && famAtt.every((x) => famKids.includes(x)), "la familia ve la asistencia solo de sus hijos");
ok((await as(U.fam, `select count(*)::int n from familias.guardians`)).rows[0].n === 0 && (await as(U.fam, `select count(*)::int n from familias.families`)).rows[0].n === 0, "la familia NO ve la tabla de tutores");
ok((await as(U.fam, `select count(*)::int n from familias.monthly_reports`)).rows[0].n === 0, "la familia NO lee la tabla de informes (solo por my_reports)");
const mr = (await as(U.fam, `select * from familias.my_reports($1)`, [st])).rows;
ok(mr.length === 1 && !("review_comment" in mr[0]) && mr[0].snapshot?.student, "la familia ve el informe aprobado de su hijo, sin la observación interna");
ok((await as(U.fam, `select * from familias.my_reports($1)`, [j2])).rows.length === 0, "la familia NO ve informes de otros alumnos");
ok((await as(U.fam, `select familias.report_data($1,'2027-04-01')`, [st])).error, "la familia NO usa la vista previa con notas");
const home = (await as(U.fam, `select familias.my_home() r`)).rows[0].r
ok(home.children.length === 2 && home.guardians[0].name.startsWith("Ana ") && home.children.some((c) => c.reports.length === 1), "inicio de la familia: sus hijos, faltas e informes");
ok((await as(U.doc, `select familias.my_home()`)).error, "el inicio de familias es solo para familias");
ok((await as(U.fam, `select familias.queue_invites($1::uuid[])`, [[anaId]])).error && (await as(U.fam, `select familias.queue_reports($1::uuid[])`, [[rid.id]])).error, "la familia NO invita ni envía informes");
ok((await as(U.fam, `select * from familias.guardian_access(null)`)).rows.length === 0, "la familia NO ve el estado de acceso de otros");
const ga = (await as(U.pre, `select * from familias.guardian_access($1::uuid[])`, [[anaId]])).rows[0];
ok(ga.user_id === U.fam && ga.invite_status === "sent", "Preceptoría ve quién tiene cuenta y su invitación");
ok((await as(U.fam, `update profiles set role='direccion' where id=$1 returning 1`, [U.fam])).error || (await sys(`select role from profiles where id=$1`, [U.fam]))[0].role === "familia", "la familia NO puede cambiarse de rol");

// ============================================================
// 019: mensajes, comunicados y calendario
// ============================================================
const famId = (await sys(`select family_id from familias.guardians where id=$1`, [anaId]))[0].family_id;
// Segunda familia con cuenta, en J2A.
U.fam2 = "00000000-0000-0000-0000-000000000008";
await db.query(`insert into auth.users (id, email) values ($1, 'otra@x.com')`, [U.fam2]);
const fam2Id = (await sys(`insert into familias.families (name) values ('Otra') returning id`))[0].id;
await sys(`insert into familias.family_students values ($1, $2)`, [fam2Id, j2]);
await sys(`insert into familias.guardians (family_id, last_name, first_name, email, user_id) values ($1, 'Otra', 'Madre', 'otra@x.com', $2)`, [fam2Id, U.fam2]);
await sys(`update profiles set role='familia', active=true where id=$1`, [U.fam2]);
const call = async (u, sql, p = []) => as(u, sql, p);
const notif = async (u, ref) => (await sys(`select count(*)::int n from familias.notifications where user_id=$1 and ref_id=$2`, [u, ref]))[0].n;
const sees = async (u, conv) => (await as(u, `select familias.can_see_conversation($1) r`, [conv])).rows[0].r;

ok((await sys(`select mail_enabled from familias.settings`))[0].mail_enabled === false, "el envío por mail arranca apagado");
const c0 = (await call(U.pre, `select familias.start_conversation('Prueba', 'Sin mail', $1) r`, [famId])).rows[0].r;
ok(await notif(U.fam, c0) === 0, "con el envío por mail apagado no se encolan avisos");
ok((await as(U.pre, `update familias.settings set mail_enabled=true returning 1`)).rows?.length === 0, "Preceptoría NO prende el envío por mail");
await as(U.dir, `update familias.settings set mail_enabled=true`);
const c1 = (await call(U.pre, `select familias.start_conversation('Reunión', 'Hola familia, ¿pueden venir el jueves?', $1) r`, [famId])).rows[0].r;
ok(c1 && await sees(U.fam, c1), "Preceptoría escribe a una familia y la familia lo ve");
ok(!(await sees(U.fam2, c1)) && !(await sees(U.doc, c1)), "otra familia y una docente ajena NO ven la conversación");
ok(await sees(U.dir, c1), "Dirección ve todas las conversaciones");
ok(await notif(U.fam, c1) === 1, "la familia recibe el aviso por mail");
ok((await as(U.fam, `select count(*)::int n from familias.messages`)).error, "nadie lee la tabla de mensajes directo");
ok(!(await call(U.fam, `select familias.post_message($1, 'Sí, vamos el jueves')`, [c1])).error, "la familia responde");
ok(await notif(U.pre, c1) === 1, "quien escribió recibe el aviso de la respuesta");
let ib = (await as(U.pre, `select * from familias.inbox('inbox')`)).rows.find((r) => r.id === c1);
ok(ib && ib.unread === 1 && ib.title.startsWith("Familia"), "bandeja del colegio con el mensaje sin leer");
await call(U.pre, `select familias.mark_read($1)`, [c1]);
ok((await as(U.pre, `select * from familias.inbox('inbox')`)).rows.find((r) => r.id === c1).unread === 0, "al abrirla queda leída");
let th = (await as(U.pre, `select familias.thread($1) r`, [c1])).rows[0].r;
ok(th.messages.length === 2 && th.reads.read === 1 && th.reads.total === 1, "el colegio ve los mensajes y que la familia leyó");
ok((await as(U.fam2, `select familias.thread($1)`, [c1])).error, "otra familia NO abre la conversación");

// Elegir a qué tutores de la familia le llega (padre, madre o ambos).
ok((await sys(`select family_id from familias.guardians where id=$1`, [luisId]))[0].family_id === famId, "Ana y Luis son de la misma familia");
const famRow = (await as(U.pre, `select * from familias.families_of_course('J1A') where family_id=$1`, [famId])).rows[0];
ok(famRow && famRow.guardian_list.length === 2 && famRow.guardian_list.some((g) => g.id === anaId && g.with_app), "el colegio ve los tutores de cada familia para elegir");
const cL = (await call(U.pre, `select familias.start_conversation('Solo papá', 'Hola Luis', $1, null, '{}', '[]', null, false, array[$2]::uuid[]) r`, [famId, luisId])).rows[0]?.r;
ok(cL && !(await sees(U.fam, cL)), "un mensaje solo para el padre NO lo ve la madre");
ok(await notif(U.fam, cL) === 0, "y a la madre no le llega el aviso");
ok((await as(U.pre, `select familias.thread($1) r`, [cL])).rows[0].r.guardians[0].startsWith("Luis"), "el colegio ve a quién de la familia le llegó");
const cA = (await call(U.pre, `select familias.start_conversation('Solo mamá', 'Hola Ana', $1, null, '{}', '[]', null, false, array[$2]::uuid[]) r`, [famId, anaId])).rows[0]?.r;
ok(cA && await sees(U.fam, cA) && await notif(U.fam, cA) === 1, "un mensaje solo para la madre lo ve ella");
const cB = (await call(U.pre, `select familias.start_conversation('Ambos', 'Hola a los dos', $1, null, '{}', '[]', null, false, array[$2, $3]::uuid[]) r`, [famId, anaId, luisId])).rows[0]?.r;
ok(cB && (await sys(`select guardian_ids from familias.conversations where id=$1`, [cB]))[0].guardian_ids === null && await sees(U.fam, cB), "a los dos = toda la familia");
ok((await call(U.pre, `select familias.start_conversation('X', 'Y', $1, null, '{}', '[]', null, false, array[$2]::uuid[]) r`, [fam2Id, anaId])).error, "NO se elige un tutor de otra familia");
ok((await call(U.pre, `select familias.start_conversation('X', 'Y', $1, null, '{}', '[]', null, false, '{}'::uuid[]) r`, [famId])).error, "hay que elegir al menos un tutor");
ok((await call(U.fam, `select familias.start_conversation('X', 'Y', null, null, array[$1]::uuid[], '[]', null, false, array[$2]::uuid[]) r`, [U.pre, luisId])).error, "la familia NO elige tutores");

ok(!(await call(U.doc, `select familias.start_conversation('Tarea', 'Recordamos la tarea', $1) r`, [famId])).error, "docente escribe a una familia de su curso");
ok((await call(U.doc, `select familias.start_conversation('X', 'Y', $1) r`, [fam2Id])).error, "docente NO escribe a familias de otros cursos");
ok((await call(U.con, `select familias.start_conversation('X', 'Y', $1) r`, [fam2Id])).error, "consulta NO escribe");
const c2 = (await call(U.fam, `select familias.start_conversation('Consulta', 'Hola profe', null, null, array[$1]::uuid[]) r`, [U.doc])).rows[0]?.r;
ok(c2 && await sees(U.doc, c2) && !(await sees(U.pre, c2)), "la familia le escribe a la docente de su hijo (solo la ve ella y Dirección)");
ok((await call(U.fam, `select familias.start_conversation('X', 'Y', null, null, array[$1]::uuid[]) r`, [U.con])).error, "la familia NO le escribe a quien no es docente de sus hijos");
const c3 = (await call(U.fam, `select familias.start_conversation('Certificado', 'Adjunto certificado', null, null, array[$1]::uuid[]) r`, [U.pre])).rows[0]?.r;
ok(c3 && await sees(U.pre, c3) && await sees(U.dir, c3) && !(await sees(U.doc, c3)), "la familia le escribe a Preceptoría: la ven Preceptoría y Dirección, no otros");
ok((await call(U.fam, `select familias.start_conversation('X', 'Y', null, null, '{}') r`)).error, "la familia tiene que elegir a quién escribe");
ok((await call(U.fam, `select familias.start_conversation('X', 'Y', $1, null, array[$2]::uuid[]) r`, [fam2Id, U.pre])).error, "la familia NO escribe en nombre de otra familia");

// Comunicados
const a1 = (await call(U.doc, `select familias.send_announcement('Acto', 'El viernes acto en el SUM', array['J1A']) r`)).rows[0]?.r;
ok(a1 && await sees(U.fam, a1) && !(await sees(U.fam2, a1)), "comunicado de la docente a su curso: lo ven solo esas familias");
ok((await call(U.doc, `select familias.send_announcement('X', 'Y', array['J2A'])`)).error && (await call(U.doc, `select familias.send_announcement('X', 'Y', null)`)).error, "docente NO manda comunicados a otros cursos ni a todo el colegio");
const a2 = (await call(U.pre, `select familias.send_announcement('Vacaciones', 'Las clases terminan el 18/12') r`)).rows[0].r;
ok(await sees(U.fam, a2) && await sees(U.fam2, a2), "comunicado a todo el colegio: lo ven todas las familias");
ok(await notif(U.fam2, a2) === 1, "aviso por mail del comunicado");
ok(!(await sees(U.doc, a2)) && !(await sees(U.con, a2)), "el personal ve un comunicado solo si lo copiaron (Dirección ve todo)");
ok((await call(U.fam, `select familias.post_message($1, 'Gracias')`, [a1])).error, "las familias NO responden en grupo a un comunicado");
const a3 = (await call(U.pre, `select familias.send_announcement('Solo 2A', 'Hola 2A', array['J2A'], '[]', null, false, array[$1]::uuid[]) r`, [U.con])).rows[0].r;
ok(await sees(U.con, a3) && !(await as(U.con, `select familias.can_post($1) r`, [a3])).rows[0].r, "consulta copiada ve el comunicado sin escribir");
th = (await as(U.pre, `select familias.thread($1) r`, [a2])).rows[0].r;
ok(th.reads.total === 2 && th.reads.read === 0, "el colegio ve cuántas familias leyeron el comunicado");

// Programados y borradores
const fut = new Date(Date.now() + 864e5).toISOString();
const c4 = (await call(U.pre, `select familias.start_conversation('Programado', 'Sale mañana', $1, null, '{}', '[]', $2) r`, [famId, fut])).rows[0].r;
ok(!(await sees(U.fam, c4)) || (await as(U.fam, `select familias.thread($1) r`, [c4])).rows[0].r.messages.length === 0, "la familia NO ve un mensaje programado antes de hora");
ok((await as(U.pre, `select * from familias.inbox('scheduled')`)).rows.some((r) => r.id === c4), "el autor lo ve en Programados");
ok(await notif(U.fam, c4) === 0, "no se avisa antes de hora");
await sys(`update familias.messages set send_at = now() - interval '1 minute' where conversation_id = $1`, [c4]);
ok((await sys(`select familias.enqueue_due() r`))[0].r >= 1 && await notif(U.fam, c4) === 1, "a la hora programada se manda el aviso");
ok((await as(U.fam, `select familias.thread($1) r`, [c4])).rows[0].r.messages.length === 1, "y la familia lo ve");
const d1 = (await call(U.pre, `select familias.send_announcement('Borrador', 'Texto', null, '[]', null, true) r`)).rows[0].r;
ok(!(await sees(U.fam, d1)) && (await as(U.pre, `select * from familias.inbox('drafts')`)).rows.some((r) => r.id === d1), "un borrador no lo ve nadie más");
const dm = (await as(U.pre, `select familias.thread($1) r`, [d1])).rows[0].r.messages[0].id;
ok((await call(U.dir, `select familias.delete_message($1)`, [dm])).error, "nadie borra el borrador de otro");
await call(U.pre, `select familias.publish_message($1)`, [dm]);
ok(await sees(U.fam, d1), "al enviar el borrador, las familias lo ven");
ok((await call(U.pre, `select familias.delete_message($1)`, [dm])).error, "un mensaje enviado no se borra");

// Adjuntos
ok((await call(U.fam, `select familias.post_message($1, 'x', '[{"path":"u/${U.pre}/a.pdf","name":"a.pdf"}]')`, [c1])).error, "no se adjunta un archivo de otra persona");
ok((await call(U.pre, `select familias.post_message($1, 'Informe', $2::jsonb)`, [c1, JSON.stringify([{ kind: "report", student_id: j2, month: "2027-04-01" }])])).error, "no se adjunta el informe de un alumno de otra familia");
ok(!(await call(U.pre, `select familias.post_message($1, 'Les mando el informe', $2::jsonb)`, [c1, JSON.stringify([{ kind: "report", student_id: st, month: "2027-04-01" }])])).error, "se adjunta el informe del hijo de esa familia");
const putF = (u, name) => as(u, `insert into storage.objects (bucket_id, name) values ('familias-adjuntos', $1) returning 1`, [name]);
ok(!(await putF(U.pre, `u/${U.pre}/circular.pdf`)).error, "se sube un adjunto a la carpeta propia");
ok((await putF(U.fam, `u/${U.pre}/trucho.pdf`)).error, "nadie sube a la carpeta de otro");
ok((await putF(U.fam, `u/${U.fam}/virus.exe`)).error, "solo PDF, JPG y PNG");
await call(U.pre, `select familias.post_message($1, 'Circular', $2::jsonb)`, [c1, JSON.stringify([{ path: `u/${U.pre}/circular.pdf`, name: "circular.pdf" }])]);
const canRead = async (u) => (await as(u, `select count(*)::int n from storage.objects where bucket_id='familias-adjuntos' and name=$1`, [`u/${U.pre}/circular.pdf`])).rows[0].n;
ok(await canRead(U.fam) === 1 && await canRead(U.fam2) === 0, "el adjunto lo abre la familia de la conversación y no otra");

// Calendario
const ev = async (u, aud) => as(u, `insert into familias.events (title, starts_at, all_day, audience) values ('Evento', now() + interval '1 day', true, $1) returning id`, [aud]);
const e1 = await ev(U.doc, ["J1A"]);
ok(!e1.error, "docente publica un evento para su curso");
ok((await ev(U.doc, null)).error && (await ev(U.doc, ["J2A"])).error, "docente NO publica eventos de otros cursos ni de todo el colegio");
ok((await ev(U.fam, ["J1A"])).error, "la familia NO publica eventos");
const e2 = await ev(U.pre, null);
const evs = async (u) => (await as(u, `select count(*)::int n from familias.events`)).rows[0].n;
ok(await evs(U.fam) === 2 && await evs(U.fam2) === 1, "cada familia ve los eventos del colegio y de los cursos de sus hijos");
ok((await as(U.fam, `select count(*)::int n from familias.inbox('announcements') where subject = 'Nuevo evento: Evento'`)).rows[0].n === 2, "el evento nuevo llega a las familias como comunicado (no por mail)");
ok((await as(U.fam2, `select count(*)::int n from familias.inbox('announcements') where subject = 'Nuevo evento: Evento'`)).rows[0].n === 1, "cada familia recibe solo el aviso de los eventos de sus cursos");
ok((await as(U.doc, `update familias.events set title='Cambiado' where id=$1 returning 1`, [e2.rows[0].id])).rows?.length === 0, "docente NO cambia eventos del colegio");
await sys(`update familias.notifications set status='sent' where ref_id = any($1::uuid[])`, [[e1.rows[0].id, e2.rows[0].id]]);
ok((await sys(`select familias.enqueue_event_reminders() r`))[0].r === 2 && (await as(U.fam, `select count(*)::int n from familias.inbox('announcements') where subject like 'Recordatorio: mañana%'`)).rows[0].n === 2, "recordatorio el día anterior, como comunicado");
ok((await sys(`select familias.enqueue_event_reminders() r`))[0].r === 0, "el recordatorio se manda una sola vez");

// Envío de avisos (servidor)
ok((await as(U.pre, `select familias.claim_notifications(5)`)).error, "un usuario NO toma la cola de avisos");
const cn = (await sys(`select familias.claim_notifications(500) r`))[0].r;
ok(cn.notifications.length > 0 && cn.notifications.every((n) => n.subject && n.email), "el servidor toma los avisos con asunto y email");
await sys(`select familias.notification_result($1, true)`, [cn.notifications[0].id]);
ok((await sys(`select status from familias.notifications where id=$1`, [cn.notifications[0].id]))[0].status === "sent", "el aviso queda enviado");

// Contactos y directorio
const mc = (await as(U.fam, `select familias.my_contacts() r`)).rows[0].r;
ok(mc.teachers.some((t) => t.user_id === U.doc) && !mc.teachers.some((t) => t.user_id === U.con), "la familia ve a las docentes de sus hijos");
ok((await as(U.doc, `select * from familias.families_of_course('J1A')`)).rows.length > 0 && (await as(U.doc, `select * from familias.families_of_course('J2A')`)).rows.length === 0, "la docente elige familias solo de sus cursos");

// ============================================================
// 022: destinatarios, Tema 2 automático, informes por mensaje, exportar, contraseña provisoria
// ============================================================
const ci1 = (await call(U.doc, `select familias.start_conversation('Planilla', 'Te paso la planilla', null, null, array[$1]::uuid[]) r`, [U.pre])).rows[0]?.r;
ok(ci1 && await sees(U.pre, ci1) && await sees(U.dir, ci1) && !(await sees(U.con, ci1)) && !(await sees(U.fam, ci1)), "mensaje interno: lo ven solo los destinatarios y Dirección");
ok((await as(U.pre, `select title from familias.inbox('inbox') where id=$1`, [ci1])).rows[0]?.title.startsWith("Interno"), "se ve como mensaje interno");
ok((await call(U.doc, `select familias.start_conversation('X', 'Y', null, null, '{}') r`)).error, "hay que elegir al menos un destinatario");
ok(!(await as(U.dir, `select count(*)::int n from familias.inbox('inbox', true) where id=$1`, [ci1])).rows[0].n, "Dirección filtra: solo donde la copiaron");
const ci2 = (await call(U.doc, `select familias.start_conversation('Copia', 'Para Dirección', null, null, array[$1]::uuid[]) r`, [U.dir])).rows[0].r;
ok((await as(U.dir, `select count(*)::int n from familias.inbox('inbox', true) where id=$1`, [ci2])).rows[0].n === 1, "y ahí aparece cuando la copian");
const cf = (await call(U.pre, `select familias.start_conversation('Con copia', 'Familia y docente', $1, null, array[$2]::uuid[]) r`, [famId, U.doc])).rows[0].r;
ok(await sees(U.doc, cf) && await sees(U.fam, cf) && !(await sees(U.fam2, cf)), "mensaje a una familia con copia a una docente");
const ex = await as(U.dir, `select * from familias.export_messages(null)`);
ok(ex.rows.length > 5 && ex.rows.some((r) => r.tipo === "Interno"), "Dirección exporta todos los mensajes");
ok((await as(U.dir, `select count(distinct conversation_id)::int n from familias.export_messages($1)`, [cf])).rows[0].n === 1, "y uno solo");
ok((await as(U.pre, `select count(*)::int n from familias.export_messages(null)`)).rows[0].n === 0, "solo Dirección exporta");
const sd = (await as(U.doc, `select * from familias.staff_directory()`)).rows;
ok(sd.some((x) => x.user_id === U.pre) && !sd.some((x) => x.role === "familia"), "la docente elige destinatarios entre el personal");
ok((await as(U.fam, `select * from familias.staff_directory()`)).rows.length === 0, "la familia no ve el directorio del personal");
const mc2 = (await as(U.fam, `select familias.my_contacts() r`)).rows[0].r;
ok(mc2.teachers.some((t) => t.user_id === U.pre) && mc2.teachers.some((t) => t.user_id === U.dir), "la familia puede escribirle a Dirección y Preceptoría");

// Informes por mensaje
await rp(U.dir, `update familias.monthly_reports set status='Approved' where id=$1`, [rid.id]);
ok((await as(U.doc, `select familias.share_reports($1::uuid[]) r`, [[rid.id]])).error, "la docente NO envía informes a las familias");
const sh = (await as(U.pre, `select familias.share_reports($1::uuid[]) r`, [[rid.id]])).rows[0].r;
ok(sh.reports === 1 && sh.families === 1, "Preceptoría envía el informe a la familia por mensaje");
const shc = (await as(U.fam, `select * from familias.inbox('inbox') where subject like 'Informe de abril 2027%'`)).rows[0];
ok(shc && (await as(U.fam, `select familias.thread($1) r`, [shc.id])).rows[0].r.messages[0].attachments[0].kind === "report", "la familia recibe el mensaje con el informe adjunto");
ok((await as(U.pre, `select familias.share_reports($1::uuid[]) r`, [[rid.id]])).rows[0].r.already_sent === 1, "no se manda dos veces (salvo reenviar)");
await sys(`update familias.settings set auto_send = true, auto_send_day = extract(day from (now() at time zone 'America/Argentina/Buenos_Aires'))`);
ok((await sys(`select familias.auto_monthly() r`))[0].r.skipped !== true, "el envío mensual automático ahora es por mensaje");
await sys(`update familias.settings set auto_send = false`);

// Tema 2 automático para alumnos configurados
const other = s1[1].id;
const docCfg = await as(U.doc, `update students set configured=true where id=$1 returning 1`, [st]);
ok(docCfg.error || docCfg.rows.length === 0, "la docente NO marca alumnos configurados");
ok(!(await as(U.dir, `update students set configured=true where id=$1`, [st])).error, "Dirección marca un alumno configurado");
const ex2 = (await as(U.doc, `insert into assessments (course_id, subject_id, term, date, name) values ('J1A','use_of_english',2,'2027-06-10','Práctica autónoma 9') returning id`)).rows[0].id;
const it1 = (await as(U.doc, `insert into assessment_items (assessment_id, theme, position, max_points) values ($1,1,1,10) returning id`, [ex2])).rows[0].id;
const it2 = (await as(U.doc, `insert into assessment_items (assessment_id, theme, position, max_points) values ($1,2,1,10) returning id`, [ex2])).rows[0].id;
await as(U.doc, `insert into assessment_scores (assessment_id, student_id, theme) values ($1,$2,1), ($1,$3,2) on conflict (assessment_id, student_id) do update set theme = excluded.theme`, [ex2, st, other]);
const thOf = async (sid) => (await sys(`select theme, score from assessment_scores where assessment_id=$1 and student_id=$2`, [ex2, sid]))[0];
ok((await thOf(st)).theme === 2 && (await thOf(other)).theme === 1, "el tema lo pone el sistema: configurado = Tema 2, el resto Tema 1 (la docente no lo cambia)");
await as(U.doc, `insert into item_scores (item_id, student_id, points) values ($1,$2,8), ($3,$2,4), ($3,$4,6)`, [it2, st, it1, other]);
ok(Number((await thOf(st)).score) === 8 && Number((await thOf(other)).score) === 6, "la nota sale de los ítems del tema de cada alumno");
await as(U.dir, `update students set configured=false where id=$1`, [st]);
ok((await thOf(st)).theme === 1 && Number((await thOf(st)).score) === 4, "si Dirección lo saca de configurados, pasa al Tema 1 y se recalcula");

// Contraseña provisoria
await sys(`update profiles set must_change_password = true where id=$1`, [U.pre]);
ok(!(await as(U.pre, `select public.password_changed()`)).error && (await sys(`select must_change_password m from profiles where id=$1`, [U.pre]))[0].m === false, "al cambiar la contraseña provisoria se desmarca");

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

// 023 + 024: registro de cambios con detalle
const feed = (await as(U.dir, `select * from audit_feed(500, 0, null, null, false)`)).rows;
ok(feed.length > 0, "Dirección ve el registro detallado");
const fs1 = feed.find((r) => r.table_name === "assessment_scores");
ok(fs1 && fs1.item && fs1.place.includes("Evaluaciones") && !("link" in fs1), "una nota dice alumno, evaluación y curso (sin link)");
const fu = feed.find((r) => r.action === "UPDATE" && r.changes.length);
ok(fu && fu.changes.every((c) => c.f && ("a" in c || "b" in c)), "una modificación muestra qué campo cambió (antes → después)");
ok(feed.filter((r) => r.table_name === "assessment_scores" && r.action === "UPDATE").every((r) => !r.changes.some((c) => /_at$|_by$/.test(c.f))), "sin campos técnicos (fechas internas, quién)");
ok((await as(U.dir, `select count(*)::int n from audit_feed(500, 0, null, 'fam', false) where area <> 'fam'`)).rows[0].n === 0, "filtra por área");
ok((await as(U.dir, `select count(*)::int n from audit_feed(500, 0, null, null, true) where who = 'Sistema'`)).rows[0].n === 0, "puede ocultar los cambios automáticos");
ok((await as(U.doc, `select count(*)::int n from audit_feed()`)).rows[0].n === 0, "solo Dirección ve el registro detallado");

// 026: legajos
const kid = j1[0];
const sum = async (u) => (await as(u, `select * from familias.legajo_summary(array[$1]::uuid[])`, [kid])).rows;
ok((await sum(U.pre))?.length === 1 && (await sum(U.doc)).length === 0, "resumen del legajo: solo Dirección y Preceptoría");
ok((await as(U.pre, `select familias.set_file_status($1,'review')`, [kid])).error, "no se envía a revisión con menos del 70 %");
ok(!(await as(U.pre, `insert into familias.student_records (student_id, dni, birth_date, start_date, file_status) values ($1,'50111222','2015-04-12','2027-03-01','approved')`, [kid])).error
   && (await db.query(`select file_status from familias.student_records where student_id=$1`, [kid])).rows[0].file_status === "draft", "un legajo nace en borrador");
ok(!(await as(U.pre, `insert into familias.student_health (student_id, coverage_type, emergency_phone, allergies) values ($1,'Obra Social','107','Penicilina')`, [kid])).error, "Preceptoría carga salud");
for (const t of ["student_health", "student_records", "student_documents", "authorized_pickups"])
  for (const u of [U.doc, U.con]) ok(((await as(u, `select * from familias.${t}`)).rows?.length ?? 0) === 0, `docente/consulta no ve ${t}`);
ok((await as(U.doc, `insert into familias.student_health (student_id) values ($1)`, [j1[1]])).error, "docente NO carga salud");
ok((await as(U.doc, `select * from familias.legajo_history($1)`, [kid])).rows.length === 0 && (await as(U.pre, `select * from familias.legajo_history($1)`, [kid])).rows.length > 0, "historial del legajo solo para Dirección y Preceptoría");
ok(!(await as(U.pre, `insert into familias.student_documents (student_id, type_key, path, file_name) select $1::uuid, key, 's/' || $1 || '/' || key || '.pdf', key || '.pdf' from familias.document_types where required`, [kid])).error, "Preceptoría registra documentos");
ok((await as(U.pre, `insert into familias.student_documents (student_id, type_key, path, file_name) values ($1,'photo','s/otro/x.pdf','x.pdf')`, [kid])).error, "la ruta del archivo tiene que ser la del alumno");
const up = `insert into storage.objects (bucket_id, name) values ('legajos', 's/${kid}/a.pdf') returning id`;
ok((await as(U.doc, up)).error && !(await as(U.pre, up)).error, "solo Dirección y Preceptoría suben archivos");
ok((await as(U.doc, `select count(*)::int n from storage.objects where bucket_id='legajos'`)).rows[0].n === 0, "docente no ve los archivos");
ok(!(await as(U.pre, `select familias.set_file_status($1,'review')`, [kid])).error, "Preceptoría envía a revisión");
ok((await as(U.pre, `select familias.set_file_status($1,'approved')`, [kid])).error, "Preceptoría NO aprueba");
ok((await as(U.dir, `select familias.set_file_status($1,'observed','')`, [kid])).error, "observar exige un texto");
ok(!(await as(U.dir, `select familias.set_file_status($1,'approved')`, [kid])).error, "Dirección aprueba");
ok((await as(U.pre, `update familias.document_types set required=false returning key`)).rows.length === 0, "Preceptoría no cambia la lista de documentos");
const lf = (await as(U.dir, `select * from audit_feed(500, 0, null, 'fam', false) where table_name like 'student_%'`)).rows;
ok(lf.length > 0 && lf.every((r) => r.place.includes("Legajos")), "el registro de cambios nombra los legajos");

// 025: Super Administrador y secciones
const SUP = "00000000-0000-0000-0000-000000000009";
await db.query(`insert into auth.users values ($1, 'super@x.com')`, [SUP]);
await db.exec(`select set_config('request.jwt.claim.sub', '', false); update profiles set role='direccion', active=true where id='${SUP}'; insert into super_admins values ('${SUP}');`);
ok((await as(SUP, `select is_super() s`)).rows[0].s === true && (await as(U.dir, `select is_super() s`)).rows[0].s === false, "solo el Super Administrador es super");
ok((await as(U.dir, `select * from super_admins`)).error && (await as(U.dir, `insert into super_admins values ('${U.dir}')`)).error, "nadie lee ni se agrega como super desde la app");
const upSec = `update app_sections set enabled=false where key='familias' returning key`;
ok((await as(U.dir, upSec)).rows?.length === 0, "Dirección NO cambia las secciones");
ok((await as(SUP, upSec)).rows?.length === 1, "el Super Administrador oculta una sección");
ok((await as(U.con, `select enabled from app_sections where key='familias'`)).rows[0].enabled === false, "los demás leen qué está habilitado");
ok((await as(null, `select * from app_sections`)).error, "sin login no se leen las secciones");
ok((await as(SUP, `update app_sections set enabled=true where key='mensajes' returning key`)).rows?.length === 1, "Mensajes es una sección propia que el Super Administrador habilita");
ok((await as(U.dir, `update profiles set active=false where id='${SUP}'`)).error && (await as(U.dir, `update profiles set role='docente' where id='${SUP}'`)).error, "Dirección no desactiva ni cambia el rol del super");

// 029: Roles personalizados
const mk = `insert into custom_roles (name, base_role, sections) values ('Coordinación', 'consulta', '{evaluaciones,planificacion}') returning id`;
ok((await as(U.dir, mk)).error, "Dirección NO crea roles personalizados");
const cr = await as(SUP, mk);
ok(!cr.error, "el Super Administrador crea un rol personalizado");
const crid = cr.rows?.[0]?.id;
ok((await as(SUP, `insert into custom_roles (name, base_role) values (' coordinación ', 'docente')`)).error, "no se repite el nombre de un rol");
ok((await as(SUP, `insert into custom_roles (name, base_role) values ('Padres', 'familia')`)).error, "un rol personalizado no puede ser de familia");
ok((await as(U.con, `select name from custom_roles`)).rows?.length === 1, "los usuarios leen los roles");
ok((await as(U.nad, `select name from custom_roles`)).rows?.length === 0, "un usuario sin rol no ve los roles");
await as(U.con, `update profiles set custom_role_id='${crid}' where id='${U.con}'`);
ok((await db.query(`select custom_role_id from profiles where id='${U.con}'`)).rows[0].custom_role_id === null, "consulta sigue sin rol personalizado");
ok(!(await as(U.dir, `update profiles set custom_role_id='${crid}', role='direccion' where id='${U.con}'`)).error, "Dirección asigna el rol personalizado");
ok((await db.query(`select role from profiles where id='${U.con}'`)).rows[0].role === "consulta", "el usuario toma el rol base (consulta), aunque se mande otro");
ok((await as(U.con, `select c.name from custom_roles c join profiles p on p.custom_role_id = c.id where p.id = auth.uid()`)).rows?.[0]?.name === "Coordinación", "cada uno lee su rol personalizado");
ok(!(await as(SUP, `update custom_roles set base_role='docente' where id='${crid}'`)).error
  && (await db.query(`select role from profiles where id='${U.con}'`)).rows[0].role === "docente", "cambiar el rol base cambia a sus usuarios");
ok((await as(U.dir, `update custom_roles set name='X' where id='${crid}' returning id`)).rows?.length === 0, "Dirección NO modifica roles personalizados");
ok(!(await as(SUP, `delete from custom_roles where id='${crid}'`)).error
  && (await db.query(`select role, custom_role_id from profiles where id='${U.con}'`)).rows[0].custom_role_id === null, "al borrar el rol, el usuario queda con su rol base");
const rf = (await as(U.dir, `select * from audit_feed(500, 0, null, 'admin', false) where table_name = 'custom_roles'`)).rows;
ok(rf?.length >= 2 && rf.every((r) => r.item === "Rol Coordinación"), "el registro de cambios muestra los roles en Administrator");

// 030: el Super Administrador no aparece en los listados
const hid = async (u) => (await as(u, `select * from hidden_users() h`)).rows?.map((r) => r.h);
ok(JSON.stringify(await hid(U.dir)) === JSON.stringify([SUP]), "a Dirección se le oculta el Super Administrador");
ok((await hid(SUP))?.length === 0, "el Super Administrador se ve a sí mismo");
ok((await as(null, `select * from hidden_users()`)).error, "sin login no se consulta");

// 031: Actos escolares
const D2 = "00000000-0000-0000-0000-000000000010";
await db.query(`insert into auth.users values ($1, 'd2@x.com')`, [D2]);
const RSP = "00000000-0000-0000-0000-000000000011", OTRO = "00000000-0000-0000-0000-000000000012";
await db.query(`insert into auth.users values ($1, 'rsp@x.com'), ($2, 'otro@x.com')`, [RSP, OTRO]);
await db.exec(`select set_config('request.jwt.claim.sub', '', false); update profiles set role='direccion', active=true, full_name='Directora Primaria' where id='${D2}';
  update profiles set role='docente', active=true, full_name='Laura Bianchi' where id='${RSP}'; update profiles set role='preceptoria', active=true where id='${OTRO}';`);
ok((await as(U.dir, `select act_access() a`)).rows[0].a === "head" && (await as(RSP, `select act_access() a`)).rows[0].a === null, "directivo entra a Actos; docente sin actos no");
ok(!(await as(U.dir, `insert into act_heads values ($1, 'primaria_es')`, [D2])).error, "la dirección general asigna el nivel a un directivo");
ok((await as(D2, `insert into act_heads values ($1, 'jardin')`, [D2])).error, "un directivo con nivel NO se agrega niveles");
ok((await as(U.dir, `insert into act_heads values ($1, 'jardin')`, [RSP])).error, "solo se asignan niveles a usuarios de Dirección");
ok(JSON.stringify((await as(D2, `select act_my_levels() l`)).rows[0].l) === JSON.stringify(["primaria_es"]), "el directivo maneja solo Primaria Castellano");
ok((await as(U.dir, `select cardinality(act_my_levels()) n`)).rows[0].n === 5, "la dirección general maneja los 5 niveles");
ok(!(await as(D2, `insert into act_places (name, capacity) values ('Salón de actos', 220)`)).error, "un directivo carga lugares");
ok((await as(RSP, `insert into act_places (name) values ('Patio')`)).error, "un docente NO carga lugares");
const aplace = (await db.query(`select id from act_places limit 1`)).rows[0].id;
ok((await as(D2, `insert into acts (title, levels, date) values ('Muestra', '{jardin}', '2027-05-25')`)).error, "un directivo NO crea actos de otro nivel");
const acto = await as(D2, `insert into acts (title, levels, date, start_time, end_time, place_id, audience, status) values ('25 de Mayo', '{primaria_es}', '2027-05-25', '09:00', '10:30', $1, '{J1A}', 'confirmado') returning id, status, created_by`, [aplace]);
ok(!acto.error && acto.rows[0].status === "borrador" && acto.rows[0].created_by === D2, "el directivo crea su acto; nace en borrador");
const actId = acto.rows?.[0]?.id;
const ajard = await as(U.dir, `insert into acts (title, levels, date, start_time, end_time, place_id) values ('Muestra de Jardín', '{jardin}', '2027-05-25', '08:30', '11:00', $1) returning id`, [aplace]);
const jardId = ajard.rows?.[0]?.id;
ok((await as(D2, `select id from acts`)).rows.length === 1, "cada directivo ve solo los actos de su nivel");
ok((await as(U.dir, `select id from acts`)).rows.length === 2, "la dirección general ve todos");
ok((await as(D2, `select * from act_conflicts($1, $2, '2027-05-25', '09:00', '10:30')`, [actId, aplace])).rows[0]?.title === "Muestra de Jardín", "avisa que el lugar ya está ocupado (aunque sea de otro nivel)");
ok((await as(D2, `select * from act_conflicts($1, $2, '2027-05-25', '11:00', '12:00')`, [actId, aplace])).rows.length === 0, "sin aviso si los horarios no se pisan");
ok((await as(D2, `select created_by_name, status from act_conflicts($1, $2, '2027-05-25', '09:00', '10:30')`, [actId, aplace])).rows[0]?.created_by_name === "dir", "el aviso dice quién reservó el lugar");
ok((await as(D2, `select created_at from act_conflicts($1, $2, '2027-05-25', '09:00', '10:30')`, [actId, aplace])).rows[0]?.created_at != null, "el aviso dice cuándo se registró el evento");
ok((await as(D2, `select act_conflicted() c`)).rows[0].c.length === 0, "sin conflicto mientras uno de los dos no esté confirmado");
ok((await as(D2, `insert into act_people values ($1, $2)`, [jardId, RSP])).error, "no asigna responsables en actos de otro nivel");
ok(!(await as(D2, `insert into act_people values ($1, $2)`, [actId, RSP])).error, "el directivo asigna un responsable");
ok((await as(D2, `insert into act_people values ($1, $2)`, [actId, U.nad])).error, "un usuario inactivo no puede ser responsable");
ok((await as(RSP, `select act_access() a`)).rows[0].a === "resp", "el responsable entra a Actos");
ok((await as(RSP, `select title from acts`)).rows.map((r) => r.title).join() === "25 de Mayo", "el responsable ve solo su acto");
ok(!(await as(RSP, `update acts set participants='1° A y 1° B', start_time='09:30' where id=$1`, [actId])).error, "el responsable edita los datos");
ok((await as(RSP, `update acts set status='confirmado' where id=$1`, [actId])).error, "el responsable NO confirma el acto");
ok((await as(RSP, `update acts set levels='{primaria_es,jardin}' where id=$1`, [actId])).error, "el responsable NO cambia el nivel");
ok((await as(D2, `update acts set levels='{primaria_es,jardin}' where id=$1`, [actId])).error, "el directivo no suma niveles ajenos");
ok(!(await as(D2, `update acts set status='confirmado' where id=$1`, [actId])).error, "el directivo confirma");
await as(U.dir, `update acts set status='confirmado' where id=$1`, [jardId]);
ok(JSON.stringify((await as(D2, `select act_conflicted() c`)).rows[0].c) === JSON.stringify([actId]), "con los dos confirmados, el evento queda en Conflicto (cada uno ve solo los suyos)");
ok((await as(U.dir, `select cardinality(act_conflicted()) n`)).rows[0].n === 2, "la dirección general ve los dos en Conflicto");
ok((await as(RSP, `insert into act_people values ($1, $2)`, [actId, OTRO])).error, "el responsable NO agrega responsables");
ok((await as(RSP, `delete from acts where id=$1 returning id`, [actId])).rows?.length === 0, "el responsable NO borra el acto");
ok(!(await as(RSP, `insert into act_requests (act_id, item, qty, due_at) values ($1, 'Sillas', '180', '2027-05-24 17:00-03'), ($1, 'Telón', null, null)`, [actId])).error, "el responsable carga pedidos a Mantenimiento");
ok(!(await as(RSP, `update act_requests set status='hecho' where item='Sillas'`)).error, "marca un pedido como hecho");
ok((await as(RSP, `insert into act_requests (act_id, item) values ($1, 'X')`, [jardId])).error, "no carga pedidos en actos ajenos");
ok(!(await as(RSP, `insert into act_tasks (act_id, title, user_id) values ($1, 'Ensayo general', $2)`, [actId, RSP])).error, "carga tareas del equipo");
ok((await as(OTRO, `select * from act_requests`)).rows.length === 0 && (await as(OTRO, `select act_access() a`)).rows[0].a === null, "otro usuario no ve nada");
// 034: planilla de elementos
ok((await as(RSP, `select count(*)::int n from act_items`)).rows[0].n === 18 && (await as(OTRO, `select count(*)::int n from act_items`)).rows[0].n === 0, "la planilla la ve quien usa Eventos");
const silla = (await db.query(`select id from act_items where name='Sillas'`)).rows[0].id;
ok(!(await as(RSP, `insert into act_requests (act_id, item, item_id, qty) values ($1, 'Sillas', $2, '120')`, [actId, silla])).error, "el responsable tilda un elemento de la planilla y pone la cantidad");
ok((await as(RSP, `insert into act_requests (act_id, item, item_id) values ($1, 'Sillas', $2)`, [actId, silla])).error, "un elemento se tilda una sola vez por evento");
ok(!(await as(RSP, `insert into act_items (name) values ('Pizarrón')`)).error, "el responsable agrega un elemento a la planilla");
ok((await as(RSP, `insert into act_items (name) values (' pizarrón ')`)).error, "no se repite un elemento");
ok((await as(RSP, `update act_items set active=false where name='Pizarrón' returning id`)).rows.length === 0, "el responsable no desactiva elementos");
ok((await as(D2, `update act_items set active=false where name='Pizarrón' returning id`)).rows.length === 1, "Dirección desactiva un elemento");
ok((await as(OTRO, `insert into act_items (name) values ('Otro')`)).error, "quien no usa Eventos no agrega elementos");
ok((await as(U.dir, `select * from audit_feed(500, 0, null, 'actos', false)`)).rows.some((r) => r.place === "Eventos (planilla de elementos)" && r.item === "Pizarrón"), "la planilla aparece en el registro de cambios");
// Aviso a las familias
const ant = await as(RSP, `insert into act_notices (act_id, subject, body, audience, status) values ($1, 'Acto del 25 de Mayo', 'Los esperamos…', '{J1A}', 'sent') returning id, status`, [actId]);
ok(!ant.error && ant.rows[0].status === "draft", "el responsable escribe el aviso; nace en borrador");
const ntId = ant.rows?.[0]?.id;
ok((await as(RSP, `update act_notices set status='sent' where id=$1`, [ntId])).error, "el estado no se cambia a mano");
ok((await as(RSP, `select act_notice_review($1, true)`, [ntId])).error, "el responsable NO aprueba el aviso");
ok(!(await as(RSP, `select act_notice_submit($1)`, [ntId])).error, "el responsable lo manda a revisión");
ok((await as(RSP, `update act_notices set body='otro' where id=$1 returning id`, [ntId])).rows?.length === 0, "en revisión no se puede editar");
ok((await as(D2, `select act_notice_review($1, false, '')`, [ntId])).error, "observar exige un comentario");
ok(!(await as(D2, `select act_notice_review($1, false, 'Agregar el horario')`, [ntId])).error, "el directivo lo observa");
ok(!(await as(RSP, `update act_notices set body='Los esperamos a las 9:30' where id=$1`, [ntId])).error && !(await as(RSP, `select act_notice_submit($1)`, [ntId])).error, "el responsable corrige y lo reenvía");
const aconv = (await as(D2, `select act_notice_review($1, true) c`, [ntId])).rows?.[0]?.c;
const asent = (await db.query(`select status, conversation_id from act_notices where id=$1`, [ntId])).rows[0];
ok(aconv && asent.status === "sent" && asent.conversation_id === aconv, "el directivo lo aprueba y se envía");
const acv = (await db.query(`select kind, audience, subject from familias.conversations where id=$1`, [aconv])).rows[0];
ok(acv?.kind === "announcement" && JSON.stringify(acv.audience) === '["J1A"]' && acv.subject === "Acto del 25 de Mayo", "sale como comunicado a los cursos del acto");
ok((await as(D2, `select act_notice_review($1, true)`, [ntId])).error, "no se envía dos veces");
// Duplicar e historial
const adup = (await as(D2, `select act_duplicate($1, '2028-05-25') d`, [actId])).rows?.[0]?.d;
ok(adup && (await db.query(`select count(*)::int n from act_requests where act_id=$1 and status='pendiente'`, [adup])).rows[0].n === 3 && (await db.query(`select count(*)::int n from act_requests where act_id=$1 and item_id is not null`, [adup])).rows[0].n === 1
   && (await db.query(`select status from acts where id=$1`, [adup])).rows[0].status === "borrador", "duplicar copia los pedidos (pendientes) y queda en borrador");
ok((await as(RSP, `select * from act_history($1)`, [actId])).rows.length > 0 && (await as(OTRO, `select * from act_history($1)`, [actId])).rows.length === 0, "historial del acto solo para quien lo ve");
ok((await as(U.dir, `select * from audit_feed(500, 0, null, 'actos', false)`)).rows.some((r) => r.place === "Eventos Escolares" && r.item === "25 de Mayo"), "el registro de cambios tiene el área Actos");
ok((await as(RSP, `select act_options() o`)).rows[0].o.staff.length > 0 && (await as(OTRO, `select act_options() o`)).rows[0].o === null, "lista de personal solo para quien usa Actos");

// 035: niveles
ok((await db.query(`select string_agg(stage || ':' || count, ',' order by stage) s from (select stage, count(*) from courses group by stage) x`)).rows[0].s === "jardin:8,primaria:12,secundaria:12", "cursos de Jardín, Primaria y Secundaria");
ok((await db.query(`insert into courses (id, name, level, division, stage) values ('K6A','Sala de 6 A',6,'A','jardin') returning id`).catch((e) => ({ error: e }))).error, "Jardín solo tiene salas de 2 a 5");
// 038: Castellano – notas separadas por departamento
const DES = "00000000-0000-0000-0000-000000000013";
await db.query(`insert into auth.users values ($1, 'des@x.com')`, [DES]);
await db.exec(`select set_config('request.jwt.claim.sub', '', false); update profiles set role='docente', active=true, full_name='Docente Castellano' where id='${DES}';`);
ok(!(await as(U.dir, `insert into course_access (user_id, course_id, can_edit, department) values ($1,'J4A',true,'es'), ($1,'K3A',true,'es')`, [DES])).error, "Dirección asigna cursos de Castellano");
ok(!(await as(U.dir, `insert into course_access (user_id, course_id, can_edit, department) values ($1,'J4A',true,'en')`, [RSP])).error, "la misma docente puede tener el curso en otro departamento (otra docente en Inglés)");
const ea = await as(DES, `insert into assessments (course_id, subject_id, term, date, name) values ('J4A','es_p_matematica',1,'2027-04-10','Prueba de fracciones') returning id`);
ok(!ea.error, "la docente de Castellano crea una evaluación de Matemática");
ok((await as(DES, `insert into assessments (course_id, subject_id, term, date, name) values ('J4A','reading',1,'2027-04-10','X')`)).error, "la docente de Castellano NO carga evaluaciones de Inglés");
ok((await as(RSP, `insert into assessments (course_id, subject_id, term, date, name) values ('J4A','es_p_matematica',1,'2027-04-10','X')`)).error, "la docente de Inglés NO carga evaluaciones de Castellano");
ok((await as(DES, `insert into assessments (course_id, subject_id, term, date, name) values ('J4A','es_s_historia',1,'2027-04-10','X')`)).error, "no se usa una materia de otro nivel");
const j4 = (await db.query(`select id from students where course_id='J4A' limit 1`)).rows[0].id;
ok(!(await as(DES, `insert into assessment_scores (assessment_id, student_id, score) values ($1,$2,8)`, [ea.rows?.[0]?.id, j4])).error, "carga la nota");
ok(Number((await db.query(`select score from term_grades where student_id=$1 and subject_id='es_p_matematica' and term=1`, [j4])).rows[0]?.score) === 8, "la nota trimestral de Castellano se calcula sola");
ok((await as(RSP, `select count(*)::int n from term_grades where subject_id like 'es_%'`)).rows[0].n === 0 && (await as(DES, `select count(*)::int n from term_grades where subject_id like 'es_%'`)).rows[0].n > 0, "la docente de Inglés no ve las notas de Castellano");
ok((await as(DES, `select count(*)::int n from term_grades where subject_id not like 'es_%'`)).rows[0].n === 0, "la docente de Castellano no ve las notas de Inglés");
ok((await as(U.dir, `select count(*)::int n from term_grades where subject_id like 'es_%'`)).rows[0].n > 0, "Dirección ve las dos");
ok((await as(DES, `select count(*)::int n from students where course_id='J4A'`)).rows[0].n > 0, "la docente de Castellano ve a los alumnos del curso");
ok((await as(DES, `insert into assessments (course_id, subject_id, term, date, name) values ('K3A','es_k_lenguaje',1,'2027-04-10','X')`)).error, "Jardín de Castellano no lleva notas numéricas");
const k3 = (await db.query(`insert into students (course_id, last_name, first_name) values ('K3A','Prueba','Jardín') returning id`)).rows[0].id;
ok(!(await as(DES, `insert into concept_marks (student_id, subject_id, term, mark, comment) values ($1,'es_k_lenguaje',1,'EP','Avanza con el trazo')`, [k3])).error, "carga el informe conceptual de Jardín");
ok((await as(DES, `insert into concept_marks (student_id, subject_id, term, mark) values ($1,'es_p_matematica',1,'L')`, [k3])).error, "el informe conceptual es solo de materias conceptuales");
ok((await as(RSP, `select count(*)::int n from concept_marks`)).rows[0].n === 0, "la docente de Inglés no ve el informe conceptual");
ok(!(await as(DES, `insert into report_comments (student_id, term, comment, department) values ($1,1,'Muy buen trimestre','es')`, [j4])).error
   && !(await as(RSP, `insert into report_comments (student_id, term, comment) values ($1,1,'Good term')`, [j4])).error, "cada departamento tiene su comentario del trimestre");
ok((await as(DES, `select string_agg(department, ',') d from report_comments where student_id=$1`, [j4])).rows[0].d === "es", "la docente de Castellano ve solo su comentario");
ok((await as(U.dir, `select count(*)::int n from official_grades_es where student_id=$1 and term=1 and official_avg is null`, [j4])).rows[0].n === 1, "el promedio general de Castellano espera todas las materias");
// 039: Planificación de Castellano (encabezado x-fd-dept)
async function asDept(dept, user, sql, params = []) {
  await db.exec(`select set_config('request.headers', '${JSON.stringify({ "x-fd-dept": dept })}', false)`);
  try { return await as(user, sql, params); } finally { await db.exec(`select set_config('request.headers', '', false)`); }
}
await as(U.dir, `insert into course_access (user_id, course_id, can_edit, department) values ($1,'S2A',true,'es')`, [DES]);
const ue = await asDept("es", DES, `insert into planificacion.units (grade, title, weeks) values (4, 'El cuento maravilloso', 4) returning department`);
ok(!ue.error && ue.rows[0].department === "es", "la docente de Castellano crea una unidad de 4.º grado (queda en Castellano)");
ok(!(await asDept("es", DES, `insert into planificacion.units (grade, title, weeks) values (8, 'Revolución de Mayo', 3)`)).error, "y una de 2.º año de Secundaria (grado 8)");
ok((await asDept("es", DES, `insert into planificacion.units (grade, title, weeks) values (5, 'X', 3)`)).error, "no planifica un grado que no tiene asignado");
ok((await as(DES, `insert into planificacion.units (grade, title, weeks) values (4, 'X', 3)`)).error, "desde la planificación de Inglés no puede (no tiene cursos de Inglés)");
ok((await asDept("es", U.dir, `select string_agg(title, ',' order by title) t from planificacion.units`)).rows[0].t === "El cuento maravilloso,Revolución de Mayo", "la pantalla de Castellano muestra solo las unidades de Castellano");
ok((await as(U.dir, `select count(*)::int n from planificacion.units where department = 'es'`)).rows[0].n === 0, "la de Inglés no las muestra");
ok((await asDept("es", U.dir, `insert into planificacion.units (grade, title, weeks, department) values (2, 'X', 3, 'en')`)).error, "no se mezclan departamentos");
ok(!(await asDept("es", DES, `insert into planificacion.timetables (grade, data) values (4, '{}') on conflict (department, grade) do update set data = excluded.data`)).error, "horario de Castellano del grado 4 (no pisa el de Inglés)");
ok((await asDept("es", RSP, `select count(*)::int n from planificacion.units`)).rows[0].n === 0, "la docente de Inglés no ve la planificación de Castellano");
const upEs = `insert into storage.objects (bucket_id, name) values ('planificacion-adjuntos', 'es4/u/1/a0/img.jpg') returning id`;
ok(!(await as(DES, upEs)).error && (await as(RSP, `insert into storage.objects (bucket_id, name) values ('planificacion-adjuntos', 'es4/u/1/a0/img2.jpg')`)).error, "adjuntos de Castellano: los sube quien tiene el grado en Castellano");
// 040: Informe mensual de Castellano
const mrEs = await as(DES, `insert into familias.monthly_reports (student_id, month, department, comment, status) values ($1,'2027-04-01','es','Muy buen mes en Matemática','Under review') returning status`, [j4]);
ok(!mrEs.error && mrEs.rows[0].status === "Under review", "la docente de Castellano escribe y presenta el informe de Castellano");
ok((await as(DES, `insert into familias.monthly_reports (student_id, month, comment) values ($1,'2027-04-01','x')`, [j4])).error, "la docente de Castellano NO escribe el informe de Inglés");
ok(!(await as(RSP, `insert into familias.monthly_reports (student_id, month, comment) values ($1,'2027-04-01','Good month')`, [j4])).error, "la de Inglés escribe el suyo del mismo mes (uno por departamento)");
ok((await as(RSP, `select count(*)::int n from familias.monthly_reports where department = 'es'`)).rows[0].n === 0, "la docente de Inglés no ve el informe de Castellano");
const rdEs = (await as(DES, `select familias.report_data($1,'2027-04-01','es') d`, [j4])).rows?.[0]?.d;
ok(rdEs?.department === "es" && rdEs.evaluations.every((e) => e.subject_id.startsWith("es_")) && rdEs.term_grades.every((g) => g.subject_id.startsWith("es_p_")), "la vista previa trae solo materias de Castellano del nivel");
ok((await as(DES, `select familias.report_data($1,'2027-04-01','en') d`, [j4])).error, "la docente de Castellano no ve la vista previa de Inglés");
ok(!(await as(U.dir, `update familias.monthly_reports set status='Approved' where student_id=$1 and department='es'`, [j4])).error
   && (await db.query(`select snapshot->>'department' d from familias.monthly_reports where student_id=$1 and department='es'`, [j4])).rows[0].d === "es", "Dirección lo aprueba y la foto es de Castellano");
const kdEs = (await as(DES, `select familias.report_data($1,'2027-04-01','es') d`, [k3])).rows?.[0]?.d;
ok(kdEs?.concept?.length >= 1 && kdEs.term_grades.length === 0, "en Jardín el informe trae el informe conceptual, sin notas");
// 041: Jardín solo Castellano
ok((await as(U.dir, `insert into assessments (course_id, subject_id, term, date, name) values ('K3A','reading',1,'2027-04-10','X')`)).error, "no hay evaluaciones de Inglés en Jardín");
ok(!(await as(U.dir, `insert into assessments (course_id, subject_id, term, date, name) values ('S1A','reading',1,'2027-04-10','Reading test')`)).error, "Secundaria sí tiene Inglés");
// 042: nombres de curso en Castellano
ok((await as(DES, `select familias.report_data($1,'2027-04-01','es') d`, [j4])).rows?.[0]?.d?.student?.course === "Primaria 4A", "el informe de Castellano dice Primaria 4A");
ok((await as(U.dir, `select familias.report_data($1,'2027-04-01','en') d`, [j4])).rows?.[0]?.d?.student?.course === "Junior 4A", "el de Inglés sigue diciendo Junior 4A");
// 043: alcance de los directivos de nivel (D2 = Primaria Castellano)
ok((await as(D2, `select string_agg(distinct stage, ',') s, count(*)::int n from courses`)).rows[0].n === 12 && (await as(D2, `select string_agg(distinct stage, ',') s from courses`)).rows[0].s === "primaria", "el directivo de Primaria Castellano ve solo los cursos de Primaria");
ok((await as(D2, `select count(*)::int n from students where course_id like 'S%' or course_id like 'K%'`)).rows[0].n === 0, "no ve alumnos de Jardín ni de Secundaria");
ok((await as(D2, `select count(*)::int n from term_grades where subject_id like 'es_%'`)).rows[0].n > 0 && (await as(D2, `select count(*)::int n from term_grades where subject_id not like 'es_%'`)).rows[0].n === 0, "ve las notas de Castellano y no las de Inglés");
ok((await as(D2, `insert into assessments (course_id, subject_id, term, date, name) values ('J4A','reading',1,'2027-04-10','X')`)).error, "no carga notas de Inglés");
ok(!(await as(D2, `insert into assessments (course_id, subject_id, term, date, name) values ('J4A','es_p_lengua'||'je',1,'2027-04-10','Lectura')`)).error, "carga notas de Castellano de Primaria");
ok((await as(D2, `insert into assessments (course_id, subject_id, term, date, name) values ('S2A','es_s_historia',1,'2027-04-10','X')`)).error, "no carga notas de Secundaria");
ok((await as(D2, `select familias.report_data($1,'2027-04-01','en') d`, [j4])).error && !(await as(D2, `select familias.report_data($1,'2027-04-01','es') d`, [j4])).error, "el informe de Inglés no, el de Castellano sí");
ok((await as(U.dir, `select count(*)::int n from courses`)).rows[0].n === 32, "la dirección general sigue viendo todos los cursos");
ok((await asDept("es", D2, `select count(*)::int n from planificacion.units where grade > 6`)).rows[0].n === 0 && (await asDept("es", D2, `select count(*)::int n from planificacion.units where grade <= 6`)).rows[0].n > 0, "planificación de Castellano: solo grados de Primaria");
// 044: Administración por nivel (D2 = Primaria Castellano; DES tiene J4A en Castellano; RSP tiene J4A en Inglés)
const vis = async (u) => (await as(u, `select id from profiles`)).rows.map((r) => r.id);
const dv = await vis(D2);
ok(dv.includes(D2) && dv.includes(DES) && !dv.includes(U.dir) && !dv.includes(OTRO), "el directivo ve su docente de Castellano, no a Dirección ni Preceptoría");
const RSP2 = "00000000-0000-0000-0000-000000000014";
await db.query(`insert into auth.users values ($1, 'ing@x.com')`, [RSP2]);
await db.exec(`select set_config('request.jwt.claim.sub', '', false); update profiles set role='docente', active=true where id='${RSP2}'; insert into course_access (user_id, course_id, can_edit, department) values ('${RSP2}','J5A',true,'en');`);
ok(!(await vis(D2)).includes(RSP2), "no ve a una docente que solo tiene cursos de Inglés");
ok((await as(D2, `update profiles set full_name='X' where id=$1 returning id`, [RSP2])).rows.length === 0, "no la puede modificar");
ok((await as(D2, `update profiles set role='direccion' where id=$1`, [DES])).error, "no le da rol de Dirección a nadie");
ok(!(await as(D2, `update profiles set full_name='Docente Castellano 4A' where id=$1`, [DES])).error, "edita a su docente");
ok((await as(D2, `insert into course_access (user_id, course_id, can_edit, department) values ($1,'J5A',true,'en')`, [DES])).error, "no asigna cursos de Inglés");
ok((await as(D2, `insert into course_access (user_id, course_id, can_edit, department) values ($1,'S3A',true,'es')`, [DES])).error, "no asigna cursos de Secundaria");
ok(!(await as(D2, `insert into course_access (user_id, course_id, can_edit, department) values ($1,'J5A',true,'es')`, [DES])).error, "asigna cursos de Primaria Castellano");
ok((await as(D2, `update profiles set role='docente' where id=$1`, [D2])).error, "no se cambia su propio rol");
ok((await as(D2, `select count(*)::int n from audit_feed(500, 0, null, null, false) where who = 'dir'`)).rows[0].n === 0, "en el registro no ve lo que hizo la dirección general");
ok((await as(U.dir, `select id from profiles`)).rows.length >= 8, "la dirección general sigue viendo a todos");
const D5 = "00000000-0000-0000-0000-000000000015";
await db.query(`insert into auth.users values ($1, 'd5@x.com')`, [D5]);
await db.exec(`select set_config('request.jwt.claim.sub', '', false); update profiles set role='direccion', active=true where id='${D5}'; insert into act_heads select '${D5}', l from unnest(act_all_levels()) l;`);
ok((await as(D5, `select dir_scoped() s, act_is_general() g`)).rows[0].s === false && (await as(D5, `select act_is_general() g`)).rows[0].g === true, "con los 5 niveles es dirección general");
ok((await vis(D5)).includes(U.dir), "y ve a todos los usuarios");
// 045: restricciones de comunicación (Ana = madre con cuenta U.fam, Luis = padre)
{
  const L = "00000000-0000-0000-0000-000000000045";
  await db.query(`insert into auth.users (id, email) values ($1, 'luis@x.com')`, [L]);
  await db.exec(`select set_config('request.jwt.claim.sub', '', false);`);
  await sys(`update profiles set role='familia', active=true where id=$1`, [L]);
  await sys(`update familias.guardians set user_id=$1 where id=$2`, [L, luisId]);
  const kids = await sys(`select s.id, s.course_id from familias.family_students f join students s on s.id=f.student_id where f.family_id=$1 order by s.id`, [famId]);
  const [k1, k2] = kids;
  const set = (u, sid, g, lvl, why = "Oficio 123", to = null) => as(u, `select familias.set_restriction($1,$2,$3,$4,null,$5)`, [sid, g, lvl, why, to]);
  const send = async (sid, guards = null, u = U.dir) => as(u, `select familias.start_conversation('Aviso', 'Hola', $1, $2, '{}', '[]', null, false, $3::uuid[]) r`, [famId, sid, guards]);
  const ids = async (sid) => (await sys(`select id from familias.conversations where family_id=$1 and student_id=$2 and subject='Aviso' order by created_at, id`, [famId, sid])).map((x) => x.id);
  const mine = async (u) => (await as(u, `select * from familias.my_students() x`)).rows.map((r) => r.x);
  const post = async (u, c) => as(u, `select familias.post_message($1, 'respuesta')`, [c]);

  ok(kids.length === 2, "restricciones: la familia de prueba tiene dos hijos");
  const before = (await send(k1.id)).rows[0].r;
  ok(await sees(L, before) && await sees(U.fam, before), "sin restricción los dos ven");
  ok((await set(U.pre, k1.id, luisId, "none")).error && (await set(L, k1.id, anaId, "none")).error, "solo Dirección carga restricciones");
  ok((await set(U.dir, k1.id, luisId, "none", "  ")).error, "el motivo es obligatorio");
  ok((await as(U.dir, `insert into familias.guardian_restrictions (student_id, guardian_id, level, reason, valid_from) values ($1,$2,'none','x',current_date)`, [k1.id, luisId])).error, "no se escribe la tabla directo");

  // Sin comunicación
  ok(!(await set(U.dir, k1.id, luisId, "none")).error, "Dirección carga 'Sin comunicación'");
  ok(!(await sees(L, before)) && await sees(U.fam, before), "sin comunicación: no ve ni el historial de ese hijo");
  const m1 = (await send(k1.id)).rows[0].r;
  ok(!(await sees(L, m1)) && await sees(U.fam, m1) && await notif(L, m1) === 0, "ni los mensajes nuevos ni el aviso");
  ok((await send(k1.id, [luisId])).error, "no se le puede escribir aunque se lo elija");
  const m2 = (await send(k2.id)).rows[0].r;
  ok(await sees(L, m2), "del otro hijo sigue recibiendo");
  ok(!(await mine(L)).includes(k1.id) && (await mine(L)).includes(k2.id) && (await mine(U.fam)).includes(k1.id), "el portal no le muestra a ese hijo");
  ok((await as(L, `select * from familias.my_reports($1)`, [k1.id])).rows.length === 0, "ni sus informes");
  ok((await as(L, `select count(*)::int n from familias.guardian_restrictions`)).rows[0].n === 0, "la familia no lee las restricciones");
  ok((await as(U.pre, `select reason from familias.guardian_restrictions where ended_at is null`)).rows[0]?.reason === "Oficio 123", "Preceptoría ve el motivo");
  const row = async (u, sid, course) => (await as(u, `select * from familias.families_of_course($1) where student_id=$2`, [course, sid])).rows[0]?.guardian_list.find((g) => g.id === luisId);
  const rd = await row(U.dir, k1.id, k1.course_id);
  ok(rd.blocked && rd.level === "none", "al elegir destinatarios figura bloqueado");
  const T = "00000000-0000-0000-0000-000000000046";
  await db.query(`insert into auth.users (id, email) values ($1, 'doc45@x.com')`, [T]);
  await db.exec(`select set_config('request.jwt.claim.sub', '', false);`);
  await sys(`update profiles set role='docente', active=true where id=$1`, [T]);
  await sys(`insert into course_access (user_id, course_id, can_edit) values ($1,$2,true)`, [T, k1.course_id]);
  const rdoc = await row(T, k1.id, k1.course_id);
  ok(rdoc && rdoc.blocked && rdoc.level === null, "la docente ve 'no disponible', no el motivo ni el nivel");
  const inAll = async () => (await sys(`select $1 = any(familias._family_users_of(null)) r`, [L]))[0].r;
  ok(await inAll(), "con otro hijo sigue recibiendo comunicados");
  await set(U.dir, k2.id, luisId, "none");
  ok(!(await inAll()) && !(await sees(L, m2)), "sin comunicación con todos: tampoco comunicados");
  const q = (await as(U.dir, `select familias.queue_invites($1::uuid[], true) r`, [[luisId]])).rows[0].r;
  ok(q.restricted === 1 && q.queued === 0, "y no se lo puede invitar");
  ok((await send(k1.id, null, U.dir)).rows?.[0]?.r, "a la madre se le sigue escribiendo");
  await set(U.dir, k2.id, luisId, "normal");

  // Solo informativo
  await set(U.dir, k1.id, luisId, "info_only");
  ok((await mine(L)).includes(k1.id) && await inAll(), "solo informativo: portal y comunicados");
  ok((await send(k1.id, [luisId])).error, "pero no mensajes individuales");
  const m3 = (await send(k1.id)).rows[0].r;
  ok(!(await sees(L, m3)) && await sees(U.fam, m3), "el mensaje a la familia no le llega");
  const rep = (await sys(`insert into familias.conversations (kind, subject, family_id, student_id, created_by, is_report) values ('direct','Informe de prueba',$1,$2,$3,true) returning id`, [famId, k1.id, U.dir]))[0].id;
  ok(await sees(L, rep) && (await post(L, rep)).error, "ve el informe compartido pero no puede contestar");
  const onlyK1 = await as(L, `select familias.can_post($1) r`, [m3]);
  ok(onlyK1.rows[0].r === false, "ni escribir en esa conversación");

  // Por separado
  await set(U.dir, k1.id, luisId, "separate", "Padres separados");
  const old = (await as(U.dir, `select familias.thread($1) r`, [before])).rows[0].r;
  ok(old.can_post === false && old.block === "shared", "una conversación compartida anterior queda solo de lectura");
  ok((await post(U.fam, before)).error && (await post(U.dir, before)).error, "nadie escribe en ella");
  const n0 = (await ids(k1.id)).length;
  ok(!(await send(k1.id)).error && (await ids(k1.id)).length === n0 + 2, "por separado: se crea una conversación para cada uno");
  const two = (await ids(k1.id)).slice(-2);
  const seenBy = async (u) => (await Promise.all(two.map((c) => sees(u, c)))).filter(Boolean).length;
  ok(await seenBy(U.fam) === 1 && await seenBy(L) === 1, "cada uno ve solo la suya");
  const mineConv = (await sees(L, two[0])) ? two[0] : two[1];
  ok(!(await post(L, mineConv)).error && !(await sees(U.fam, mineConv)), "y la respuesta de uno no la ve el otro");
  const fm = (await as(U.fam, `select familias.start_conversation('Consulta', 'Hola', $1, null, array[$2]::uuid[]) r`, [famId, U.pre])).rows[0]?.r;
  ok(fm && !(await sees(L, fm)) && await sees(U.fam, fm), "lo que escribe la madre no lo ve el padre");
  const title = (await as(U.dir, `select * from familias.inbox('inbox')`)).rows.find((r) => r.id === mineConv)?.title;
  ok(title && title.includes("Luis"), "la bandeja del colegio dice con cuál responsable es");

  // Levantar y vencimiento
  await set(U.dir, k1.id, luisId, "normal");
  ok(await sees(L, before) && (await as(U.dir, `select familias.can_post($1) r`, [before])).rows[0].r === true, "al levantarla vuelve a como estaba");
  await sys(`insert into familias.guardian_restrictions (student_id, guardian_id, level, reason, valid_from, valid_to) values ($1,$2,'none','Vencida','2020-01-01','2020-02-01')`, [k1.id, luisId]);
  ok(await sees(L, before), "una restricción vencida no se aplica");
  ok((await sys(`select count(*)::int n from familias.guardian_restrictions where ended_at is not null`))[0].n >= 4, "queda el historial de restricciones");
  const hist = (await as(U.dir, `select table_name from familias.legajo_history($1)`, [k1.id])).rows;
  ok(hist.some((h) => h.table_name === "guardian_restrictions"), "y figura en el historial del legajo");
  // Cuenta compartida: vale la más estricta.
  await set(U.dir, k1.id, luisId, "none");
  await sys(`update familias.guardians set user_id=$1 where id=$2`, [U.fam, luisId]);
  ok(!(await mine(U.fam)).includes(k1.id), "si comparten cuenta, vale la restricción");
  await sys(`update familias.guardians set user_id=$1 where id=$2`, [L, luisId]);
  await set(U.dir, k1.id, luisId, "normal");
}

// 046: Admisiones
{
  const q = (u, sql, p = []) => as(u, sql, p);
  const ins = async (u, extra = {}) => {
    const r = { cycle: 2028, stage: "primaria", level: 3, last_name: "Nuevo", first_name: "Alumno", ...extra }, k = Object.keys(r);
    return q(u, `insert into familias.admission_applicants (${k}) values (${k.map((_, i) => "$" + (i + 1))}) returning id`, k.map((x) => r[x]));
  };
  const upd = (u, id, set, p = []) => q(u, `update familias.admission_applicants set ${set} where id=$1 returning id`, [id, ...p]);
  const sum = async (u, st, lv) => (await q(u, `select * from familias.admission_summary(2028) where stage=$1 and level=$2`, [st, lv])).rows?.[0];

  ok((await q(U.doc, `select * from familias.admission_applicants`)).rows?.length === 0 && (await ins(U.doc)).error, "admisiones: una docente no ve ni carga");
  ok((await q(U.fam, `select * from familias.admission_applicants`)).rows?.length === 0 && (await ins(U.fam)).error, "una familia tampoco");
  const a = (await ins(U.pre, { dni: "59000111" })).rows?.[0]?.id;
  ok(!!a, "Preceptoría carga una consulta");
  ok((await ins(U.pre, { step: "reserved" })).error, "no se carga directo como reservado");
  ok((await upd(U.pre, a, `resolution='admitted'`)).error, "Preceptoría NO resuelve");
  ok((await upd(U.pre, a, `step='reserved'`)).error, "no se reserva sin admisión");
  ok((await upd(U.dir, a, `resolution='rejected'`)).error, "no admitir exige motivo");
  ok((await upd(U.dir, a, `step='withdrawn'`)).error, "desistir exige motivo");
  ok((await q(U.pre, `select * from familias.admission_private`)).rows?.length === 0 && (await q(U.pre, `insert into familias.admission_private (applicant_id, support_needs) values ($1,'x')`, [a])).error, "las notas confidenciales son solo de Dirección");
  ok(!(await q(U.dir, `insert into familias.admission_private (applicant_id, support_needs) values ($1,'Apoyo en lectura')`, [a])).error, "Dirección las carga");
  ok(!(await q(U.pre, `insert into familias.admission_guardians (applicant_id, last_name, first_name, relation, dni, email) values ($1,'Nuevo','Marta','Madre','39000111','marta@x.com')`, [a])).error, "carga responsables");
  ok((await q(U.pre, `update familias.admission_vacancies set capacity=1`)).rows !== undefined && (await q(U.pre, `insert into familias.admission_vacancies (cycle, stage, level, capacity) values (2028,'primaria',3,50)`)).error, "Preceptoría NO carga cupos");
  ok(!(await q(U.dir, `insert into familias.admission_vacancies (cycle, stage, level, capacity, leaving) values (2028,'primaria',3,60,2)`)).error, "Dirección carga el cupo");
  const j2 = (await sys(`select count(*)::int n from students s join courses c on c.id=s.course_id where s.active and c.stage='primaria' and c.level=2`))[0].n;
  let v = await sum(U.dir, "primaria", 3);
  ok(v.capacity === 60 && v.continuing === Math.max(j2 - 2, 0) && v.free === 60 - v.continuing, "vacantes: siguen los de 2° de hoy menos los que se van");
  await upd(U.dir, a, `step='resolution', resolution='admitted'`);
  ok((await sum(U.dir, "primaria", 3)).admitted === 1, "el admitido sin reservar ocupa vacante");
  ok((await q(U.pre, `select familias.admission_enroll($1,'A')`, [a])).error, "no se matricula sin reserva");
  ok(!(await upd(U.pre, a, `step='reserved'`)).error, "Preceptoría registra la reserva");
  v = await sum(U.dir, "primaria", 3);
  ok(v.reserved === 1 && v.admitted === 0, "pasa a reservada");
  ok((await upd(U.pre, a, `step='enrolled'`)).error, "no se marca matriculado a mano");
  const st = (await q(U.pre, `select familias.admission_enroll($1,'A') r`, [a])).rows?.[0]?.r;
  ok(!!st, "matricula");
  const s = (await sys(`select * from students where id=$1`, [st]))[0];
  ok(s.course_id === "J3A" && s.active === false, "ciclo futuro: queda en J3A como ingresante inactivo");
  const rec = (await sys(`select dni from familias.student_records where student_id=$1`, [st]))[0];
  const gs = await sys(`select g.first_name from familias.guardians g join familias.family_students f on f.family_id=g.family_id where f.student_id=$1`, [st]);
  const hl = (await sys(`select special_needs from familias.student_health where student_id=$1`, [st]))[0];
  ok(rec.dni === "59000111" && gs.length === 1 && gs[0].first_name === "Marta" && hl?.special_needs === "Apoyo en lectura", "crea legajo, familia, responsable y apoyos");
  ok((await sum(U.dir, "primaria", 3)).reserved === 1, "el ingresante inactivo sigue contando");
  ok((await upd(U.dir, a, `step='withdrawn', reason='x'`)).error, "matriculado no vuelve atrás");
  const hist = (await q(U.pre, `select text from familias.admission_log where applicant_id=$1 order by id`, [a])).rows.map((r) => r.text);
  ok(hist[0] === "Consulta cargada" && hist.includes("Pasó a Matriculado"), "queda el historial");
  ok((await q(U.pre, `select familias.admission_activate($1)`, [a])).error && !(await q(U.dir, `select familias.admission_activate($1)`, [a])).error, "solo Dirección activa al ingresante");
  v = await sum(U.dir, "primaria", 3);
  ok((await sys(`select active from students where id=$1`, [st]))[0].active && v.reserved === 0, "activado deja de contar como reserva");
  // Hermano: mismo email de un responsable ya cargado → misma familia.
  const b = (await ins(U.pre, { first_name: "Hermano", level: 1 })).rows[0].id;
  await q(U.pre, `insert into familias.admission_guardians (applicant_id, last_name, first_name, relation, email) values ($1,'Nuevo','Marta','Madre','MARTA@x.com')`, [b]);
  await upd(U.dir, b, `step='resolution', resolution='admitted'`); await upd(U.pre, b, `step='reserved'`);
  const st2 = (await q(U.pre, `select familias.admission_enroll($1,'B') r`, [b])).rows?.[0]?.r;
  const same = await sys(`select count(distinct family_id)::int f, count(*)::int n from familias.family_students where student_id in ($1,$2)`, [st, st2]);
  ok(same[0].f === 1 && same[0].n === 2, "un hermano entra en la misma familia");
  // 061: varios hijos en una consulta
  const kids = [{ stage: "primaria", level: 2, first_name: "Uno", last_name: "Dupla", dni: "50111222", prev_school: "Colegio Norte" }, { stage: "jardin", level: 4, first_name: "Dos", last_name: "Dupla" }];
  const adults = [{ first_name: "Eva", last_name: "Ruiz", relation: "Madre", phone: "11 1", occupation: "Médica", company: "Hospital", address: "Calle 1" }, { first_name: "Juan", last_name: "Dupla", relation: "Padre", phone: "11 2" }];
  const alta = (u) => q(u, `select familias.admission_new(2028, $1::jsonb, $2::jsonb, '{"consent":true}'::jsonb) r`, [JSON.stringify(kids), JSON.stringify(adults)]);
  ok((await alta(U.doc)).error && (await alta(U.fam)).error, "admisiones: docentes y familias no cargan consultas");
  const k = (await alta(U.pre)).rows?.[0]?.r;
  const fam = await sys(`select a.id, a.dni, a.family_group from familias.admission_applicants a where a.last_name = 'Dupla' order by first_name`);
  ok(k && fam.length === 2 && fam[0].family_group && fam[0].family_group === fam[1].family_group && fam[1].dni === "50111222", "admisiones: dos hijos en una consulta quedan vinculados, con su DNI");
  ok((await sys(`select count(*)::int n from familias.admission_guardians where applicant_id in ($1,$2)`, [fam[0].id, fam[1].id]))[0].n === 4, "admisiones: los dos tienen madre y padre");
  const k3 = (await q(U.pre, `select familias.admission_add_sibling($1, '{"stage":"primaria","level":5,"first_name":"Tres","last_name":"Dupla"}'::jsonb) r`, [k])).rows?.[0]?.r;
  ok(k3 && (await sys(`select count(*)::int n from familias.admission_applicants where family_group = $1`, [fam[0].family_group]))[0].n === 3, "admisiones: se agrega otro hermano después");
  ok((await sys(`select prev_school from familias.admission_applicants where last_name = 'Dupla' and first_name = 'Uno'`))[0].prev_school === "Colegio Norte", "admisiones: se guarda el colegio del que viene");
  const matricular = async (id) => { await upd(U.dir, id, `step='resolution', resolution='admitted'`); await upd(U.pre, id, `step='reserved'`); return (await q(U.pre, `select familias.admission_enroll($1,'A') r`, [id])).rows?.[0]?.r; };
  const h1 = await matricular(k), h2 = await matricular(k3);
  ok((await sys(`select count(distinct family_id)::int f from familias.family_students where student_id in ($1,$2)`, [h1, h2]))[0].f === 1, "admisiones: los hermanos entran en la misma familia aunque no haya email");
  const eva = await sys(`select occupation, company, address from familias.guardians where first_name = 'Eva' and last_name = 'Ruiz'`);
  ok(eva.length === 1 && eva[0].occupation === "Médica" && eva[0].company === "Hospital" && eva[0].address === "Calle 1", "admisiones: ocupación, trabajo y domicilio pasan al legajo sin duplicar");

  // Directivo de nivel (D2 = Primaria Castellano): solo su nivel.
  const jd = (await ins(U.dir, { stage: "secundaria", level: 1, first_name: "Sec" })).rows[0].id;
  const seen = (await q(D2, `select stage from familias.admission_applicants`)).rows;
  ok(seen.length > 0 && seen.every((r) => r.stage === "primaria") && (await ins(D2, { stage: "jardin", level: 3 })).error, "el directivo de nivel ve y carga solo su nivel");
  ok((await q(D2, `select * from familias.admission_summary(2028)`)).rows.every((r) => r.stage === "primaria"), "y en vacantes también");
  ok(!(await q(U.dir, `delete from familias.admission_applicants where id=$1 returning id`, [jd])).error, "Dirección borra una consulta");
}

// 047: alcance de comunicados y eventos de un directivo de nivel (D2 = Primaria Castellano)
{
  const send = (u, courses) => as(u, `select familias.send_announcement('Alcance', 'x', $1::text[]) r`, [courses]);
  const aud = async (id) => (await sys(`select audience from familias.conversations where id=$1`, [id]))[0].audience;
  const label = async (a) => (await sys(`select familias._audience_label($1::text[]) l`, [a]))[0].l;
  ok((await as(D2, `select dir_scoped() s`)).rows[0].s === true, "alcance: es directivo de nivel");
  const all = await send(D2, null);
  const a1 = await aud(all.rows?.[0]?.r);
  ok(a1?.length === 12 && a1.every((c) => c.startsWith("J")), "'todo' de un directivo de Primaria = solo Primaria");
  ok(await label(a1) === "Todo Primaria", "se lee 'Todo Primaria'");
  ok((await send(D2, ["J1A", "S1A"])).error && (await send(D2, ["K3A"])).error, "no manda a Secundaria ni a Jardín");
  ok(!(await send(D2, ["J1A"])).error, "a un curso de su nivel sí");
  const gen = await send(U.dir, null);
  ok((await aud(gen.rows?.[0]?.r)) === null && await label(null) === "Todo el colegio", "la dirección general sigue mandando a todo el colegio");
  ok((await as(D2, `select familias.can_post($1) r`, [gen.rows[0].r])).rows[0].r === false, "no agrega mensajes a un comunicado de todo el colegio");
  const ev = (u, a) => as(u, `insert into familias.events (title, starts_at, audience) values ('E', now() + interval '3 days', $1::text[]) returning id, audience`, [a]);
  const e1 = await ev(D2, null);
  ok(e1.rows?.[0]?.audience?.length === 12, "su evento para 'todo' queda en Primaria");
  ok((await ev(D2, ["S1A"])).error, "no crea eventos de Secundaria");
  const eg = (await ev(U.dir, null)).rows[0].id;
  ok((await as(D2, `update familias.events set title='X' where id=$1 returning id`, [eg])).rows?.length === 0
    && (await as(D2, `delete from familias.events where id=$1 returning id`, [eg])).rows?.length === 0, "no edita ni borra eventos de todo el colegio");
  const famSec = (await sys(`insert into familias.families (name) values ('Solo secundaria') returning id`))[0].id;
  ok((await as(D2, `select familias.start_conversation('X', 'Y', $1) r`, [famSec])).error, "no escribe a una familia sin hijos en su nivel");
}

// 050: mail a los responsables que todavía no usan la app
{
  const stu = (await sys(`select id, course_id from students where course_id='J3A' order by full_name limit 1`))[0];
  const fam = (await sys(`insert into familias.families (name) values ('Sin app') returning id`))[0].id;
  await sys(`insert into familias.family_students (family_id, student_id) values ($1, $2)`, [fam, stu.id]);
  const g = async (fn, email) => (await sys(`insert into familias.guardians (family_id, last_name, first_name, relation, email) values ($1, 'Prueba', $2, 'Madre', $3) returning id`, [fam, fn, email]))[0].id;
  const gNo = await g("Nueva", "nueva@ej.com"), gUsa = await g("Usa", "usa@ej.com"), gBloq = await g("Bloqueado", "bloq@ej.com"), gNunca = await g("Nunca", "nunca@ej.com");
  const uUsa = "00000000-0000-0000-0000-0000000000a1", uNunca = "00000000-0000-0000-0000-0000000000a2";
  await sys(`insert into auth.users (id, email, last_sign_in_at) values ($1, 'usa@ej.com', now()), ($2, 'nunca@ej.com', null)`, [uUsa, uNunca]);
  await sys(`insert into profiles (id, email, full_name, role, active) values ($1, 'usa@ej.com', 'Usa', 'familia', true), ($2, 'nunca@ej.com', 'Nunca', 'familia', true) on conflict (id) do update set role = 'familia', active = true, email = excluded.email`, [uUsa, uNunca]);
  await sys(`update familias.guardians set user_id = $1 where id = $2`, [uUsa, gUsa]);
  await sys(`update familias.guardians set user_id = $1 where id = $2`, [uNunca, gNunca]);
  await sys(`insert into familias.guardian_restrictions (student_id, guardian_id, level, reason, valid_from) values ($1, $2, 'none', 'Prueba', current_date - 1)`, [stu.id, gBloq]);
  const mails = async (conv) => (await sys(`select x.guardian_id from familias.noapp_mails x join familias.messages m on m.id = x.message_id where m.conversation_id = $1`, [conv])).map((r) => r.guardian_id);
  const c0 = (await as(U.dir, `select familias.start_conversation('Apagado', 'Hola', $1, $2) r`, [fam, stu.id])).rows?.[0]?.r;
  ok(c0 && (await mails(c0)).length === 0, "sin app: con el interruptor apagado no se encola nada");
  await sys(`update familias.settings set noapp_mail = true where id = 1`);
  const c1 = (await as(U.dir, `select familias.start_conversation('Reunión', 'Hola familia', $1, $2) r`, [fam, stu.id])).rows?.[0]?.r;
  const m1 = await mails(c1);
  ok(m1.includes(gNo) && m1.includes(gNunca), "sin app: se encola para quien no tiene usuario y para quien nunca entró");
  ok(!m1.includes(gUsa), "sin app: NO para quien ya usa la app");
  ok(!m1.includes(gBloq), "sin app: NO para un responsable con 'Sin comunicación'");
  const cS = (await as(U.dir, `select familias.start_conversation('Solo una', 'Hola', $1, $2, '{}', '[]', null, false, array[$3]::uuid[]) r`, [fam, stu.id, gNo])).rows?.[0]?.r;
  ok(JSON.stringify(await mails(cS)) === JSON.stringify([gNo]), "sin app: si el mensaje es solo para un responsable, solo a ese");
  const an = (await as(U.dir, `select familias.send_announcement('Acto', 'Los esperamos', array[$1]::text[]) r`, [stu.course_id])).rows?.[0]?.r;
  const ma = await mails(an);
  ok(ma.includes(gNo) && !ma.includes(gUsa) && !ma.includes(gBloq), "sin app: los comunicados también (respetando restricciones)");
  ok((await as(U.fam, `select count(*)::int n from familias.noapp_mails`)).rows?.[0]?.n === 0 || (await as(U.fam, `select count(*)::int n from familias.noapp_mails`)).error, "sin app: una familia no ve la cola");
  ok((await as(U.dir, `select familias.claim_noapp_mails(5)`)).error, "sin app: solo la función de envío toma mails de la cola");
  const claim = (await sys(`select familias.claim_noapp_mails(50) r`))[0].r;
  const one = claim.mails.find((x) => x.guardian_id === gNo && x.subject === "Reunión");
  ok(one && one.body === "Hola familia" && one.student && one.course, "sin app: el mail lleva el mensaje, el alumno y el curso");
  await sys(`insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a3', 'nueva@ej.com')`);
  await sys(`select familias.noapp_mail_result($1, true, $2)`, [one.id, "00000000-0000-0000-0000-0000000000a3"]);
  ok((await sys(`select user_id from familias.guardians where id = $1`, [gNo]))[0].user_id === "00000000-0000-0000-0000-0000000000a3", "sin app: al mandar el enlace queda vinculado su usuario");
  await sys(`update familias.settings set noapp_mail = false where id = 1`);
}

// 052: comentarios de Dirección en la planificación
{
  // Usuarios nuevos (los de arriba ya cambiaron de rol en otras pruebas).
  const DOC = "00000000-0000-0000-0000-0000000000c1", CON = "00000000-0000-0000-0000-0000000000c2";
  await sys(`insert into auth.users values ($1, 'doc052@x.com'), ($2, 'con052@x.com')`, [DOC, CON]);
  await sys(`update profiles set role = 'docente', active = true, full_name = 'Docente 052' where id = $1`, [DOC]);
  await sys(`update profiles set role = 'consulta', active = true where id = $1`, [CON]);
  await sys(`insert into course_access (user_id, course_id, can_edit, department) values ($1, 'J1A', true, 'en'), ($2, 'J1A', false, 'en')`, [DOC, CON]);
  U.doc = DOC; U.con = CON;
  const add = (u, g, body, parent = null) => as(u, `insert into planificacion.comments (grade, page, x, y, body, parent_id) values ($1, 'Planning|u1|1|0', 40, 300, $2, $3) returning id, author_name, page, created_by`, [g, body, parent]);
  const c1 = await add(U.dir, 1, "Revisar la consigna de la actividad 2");
  ok(c1.rows?.[0]?.id && c1.rows[0].created_by === U.dir, "comentarios: Dirección deja un comentario en la planificación de Junior 1");
  ok((await add(U.doc, 1, "Yo también comento")).error, "comentarios: la docente NO crea comentarios nuevos");
  const seen = async (u) => (await as(u, `select count(*)::int n from planificacion.comments where id = $1`, [c1.rows[0].id])).rows?.[0]?.n;
  ok(await seen(U.doc) === 1 && await seen(U.con) === 1, "comentarios: lo ven la docente del grado y Consulta");
  ok(await seen(U.nad) === 0, "comentarios: alguien sin acceso no lo ve");
  const c3 = await add(U.dir, 3, "Comentario de Junior 3");
  ok((await as(U.doc, `select count(*)::int n from planificacion.comments where id = $1`, [c3.rows?.[0]?.id])).rows?.[0]?.n === 0, "comentarios: la docente NO ve los de un grado que no tiene");
  const r = await as(U.doc, `insert into planificacion.comments (grade, page, body, parent_id) values (5, 'otra', 'Listo, lo cambio', $1) returning grade, page`, [c1.rows[0].id]);
  ok(r.rows?.[0]?.grade === 1 && r.rows[0].page === "Planning|u1|1|0", "comentarios: la docente responde y la respuesta queda en la misma hoja");
  ok((await as(U.doc, `update planificacion.comments set resolved_at = now() where id = $1 returning id`, [c1.rows[0].id])).rows?.length === 0, "comentarios: la docente NO lo marca como resuelto");
  ok((await as(U.dir, `update planificacion.comments set resolved_at = now() where id = $1 returning resolved_by`, [c1.rows[0].id])).rows?.[0]?.resolved_by === U.dir, "comentarios: Dirección lo resuelve");
  ok((await as(U.doc, `update planificacion.comments set body = 'cambiado' where id = $1 returning id`, [c1.rows[0].id])).rows?.length === 0, "comentarios: nadie cambia el texto de otro");
}

// 053: mensajes de familias sin responder (24 h hábiles)
{
  const due = async (t) => (await sys(`select to_char(familias.business_due($1::timestamptz) at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD HH24:MI') d`, [t]))[0].d;
  ok(await due("2027-03-10 10:00-03") === "2027-03-11 10:00", "sin responder: miércoles 10 h vence jueves 10 h");
  ok(await due("2027-03-12 18:00-03") === "2027-03-15 18:00", "sin responder: viernes 18 h vence lunes 18 h (no cuenta el fin de semana)");
  ok(await due("2027-03-13 11:00-03") === "2027-03-16 00:00", "sin responder: un mensaje del sábado empieza a contar el lunes");
  await sys(`insert into familias.days_off (date, reason) values ('2027-03-15', 'Feriado')`);
  ok(await due("2027-03-12 18:00-03") === "2027-03-16 18:00", "sin responder: los días sin clases tampoco cuentan");

  const FAM = "00000000-0000-0000-0000-0000000000d1", DOC2 = "00000000-0000-0000-0000-0000000000d2";
  await sys(`insert into auth.users values ($1, 'fam053@x.com'), ($2, 'doc053@x.com')`, [FAM, DOC2]);
  await sys(`update profiles set role = 'familia', active = true, full_name = 'Madre 053' where id = $1`, [FAM]);
  await sys(`update profiles set role = 'docente', active = true where id = $1`, [DOC2]);
  const fam = (await sys(`insert into familias.families (name) values ('Pérez 053') returning id`))[0].id;
  const conv = async (subject) => {
    const id = (await sys(`insert into familias.conversations (kind, subject, family_id, created_by) values ('direct', $1, $2, $3) returning id`, [subject, fam, U.doc]))[0].id;
    await sys(`insert into familias.conv_staff (conversation_id, user_id) values ($1, $2)`, [id, U.doc]);
    return id;
  };
  const msg = (c, author, at) => sys(`insert into familias.messages (conversation_id, author_id, body, status, send_at) values ($1, $2, 'texto', 'sent', $3)`, [c, author, at]);
  const vieja = await conv("Consulta vieja"), nueva = await conv("Consulta de hoy"), resp = await conv("Ya respondida");
  await msg(vieja, U.dir, "2026-11-02 09:00-03"); await msg(vieja, FAM, "2026-11-02 10:00-03"); await msg(vieja, FAM, "2026-11-03 08:00-03");
  await msg(nueva, FAM, new Date(Date.now() - 60000).toISOString());
  await msg(resp, FAM, "2026-11-02 10:00-03"); await msg(resp, U.doc, "2026-11-02 12:00-03");
  const list = async (u) => (await as(u, `select id, overdue, am_member, waiting_since from familias.unanswered()`)).rows ?? [];
  const doc = await list(U.doc), dir = await list(U.dir);
  const v = doc.find((r) => r.id === vieja);
  ok(v?.overdue === true && new Date(v.waiting_since).toISOString() === new Date("2026-11-02T13:00:00Z").toISOString(), "sin responder: vencida, y espera desde el primer mensaje de la familia sin respuesta");
  ok(doc.find((r) => r.id === nueva)?.overdue === false, "sin responder: la de hoy espera respuesta pero todavía no venció");
  ok(!doc.some((r) => r.id === resp), "sin responder: si el colegio respondió, no aparece");
  ok(dir.some((r) => r.id === vieja && r.am_member === false), "sin responder: Dirección ve todas, aunque no esté copiada");
  ok(!(await list(DOC2)).some((r) => [vieja, nueva].includes(r.id)), "sin responder: un docente que no está en la conversación no la ve");
  ok((await list(FAM)).length === 0, "sin responder: una familia no ve nada");
  await msg(vieja, U.doc, new Date().toISOString());
  ok(!(await list(U.doc)).some((r) => r.id === vieja), "sin responder: al responder deja de estar pendiente");
}

// 054: mensajes marcados para revisar (IA y a mano)
{
  const FAM = "00000000-0000-0000-0000-0000000000e1", OTRO = "00000000-0000-0000-0000-0000000000e2";
  await sys(`insert into auth.users values ($1, 'fam054@x.com'), ($2, 'doc054@x.com')`, [FAM, OTRO]);
  await sys(`update profiles set role = 'familia', active = true, full_name = 'Padre 054' where id = $1`, [FAM]);
  await sys(`update profiles set role = 'docente', active = true where id = $1`, [OTRO]);
  const fam = (await sys(`insert into familias.families (name) values ('Gómez 054') returning id`))[0].id;
  const conv = (await sys(`insert into familias.conversations (kind, subject, family_id, created_by) values ('direct', 'Reclamo', $1, $2) returning id`, [fam, U.doc]))[0].id;
  await sys(`insert into familias.conv_staff (conversation_id, user_id) values ($1, $2)`, [conv, U.doc]);
  const msg = async (author, body, status = "sent") => (await sys(`insert into familias.messages (conversation_id, author_id, body, status, send_at) values ($1, $2, $3, $4, now()) returning id`, [conv, author, body, status]))[0].id;
  const queued = async (id) => (await sys(`select count(*)::int n from familias.moderation_queue where message_id = $1`, [id]))[0].n === 1;

  const m0 = await msg(FAM, "Mensaje con la IA apagada");
  ok(!(await queued(m0)), "marcados: con la IA apagada no se encola nada");
  await sys(`update familias.settings set ai_moderation = true where id = 1`);
  const m1 = await msg(FAM, "Son unos inútiles, ya van a ver");
  const m2 = await msg(U.doc, "Borrador", "draft");
  ok(await queued(m1), "marcados: con la IA prendida, el mensaje enviado entra en la cola");
  ok(!(await queued(m2)), "marcados: los borradores no entran");
  await sys(`update familias.messages set status = 'sent' where id = $1`, [m2]);
  ok(await queued(m2), "marcados: el borrador entra cuando se envía");

  ok((await as(U.dir, `select familias.claim_moderation(5)`)).error, "marcados: desde la app nadie toma la cola (solo la función)");
  ok((await as(U.dir, `select count(*)::int n from familias.moderation_queue`)).rows?.[0]?.n === 0 || (await as(U.dir, `select 1 from familias.moderation_queue`)).error, "marcados: la cola no se ve desde la app");
  const items = (await sys(`select familias.claim_moderation(10) r`))[0].r;
  const it1 = items.find((x) => x.message_id === m1), it2 = items.find((x) => x.message_id === m2);
  ok(it1?.from === "familia" && it2?.from === "colegio" && it1.body.includes("inútiles"), "marcados: a la IA va el texto y si es de una familia o del colegio");
  ok(!JSON.stringify(items).includes("Padre 054") && !JSON.stringify(items).includes("Gómez"), "marcados: a la IA no van nombres");

  await sys(`select familias.moderation_result($1, true, true, 'amenaza', 'alta', 'Amenaza velada al personal')`, [m1]);
  await sys(`select familias.moderation_result($1, true, false)`, [m2]);
  const seen = async (u) => (await as(u, `select count(*)::int n from familias.message_flags where message_id = $1`, [m1])).rows?.[0]?.n;
  ok(await seen(U.dir) === 1, "marcados: Dirección ve lo que marcó la IA");
  ok(await seen(U.doc) === 0, "marcados: la docente no ve las marcas de la IA");
  ok((await sys(`select count(*)::int n from familias.message_flags where message_id = $1`, [m2]))[0].n === 0, "marcados: si la IA no encuentra nada, no se marca");

  const mf = await as(U.doc, `select familias.flag_message($1, 'El tono me preocupa') r`, [m2]);
  ok(!mf.error && mf.rows?.[0]?.r, "marcados: la docente de la conversación marca un mensaje a mano");
  ok((await as(U.doc, `select count(*)::int n from familias.message_flags where source = 'manual'`)).rows?.[0]?.n === 1, "marcados: la docente ve la marca que hizo");
  ok((await as(OTRO, `select familias.flag_message($1, 'x')`, [m2])).error, "marcados: un docente que no está en la conversación no puede marcar");
  ok((await as(FAM, `select familias.flag_message($1, 'x')`, [m2])).error, "marcados: una familia no puede marcar");

  const fid = (await sys(`select id from familias.message_flags where message_id = $1`, [m1]))[0].id;
  ok((await as(U.doc, `select familias.review_flag($1, 'sin_problema')`, [fid])).error, "marcados: la docente no revisa marcas");
  ok(!(await as(U.dir, `select familias.review_flag($1, 'seguimiento', 'Hablar con la familia')`, [fid])).error, "marcados: Dirección la revisa");
  const lst = (await as(U.dir, `select * from familias.flagged_messages(true)`)).rows ?? [];
  const row = lst.find((r) => r.id === fid);
  ok(row?.status === "seguimiento" && row.reviewed_by_name && row.from_family === true && row.title === "Familia Gómez 054", "marcados: el panel de Dirección muestra estado, quién revisó y de qué familia es");
  ok((await as(U.dir, `select count(*)::int n from familias.flagged_messages(false) where id = $1`, [fid])).rows?.[0]?.n === 1, "seguimiento: sigue en la lista mientras está abierto");
  ok((await as(U.doc, `select familias.add_flag_note($1, 'x')`, [fid])).error, "seguimiento: la docente no escribe notas");
  ok(!(await as(U.dir, `select familias.add_flag_note($1, 'Llamé a la familia')`, [fid])).error, "seguimiento: Dirección agrega una nota");
  ok((await as(U.dir, `select count(*)::int n from familias.flag_notes where flag_id = $1`, [fid])).rows?.[0]?.n === 1 && (await as(U.doc, `select count(*)::int n from familias.flag_notes`)).rows?.[0]?.n === 0, "seguimiento: las notas las ve solo Dirección");
  ok(!(await as(U.dir, `select familias.review_flag($1, 'cerrado', 'Quedó aclarado')`, [fid])).error, "seguimiento: se cierra");
  ok((await as(U.dir, `select count(*)::int n from familias.flagged_messages(false) where id = $1`, [fid])).rows?.[0]?.n === 0, "marcados: lo cerrado sale de la lista");
  ok((await as(U.dir, `select familias.add_flag_note($1, 'tarde')`, [fid])).error, "seguimiento: cerrado no admite notas");
  ok(((await as(U.doc, `select * from familias.flagged_messages(true)`)).rows ?? []).length === 0, "marcados: el panel es solo de Dirección");
  // 059: sumar destinatarios
  const cid = (await sys(`select conversation_id from familias.messages where id = $1`, [m2]))[0].conversation_id;
  const ve = async (u) => (await as(u, `select familias.can_see_conversation($1) v`, [cid])).rows?.[0]?.v;
  ok(await ve(OTRO) === false, "destinatarios: antes de agregarlo no ve la conversación");
  ok((await as(OTRO, `select familias.add_staff($1, array[$2]::uuid[])`, [cid, OTRO])).error, "destinatarios: nadie se agrega solo a una conversación que no ve");
  ok((await as(FAM, `select familias.add_staff($1, array[$2]::uuid[])`, [cid, OTRO])).error, "destinatarios: una familia no agrega personal");
  ok((await as(U.doc, `select familias.add_staff($1, array[$2, $3]::uuid[]) n`, [cid, OTRO, FAM])).rows?.[0]?.n === 1, "destinatarios: la docente agrega a alguien del colegio (una familia no entra como personal)");
  ok(await ve(OTRO) === true && (await as(OTRO, `select jsonb_array_length(familias.thread($1)->'messages') n`, [cid])).rows?.[0]?.n >= 2, "destinatarios: quien se agregó ve todo el hilo");
  // 060: marcar como no leído
  const unread = async (u) => (await as(u, `select unread from familias.inbox('inbox') where id = $1`, [cid])).rows?.[0]?.unread;
  await as(U.doc, `select familias.mark_read($1)`, [cid]);
  const antes = (await sys(`select read_at from familias.conv_reads where conversation_id = $1 and user_id = $2`, [cid, U.doc]))[0].read_at;
  ok(await unread(U.doc) === 0 && !(await as(U.doc, `select familias.mark_unread($1)`, [cid])).error && await unread(U.doc) === 1, "no leído: vuelve a figurar sin leer");
  ok(String((await sys(`select read_at from familias.conv_reads where conversation_id = $1 and user_id = $2`, [cid, U.doc]))[0].read_at) === String(antes), "no leído: no cambia el «Leído por»");
  await as(U.doc, `select familias.mark_read($1)`, [cid]);
  ok(await unread(U.doc) === 0, "no leído: al abrirla se apaga la marca");
  ok((await as(U.nad, `select familias.mark_unread($1)`, [cid])).error, "no leído: quien no ve la conversación no puede");

  // 056: riesgo legal o institucional
  const m3 = await msg(FAM, "Ya consulté con mi abogado y les voy a mandar una carta documento.");
  await sys(`select familias.claim_moderation(10)`);
  await sys(`select familias.moderation_result($1, true, true, 'riesgo_legal', 'alta', 'Anuncia una carta documento y consulta con un abogado')`, [m3]);
  ok((await sys(`select category from familias.message_flags where message_id = $1`, [m3]))[0]?.category === "riesgo_legal", "marcados: se guarda la categoría riesgo legal");
  await sys(`update familias.settings set ai_moderation = false where id = 1`);
}

// 057: ciclo lectivo y fechas de los trimestres
{
  const set = (u, sql) => as(u, `update familias.settings set ${sql} where id = 1 returning 1`);
  ok((await sys(`select school_year from familias.settings`))[0].school_year === 2027, "ciclo: arranca en 2027");
  ok((await as(U.doc, `select school_year, t1_start from familias.settings`)).rows?.length === 1, "ciclo: un docente lo puede leer");
  ok((await set(U.pre, `school_year = 2028`)).rows?.length === 0, "ciclo: Preceptoría NO lo cambia");
  ok((await set(U.dir, `school_year = 2027, t1_start = '2027-03-01', t1_end = '2027-05-28', t2_start = '2027-05-31', t2_end = '2027-09-03', t3_start = '2027-09-06', t3_end = '2027-12-10'`)).rows?.length === 1, "ciclo: Dirección carga las fechas");
  ok((await set(U.dir, `t2_start = '2027-05-20'`)).error, "ciclo: el 2.º trimestre no puede empezar antes de que termine el 1.º");
  ok((await set(U.dir, `t3_end = null`)).error, "ciclo: un trimestre no puede quedar con una sola fecha");
  ok((await set(U.dir, `t1_end = '2027-02-01'`)).error, "ciclo: la fecha final no puede ser anterior a la inicial");
}

// 058: Cambridge Exams
{
  const sel = (u) => as(u, `select year from cambridge_cohorts order by year`);
  ok((await sel(U.dir)).rows?.map((r) => r.year).join(",") === "2026,2027", "cambridge: arranca con las cohortes 2026 y 2027");
  ok((await sel(U.con)).rows?.length === 2, "cambridge: consulta la puede leer");
  ok((await sel(U.pre)).rows?.length === 0, "cambridge: Preceptoría no la ve");
  ok((await sel(U.nad)).rows?.length === 0, "cambridge: usuario sin rol no la ve");
  const upd = await as(U.doc, `update cambridge_cohorts set data = data || '{"note":"x"}' where year = '2027' returning updated_by`);
  ok(upd.rows?.[0]?.updated_by === U.doc, "cambridge: la docente guarda y queda registrado quién");
  ok((await as(U.con, `update cambridge_cohorts set data = '{}' where year = '2027' returning 1`)).rows?.length === 0, "cambridge: consulta NO puede guardar");
  ok(!(await as(U.dir, `insert into cambridge_cohorts (year) values ('2028')`)).error, "cambridge: Dirección crea una cohorte");
  ok((await as(U.dir, `insert into cambridge_cohorts (year) values ('28')`)).error, "cambridge: el año tiene que tener 4 cifras");
  const up = (u, name) => as(u, `insert into storage.objects (bucket_id, name) values ('cambridge', $1) returning 1`, [name]);
  ok(!(await up(U.doc, "papers/abc/listening.pdf")).error, "cambridge: la docente sube material de mocks");
  ok((await up(U.doc, "oficial/starters-v1-listening.pdf")).error, "cambridge: la docente NO sube materiales oficiales");
  ok(!(await up(U.dir, "oficial/starters-v1-listening.pdf")).error, "cambridge: Dirección sube materiales oficiales");
  ok((await up(U.con, "papers/x/a.pdf")).error, "cambridge: consulta NO sube archivos");
  ok((await as(U.con, `select count(*)::int n from storage.objects where bucket_id = 'cambridge'`)).rows?.[0]?.n === 2, "cambridge: consulta ve los archivos");
  ok((await as(U.pre, `select count(*)::int n from storage.objects where bucket_id = 'cambridge'`)).rows?.[0]?.n === 0, "cambridge: Preceptoría no ve los archivos");
}

console.log(fails ? `\n${fails} FALLAS` : "\nTodo OK");
process.exit(fails ? 1 : 0);
