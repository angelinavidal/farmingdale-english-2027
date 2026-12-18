# Farmingdale – English Assessment & Tracking System 2027

Sistema de notas de Inglés para Junior 1 a Junior 6 (A y B): evaluaciones cotidianas, notas trimestrales por materia y nota oficial de Inglés para el boletín.

- **App**: página web estática (`app/`), publicada en GitHub Pages.
- **Base de datos y login**: Supabase (cuenta de Farmingdale). Los permisos se aplican en la base (Row Level Security), no solo en la pantalla.
- **La matrícula no va al repositorio.** Los CSV y el SQL de alumnos están en `datos/` (excluida por `.gitignore`) y se cargan solo en Supabase.

## Dónde está instalado (desde el 28/11/2026)

| Qué | Dónde |
|---|---|
| Página | https://app.nexogestor.com.ar/ |
| Código | https://github.com/angelinavidal/farmingdale-english-2027 (público, solo código) |
| Base de datos | Supabase, organización **Farmingdale**, proyecto `farmingdale-english-2027` (São Paulo, plan gratuito) |
| Matrícula | 331 alumnos cargados en Supabase. Sin notas al inicio. |
| Dirección | 2 usuarios con rol Dirección |

Mails (invitaciones y cambio de contraseña): SMTP de Donweb, servidor `c151.ferozo.com:465`, remitente en `turderapropiedades.com.ar`; límite 30 mails por hora (Authentication → Rate Limits).

Pendiente: invitar al resto de las docentes y asignarles sus cursos desde Administración.

## Estructura

