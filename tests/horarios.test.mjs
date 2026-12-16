// Pruebas de la migración 074 (Horarios): permisos, choques y publicación. Uso: node horarios.test.mjs ..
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
grant usage on schema storage to authenticated, anon; grant select, insert, update, delete on storage.objects to authenticated, anon;
`);
// Solo lo necesario: base (001–002), auditoría (011), niveles de cursos (035), secciones (025) y 074.
for (const f of ["001_esquema", "002_permisos", "011_planificacion", "025_super_admin", "035_niveles_cursos", "074_horarios", "075_horarios_docente_cursos"]) {
  try { await db.exec(readFileSync(`${P}/supabase/migrations/${f}.sql`, "utf8")); }
  catch (e) { console.log("ERROR en " + f + ": " + e.message); process.exit(1); }
}
const U = { dir: "00000000-0000-0000-0000-000000000001", doc: "00000000-0000-0000-0000-000000000002", doc2: "00000000-0000-0000-0000-000000000003", fam: "00000000-0000-0000-0000-000000000004" };
for (const [k, id] of Object.entries(U)) await db.query(`insert into auth.users values ($1, $2)`, [id, k + "@x.com"]);
await db.exec(`update profiles set role='direccion', active=true where id='${U.dir}';
  update profiles set role='docente', active=true where id in ('${U.doc}','${U.doc2}');`);
async function as(user, sql) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false); set role ${user ? "authenticated" : "anon"};`);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { error: e.message }; } finally { await db.exec(`reset role;`); }
}
const one = async (u, sql) => { const r = await as(u, sql); if (r.error) console.log("   ↳ " + r.error); return r.rows?.[0]; };

// Catálogos y campana (Dirección)
ok(!(await as(U.dir, `insert into hor_materias (nombre) values ('Matemática'), ('Lengua'), ('Ed. Física')`)).error, "Dirección carga materias");
ok((await as(U.doc, `insert into hor_materias (nombre) values ('X')`)).error, "docente NO carga materias");
const c = await one(U.dir, `insert into hor_campanas (anio, stage) values (2027, null) returning id`);
ok(!(await as(U.dir, `insert into hor_bloques (campana_id, orden, tipo, modulo, inicio, fin) values
  (${c.id},1,'modulo',1,'08:00','08:40'), (${c.id},2,'modulo',2,'08:40','09:20'), (${c.id},3,'recreo',null,'09:20','09:35'), (${c.id},4,'modulo',3,'09:35','10:15')`)).error, "Dirección carga la campana general");
// Secundaria con otra campana: el módulo 1 va de 08:20 a 09:00 (se superpone con el 1 y el 2 de la general)
const cs = await one(U.dir, `insert into hor_campanas (anio, stage) values (2027, 'secundaria') returning id`);
await as(U.dir, `insert into hor_bloques (campana_id, orden, tipo, modulo, inicio, fin) values (${cs.id},1,'modulo',1,'08:20','09:00'), (${cs.id},2,'modulo',2,'09:00','09:40')`);
const d1 = await one(U.dir, `insert into hor_docentes (nombre, user_id) values ('Ana', '${U.doc}') returning id`);
const d2 = await one(U.dir, `insert into hor_docentes (nombre, user_id) values ('Beto', '${U.doc2}') returning id`);
const sec = (await one(U.dir, `select id from courses where stage='secundaria' order by id limit 1`))?.id;
ok(!!sec, "hay un curso de Secundaria para probar (" + sec + ")");
const a1 = await one(U.dir, `insert into hor_asignaciones (anio, course_id, materia_id, docente_id, horas_semana) values (2027,'J1A',(select id from hor_materias where nombre='Matemática'),${d1.id},4) returning id`);
const a2 = await one(U.dir, `insert into hor_asignaciones (anio, course_id, materia_id, docente_id, horas_semana) values (2027,'J2A',(select id from hor_materias where nombre='Lengua'),${d1.id},4) returning id`);
const a3 = await one(U.dir, `insert into hor_asignaciones (anio, course_id, materia_id, docente_id, horas_semana) values (2027,'${sec}',(select id from hor_materias where nombre='Lengua'),${d1.id},2) returning id`);
const a4 = await one(U.dir, `insert into hor_asignaciones (anio, course_id, materia_id, docente_id, horas_semana, tipo_aula) values (2027,'J2A',(select id from hor_materias where nombre='Ed. Física'),${d2.id},2,'gimnasio') returning id`);
ok(a1 && a2 && a3 && a4, "Dirección arma el plan de estudios");