| Carpeta | Contenido |
|---|---|
| `app/` | La app: `index.html`, `app.js`, `styles.css`, `config.js` (URL y clave pública de Supabase) |
| `supabase/migrations/` | `001_esquema.sql` (tablas, auditoría, vistas, cursos y materias) · `002_permisos.sql` (RLS) · `003_alertas.sql` (alertas de notas ≤ 6) · `004_nota_trimestral_automatica.sql` (nota trimestral = promedio) · `005_practicas_por_items.sql` (Prácticas autónomas por ítems) |
| `supabase/migrations/011_planificacion.sql` | Planificación (aplicada), en el esquema aparte `planificacion`: una planificación por grado (J1 compartida entre A y B), unidades, semanas, horario anual por grado, entregas con hora del servidor, revisión y aprobación por día de Dirección, impresión (la docente marca qué imágenes JPG y PDF se imprimen y cuántas copias; el rol nuevo **Impresión** ve solo esa lista de los días aprobados y marca lo impreso) y el bucket privado `planificacion-adjuntos` (solo JPG y PDF). Hay que volver a publicar la función `admin-users` para poder invitar usuarios con rol Impresión. Después de aplicarla: exponer el esquema `planificacion` en la API. La aplicación de planificación está en `app/planificacion.html` y se publica con el resto de la app (antes se subía a mano a Storage). |
| `supabase/migrations/012_recuperatorio.sql` | Recuperatorio: columna `recovery_score` en las notas de evaluación. Solo se carga si la nota original es menor que 7; la original queda guardada y para la nota trimestral cuenta solo la del recuperatorio. |
| `supabase/migrations/013_practicas_dos_temas.sql` | Prácticas autónomas con Tema 1 y Tema 2: cada tema tiene sus ítems y puntajes, a cada alumno se le asigna un tema (`assessment_scores.theme`) y su nota sale de los ítems de ese tema. Sin tema asignado no hay nota. |
| `supabase/migrations/014_familias.sql` | **Families & Attendance**, en el esquema aparte `familias`: rol nuevo **Preceptoría** (ve todos los cursos y alumnos, no las notas), asistencia del día completo (solo excepciones: Ausente, Tarde, Retiro; días sin clase; cómputo de faltas y límite anual configurables por Dirección), familias con padres y tutores (importación desde Excel con vista previa, hermanos agrupados), contactos de urgencia para docentes (sin DNI, email ni dirección) e informes mensuales por alumno con flujo de aprobación de Dirección y foto de notas y asistencia al aprobar. Después de aplicarla: exponer el esquema `familias` en la API y volver a publicar `admin-users`. |
| `supabase/migrations/015_envio_informes.sql` | **Envío de informes por mail**: cola de mails (`familias.email_queue`), encolar un informe, un curso o el mes (solo aprobados, a los tutores con email y "Recibe informes", sin repetir), cancelar y reintentar, envío automático mensual opcional y límite diario. El primer envío marca el informe como entregado. |
| `supabase/migrations/016_envio_cron.sql` | Solo en Supabase (pg_cron, pg_net, Vault): cada 10 minutos manda la cola si hay pendientes; todos los días a las 9 revisa el envío automático del mes. |
| `supabase/functions/send-report-emails/` | Arma y manda cada mail (Brevo o Resend). Se publica con `verify_jwt = false` (se autentica sola). Secrets: `MAIL_PROVIDER` (`brevo` o `resend`), `MAIL_API_KEY`, `MAIL_FROM_EMAIL` (remitente verificado en el proveedor). |
| `supabase/migrations/017_portal_familias.sql` | **Portal de familias** (paso 1 del reemplazo de Fidu): rol **Familia** vinculado al tutor (`guardians.user_id`), cada familia ve solo a sus hijos (asistencia, informes aprobados sin la observación interna, días sin clase); invitaciones en cola con límite por hora. |
| `supabase/migrations/018_portal_cron.sql` | Solo en Supabase (requiere 016): cada 10 minutos manda las invitaciones pendientes. |
| `supabase/functions/family-invites/` | Manda las invitaciones (Supabase Auth): cuenta nueva o reenvío de acceso; no usa emails de usuarios del colegio. Se publica con `verify_jwt = false`. |
| `supabase/migrations/019_mensajes.sql` | **Mensajes, comunicados y calendario** (paso 2 del reemplazo de Fidu): conversaciones colegio–familia (Dirección y Preceptoría con cualquier familia, cada docente con las de sus cursos, la familia con el colegio o las docentes de sus hijos), comunicados a todo el colegio o a cursos (sin respuesta en grupo), borradores, programados, leído, adjuntos en el bucket privado `familias-adjuntos` (y el informe o la asistencia de un alumno), eventos del calendario por curso y avisos por mail. Todo por funciones con permisos en la base. |
| `supabase/migrations/020_mensajes_cron.sql` | Solo en Supabase (requiere 016): publica los programados, recordatorio de eventos del día siguiente y manda los avisos con `send-report-emails`. |
| `supabase/migrations/022_modificaciones_dic.sql` | Modificaciones del 02/12/2026: **Tema 2 automático** (Dirección marca alumnos "configurados" en Alumnos; en los exámenes con dos temas hacen el Tema 2 y la docente no lo puede cambiar); **mensajes con destinatarios** (cada conversación la ven solo los destinatarios elegidos —personal del colegio y/o una familia— y Dirección, que puede filtrar "solo donde me copiaron"; mensajes internos entre el personal); **todo por mensajes** (informes aprobados, envío mensual automático, eventos nuevos y recordatorios llegan como mensaje o comunicado: el único mail es la invitación de los padres); **exportar mensajes** (Dirección, CSV e impresión); **contraseña provisoria** para usuarios creados por Dirección. `022b` (solo Supabase): permiso de `admin-users` para vincular familias. |
| `supabase/migrations/025_super_admin.sql` | **Super Administrador**: tarjeta propia donde tilda qué secciones ven los demás (solo oculta pantallas; los permisos de datos siguen siendo los de cada rol). Se nombra a mano en SQL Editor (ver el encabezado del archivo). Hay que volver a publicar `admin-users`. |
| `supabase/migrations/026_legajos.sql` | **Legajos de alumnos** (`app/legajos.js`), reemplazan la pestaña Familias: datos personales, responsables con roles por alumno, autorizados a retirar, salud, documentos (bucket privado `legajos`), académico, historial, % completo y revisión (Borrador → En revisión → Aprobado / Observado). Salud y documentos: solo Dirección y Preceptoría. |
| `supabase/migrations/058_cambridge.sql` | **Cambridge Exams**, solapa de Student Assessment & Progress (`app/cambridge.html` en un iframe, puente `window.CAMB` en `app.js`): la app de Coordinación de Inglés que antes era un HTML suelto. Cada cohorte (2026, 2027…) es una fila de `cambridge_cohorts` con todo en JSON (agenda, mocks, alumnos, resultados, asistencia, comunicaciones, materiales); si dos personas guardan a la vez, la segunda recibe aviso y se recarga. Bucket privado `cambridge`: `oficial/` (muestras de Cambridge, las sube Dirección desde el panel de Storage; los archivos están en `Cambridge exams/materiales/`, fuera de git) y `papers/` (material de los mocks que cargan las docentes). Leen Dirección, docentes y Consulta; escriben Dirección y docentes. No aparece en Castellano. |
| `supabase/migrations/074_horarios.sql` | **Horarios** (`app/horarios.js`, tarjeta propia en Colegio), basado en `Horarios/schema.sql` (fuera de git). Tablas `hor_*`: aulas (con capacidad simultánea) y aula propia de cada curso, materias con color, docentes (vinculados o no a un usuario, con máximos de módulos por día/semana y de días), campana horaria general y por nivel (módulos, recreos, almuerzo, días), disponibilidad del docente (solo excepciones: *no puede* = bloqueo duro, *prefiere evitar* = blando), plan de estudios (módulos por semana, dobles, aula, máximo por día, pareja pedagógica) y versiones (borrador / publicado / archivado). La base impide choques de curso, de docente **por hora** (Primaria y Secundaria pueden tener campanas distintas) y de capacidad del aula; lo publicado solo se cambia publicando de nuevo. **Armar automáticamente** (en el navegador) ubica lo pendiente sin tocar lo ya puesto, respetando bloqueos, máximos, dobles y aulas, y prueba cientos de órdenes para evitar las preferencias. Dirección arma y publica; el resto del personal ve lo publicado (por curso, docente o aula) y cada docente carga *Mi disponibilidad*. Pruebas: `node tests/horarios.test.mjs ..`; simulador: `tests/preview.html` (con `?hor=nuevo` o `?hor=vacio`). |
| `supabase/migrations/075_horarios_docente_cursos.sql` | **Horarios: el docente ve solo sus cursos** (`hor_ve_curso`): la lista de cursos, el plan y las clases publicadas se limitan a los cursos donde tiene alguna materia (como docente o pareja pedagógica). Dirección y el resto del personal siguen viendo todo. |
| `supabase/migrations/085_publicaciones.sql` | **Publicaciones** (`app/publicaciones.js`, pestaña de Mensajes y botón Noticias en el portal): muro de noticias como el de Fidu. Dirección y Preceptoría publican para todo el colegio, un nivel o cursos (el directivo de nivel, solo su nivel); cada docente, para sus cursos. Título, texto, hasta 10 fotos o PDF, programadas, fijadas, comentarios opcionales. Las familias ven lo de los cursos de sus hijos, dan me gusta, comentan y guardan. Sin mail. Todo por funciones; las tablas no se leen directo. |
| `supabase/functions/admin-users/` | Función para que Dirección invite, desactive usuarios y envíe cambio de contraseña |
| `datos/` | **Privado, no se sube a GitHub.** `csv/` = los 12 CSV originales sin tocar · `carga_alumnos_2027.sql` |
| `scripts/generar_carga_alumnos.py` | Regenera `datos/carga_alumnos_2027.sql` desde los CSV |
| `tests/` | Pruebas de permisos (`npm test`) y simulador local de la interfaz (`preview.html`) |