// Borrador
const v = (await one(U.dir, `select public.hor_borrador(2027) v`)).v;
ok(!!v, "Dirección crea el borrador");
ok((await as(U.doc, `select public.hor_borrador(2027)`)).error, "docente NO crea borradores");
const put = (u, a, curso, doc, dia, m, aula = "null") => as(u, `insert into hor_clases (version_id, asignacion_id, course_id, docente_id, aula_id, dia, modulo) values (${v}, ${a}, '${curso}', ${doc}, ${aula}, ${dia}, ${m})`);
ok(!(await put(U.dir, a1.id, "J1A", d1.id, 1, 1)).error, "ubica Matemática J1A lunes 1°");
ok((await put(U.dir, a2.id, "J1A", d1.id, 1, 1)).error, "choque de curso: J1A ya tiene clase lunes 1°");
ok((await put(U.dir, a2.id, "J2A", d1.id, 1, 1)).error, "choque de docente: Ana ya da clase lunes 1°");
ok((await put(U.dir, a3.id, sec, d1.id, 1, 1)).error, "choque por hora entre niveles: Secundaria 1° (08:20) pisa Primaria 1° (08:00–08:40)");
ok(!(await put(U.dir, a3.id, sec, d1.id, 1, 2)).error, "Secundaria 2° (09:00) no pisa: se ubica");
ok((await put(U.dir, a2.id, "J2A", d1.id, 1, 2)).error, "Primaria 2° (08:40–09:20) pisa Secundaria 2° (09:00): rechazado");
ok((await put(U.dir, a1.id, "J1A", d1.id, 1, 9)).error, "módulo inexistente rechazado");
const gim = (await one(U.dir, `select id from hor_aulas where tipo='gimnasio'`)).id;
await as(U.dir, `update hor_aulas set capacidad_simultanea=1 where id=${gim}`);
ok(!(await put(U.dir, a4.id, "J2A", d2.id, 2, 1, gim)).error, "Ed. Física en el gimnasio");
const a5 = await one(U.dir, `insert into hor_asignaciones (anio, course_id, materia_id, horas_semana, tipo_aula) values (2027,'J3A',(select id from hor_materias where nombre='Ed. Física'),2,'gimnasio') returning id`);
ok((await put(U.dir, a5.id, "J3A", "null", 2, 1, gim)).error, "gimnasio con capacidad 1 ya ocupado: rechazado");
ok((await put(U.doc, a1.id, "J1A", d1.id, 3, 1)).error, "docente NO ubica clases");

// Visibilidad: el borrador no se ve hasta publicar
ok((await one(U.doc, `select count(*)::int n from hor_clases`)).n === 0, "docente no ve el borrador");
ok((await as(U.doc, `select public.hor_publicar(2027, null)`)).error, "docente NO publica");
const pub = (await one(U.dir, `select public.hor_publicar(2027, 'primera') p`)).p;
ok(!!pub, "Dirección publica");
ok((await one(U.doc, `select count(*)::int n from hor_clases`)).n === 3, "docente ve las 3 clases publicadas");
ok((await one(U.dir, `select count(*)::int n from hor_clases where version_id=${v}`)).n === 3, "el borrador sigue para editar");
ok((await as(U.dir, `delete from hor_clases where version_id=${pub}`)).error, "lo publicado no se toca a mano");
ok((await one(U.dir, `select count(*)::int n from hor_cursos(2027)`)).n > 0 && (await one(U.doc, `select count(*)::int n from hor_cursos(2027)`)).n > 1, "docente ve la lista de cursos para la grilla");
// 075: cada docente ve solo sus cursos
ok((await one(U.doc2, `select string_agg(id, ',') l from hor_cursos(2027)`)).l === "J2A", "Beto solo ve su curso (J2A) en la lista");
ok((await one(U.doc2, `select count(*)::int n from hor_clases where course_id <> 'J2A'`)).n === 0, "Beto no ve clases de otros cursos");
ok((await one(U.doc2, `select count(*)::int n from hor_asignaciones where course_id <> 'J2A'`)).n === 0, "Beto no ve el plan de otros cursos");
ok((await one(U.doc2, `select count(*)::int n from hor_clases where course_id = 'J2A'`)).n > 0, "Beto ve el horario completo de J2A");
ok((await one(U.fam, `select count(*)::int n from hor_cursos(2027)`)).n === 0, "usuario sin rol no ve cursos");
ok((await one(U.fam, `select count(*)::int n from hor_clases`)).n === 0, "usuario sin rol no ve el horario");

// Disponibilidad
ok(!(await as(U.doc, `insert into hor_disponibilidad (docente_id, anio, stage, dia, modulo, tipo) values (${d1.id}, 2027, 'primaria', 5, 3, 'bloqueo')`)).error, "docente carga su propia disponibilidad");
ok((await as(U.doc, `insert into hor_disponibilidad (docente_id, anio, stage, dia, modulo, tipo) values (${d2.id}, 2027, 'primaria', 5, 3, 'bloqueo')`)).error, "docente NO carga la de otro");
ok((await one(U.doc2, `select count(*)::int n from hor_disponibilidad`)).n === 0, "docente no ve la disponibilidad de otro");

// Segunda publicación archiva la anterior; descartar vuelve al publicado
await as(U.dir, `delete from hor_clases where version_id=${v} and asignacion_id=${a4.id}`);
const pub2 = (await one(U.dir, `select public.hor_publicar(2027, null) p`)).p;
ok((await one(U.dir, `select estado from hor_versiones where id=${pub}`)).estado === "archivado", "la publicación anterior queda archivada");
ok((await one(U.doc, `select count(*)::int n from hor_clases`)).n === 2, "el personal ve solo la última publicada");
await as(U.dir, `delete from hor_clases where version_id=${v}`);
const v2 = (await one(U.dir, `select public.hor_descartar_borrador(2027) v`)).v;
ok((await one(U.dir, `select count(*)::int n from hor_clases where version_id=${v2}`)).n === 2, "descartar el borrador lo vuelve al publicado");
// Borrar una materia del plan borra sus clases también en lo publicado (cascada permitida)
ok(!(await as(U.dir, `delete from hor_asignaciones where id=${a3.id}`)).error, "quitar una materia del plan con horario publicado");
ok(!(await as(U.dir, `delete from hor_docentes where id=${d2.id}`)).error, "eliminar un docente con clases publicadas");
ok((await one(U.dir, `select count(*)::int n from audit_log where table_name like 'hor_%'`)).n > 0, "los cambios quedan en el registro");

console.log(fails ? `\n${fails} FALLAS` : "\nTodo OK");
process.exit(fails ? 1 : 0);