## Qué hace

- **Vista general**: alumnos del curso × 6 materias del trimestre elegido + **Nota oficial de Inglés** = (Oral Work + Use of English + Reading + Writing) ÷ 4. Solo se calcula con las 4 notas cargadas; si falta alguna muestra "3/4". Literature y Working Habits se ven pero no promedian. Exporta a CSV (Excel) e imprime.
- **Evaluaciones**: cada evaluación tiene curso, materia, trimestre, fecha, **nombre libre**, nota (1–10, admite decimales) y observación por alumno. Filtros por materia y trimestre.
- **Prácticas autónomas por ítems** (Use of English y Literature): la docente arma la planilla con la cantidad de ítems y los puntos que vale cada uno (el total es la suma, distinto en cada práctica). Carga los puntos de cada alumno por ítem y el sistema calcula la nota: puntos obtenidos ÷ total × 10, con 2 decimales y mínimo 1 (ej. 30/36 → 8,33). Solo se calcula cuando están todos los ítems.
- **Notas trimestrales**: automáticas. Cada nota es el promedio de todas las evaluaciones del trimestre en esa materia (en Use of English y Literature, incluidas las Prácticas autónomas) y se recalcula sola al cargar, corregir o borrar una evaluación. Nadie la puede cargar a mano. La pestaña muestra, por materia, todas las notas de las evaluaciones del trimestre y el promedio.
- **Report Cards**: por materia y trimestre, la docente marca cada descriptor del boletín con C / U / S / N (Consistently, Usually, Sometimes, Not yet), con "completar vacíos" para ir rápido. La fila de cada materia muestra su nota trimestral automática. Vista por alumno igual al formato del colegio, lista para imprimir. **Consolidado del curso**: todos los alumnos × todos los descriptores del trimestre con la nota de cada materia, faltantes por columna, exportación a Excel e impresión de todos los Report Cards (uno por hoja).
- **Alumnos**: listado "Apellido, Nombre". Dirección puede agregar o dar de baja (las notas se conservan).
- **Alertas** (solo Dirección): toda nota trimestral de 6 o menos, con contador en la pestaña. Dirección la marca como vista; si la nota cambia y sigue en 6 o menos, vuelve a pendiente.
- **Families & Attendance** (`app/familias.js`): Asistencia en **Lista** (un día: Presente / Ausente / Tarde / Retiro, justificada y motivo, faltas del mes y del año contra el límite) o **Calendario** (un mes, del curso completo o de un alumno); Legajos (ficha del alumno con sus secciones; tutores e hijos, editar, sumar hermanos); Importar Excel (plantilla, vista previa con errores, sin duplicar); Informes mensuales (comentario de la docente → Dirección aprueba u observa → Preceptoría imprime por alumno o por familia y marca entregado); Ajustes (días sin clase y cómputo de faltas). Preceptoría entra directo a este módulo.
- **Envío por mail** (etapa 2): arranca **apagado** (Ajustes → "Envío por mail activado", solo Dirección). Apagado no se mandan informes ni avisos y se ocultan los botones de mail; las familias igual ven todo en el portal. Se prende cuando esté configurado el proveedor (secrets de `send-report-emails`).
- **Informes por mail** (Dirección y Preceptoría): desde Informes mensuales, "Enviar mail" por alumno, "Reenviar", o "Enviar por mail los aprobados" del curso; en Ajustes, el remitente, el "responder a", el envío automático (día del mes), el máximo por día, la cola, los errores y "Enviar el mes" para todos los cursos. "Enviarme una prueba por mail" desde la vista del informe. Las docentes no ven las direcciones de mail.
- **Portal de familias** (`app/portal.js`, rol Familia): pensado para el celular. Inicio con cada hijo (faltas del mes y del año, último informe), Informes (historial, ver e imprimir) y Asistencia (calendario del mes). Dirección y Preceptoría invitan desde Families & Attendance → **App familias** (por curso o a todos) o desde la ficha de cada tutor, y ven quién ya entró. Las cuentas de familias no se listan en Administrator.
- **Mensajes y Calendario** (`app/mensajes.js`, en Families & Attendance para el personal y en el portal para las familias): bandeja con Mensajes, Comunicados, Programados y Borradores; mensaje nuevo a una familia o comunicado a cursos o a todo el colegio, con adjuntos (PDF, JPG, PNG), informe mensual o asistencia del alumno, programado o borrador; quién leyó; calendario mensual con eventos por curso, adjuntos, aviso y recordatorio, y "Agregar a mi calendario". Las familias reciben un aviso por mail (solo el asunto).
- **Administrator**: "Agregar usuario" crea la cuenta al instante con contraseña provisoria (sin mail; también cuentas de Familia vinculadas a su tutor) y la persona la cambia al entrar. Buscador de usuarios.
- **Administración** (solo Dirección): invitar usuarios, asignar rol y cursos (edición o solo lectura), desactivar, y ver el registro de cambios (quién, cuándo, valor anterior → nuevo).

### Roles

| Rol | Ve | Puede modificar |
|---|---|---|
| Dirección | Todos los cursos | Todo, incluidos usuarios y asignaciones |
| Docente | Solo los cursos asignados | Evaluaciones y notas de los cursos asignados con "Edición" |
| Consulta | Solo los cursos asignados | Nada |
| Familia | Solo sus hijos: asistencia, informes aprobados y días sin clase (portal de familias) | Nada |
| Preceptoría | Todos los cursos (asistencia, familias e informes aprobados; no ve notas ni planificación) | Asistencia, familias, días sin clase y marca de informe entregado |

Un usuario nuevo nace **sin rol y desactivado**: no ve nada hasta que Dirección lo habilita.

## Puesta en marcha (una sola vez)

### 1. Supabase (cuenta de Farmingdale)
1. Crear un proyecto (región sugerida: South America – São Paulo).
2. En **SQL Editor**, ejecutar en orden: `supabase/migrations/001_esquema.sql`, `002_permisos.sql`, `003_alertas.sql`, `004_nota_trimestral_automatica.sql`, `005_practicas_por_items.sql`, `006_endurecer_permisos.sql`, `007_search_path.sql`, `008_report_cards.sql`, `009_report_comments.sql`, `010_reading_descriptor.sql`, `011_planificacion.sql`, `012_recuperatorio.sql`, `013_practicas_dos_temas.sql`, `014_familias.sql` y `datos/carga_alumnos_2027.sql` (331 alumnos).
3. Publicar la función `admin-users` (Edge Functions → Deploy, pegando `supabase/functions/admin-users/index.ts`, o con la CLI: `supabase functions deploy admin-users`).
4. **Authentication → Sign In / Providers**: desactivar "Allow new users to sign up" (solo se entra por invitación).
5. **Authentication → URL Configuration**: poner como Site URL y Redirect URL la dirección de GitHub Pages (paso 2).
6. **Authentication → Emails → SMTP**: configurar un SMTP propio (por ejemplo, la cuenta de mail del colegio). El SMTP de prueba de Supabase manda muy pocos mails por hora y no alcanza para invitar a todas las docentes.
7. Primer usuario de Dirección: Authentication → Users → **Invite user** con su email, y luego en SQL Editor:
   ```sql
   update public.profiles set role = 'direccion', active = true, full_name = 'Nombre Apellido'
   where email = 'direccion@ejemplo.com';
   ```
   Desde ahí, Dirección invita al resto desde la pestaña **Administración**.

### 2. GitHub (cuenta de Farmingdale)
1. Crear el repositorio y subir este proyecto (`datos/` queda afuera automáticamente).
2. En `app/config.js`, poner la **Project URL** y la **publishable (anon) key** (Project Settings → API). Nunca la service_role.
3. Settings → Pages → Source: **GitHub Actions**. Cada push a `main` publica `app/`.

> El repositorio puede ser público porque solo tiene código: alumnos y notas viven en Supabase, detrás del login. Si se prefiere privado, GitHub Pages en repos privados requiere un plan pago (o GitHub Education para organizaciones educativas).

## Pruebas

```bash
cd tests && npm install && npm test
```
Corre 84 controles de permisos sobre un Postgres local (docente no ve otros cursos, consulta no puede modificar, nadie falsifica autoría, promedio oficial correcto, el registro de cambios no se puede borrar, etc.).

Simulador de la interfaz sin base real: servir la carpeta con `app/` y `tests/` y abrir `tests/preview.html?role=docente` (o `consulta`, `direccion`). Necesita `tests/mock-students.js`, que se genera desde los CSV y no se sube.

## Decisiones pendientes (ya previstas en el código)

| Tema | Cómo está hoy | Dónde se cambia |
|---|---|---|
| Redondeo de la nota oficial | 2 decimales, sin redondear al entero | vista `official_grades` en `001_esquema.sql` |
| Enteros o decimales | Admite decimales (hasta 2), rango 1–10 | `check (score between 1 and 10)` |
| Nota trimestral | **Decidido (28/11/2026): automática.** Promedio de todas las evaluaciones del trimestre en la materia (incluidas las Prácticas autónomas), con 2 decimales | `004_nota_trimestral_automatica.sql` |
| Cierre de notas | No hay bloqueo; Dirección y la docente pueden modificar | agregar tabla de trimestres cerrados |
| Exportaciones | CSV para Excel + impresión de la Vista general | `exportGeneralCsv` en `app.js` |
