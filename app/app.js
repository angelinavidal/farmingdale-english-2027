/* Farmingdale – English Assessment & Tracking System 2027
 * App estática + Supabase. Los permisos reales los aplica la base (RLS);
 * acá solo se deshabilitan controles para que la pantalla sea coherente. */
"use strict";

const CFG = window.FARMINGDALE_CONFIG;
// Se captura antes de que supabase-js limpie la URL (invitación / recuperación).
let ARRIVAL = new URLSearchParams(location.hash.slice(1)).get("type");
// Link del mail vencido, ya usado o anulado por un pedido más nuevo: Supabase vuelve con #error=...
const ARRIVAL_ERROR = (() => { const h = new URLSearchParams(location.hash.slice(1)); return h.get("error_code") || h.get("error"); })();
// "Ver como" (Dirección abre la sesión de otro usuario en una pestaña nueva): la sesión se guarda en
// sessionStorage, que es de esa pestaña sola, así no reemplaza la sesión de Dirección en las demás.
const VIEW_AS = (() => {
  const token = new URLSearchParams(location.hash.slice(1)).get("ver-como");
  let on = false;
  try {
    if (token) sessionStorage.setItem("fd_view_as", "1");
    on = sessionStorage.getItem("fd_view_as") === "1";
  } catch { /* sin almacenamiento: no hay "ver como" */ }
  if (token) history.replaceState(null, "", location.pathname + location.search);
  return { on, token };
})();
function endViewAs() { try { sessionStorage.removeItem("fd_view_as"); } catch { /* nada */ } VIEW_AS.on = false; }
const sb = VIEW_AS.on
  ? supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, { auth: { storage: window.sessionStorage, storageKey: "fd-view-as", detectSessionInUrl: false }, global: { fetch: (...a) => window.NX_FETCH(...a) } })
  : supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, { global: { fetch: (...a) => window.NX_FETCH(...a) } });   // red.js: reintentos ante cortes
window.FD_SB = sb;
window.FD_COMPRESS_URL = CFG.COMPRESS_URL || "";   // la planificación (misma sesión) sube sus adjuntos con este cliente

// Niveles del colegio (035): Jardín (salas de 2 a 5), Primaria ("Junior") y Secundaria ("Senior").
const STAGE_LABEL = { jardin: "Jardín", primaria: "Primaria · Junior", secundaria: "Secundaria · Senior" };
const STAGE_ORDER = { jardin: 0, primaria: 1, secundaria: 2 };
const sortCourses = (list) => (list ?? []).sort((a, b) => (STAGE_ORDER[a.stage ?? "primaria"] - STAGE_ORDER[b.stage ?? "primaria"]) || a.level - b.level || a.division.localeCompare(b.division));
window.sortCourses = sortCourses;
// <option> de cursos agrupados por nivel (si hay más de un nivel).
window.courseOptions = (list, val) => {
  const opt = (c) => `<option value="${c.id}" ${c.id === val ? "selected" : ""}>${esc(c.name)}</option>`;
  const stages = [...new Set(list.map((c) => c.stage ?? "primaria"))];
  if (stages.length < 2) return list.map(opt).join("");
  return stages.map((s) => `<optgroup label="${{ jardin: "Jardín", primaria: "Primaria", secundaria: "Secundaria" }[s]}">${list.filter((c) => (c.stage ?? "primaria") === s).map(opt).join("")}</optgroup>`).join("");
};
const courseOptions = window.courseOptions;
const ROLE_LABEL = { direccion: "Dirección", docente: "Docente", consulta: "Consulta", impresion: "Impresión", preceptoria: "Preceptoría", familia: "Padres" };
const S = {
  user: null, profile: null, access: [], courses: [], subjects: [],
  course: null, term: 1, tab: "general", students: [],
  customRole: null, customRoles: [],
};

// ---------- utilidades ----------
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => (n === null || n === undefined || n === "" ? "" : Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 }));
// Notas de 6 o menos se muestran en rojo.
const isLow = (n) => n !== null && n !== undefined && n !== "" && !Number.isNaN(Number(n)) && Number(n) <= 6;
const grade = (n) => (isLow(n) ? `<span class="low">${fmt(n)}</span>` : fmt(n));
// Recuperatorio: solo con nota original menor que 7. Para el promedio cuenta la del recuperatorio.
// Dirección de app.js (para cargar otros scripts de la app desde la planificación).
const APP_SRC = document.currentScript?.src || location.href;
const REC_MAX = 7;
const effScore = (r) => (r?.recovery_score ?? r?.score ?? null);
// Celda de una nota: si hubo recuperatorio, la original se ve tachada y al lado la que cuenta.
const scoreCell = (r) => r?.recovery_score != null
  ? `<span class="orig" title="Nota original (la reemplazó el recuperatorio)">${fmt(r.score)}</span> ${grade(r.recovery_score)}<span class="rec-tag" title="Recuperatorio">R</span>`
  : grade(r?.score);
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d) => (d ? d.split("-").reverse().join("/") : "");
const fmtTs = (t) => new Date(t).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
// La administración tiene su propia pantalla (desde el inicio); el resto se dibuja en Evaluaciones.
const main = () => $(S.tab === "admin" ? "#admin-main" : "#main");

function toast(msg, error = false) {
  const t = $("#toast");
  t.textContent = msg; t.className = "toast" + (error ? " error" : ""); t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), error ? 6000 : 2500);
}
function check({ data, error }) {
  if (error) throw new Error(traducir(error.message));
  return data;
}
function traducir(m) {
  if (/JWT expired|invalid JWT/i.test(m)) return "Tu sesión se venció. Recargá la página para seguir.";
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return "No se pudo conectar con el servidor. Revisá que tengas internet y probá de nuevo.";
  if (/row-level security|permission denied/i.test(m)) return "No tenés permiso para hacer este cambio.";
  if (/score_check|check constraint/i.test(m)) return "Las notas deben estar entre 1 y 10.";
  if (/Invalid login/i.test(m)) return "Email o contraseña incorrectos.";
  if (/should be different/i.test(m)) return "La nueva contraseña tiene que ser distinta de la anterior.";
  if (/at least \d+ characters|weak|too short/i.test(m)) return "La contraseña es muy corta o débil: usá al menos 8 caracteres.";
  if (/rate limit|too many|security purposes/i.test(m)) return "Hubo demasiados intentos o mails seguidos. Esperá unos minutos y probá de nuevo.";
  if (/Email not confirmed/i.test(m)) return "Todavía no confirmaste tu email: abrí el enlace de la invitación.";
  return m;
}
async function run(fn) {
  try { return await fn(); } catch (e) { console.error(e); toast(traducir(String(e?.message ?? e)), true); }
}
// Trae todas las filas (Supabase devuelve como máximo 1000 por pedido).
// Trae todas las filas (la base entrega de a 1000). Si la primera parte viene llena, las siguientes se piden
// de a 4 a la vez en lugar de una detrás de otra.
async function fetchAll(build) {
  const page = 1000, get = (i) => build().range(i * page, i * page + page - 1).then(check);
  const out = await get(0);
  if (out.length < page) return out;
  for (let i = 1; ; i += 4) {
    const parts = await Promise.all([0, 1, 2, 3].map((k) => get(i + k)));
    for (const rows of parts) { out.push(...rows); if (rows.length < page) return out; }
  }
}
// Acepta "7,5" o "7.5". Devuelve null si está vacío, NaN si es inválido.
function parseScore(v) {
  v = String(v ?? "").trim().replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return n >= 1 && n <= 10 ? Math.round(n * 100) / 100 : NaN;
}
function bindScoreInputs(root) {
  $$("input.score", root).forEach((i) =>
    i.addEventListener("input", () => {
      const v = parseScore(i.value);
      i.classList.toggle("bad", Number.isNaN(v));
      i.classList.toggle("low", isLow(v));
    }));
}

// Llama a la Edge Function de administración y muestra su mensaje de error real.
// Buscador de responsables del legajo (padres sin email, 068): muestra cada tutor con sus hijos.
let guardianData = null;
async function loadGuardians(force = false) {
  if (guardianData && !force) return guardianData;
  const fx = sb.schema("familias");
  const [gs, links, sts] = await Promise.all([
    fetchAll(() => fx.from("guardians").select("id, first_name, last_name, email, user_id, family_id")),
    fetchAll(() => fx.from("family_students").select("family_id, student_id")),
    fetchAll(() => sb.from("students").select("id, full_name, course_id, active")),
  ]);
  const st = Object.fromEntries(sts.map((x) => [x.id, x]));
  guardianData = gs.map((g) => ({ ...g, kids: links.filter((l) => l.family_id === g.family_id).map((l) => st[l.student_id]).filter((x) => x?.active) }));
  return guardianData;
}
const guardianLine = (g) => `<b>${esc(`${g.last_name ?? ""}, ${g.first_name ?? ""}`)}</b>${g.kids.length ? ` <span class="hint">· ${g.kids.map((k) => `${esc(k.full_name)} (${esc(k.course_id)})`).join(", ")}</span>` : ' <span class="hint">· sin alumnos</span>'}`;
// Pinta el buscador en el, y llama a onPick(g) al elegir. Los que ya tienen cuenta no se pueden elegir.
async function guardianPicker(el, onPick, { selfId = null } = {}) {
  const list = await loadGuardians();
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  el.innerHTML = `<label>Buscar responsable (apellido, nombre o alumno) <input class="gp-q" autocomplete="off" placeholder="Ej.: Biondi"></label><div class="gp-res"></div>`;
  const paint = () => {
    const q = norm($(".gp-q", el).value.trim());
    const hits = q.length < 2 ? [] : list.filter((g) => norm(`${g.last_name} ${g.first_name} ${g.kids.map((k) => k.full_name).join(" ")}`).includes(q)).slice(0, 8);
    $(".gp-res", el).innerHTML = hits.map((g) => { const taken = g.user_id && g.user_id !== selfId;
      return `<div class="gp-row">${guardianLine(g)} ${taken ? '<span class="chip">ya tiene cuenta</span>' : `<button class="link" data-gp="${g.id}">Elegir</button>`}</div>`; }).join("")
      || (q.length >= 2 ? '<p class="hint">Ningún responsable con ese nombre. Cargalo primero en el legajo del alumno (Responsables).</p>' : "");
    $$("[data-gp]", el).forEach((b) => (b.onclick = () => onPick(list.find((g) => g.id === b.dataset.gp))));
  };
  $(".gp-q", el).oninput = paint;
}

async function adminCall(body, retry = true) {
  const { data, error } = await sb.functions.invoke("admin-users", { body });
  if (error) {
    const detail = await error.context?.json?.().catch(() => null);
    // Sesión cerrada en otro lado: se intenta renovar una vez; si no se puede, hay que volver a entrar.
    if (error.context?.status === 401 && retry) {
      const { error: rErr } = await sb.auth.refreshSession();
      if (!rErr) return adminCall(body, false);
      toast("Tu sesión se cerró (por ejemplo, saliste desde otro dispositivo). Volvé a entrar.", true);
      await signOutHere("local"); setTimeout(() => location.reload(), 2500);
      throw new Error("Tu sesión se cerró. Volvé a entrar.");
    }
    throw new Error(detail?.error || error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

// Materias con "Práctica autónoma" (1 o más por trimestre, numeradas).
const PRACTICE_SUBJECTS = ["use_of_english", "literature"];
function practiceNumber(name) {
  const m = String(name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/^practica autonoma\s*(\d+)?\s*$/i);
  return m ? Number(m[1] ?? 1) : null;
}

const isDir = () => S.profile?.role === "direccion";
function canEdit(courseId = S.course) {
  if (isDir()) return true;
  return S.profile?.role === "docente" && S.access.some((a) => a.course_id === courseId && a.can_edit && (a.department ?? "en") === S.dept);
}
// Cursos del departamento actual (Dirección: todos). La base ya limita a los cursos asignados.
// Un curso es del departamento si alguna materia del departamento corresponde a su nivel (Jardín: solo Castellano).
const courseInDept = (c, d = S.dept) => (S.allSubjects ?? []).some((x) => (x.department ?? "en") === d && (!x.stages || x.stages.includes(c.stage ?? "primaria")));
const deptCourses = () => S.courses.filter((c) => courseInDept(c) && (isDir() || S.access.some((a) => a.course_id === c.id && (a.department ?? "en") === S.dept)));
// Materias del departamento y del nivel del curso actual (038).
function applySubjects() {
  const stage = S.courses.find((c) => c.id === S.course)?.stage ?? "primaria";
  S.subjects = (S.allSubjects ?? []).filter((x) => (x.department ?? "en") === S.dept && (!x.stages || x.stages.includes(stage)));
}
const isEs = () => S.dept === "es";
const officialView = () => (isEs() ? "official_grades_es" : "official_grades");
const OFFICIAL_LABEL = () => (isEs() ? "Promedio general" : "Nota oficial Inglés");
const deptSubjectIds = () => new Set((S.allSubjects ?? []).filter((x) => (x.department ?? "en") === S.dept).map((x) => x.id));
const courseName = (id) => S.courses.find((c) => c.id === id)?.name ?? id;
const subjectName = (id) => (S.allSubjects ?? S.subjects).find((s) => s.id === id)?.name ?? id;
const avgSubjects = () => S.subjects.filter((s) => s.in_official_avg);

function show(view) {
  for (const v of ["login", "password", "pending", "hub", "super", "plan", "admin", "app", "fam", "portal", "actos", "adm", "leg", "hor", "disc", "pday", "reu", "aula"]) $("#view-" + v).hidden = v !== view;
}

// ---------- usuarios sin email ----------
// Supabase identifica a cada cuenta por email. A quien no tiene mail se le arma una dirección interna
// (nunca recibe correos) y entra escribiendo solo su nombre de usuario.
const USER_DOMAIN = "usuarios.farmingdale.invalid";
const toLogin = (x) => { x = String(x ?? "").trim().toLowerCase(); return x.includes("@") ? x : x + "@" + USER_DOMAIN; };
const isNoMail = (email) => String(email ?? "").endsWith("@" + USER_DOMAIN);
const shownUser = (email) => isNoMail(email) ? String(email).slice(0, -USER_DOMAIN.length - 1) : (email ?? "");

// ---------- autenticación ----------
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  $("#login-msg").textContent = "";
  const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
  try {
    const { error } = await sb.auth.signInWithPassword({ email: toLogin(f.get("email")), password: f.get("password") });
    if (error) return ($("#login-msg").textContent = traducir(error.message));
    e.target.reset();
    await start();   // con la sesión ya abierta, cargar el sistema
  } finally { btn.disabled = false; }
});
// Cada pedido nuevo anula el link del anterior: el botón se bloquea mientras se envía y durante 60 s
// (Supabase tampoco acepta otro pedido antes), para que no lleguen dos mails y se use el viejo.
$("#forgot").addEventListener("click", async () => {
  const btn = $("#forgot"), m = $("#login-msg");
  const email = $("#login-form [name=email]").value.trim();
  m.className = "msg";
  if (!email) return (m.textContent = "Escribí tu email arriba y volvé a tocar “Olvidé mi contraseña”.");
  if (!email.includes("@")) return (m.textContent = "Tu usuario no tiene email: pedile a Dirección una contraseña provisoria nueva.");
  btn.disabled = true; btn.textContent = "Enviando…";
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  m.className = "msg" + (error ? "" : " ok");
  m.textContent = error ? traducir(error.message)
    : "Listo. Si el email está registrado, te llegará un enlace para elegir una nueva contraseña (puede tardar unos minutos). Usá el enlace del último mail que recibas.";
  let left = 60;
  const tick = () => {
    if (left <= 0) { btn.disabled = false; btn.textContent = "Olvidé mi contraseña"; return; }
    btn.textContent = `Podés pedir otro enlace en ${left} s`; left--; setTimeout(tick, 1000);
  };
  tick();
});
$("#password-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  if (f.get("p1") !== f.get("p2")) return ($("#password-msg").textContent = "Las contraseñas no coinciden.");
  const { error } = await sb.auth.updateUser({ password: f.get("p1") });
  if (error) return ($("#password-msg").textContent = traducir(error.message));
  S.mustSetPassword = false; ARRIVAL = null;   // ya eligió la contraseña: no volver a pedirla
  await sb.rpc("password_changed");   // si era una contraseña provisoria, deja de pedirla
  toast("Contraseña guardada");
  start();
});
// Cerrar sesión SIEMPRE deja afuera este navegador. Si el aviso a Supabase falla (sin conexión, un bloqueador como
// los Shields de Brave, el servidor tarda), supabase-js devuelve el error y NO borra la sesión guardada: al recargar
// el usuario seguía adentro. En ese caso se borra a mano lo que la librería guarda en el navegador.
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
// "local": salir en un dispositivo no cierra la sesión en los otros (antes, salir del celular dejaba la PC con una sesión inválida).
async function signOutHere(scope = "local") {
  let error;
  try {
    ({ error } = await Promise.race([sb.auth.signOut({ scope }), pause(6000).then(() => ({ error: new Error("tiempo agotado") }))]));
  } catch (e) { error = e; }
  if (!error) return;
  console.warn("No se pudo avisar el cierre de sesión a Supabase; se borra la sesión de este navegador.", error);
  try {
    if (VIEW_AS.on) sessionStorage.removeItem("fd-view-as");
    else Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)).forEach((k) => localStorage.removeItem(k));
  } catch { /* sin almacenamiento */ }
}
$$(".logout").forEach((b) => b.addEventListener("click", async () => {
  $$(".logout").forEach((x) => (x.disabled = true));
  await Promise.race([flushPlan(), pause(4000)]);   // guarda la planificación, pero sin quedar colgado
  if (VIEW_AS.on) {
    // Cierra solo esta pestaña: no le cierra la sesión al usuario en sus dispositivos.
    await signOutHere("local");
    endViewAs();
    window.close();
    return location.replace(location.pathname + location.search);
  }
  await signOutHere();
  // En el celular la app completa solo se abre desde Mensajes: al salir, vuelve ahí.
  if (window.FD_IS_PHONE) return location.replace("mensajes.html");
  location.reload();
}));

sb.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") { S.mustSetPassword = true; show("password"); }
});

async function start() {
  if (VIEW_AS.token) {
    const { error } = await sb.auth.verifyOtp({ type: "magiclink", token_hash: VIEW_AS.token });
    VIEW_AS.token = null;
    if (error) { endViewAs(); VIEW_AS.failed = true; }
  }
  const { data: { session } } = await sb.auth.getSession();
  if (!session && (VIEW_AS.on || VIEW_AS.failed)) {
    endViewAs();
    show("login");
    $("#login-msg").textContent = "No se pudo abrir la sesión de ese usuario (el acceso es de un solo uso). Cerrá esta pestaña y volvé a tocar “Ver como” en Administrator.";
    return;
  }
  if (!session) {
    show("login");
    if (ARRIVAL_ERROR) {
      history.replaceState(null, "", location.pathname);
      $("#login-msg").className = "msg";
      $("#login-msg").textContent = "El enlace del mail venció o ya fue usado (cada pedido nuevo anula el anterior). "
        + "Escribí tu email y tocá “Olvidé mi contraseña” para recibir uno nuevo, y usá el enlace del último mail que llegue.";
    }
    return;
  }
  S.user = session.user;
  if (S.mustSetPassword || ARRIVAL === "invite" || ARRIVAL === "recovery") {
    S.mustSetPassword = true;
    history.replaceState(null, "", location.pathname);
    return show("password");
  }
  await run(async () => {
    S.profile = check(await sb.from("profiles").select("*").eq("id", S.user.id).maybeSingle());
    if (!S.profile || !S.profile.active || !S.profile.role) return show("pending");
    // Usuario creado por Dirección con contraseña provisoria: tiene que elegir la suya.
    if (S.profile.must_change_password) {
      S.mustSetPassword = true; show("password");
      $("#password-msg").className = "msg"; $("#password-msg").textContent = "Tu contraseña es provisoria: elegí una nueva para seguir.";
      return;
    }
    // Alumno de Secundaria (089): solo usa el aula virtual.
    if (S.profile.role === "alumno") { history.replaceState(null, "", location.pathname); return window.AULA.enterStudent(); }
    // Todo lo demás se pide a la vez (antes iba de a uno: cada pedido esperaba al anterior).
    const [acc, crs, subs, heads] = await Promise.all([
      sb.from("course_access").select("course_id, can_edit, department").eq("user_id", S.user.id),
      sb.from("courses").select("*").order("level").order("division"),
      sb.from("subjects").select("*").order("sort"),
      sb.from("act_heads").select("level").eq("user_id", S.user.id),
      loadSections(),
      loadCalendar().catch(() => {}),
    ]);
    S.access = check(acc);
    S.myLevels = (heads?.data ?? []).map((h) => h.level);
    S.courses = sortCourses(check(crs));
    S.allSubjects = check(subs);
    S.subjects = S.allSubjects.filter((x) => (x.department ?? "en") === "en");
    paintWho();
    if (VIEW_AS.on) showViewAsBar();
    $$(".only-dir").forEach((el) => (el.hidden = !isDir()));
    const sel = $("#sel-course");
    sel.innerHTML = courseOptions(S.courses);
    const saved = localGet("course");
    S.course = S.courses.some((c) => c.id === saved) ? saved : S.courses[0]?.id ?? null;
    S.term = CAL.defaultTerm() ?? (Number(localGet("term")) || 1);
    sel.value = S.course ?? ""; $("#sel-term").value = S.term;
    // Impresión entra directo a su lista; los demás (Preceptoría incluida) eligen en el inicio.
    const r = S.profile.role;
    // Desde el celular se llega acá solo eligiendo una sección en Mensajes (?seccion=...).
    const want = new URLSearchParams(location.search).get("seccion");
    if (want && r !== "familia") (window.NXNAV && !want.match(/^(evaluaciones|planificacion|familias|admin)$/) ? window.NXNAV.navigate(want) : goSection(want));
    else if (r === "familia") enterPortal();
    else if (r === "impresion" && sectionOn("planificacion")) enterPlan();
    else enterHub();
  });
}

// Franja fija en la pestaña de "Ver como": de quién es la sesión y que los cambios quedan a su nombre.
function showViewAsBar() {
  if ($("#view-as-bar")) return;
  const bar = document.createElement("div");
  bar.id = "view-as-bar";
  bar.className = "view-as-bar";
  bar.innerHTML = `Viendo como <strong>${esc(S.profile.full_name || shownUser(S.profile.email))}</strong> (${esc(ROLE_LABEL[S.profile.role] ?? "")}) · lo que cambies acá queda a su nombre <button class="ghost" id="view-as-close">Cerrar esta pestaña</button>`;
  document.body.prepend(bar);
  $("#view-as-close").onclick = () => $(".logout").click();
}

// ---------- Hub: después del login, elegir Evaluaciones o Planificación ----------
function paintWho() {
  const name = S.profile?.full_name || S.profile?.email || "";
  const role = S.isSuper ? "Super Administrador" : S.customRole?.name ?? ROLE_LABEL[S.profile?.role] ?? "";
  for (const p of ["", "super-", "hub-", "plan-", "admin-", "fam-", "actos-", "adm-", "leg-", "hor-", "disc-", "pday-", "reu-", "aula-"]) {
    $("#" + p + "who-name").textContent = name;
    $("#" + p + "who-role").textContent = role;
  }
}
function enterHub() {
  show("hub");
  paintWho();
  paintHubCards();
  paintHubText();
  // Por si cambiaron mientras la sesión estaba abierta (si se pidieron hace menos de un minuto, no hace falta).
  if (Date.now() - (S.sectionsAt ?? 0) > 60000) loadSections().then(() => { paintHubCards(); paintWho(); paintHubText(); });
}
// Inicio en el idioma del perfil: en castellano si el rol solo tiene tarjetas de Castellano (y las comunes).
const EN_CARDS = ["evaluaciones", "planificacion", "familias", "admin"];
// Idioma del perfil (Inglés "en" / Castellano "es"). Manda en el Inicio, el menú y los atajos; los botones
// Inglés / Castellano de cada sección lo cambian a mano.
//   Directivo: los niveles que tiene a cargo (Jardín es de Castellano). Docente: los departamentos de sus cursos.
//   Si es mixto o no hay datos: las tarjetas de su rol personalizado. Super Administrador: Inglés.
const profileDept = () => {
  if (S.isSuper) return "en";
  const one = (list) => list.length && list.every((d) => d === list[0]) ? list[0] : null;
  const byLevels = one((S.myLevels ?? []).map((l) => (l === "jardin" || l.endsWith("_es") ? "es" : "en")));
  if (byLevels && S.profile?.role === "direccion") return byLevels;
  const byCourses = one((S.access ?? []).map((a) => a.department ?? "en"));
  if (byCourses && S.profile?.role !== "direccion") return byCourses;
  const secs = S.customRole?.sections ?? [];
  return secs.some((k) => ES_SECTIONS.includes(k)) && !secs.some((k) => EN_CARDS.includes(k)) ? "es" : "en";
};
const hubDept = profileDept;
window.profileDept = profileDept;
function paintHubText() {
  const es = hubDept() === "es";
  setDept(es ? "es" : "en");
  $("#view-hub .home-eyebrow").textContent = `Farmingdale College · ${es ? "Departamento de Castellano" : "English Department"} · ${CAL.year}`;
  $("#view-hub .home-motto").textContent = es ? "Aprender a aprender" : "Seek to Achieve";
  $("#hub-greeting").textContent = `${greeting()}, ${firstName()}`;
  const today = new Date().toLocaleDateString(es ? "es-AR" : "en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const term = CAL.label(es);
  $("#hub-date").textContent = today.charAt(0).toUpperCase() + today.slice(1) + (term ? " · " + term : "");
}
// ---------- Secciones habilitadas (025) ----------
// El Super Administrador ve siempre todo; para el resto, lo que él dejó tildado.
// Secciones habilitadas, rol personalizado y permisos especiales: todo en un solo viaje (pedidos en paralelo).
async function loadSections() {
  const safe = (p) => Promise.resolve(p).then((r) => r, () => ({ error: true }));
  const [rows, sup, cr, act, sc, lv] = await Promise.all([
    safe(sb.from("app_sections").select("key, enabled")), safe(sb.rpc("is_super")),
    // Rol personalizado (029): limita las secciones que ve el usuario.
    S.profile?.custom_role_id ? safe(sb.from("custom_roles").select("*").eq("id", S.profile.custom_role_id).maybeSingle()) : { data: null },
    // Actos escolares (031): entra quien es directivo con niveles o responsable de algún acto.
    safe(sb.rpc("act_access")),
    // Directivo de nivel (043/044): sus niveles limitan cursos y usuarios en Administración.
    safe(sb.rpc("dir_scoped")), safe(sb.rpc("act_my_levels")),
  ]);
  if (!rows.error) S.sections = Object.fromEntries((rows.data ?? []).map((r) => [r.key, r.enabled]));
  if (!sup.error) S.isSuper = sup.data === true;
  S.customRole = cr.error ? null : cr.data ?? null;
  if (!act.error) S.actAccess = act.data ?? null;
  S.dirScoped = !sc.error && sc.data === true; S.dirLevels = lv.error ? [] : lv.data ?? [];
  S.sectionsAt = Date.now();
}
// Una sección se ve si el Super Administrador la dejó habilitada y, con rol personalizado, si el rol la incluye.
// Las tarjetas de Castellano (036) se ven solo si el rol personalizado las incluye (las elige el Super Administrador).
const ES_SECTIONS = ["familias_es", "admin_es", "eval_es", "plan_es"];
window.sectionOn = (key) => !!S.isSuper || (["disciplina", "plandia", "reuniones", "aula"].includes(key) ? S.sections?.[key] !== false : S.sections?.[key] !== false && (ES_SECTIONS.includes(key)
  ? (S.customRole?.sections ?? []).includes(key)
  : (!S.customRole || (S.customRole.sections ?? []).includes(key))));
// ---------- Ciclo lectivo y trimestres (Ajustes · migración 057) ----------
// Dirección carga el ciclo y las fechas de cada trimestre; con eso se sabe en qué trimestre estamos o si es receso.
const CAL = { year: 2027, terms: [] };
window.CAL = CAL;
async function loadCalendar() {
  const { data } = await sb.schema("familias").from("settings").select("*").maybeSingle();
  CAL.year = data?.school_year ?? 2027;
  CAL.terms = [1, 2, 3].map((n) => ({ n, start: data?.[`t${n}_start`] ?? null, end: data?.[`t${n}_end`] ?? null }));
  $$(".sn-school small").forEach((el) => (el.textContent = `Ciclo ${CAL.year}`));
  $$(".brand-sub").forEach((el) => (el.textContent = deptSub(S.dept)));
}
window.loadCalendar = loadCalendar;
const isoToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
// kind: "term" (en un trimestre), "before" (antes del 1.º), "between" (entre dos), "after" (terminó el 3.º), "unset" (sin fechas).
CAL.status = (d = isoToday()) => {
  const t = CAL.terms.filter((x) => x.start && x.end);
  if (!t.length) return { kind: "unset" };
  const cur = t.find((x) => d >= x.start && d <= x.end);
  if (cur) return { kind: "term", term: cur.n };
  const i = t.findIndex((x) => d < x.start);
  if (i === 0) return { kind: "before", start: t[0].start };
  if (i > 0) return { kind: "between", term: t[i].n, prev: t[i - 1].n, start: t[i].start };
  return { kind: "after", prev: t[t.length - 1].n };
};
// Trimestre con el que abre Evaluación: el actual; en un receso, el último que terminó.
CAL.defaultTerm = () => { const st = CAL.status(); return st.kind === "term" ? st.term : st.prev ?? (st.kind === "before" ? 1 : null); };
const CAL_TERM_ES = ["", "Primer trimestre", "Segundo trimestre", "Tercer trimestre"], CAL_TERM_EN = ["", "First term", "Second term", "Third term"];
CAL.label = (es = true) => {
  const st = CAL.status(), y = CAL.year;
  const day = (d) => new Date(d + "T12:00").toLocaleDateString(es ? "es-AR" : "en-GB", { day: "numeric", month: "long" });
  if (st.kind === "term") return (es ? CAL_TERM_ES : CAL_TERM_EN)[st.term];
  if (st.kind === "before") return es ? `Receso de verano · el ciclo ${y} empieza el ${day(st.start)}` : `Summer break · the ${y} school year starts on ${day(st.start)}`;
  if (st.kind === "between") return es ? `Receso · el ${CAL_TERM_ES[st.term].toLowerCase()} empieza el ${day(st.start)}` : `Break · the ${CAL_TERM_EN[st.term].toLowerCase()} starts on ${day(st.start)}`;
  if (st.kind === "after") return es ? `Ciclo ${y} terminado` : `${y} school year finished`;
  return "";
};

// Etiqueta de las evaluaciones que vienen del aula virtual (091).
const aulaTag = (a) => a?.source === "aula" ? ` <span class="aula-tag" title="Corregida en el aula virtual" style="display:inline-block;margin-left:.35rem;padding:0 .45rem;border-radius:999px;background:#E8F2E7;color:#3F7A3D;font-size:.72rem;font-weight:600;white-space:nowrap;vertical-align:middle">Aula virtual</span>` : "";
// Departamento de la tarjeta por la que se entró: "en" (Inglés) o "es" (Castellano). Cambia nombres y textos.
S.dept = "en";
const deptSub = (d) => `${d === "es" ? "Castellano" : "English"} ${CAL.year}`;
// Nombre del curso según el departamento: en Castellano, "Primaria 1A" / "Secundaria 1A" (no Junior / Senior).
window.courseLabel = (c, d = S.dept) => !c ? "" : d === "es" && c.stage === "primaria" ? `Primaria ${c.level}${c.division}`
  : d === "es" && c.stage === "secundaria" ? `Secundaria ${c.level}${c.division}` : (c.name_en ?? c.name);
function setDept(d) {
  S.dept = d;
  (S.courses ?? []).forEach((c) => { c.name_en ??= c.name; c.name = courseLabel(c, d); });
  $$(".brand-sub").forEach((el) => (el.textContent = deptSub(d)));
  $("#view-admin .brand-name").textContent = d === "es" ? "Administración" : "Administrator";
  $$(".logout").forEach((b) => (b.textContent = "Salir"));
}
window.setDept = setDept;
// Tarjetas del inicio a las que puede entrar cada rol (base) por sus permisos.
const roleSections = (role) => ({
  evaluaciones: !["impresion", "preceptoria"].includes(role), planificacion: role !== "preceptoria",
  familias: role !== "impresion", mensajes: role !== "impresion", admin: role === "direccion",
  familias_es: role !== "impresion", admin_es: role === "direccion", eval_es: !["impresion", "preceptoria"].includes(role), plan_es: !["impresion", "preceptoria"].includes(role),
  actos: !!S.actAccess && !["impresion", "familia"].includes(role),
  admisiones: ["direccion", "preceptoria"].includes(role), vacantes: ["direccion", "preceptoria"].includes(role),
  horarios: ["direccion", "docente", "consulta", "preceptoria"].includes(role),
  aula: ["direccion", "docente", "consulta", "preceptoria"].includes(role),
  disciplina: ["direccion", "preceptoria"].includes(role),
  plandia: role === "direccion",
  reuniones: role === "direccion",
});
function paintHubCards() {
  const allowed = roleSections(S.profile?.role);
  let visible = 0;
  $$(".hub-card[data-enter]").forEach((c) => {
    const k = c.dataset.enter;
    c.hidden = k === "super" ? !S.isSuper : !(allowed[k] && sectionOn(k));
    if (!c.hidden) visible++;
  });
  $("#hub-empty").hidden = visible > 0;
}
const SECTION_LIST = [
  ["evaluaciones", "Student Assessment & Progress", "Evaluaciones, notas, Report Cards y alumnos"],
  ["planificacion", "Curriculum & Planning", "Planificación e impresión"],
  ["mensajes", "Mensajes", "Mensajes, comunicados y calendario (personal del colegio)", [["fam_msg", "Mensajes"], ["fam_cal", "Calendario"]]],
  ["familias", "Families & Attendance", "Incluye el portal de los padres", [
    ["fam_asis", "Asistencia"], ["fam_fam", "Legajos / Contactos"],
    ["fam_inf", "Informes mensuales"], ["fam_notas", "Notas en el portal de padres"], ["fam_app", "App familias"], ["fam_imp", "Importar Excel"], ["fam_cfg", "Ajustes"]]],
  ["actos", "Eventos Escolares", "Directivos y responsables de cada evento"],
  ["aula", "Aula virtual", "Materiales, tareas y entregas por materia. La ven docentes, Dirección, Preceptoría, las familias (pestaña Aula del portal) y los alumnos de Secundaria"],
  ["horarios", "Horarios", "Dirección arma y publica; el personal ve el horario publicado y cada docente carga su disponibilidad"],
  ["admisiones", "Admisiones", "Postulantes y matriculación (Dirección y Preceptoría)"],
  ["vacantes", "Vacantes", "Cupos y lista de espera (Dirección y Preceptoría)"],
  ["admin", "Administrator", "Usuarios, roles y registro de cambios (Dirección)"],
  ["eval_es", "Evaluación y Seguimiento (Castellano)", "Materias, notas, informe conceptual de Jardín y boletín del Departamento de Castellano. Solo la ven los roles que la incluyen"],
  ["plan_es", "Planificación (Castellano)", "Unidades y planificación semanal del Departamento de Castellano (Primaria y Secundaria). Solo la ven los roles que la incluyen"],
  ["familias_es", "Familias y Asistencia (Castellano)", "Misma información que Families & Attendance, en español, con las pestañas tildadas arriba (sin Informes mensuales). Solo la ven los roles que la incluyen"],
  ["admin_es", "Administración (Castellano)", "Misma información que Administrator, en español (Dirección). Solo la ven los roles que la incluyen"],
];
async function enterSuper() {
  if (!S.isSuper) return enterHub();
  show("super");
  paintWho();
  await loadSections();
  const box = (k, label, hint) => `<label class="sec-row"><input type="checkbox" data-section="${k}" ${S.sections?.[k] !== false ? "checked" : ""}><span><b>${esc(label)}</b>${hint ? `<small>${esc(hint)}</small>` : ""}</span></label>`;
  $("#super-main").innerHTML = `<div class="card sec-card"><h2>Secciones habilitadas</h2>
    <p class="muted">Lo que destildes deja de aparecerles a los demás usuarios. Vos seguís viendo todo. Cada rol conserva sus permisos: tildar una sección no le da acceso a quien no lo tenía.</p>
    ${SECTION_LIST.map(([k, label, hint, subs]) => box(k, label, hint) + (subs ? `<div class="sec-subs">${subs.map(([sk, l]) => box(sk, l)).join("")}</div>` : "")).join("")}</div>
    <div class="card sec-card" id="roles-card"></div>`;
  $$("[data-section]").forEach((i) => (i.onchange = () => run(async () => {
    i.disabled = true;
    try {
      const rows = check(await sb.from("app_sections").update({ enabled: i.checked }).eq("key", i.dataset.section).select("key"));
      if (!rows.length) throw new Error("No se pudo guardar");
      S.sections[i.dataset.section] = i.checked;
      toast(i.checked ? "Sección habilitada" : "Sección oculta");
    } catch (e) { i.checked = !i.checked; throw e; } finally { i.disabled = false; }
  })));
  run(renderRoles);
}

// El Aula virtual se prende y apaga solo desde Super Administrador (para todos los roles): no va en los roles personalizados.
const ROLE_SECTIONS = SECTION_LIST.filter(([k]) => k !== "aula");
// ---------- Roles personalizados (029) ----------
// El Super Administrador los crea; Dirección los asigna en Administrator.
// Rol base = qué datos ve y cambia (las reglas de la base); secciones = qué pantallas ve (nunca más que su base).
const BASE_ROLE_HINT = {
  direccion: "Ve y edita todo; administra usuarios",
  docente: "Carga notas en los cursos que se le asignen con edición",
  consulta: "Solo lectura de los cursos que se le asignen",
  impresion: "Solo la lista de impresión de Planificación",
  preceptoria: "Asistencia, familias y legajos de todo el colegio",
};
const BASE_ROLES = ["docente", "consulta", "impresion", "preceptoria", "direccion"];
async function loadCustomRoles() {
  try {
    const { data, error } = await sb.from("custom_roles").select("*").order("name");
    S.customRoles = error ? [] : data ?? [];
  } catch { S.customRoles = []; }
  return S.customRoles;
}
async function renderRoles() {
  const card = $("#roles-card"); if (!card) return;
  const [roles, users] = await Promise.all([loadCustomRoles(), fetchAll(() => sb.from("profiles").select("id, custom_role_id"))]);
  const count = {}; users.forEach((u) => u.custom_role_id && (count[u.custom_role_id] = (count[u.custom_role_id] ?? 0) + 1));
  // "Families & Attendance (Asistencia, Ajustes)": cada sección con las partes que incluye.
  const secText = (keys) => ROLE_SECTIONS.filter(([k]) => keys.includes(k)).map(([k, l, , subs]) => {
    const in_ = (subs ?? []).filter(([sk]) => keys.includes(sk)).map(([, sl]) => sl);
    return esc(l) + (subs ? ` (${in_.length === subs.length ? "completa" : in_.length ? esc(in_.join(", ")) : "sin partes"})` : "");
  }).join(" · ");
  card.innerHTML = `<div class="toolbar" style="margin:0"><h2 style="margin:0">Roles</h2><span class="spacer"></span><button class="primary" id="role-new">+ Nuevo rol</button></div>
    <p class="muted">Creá roles con el nombre que quieras (por ejemplo “Coordinación de Primaria”) y elegí qué secciones ven. Dirección los asigna a cada usuario en Administrator. Cada rol se apoya en un <b>rol base</b>, que define qué datos puede ver y cambiar.</p>
    ${roles.length ? roles.map((r) => `<div class="sec-row role-row"><span style="flex:1"><b>${esc(r.name)}</b>
        <small>Base: ${esc(ROLE_LABEL[r.base_role])} · ${count[r.id] ?? 0} usuario${count[r.id] === 1 ? "" : "s"}${r.description ? " · " + esc(r.description) : ""}</small>
        <small>${secText(r.sections ?? []) || "Sin secciones"}</small></span>
        <span class="row-actions"><button data-role-edit="${r.id}">Editar</button><button class="danger" data-role-del="${r.id}">Borrar</button></span></div>`).join("")
      : `<p class="hint">Todavía no hay roles personalizados.</p>`}
    <div id="role-editor"></div>`;
  $("#role-new").onclick = () => editRole(null);
  $$("[data-role-edit]", card).forEach((b) => (b.onclick = () => editRole(roles.find((r) => r.id === b.dataset.roleEdit))));
  $$("[data-role-del]", card).forEach((b) => (b.onclick = () => run(async () => {
    const r = roles.find((x) => x.id === b.dataset.roleDel), n = count[r.id] ?? 0;
    if (!confirm(`¿Borrar el rol “${r.name}”?` + (n ? ` ${n} usuario${n > 1 ? "s quedan" : " queda"} con el rol base (${ROLE_LABEL[r.base_role]}).` : ""))) return;
    check(await sb.from("custom_roles").delete().eq("id", r.id));
    toast("Rol borrado"); renderRoles();
  })));
}
function editRole(r) {
  const box = $("#role-editor");
  const has = new Set(r?.sections ?? ROLE_SECTIONS.flatMap(([k, , , subs]) => [k, ...(subs ?? []).map(([sk]) => sk)]));
  const box1 = (k, label, hint) => `<label class="sec-row"><input type="checkbox" data-rsec="${k}" ${has.has(k) ? "checked" : ""}><span><b>${esc(label)}</b>${hint ? `<small>${esc(hint)}</small>` : ""}</span></label>`;
  box.innerHTML = `<div class="panel" style="margin-top:1rem">
    <h2>${r ? "Editar rol" : "Nuevo rol"}</h2>
    <div class="row">
      <label>Nombre <input id="r-name" maxlength="60" value="${esc(r?.name ?? "")}" placeholder="Ej.: Coordinación de Primaria"></label>
      <label>Rol base <select id="r-base">${[...BASE_ROLES, "familia"].map((b) => `<option value="${b}" ${(r?.base_role ?? "docente") === b ? "selected" : ""}>${ROLE_LABEL[b]}</option>`).join("")}</select></label>
    </div>
    <p class="hint" id="r-base-hint"></p>
    <label>Descripción (opcional) <input id="r-desc" maxlength="200" value="${esc(r?.description ?? "")}"></label>
    <h3 style="margin:1rem 0 .2rem">Secciones que ve</h3>
    <p class="hint">Las que su rol base no permite aparecen grisadas: tildarlas no le daría acceso.</p>
    <div id="r-secs">${ROLE_SECTIONS.map(([k, label, hint, subs]) => box1(k, label, hint) + (subs ? `<div class="sec-subs">${subs.map(([sk, l]) => box1(sk, l)).join("")}</div>` : "")).join("")}</div>
    <div class="toolbar"><button class="primary" id="r-save">${r ? "Guardar cambios" : "Crear rol"}</button><span class="spacer"></span><button id="r-close">Cerrar</button></div>
  </div>`;
  box.scrollIntoView({ behavior: "smooth" });
  const sync = () => {
    const base = $("#r-base").value, ok = roleSections(base);
    $("#r-base-hint").textContent = BASE_ROLE_HINT[base];
    ROLE_SECTIONS.forEach(([k, , , subs]) => {
      const parent = $(`[data-rsec="${k}"]`, box);
      [k, ...(subs ?? []).map(([sk]) => sk)].forEach((key) => {
        // Las pestañas de Families & Attendance también son las de Familias y Asistencia (Castellano).
        const parentOn = parent.checked || (k === "familias" && $('[data-rsec="familias_es"]', box)?.checked);
        const i = $(`[data-rsec="${key}"]`, box), off = !ok[k] || (key !== k && !parentOn);
        i.disabled = off; i.closest(".sec-row").classList.toggle("off", off);
      });
    });
  };
  $("#r-base").onchange = sync; sync();
  $$("[data-rsec]", box).forEach((i) => i.addEventListener("change", sync));
  $("#r-close").onclick = () => (box.innerHTML = "");
  $("#r-save").onclick = () => run(async () => {
    const name = $("#r-name").value.trim();
    if (name.length < 2) return toast("Escribí el nombre del rol.", true);
    const base = $("#r-base").value;
    if (r && r.base_role !== base && !confirm(`Los usuarios con el rol “${r.name}” pasan a tener los permisos de ${ROLE_LABEL[base]}. ¿Seguir?`)) return;
    const row = { name, base_role: base, description: $("#r-desc").value.trim() || null,
      sections: $$("[data-rsec]", box).filter((i) => i.checked && !i.disabled).map((i) => i.dataset.rsec) };
    try {
      if (r) check(await sb.from("custom_roles").update(row).eq("id", r.id).select("id"));
      else check(await sb.from("custom_roles").insert(row).select("id"));
    } catch (e) { throw /duplicate|custom_roles_name/i.test(e.message) ? new Error("Ya hay un rol con ese nombre.") : e; }
    toast(r ? "Rol actualizado" : "Rol creado"); renderRoles();
  });
}
// Opciones del desplegable de rol en Administrator: roles de siempre + roles personalizados ("c:<id>").
function roleOptions(cur, { family = false, labels = ROLE_FULL } = {}) {
  // El directivo de nivel solo da roles Docente o Consulta (y los personalizados con esa base).
  const okBase = (r) => !S.dirScoped || ["docente", "consulta"].includes(r) || cur === r;
  // Solo roles personalizados. Un usuario que todavía tiene un rol de siempre lo ve marcado, para no cambiárselo sin querer.
  const list = S.customRoles.filter((c) => (okBase(c.base_role) && (family || c.base_role !== "familia")) || cur === "c:" + c.id);
  const legacy = cur && !cur.startsWith("c:") ? `<option value="${cur}" selected>${esc(labels[cur] ?? ROLE_LABEL[cur])} (sin rol personalizado)</option>` : "";
  return legacy + list.map((c) => `<option value="c:${c.id}" ${cur === "c:" + c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")
    || `<option value="" disabled selected>Primero creá un rol en Roles personalizados</option>`;
}
const ROLE_FULL = { docente: "Docente", consulta: "Consulta (solo lectura)", impresion: "Impresión (solo lista de impresión)", preceptoria: "Preceptoría (asistencia y familias)", direccion: "Dirección", familia: "Padres (padre, madre o tutor)" };
// "c:<id>" → rol base + id del rol personalizado; un rol de siempre → sin rol personalizado.
function pickRole(v) {
  if (!v) throw new Error("Elegí un rol.");
  if (!v.startsWith("c:")) return { role: v, custom_role_id: null };
  const c = S.customRoles.find((x) => x.id === v.slice(2));
  return { role: c?.base_role ?? "docente", custom_role_id: c?.id ?? null };
}
const roleLabelOf = (u) => S.customRoles.find((c) => c.id === u.custom_role_id)?.name ?? ROLE_LABEL[u.role];

// Administración: pantalla propia, solo Dirección.
function enterAdmin(dept = "en") {
  if (!isDir() || !sectionOn(dept === "es" ? "admin_es" : "admin")) return enterHub();
  setDept(dept);
  show("admin");
  paintWho();
  S.tab = "admin";
  run(renderAdmin);
}
// Entra al módulo de Evaluaciones (pantalla de siempre).
async function enterEvaluaciones(dept = "en") {
  setDept(dept);
  if ($("#leg-return")) $("#leg-return").hidden = true;   // entrada normal: sin el botón de volver al legajo
  show("app");
  paintWho();
  $("#view-app .brand-name").textContent = dept === "es" ? "Evaluación y Seguimiento" : "Student Assessment & Progress";
  const list = deptCourses();
  $("#sel-course").innerHTML = courseOptions(list);
  if (!list.some((c) => c.id === S.course)) S.course = list[0]?.id ?? null;
  $("#sel-course").value = S.course ?? "";
  S.descriptors = null;
  applySubjects(); paintTabs();
  S.tab = "inicio";
  $$("button[data-tab]").forEach((x) => x.classList.toggle("active", x.dataset.tab === "inicio"));
  await run(async () => {
    if (!S.course && !isDir()) return renderInicio();
    await loadCourse();
    refreshAlertBadge();
  });
}
// Planificación: la aplicación del zip, sin cambios, guardada en el bucket privado de Supabase.
// Solo la leen docentes y Dirección activos (política de storage); no queda publicada en la web.
// Cliente para la planificación de Castellano: misma sesión, con el encabezado que separa los datos (039).
let sbEs = null;
function planClient(dept) {
  if (dept !== "es") return sb;
  if (!sbEs) sbEs = supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
    global: { headers: { "x-fd-dept": "es" }, fetch: (...a) => window.NX_FETCH(...a) },
    accessToken: async () => (await sb.auth.getSession()).data.session?.access_token ?? null,
  });
  return sbEs;
}
// Planificación: una sección más (planificacion.js), dibujada en #plan-root con el cliente de la app.
let PLAN = null, PLAN_NOTE = null;
async function enterPlan(dept = "en") {
  await flushPlan();   // lo pendiente de la planificación anterior se guarda con su propio cliente
  PLAN?.stop?.(); PLAN_NOTE?.destroy(); PLAN = PLAN_NOTE = null;
  setDept(dept);
  show("plan");
  paintWho();
  $("#view-plan .brand-name").textContent = dept === "es" ? "Planificación" : "Curriculum & Planning";
  const client = window.FD_SB = planClient(dept);
  $("#view-plan [data-go=\"hub\"]").hidden = S.profile?.role === "impresion";
  // Una planificación por grado: la docente ve los grados de sus cursos y edita los que tiene con permiso.
  // Dirección y Consulta ven todos; edita Dirección. (La base aplica las mismas reglas.)
  // Inglés: grados 1–6 de Primaria. Castellano: 1–6 Primaria y 7–12 Secundaria (1.º a 6.º año).
  const role = S.profile?.role ?? "", es = dept === "es";
  const levelOf = (id) => { const c = S.courses.find((x) => x.id === id), st = c?.stage ?? "primaria";
    return !c ? null : st === "primaria" ? c.level : es && st === "secundaria" ? c.level + 6 : null; };
  const all = es ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3, 4, 5, 6];
  const mine = (pred) => [...new Set(S.access.filter((a) => (a.department ?? "en") === dept && pred(a)).map((a) => levelOf(a.course_id)).filter(Boolean))].sort((x, y) => x - y);
  const view = role === "direccion" || role === "consulta" ? all : mine(() => true);
  const edit = role === "direccion" ? all : role === "docente" ? mine((a) => a.can_edit) : [];
  Object.assign(window, { FD_ROLE: role, FD_GRADES: view, FD_EDIT: edit, FD_DEPT: dept, FD_ME: S.user?.id ?? null });
  const root = $("#plan-root");
  root.lang = es ? "es" : "en";
  // Castellano: el mismo código, con los textos traducidos por planificacion_es.js.
  let mount = window.PLAN_MOUNT, help = {};
  if (es) {
    try { mount = new Function("return (" + window.PLAN_ES(window.PLAN_MOUNT.toString()).html + ")")(); help = window.PLAN_ES_HELP; }
    catch (e) { root.innerHTML = `<p style="padding:24px">No se pudo abrir la planificación. ${esc(e?.message ?? "")}</p>`; return; }
  }
  PLAN = mount(root, client, help.TR, help.GL, help.GS);
  // Comentarios de Dirección sobre la hoja (052): una capa encima, sin tocar la planificación.
  PLAN_NOTE = window.PLAN_NOTES?.(root, client, () => PLAN?.state?.()) ?? null;
}
// Antes de salir de Planificación, guarda lo que quedó pendiente.
async function flushPlan() {
  try { await PLAN?.flush?.(); } catch { /* sin planificación abierta */ }
}
addEventListener("pagehide", () => { flushPlan(); });
// Cortes de internet: lo que la planificación no pudo guardar se reintenta solo al volver la conexión (y cada 20 s),
// y si se intenta cerrar la página con cambios sin guardar, el navegador pregunta antes.
const planUnsaved = () => /^Not saved|^Saving|^No se guardó|^Guardando/.test($("#pl-saved")?.textContent ?? "");
addEventListener("online", () => planUnsaved() && flushPlan());
setInterval(() => { if (planUnsaved() && navigator.onLine !== false) flushPlan(); }, 20000);
addEventListener("beforeunload", (e) => { if (planUnsaved() || (window.NXNET?.pending().length ?? 0)) { e.preventDefault(); e.returnValue = ""; } });
// Botones de navegación: "Entrar" en las tarjetas del hub y "← Inicio" en cada módulo.
document.addEventListener("click", async (e) => {
  const g = e.target.closest("[data-enter],[data-go]"); if (!g) return;
  await flushPlan();
  goSection(g.dataset.enter || g.dataset.go);
});
function goSection(target) {
  const role = S.profile?.role;
  if (role === "familia") return;   // las familias solo usan su portal
  if (target === "super") return enterSuper();
  if (["evaluaciones", "planificacion", "familias", "mensajes", "actos", "admisiones", "vacantes", "horarios", "aula", "familias_es", "eval_es", "plan_es"].includes(target) && !sectionOn(target)) return enterHub();
  // Admisiones y Vacantes son de todo el colegio y van siempre en castellano.
  setDept(target.endsWith("_es") || ["admisiones", "vacantes", "horarios"].includes(target) ? "es" : EN_CARDS.includes(target) ? "en" : hubDept());
  if (target === "evaluaciones" && !["impresion", "preceptoria"].includes(role)) enterEvaluaciones("en");
  else if (target === "eval_es" && !["impresion", "preceptoria"].includes(role)) enterEvaluaciones("es");
  else if (target === "planificacion" && role !== "preceptoria") enterPlan("en");
  else if (target === "plan_es" && !["preceptoria", "impresion"].includes(role)) enterPlan("es");
  else if (target === "familias" && role !== "impresion") enterFam("fam");
  else if (target === "familias_es" && role !== "impresion") enterFam("fam", "es");
  else if (target === "admin_es") enterAdmin("es");
  else if (target === "milegajo" && role === "docente" && window.LEGDOC) window.LEGDOC.enterSelf();
  else if (target === "mensajes" && role !== "impresion") enterFam("msg", hubDept());
  else if (target === "actos" && S.actAccess && role !== "impresion") window.ACTOS.enter();
  else if (target === "horarios" && roleSections(role).horarios) window.HOR.enter();
  else if (target === "aula" && roleSections(role).aula && window.AULA) window.AULA.enter();
  else if (target === "disciplina" && roleSections(role).disciplina && window.DISC) window.DISC.enter();
  else if (target === "plandia" && roleSections(role).plandia && window.PLANDIA) window.PLANDIA.enter();
  else if (target === "reuniones" && roleSections(role).reuniones && window.REU) window.REU.enter();
  else if (target === "admisiones" && ["direccion", "preceptoria"].includes(role)) window.ADM.enter("adm");
  else if (target === "vacantes" && ["direccion", "preceptoria"].includes(role)) window.ADM.enter("vac");
  else if (target === "admin") enterAdmin();
  else if (target === "hub" && (role !== "impresion" || !sectionOn("planificacion"))) enterHub();
  else if (target !== "hub") enterHub();   // sección desconocida o sin permiso: al inicio
}
// En el celular: botón fijo para volver a Mensajes (la versión para el teléfono).
function showPhoneBack() {
  if ($("#phone-back")) return;
  const a = document.createElement("a");
  a.id = "phone-back"; a.className = "phone-back"; a.href = "mensajes.html";
  a.innerHTML = "💬 Mensajes";
  document.body.appendChild(a);
}
function localGet(k) { try { return localStorage.getItem("fd_" + k); } catch { return null; } }
function localSet(k, v) { try { localStorage.setItem("fd_" + k, v); } catch { /* sin almacenamiento */ } }

$("#sel-course").addEventListener("change", async (e) => { S.course = e.target.value; S.ficha = null; localSet("course", S.course); await loadCourse(); });
$("#sel-term").addEventListener("change", (e) => { S.term = Number(e.target.value); localSet("term", S.term); render(); });
// Pestañas del curso (abajo) y Alertas / Administración (barra superior).
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]"); if (!b) return;
  S.tab = b.dataset.tab; S.ficha = null; S.fichaFrom = null;
  $$("button[data-tab]").forEach((x) => x.classList.toggle("active", x === b));
  render();
});

// Pestañas según departamento y nivel: en Jardín de Castellano no hay notas, hay informe conceptual.
function paintTabs() {
  const kj = isEs() && window.CAST?.isJardin();
  const tb = (k) => $(`#tabs button[data-tab="${k}"]`);
  tb("general").textContent = kj ? "Informe conceptual" : "Vista general";
  tb("evaluaciones").hidden = kj; tb("trimestrales").hidden = kj;
  tb("reportcards").textContent = isEs() ? (kj ? "Informe de desempeño" : "Boletín") : "Report Cards";
  if (kj && ["evaluaciones", "trimestrales"].includes(S.tab)) S.tab = "general";
  tb("cambridge").hidden = !cambridgeOn();
  if (S.tab === "cambridge" && !cambridgeOn()) S.tab = "inicio";
}

// ---------- Cambridge Exams (058): la app de Coordinación de Inglés, en un iframe ----------
// La página (app/cambridge.html) usa este puente: cohortes en public.cambridge_cohorts,
// archivos en el bucket privado "cambridge" (oficial/ y papers/) y los alumnos de Junior 3 a 6.
const cambridgeOn = () => !isEs() && ["direccion", "docente", "consulta"].includes(S.profile?.role);
window.CAMB = {
  get canEdit() { return ["direccion", "docente"].includes(S.profile?.role); },
  get year() { return CAL.year; },
  async load() {
    const rows = check(await sb.from("cambridge_cohorts").select("year, data, updated_at"));
    return { data: Object.fromEntries(rows.map((r) => [r.year, r.data])), stamps: Object.fromEntries(rows.map((r) => [r.year, r.updated_at])) };
  },
  // Guarda una cohorte. Si alguien la cambió desde que se cargó (otra fecha de guardado), avisa con conflict.
  async save(year, data, stamp) {
    if (!stamp) {
      const { data: row, error } = await sb.from("cambridge_cohorts").insert({ year, data }).select("updated_at").single();
      if (error) throw Object.assign(new Error(error.message), { conflict: /duplicate/i.test(error.message) });
      return row.updated_at;
    }
    const rows = check(await sb.from("cambridge_cohorts").update({ data }).eq("year", year).eq("updated_at", stamp).select("updated_at"));
    if (!rows.length) throw Object.assign(new Error("conflicto"), { conflict: true });
    return rows[0].updated_at;
  },
  async url(path) {
    const { data, error } = await sb.storage.from("cambridge").createSignedUrl(path, 300);
    if (error || !data) throw new Error(/not found/i.test(error?.message ?? "") ? "todavía no está cargado en el sistema." : error?.message ?? "no disponible");
    return data.signedUrl;
  },
  async upload(path, file) {
    const { error } = await sb.storage.from("cambridge").upload(path, file, { upsert: true, contentType: file.type || undefined });
    if (error) throw new Error(error.message);
  },
  async remove(path) { await sb.storage.from("cambridge").remove([path]); },
  canMessage: () => !!window.MSG?.composeFor && ["direccion", "docente"].includes(S.profile?.role) && sectionOn("mensajes"),
  // Abre el "Mensaje nuevo" de la app, parado en un curso del grado.
  compose({ grade, subject, body, onSent }) {
    const course = S.courses.find((c) => (c.stage ?? "primaria") === "primaria" && c.level === grade
      && (S.profile.role !== "docente" || S.access.some((a) => a.course_id === c.id)));
    window.MSG.composeFor({ course: course?.id, subject, body, onSent });
  },
  // Alumnos activos de Junior <grado> (A y B) que el usuario puede ver.
  async students(grade) {
    const courses = S.courses.filter((c) => (c.stage ?? "primaria") === "primaria" && c.level === grade);
    if (!courses.length) return [];
    const rows = await fetchAll(() => sb.from("students").select("id, first_name, last_name, course_id, active").in("course_id", courses.map((c) => c.id)).order("last_name").order("first_name"));
    const name = Object.fromEntries(courses.map((c) => [c.id, c.name]));
    return rows.filter((r) => r.active).map((r) => ({ id: r.id, name: `${r.last_name}, ${r.first_name}`, course: name[r.course_id] ?? r.course_id }));
  },
};
async function renderCambridge() {
  const html = await (await fetch(new URL("cambridge.html", APP_SRC).href + "?v=" + Date.now())).text();
  main().innerHTML = `<iframe id="camb-frame" title="Cambridge Exams" style="display:block;width:100%;border:0;background:transparent"></iframe>`;
  const f = $("#camb-frame");
  const fit = () => { if (!f.isConnected) return removeEventListener("resize", fit); f.style.height = Math.max(480, innerHeight - f.getBoundingClientRect().top - 12) + "px"; };
  fit(); addEventListener("resize", fit);
  f.srcdoc = html;
}
async function loadCourse() {
  applySubjects(); paintTabs();
  if (!S.course) return render();
  await run(async () => {
    S.students = await fetchAll(() => sb.from("students").select("*").eq("course_id", S.course).order("last_name").order("first_name"));
  });
  render();
}
const activeStudents = () => S.students.filter((s) => s.active);

function render() {
  $("#readonly-banner").hidden = !S.course || canEdit() || S.tab === "admin" || S.tab === "alertas" || S.tab === "inicio" || S.tab === "cambridge";
  // En la pestaña Inicio no se muestran el año ni los selectores de curso y trimestre.
  const home = S.tab === "inicio" || S.tab === "cambridge";
  [$("#view-app .brand-sub"), $("#sel-course").closest("label"), $("#sel-term").closest("label")].forEach((el) => el && (home ? el.style.setProperty("display", "none", "important") : el.style.removeProperty("display")));
  const views = { inicio: renderInicio, general: renderGeneral, evaluaciones: renderEvaluaciones, trimestrales: renderTrimestrales, alumnos: renderAlumnos, reportcards: renderReportCards, cambridge: renderCambridge, alertas: renderAlertas, admin: renderAdmin };
  if (isEs()) {
    views.reportcards = window.CAST.boletin;
    if (window.CAST.isJardin() && S.tab !== "inicio") views.general = views.evaluaciones = views.trimestrales = window.CAST.conceptual;
  }
  run(() => views[S.tab]());
}

// ---------- Inicio: los cursos asignados de un vistazo ----------
function greeting() {
  const h = new Date().getHours();
  if (S.dept === "es") return h < 12 ? "Buen día" : h < 19 ? "Buenas tardes" : "Buenas noches";
  return h < 12 ? "Good morning" : h < 19 ? "Good afternoon" : "Good evening";
}
function firstName() {
  const n = (S.profile?.full_name || "").trim();
  return n ? n.split(/\s+/)[0] : (S.profile?.email || "").split("@")[0];
}
// Cambia de curso y abre una pestaña (opcionalmente, una evaluación nueva).
async function openCourse(courseId, tab, newEval = false) {
  S.course = courseId; $("#sel-course").value = courseId; localSet("course", courseId);
  S.tab = tab; S.ficha = null; S.fichaFrom = null;
  applySubjects(); paintTabs();
  if (isEs() && window.CAST?.isJardin() && tab === "evaluaciones") { S.tab = "general"; newEval = false; }
  $$("button[data-tab]").forEach((x) => x.classList.toggle("active", x.dataset.tab === S.tab));
  S.students = await fetchAll(() => sb.from("students").select("*").eq("course_id", S.course).order("last_name").order("first_name"));
  if (newEval) { $("#readonly-banner").hidden = true; return editEvaluacion(null); }
  render();
}

async function renderInicio() {
  const myCourses = deptCourses();                   // cursos asignados en este departamento (Dirección: todos)
  const ids = myCourses.map((c) => c.id);
  if (!ids.length) {
    main().innerHTML = `<section class="home"><div class="home-hero"><img class="hero-crest" src="img/escudo.png" alt=""><p class="home-eyebrow">Farmingdale College · ${isEs() ? "Departamento de Castellano" : "English Department"}</p>
      <h1 class="home-title">${greeting()}, ${esc(firstName())}</h1></div>
      <div class="empty">Todavía no tenés cursos asignados. Pedile a Dirección que te los asigne.</div></section>`;
    return;
  }
  const [students, assessments, official, lowsAll] = await Promise.all([
    fetchAll(() => sb.from("students").select("id, course_id, full_name, active").in("course_id", ids).eq("active", true)),
    fetchAll(() => sb.from("assessments").select("id, course_id, subject_id, name, date").in("course_id", ids).eq("term", S.term).order("date", { ascending: false })),
    fetchAll(() => sb.from(officialView()).select("student_id, course_id, official_avg").in("course_id", ids).eq("term", S.term)),
    fetchAll(() => sb.from("term_grades").select("student_id, subject_id, score").eq("term", S.term).lte("score", 6)),
  ]);
  // Los permisos de la base ya limitan a los cursos visibles; se filtra por curso acá.
  const dsub = deptSubjectIds();
  const lows = lowsAll.filter((g) => dsub.has(g.subject_id));

  const byCourse = Object.fromEntries(ids.map((id) => [id, { students: [], evals: [], official: [], lows: new Map() }]));
  students.forEach((s) => byCourse[s.course_id].students.push(s));
  assessments.forEach((a) => byCourse[a.course_id].evals.push(a));
  official.forEach((o) => o.official_avg != null && byCourse[o.course_id].official.push(Number(o.official_avg)));
  const stCourse = Object.fromEntries(students.map((s) => [s.id, s]));
  lows.forEach((g) => {
    const s = stCourse[g.student_id]; if (!s) return;
    const m = byCourse[s.course_id].lows;
    if (!m.has(s.id)) m.set(s.id, { s, subjects: [] });
    m.get(s.id).subjects.push(g.subject_id);
  });

  const totalStudents = students.length;
  const totalEvals = assessments.length;
  const totalLow = ids.reduce((t, id) => t + byCourse[id].lows.size, 0);
  const today = new Date().toLocaleDateString(isEs() ? "es-AR" : "en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const card = (c) => {
    const d = byCourse[c.id];
    const avg = d.official.length ? d.official.reduce((a, b) => a + b, 0) / d.official.length : null;
    const last = d.evals[0];
    const edit = canEdit(c.id);
    const low = [...d.lows.values()].sort((a, b) => b.subjects.length - a.subjects.length);
    return `<article class="course-card">
      <header class="course-card-head">
        <div><div class="course-level">${c.stage === "jardin" ? "Jardín · Sala de " + c.level : isEs() ? (c.stage === "secundaria" ? "Secundaria · " + c.level + ".º año" : "Primaria · " + c.level + ".º grado") : esc(STAGE_LABEL[c.stage ?? "primaria"]) + " " + c.level}</div><h2 class="course-name">${esc(c.name)}</h2></div>
        <span class="role-chip ${edit ? "edit" : ""}">${edit ? "Edición" : "Solo lectura"}</span>
      </header>
      <dl class="course-stats">
        <div><dt>Alumnos</dt><dd>${d.students.length}</dd></div>
        <div><dt>Evaluaciones</dt><dd>${d.evals.length}</dd></div>
        <div><dt>${isEs() ? "Promedio general" : "Promedio oficial"}</dt><dd>${avg != null ? grade(Math.round(avg * 100) / 100) : "—"}</dd></div>
      </dl>
      <div class="course-attention">
        <div class="attention-title">${low.length ? `<span class="dot"></span>${low.length} alumno${low.length > 1 ? "s" : ""} con materias en 6 o menos` : `<span class="dot ok"></span>Ningún alumno con materias en 6 o menos`}</div>
        ${low.length ? `<ul>${low.slice(0, 3).map((x) => `<li><button class="link" data-st="${x.s.id}" data-course="${c.id}">${esc(x.s.full_name)}</button>
          <span class="hint">${x.subjects.length} materia${x.subjects.length > 1 ? "s" : ""}</span></li>`).join("")}
          ${low.length > 3 ? `<li class="hint">y ${low.length - 3} más</li>` : ""}</ul>` : ""}
      </div>
      <p class="course-last">${last ? `Última evaluación: <b>${esc(last.name)}</b> · ${esc(subjectName(last.subject_id))} · ${fmtDate(last.date)}` : "Todavía no hay evaluaciones en este trimestre."}</p>
      <footer class="course-actions">
        <button class="primary" data-open-course="${c.id}">Abrir curso</button>
        ${edit ? `<button data-new-eval="${c.id}">+ Cargar evaluación</button>` : ""}
      </footer>
    </article>`;
  };

  if (S.tab !== "inicio") return;   // mientras cargaba se pasó a otra pestaña (p. ej., desde el legajo docente)
  main().innerHTML = `<section class="home">
    <div class="home-hero">
      <img class="hero-crest" src="img/escudo.png" alt="">
      <p class="home-eyebrow">Farmingdale College · ${isEs() ? "Departamento de Castellano" : "English Department"} · ${CAL.year}</p>
      <h1 class="home-title">${greeting()}, ${esc(firstName())}</h1>
      <p class="home-sub">${today.charAt(0).toUpperCase() + today.slice(1)}${CAL.label(isEs()) ? " · " + CAL.label(isEs()) : ""}</p>
      <p class="home-motto">${isEs() ? "Aprender a aprender" : "Seek to Achieve"}</p>
    </div>
    <div class="home-summary">
      <div><span class="num">${ids.length}</span><span class="lbl">${isDir() ? "cursos" : ids.length === 1 ? "curso asignado" : "cursos asignados"}</span></div>
      <div><span class="num">${totalStudents}</span><span class="lbl">alumnos</span></div>
      <div><span class="num">${totalEvals}</span><span class="lbl">evaluaciones en el trimestre</span></div>
      <div class="${totalLow ? "warn" : ""}"><span class="num">${totalLow}</span><span class="lbl">alumnos a acompañar</span></div>
    </div>
    <h3 class="home-section">${isDir() ? "Cursos" : "Mis cursos"}</h3>
    <div class="course-grid">${myCourses.map(card).join("")}</div>
  </section>`;

  $$("[data-open-course]").forEach((b) => b.addEventListener("click", () => run(() => openCourse(b.dataset.openCourse, "general"))));
  $$("[data-new-eval]").forEach((b) => b.addEventListener("click", () => run(() => openCourse(b.dataset.newEval, "evaluaciones", true))));
  $$("[data-st]").forEach((b) => b.addEventListener("click", () => run(() => openFicha(b.dataset.st, b.dataset.course, "inicio"))));
}

// ---------- Vista general ----------
async function renderGeneral() {
  const [grades, official] = await Promise.all([
    fetchAll(() => sb.from("term_grades").select("student_id, subject_id, score").eq("term", S.term).in("student_id", S.students.map((s) => s.id))),
    fetchAll(() => sb.from(officialView()).select("student_id, official_avg, notas_cargadas").eq("course_id", S.course).eq("term", S.term)),
  ]);
  const g = {}; grades.forEach((r) => ((g[r.student_id] ??= {})[r.subject_id] = r.score));
  const o = Object.fromEntries(official.map((r) => [r.student_id, r]));
  const st = activeStudents();
  const completos = st.filter((s) => o[s.id]?.official_avg != null).length;
  S.lastGeneral = { st, g, o };

  main().innerHTML = `
    <h2 class="print-title">${esc(courseName(S.course))} · ${S.term}.º trimestre</h2>
    <div class="toolbar no-print">
      <div><h2>${esc(courseName(S.course))} · ${S.term}.º trimestre</h2>
      <div class="hint">${isEs() ? "Promedio general = promedio de las notas trimestrales de todas las materias. Aparece cuando están todas." : "Promedio oficial = (Oral Work + Use of English + Reading + Writing) ÷ 4. Literature y Working Habits no entran. Se muestra con 2 decimales hasta definir el redondeo."}</div></div>
      <div class="spacer"></div>
      <button id="exp-csv">Exportar a Excel (CSV)</button>
      <button onclick="window.print()">Imprimir</button>
    </div>
    <div class="stats"><span>Alumnos: <b>${st.length}</b></span><span>Con ${isEs() ? "promedio general" : "promedio oficial"} completo: <b>${completos}</b></span></div>
    <div class="table-wrap"><table>
      <thead><tr><th>#</th><th>Alumno</th>
        ${S.subjects.map((s) => `<th class="num ${s.in_official_avg ? "inavg" : ""}">${esc(s.name)}${s.in_official_avg ? " *" : ""}</th>`).join("")}
        <th class="num official">${OFFICIAL_LABEL()}</th></tr></thead>
      <tbody>${st.map((s, i) => `<tr class="clickable" data-ficha="${s.id}" title="Ver la ficha de ${esc(s.full_name)}">
        <td class="idx">${i + 1}</td><td class="name"><span class="name-link">${esc(s.full_name)}</span></td>
        ${S.subjects.map((sub) => `<td class="num">${grade(g[s.id]?.[sub.id])}</td>`).join("")}
        <td class="num official">${o[s.id]?.official_avg != null ? grade(o[s.id].official_avg) : `<span class="hint">${o[s.id]?.notas_cargadas ?? 0}/4</span>`}</td>
      </tr>`).join("")}</tbody>
    </table></div>
    <p class="hint">* Materias que forman el ${isEs() ? "promedio general" : "promedio oficial"} del boletín.</p>`;
  $("#exp-csv").onclick = exportGeneralCsv;
  $$("tr[data-ficha]").forEach((tr) => tr.addEventListener("click", () => run(() => openFicha(tr.dataset.ficha, S.course, "general"))));
}

// Abre la ficha de un alumno desde cualquier pestaña; "Volver" regresa a la pestaña de origen.
async function openFicha(studentId, courseId, from) {
  S.fichaFrom = from;
  if (courseId !== S.course) {
    S.course = courseId; $("#sel-course").value = courseId; localSet("course", courseId);
    S.students = await fetchAll(() => sb.from("students").select("*").eq("course_id", S.course).order("last_name").order("first_name"));
    applySubjects(); paintTabs();
  }
  S.tab = "alumnos"; S.ficha = studentId;
  $$("button[data-tab]").forEach((x) => x.classList.toggle("active", x.dataset.tab === "alumnos"));
  render();
}
function exportGeneralCsv() {
  const { st, g, o } = S.lastGeneral;
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const num = (v) => (v == null ? "" : String(v).replace(".", ","));
  const head = ["Alumno", ...S.subjects.map((s) => s.name), OFFICIAL_LABEL()];
  const rows = st.map((s) => [q(s.full_name), ...S.subjects.map((sub) => num(g[s.id]?.[sub.id])), num(o[s.id]?.official_avg)]);
  const csv = "﻿" + [head.map(q).join(";"), ...rows.map((r) => r.join(";"))].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `${courseName(S.course).replace(/\s/g, "_")}_T${S.term}_${CAL.year}.csv`;
  a.click(); URL.revokeObjectURL(a.href);
}

// ---------- Evaluaciones cotidianas ----------
async function renderEvaluaciones(filterSubject = S.evalSubject ?? "") {
  S.evalSubject = filterSubject;
  let q = () => {
    let b = sb.from("assessments").select("*").eq("course_id", S.course).eq("term", S.term).order("date", { ascending: false }).order("created_at", { ascending: false });
    return filterSubject ? b.eq("subject_id", filterSubject) : b;
  };
  const list = await fetchAll(q);
  const ids = list.map((a) => a.id);
  const scores = ids.length ? await fetchAll(() => sb.from("assessment_scores").select("assessment_id, score, recovery_score").in("assessment_id", ids)) : [];
  const agg = {};
  scores.forEach((r) => { if (r.score == null) return; const x = (agg[r.assessment_id] ??= { n: 0, sum: 0, rec: 0 }); x.n++; x.sum += Number(effScore(r)); if (r.recovery_score != null) x.rec++; });
  const total = activeStudents().length;

  main().innerHTML = `
    <div class="toolbar">
      <label>Materia <select id="f-subject"><option value="">Todas</option>
        ${S.subjects.map((s) => `<option value="${s.id}" ${s.id === filterSubject ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      <div class="spacer"></div>
      ${canEdit() ? `<button class="primary" id="new-eval">+ Nueva evaluación</button>` : ""}
    </div>
    ${list.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Fecha</th><th>Materia</th><th>Evaluación</th><th class="num">Notas cargadas</th><th class="num">Promedio</th></tr></thead>
      <tbody>${list.map((a) => `<tr class="clickable" data-id="${a.id}">
        <td>${fmtDate(a.date)}</td><td>${esc(subjectName(a.subject_id))}</td><td>${esc(a.name)}${aulaTag(a)}</td>
        <td class="num">${agg[a.id]?.n ?? 0}/${total}${agg[a.id]?.rec ? ` <span class="hint">· ${agg[a.id].rec} recup.</span>` : ""}</td>
        <td class="num">${agg[a.id] ? grade(agg[a.id].sum / agg[a.id].n) : ""}</td></tr>`).join("")}</tbody>
    </table></div>` : `<div class="empty">No hay evaluaciones cargadas para ${S.term}.º trimestre${filterSubject ? " en " + esc(subjectName(filterSubject)) : ""}.</div>`}`;
  $("#f-subject").onchange = (e) => run(() => renderEvaluaciones(e.target.value));
  $("#new-eval")?.addEventListener("click", () => run(() => editEvaluacion(null)));
  $$("tr[data-id]").forEach((tr) => tr.addEventListener("click", () => run(() => editEvaluacion(list.find((a) => a.id === tr.dataset.id)))));
}

// Parsea puntos de un ítem: vacío → null, inválido o fuera de rango → NaN.
function parsePoints(v, max) {
  v = String(v ?? "").trim().replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return n >= 0 && n <= max ? Math.round(n * 100) / 100 : NaN;
}
// Misma fórmula que la base: puntos ÷ total × 10, 2 decimales, mínimo 1. Null si falta algún ítem.
function practicePreview(points, items) {
  if (!items.length || points.some((p) => p === null || Number.isNaN(p))) return null;
  const total = items.reduce((t, it) => t + it.max, 0);
  return Math.max(1, Math.round((points.reduce((t, p) => t + p, 0) / total) * 1000) / 100);
}

async function editEvaluacion(a) {
  const editable = canEdit();
  const dis = editable ? "" : "disabled";
  const [existing, dbItems] = a
    ? await Promise.all([
        fetchAll(() => sb.from("assessment_scores").select("*").eq("assessment_id", a.id)),
        fetchAll(() => sb.from("assessment_items").select("*").eq("assessment_id", a.id).order("position")),
      ])
    : [[], []];
  const dbPoints = dbItems.length
    ? await fetchAll(() => sb.from("item_scores").select("item_id, student_id, points").in("item_id", dbItems.map((i) => i.id)))
    : [];
  const byStudent = Object.fromEntries(existing.map((r) => [r.student_id, r]));
  const st = S.students.filter((s) => s.active || byStudent[s.id]);

  // Modelo editable de la planilla por ítems: Tema 1 y Tema 2, cada uno con sus ítems.
  // Cada ítem tiene una clave propia (key) y los puntos se guardan por clave: pts[alumno][key] = texto.
  let seq = 0;
  const newItem = (theme) => ({ key: "n" + seq++, theme, name: "", max: 0 });
  let items = dbItems.map((i) => ({ key: i.id, id: i.id, theme: i.theme ?? 1, name: i.name ?? "", max: Number(i.max_points), origMax: Number(i.max_points), origName: i.name ?? "" }))
    .sort((x, y) => x.theme - y.theme);
  const pts = {};
  dbPoints.forEach((p) => ((pts[p.student_id] ??= {})[p.item_id] = fmt(p.points)));
  let itemMode = dbItems.length > 0;
  if (itemMode && !items.some((it) => it.theme === 2)) items.push(newItem(2));   // prácticas viejas: falta el Tema 2
  // Tema de cada alumno: lo define Dirección (alumnos configurados = Tema 2, el resto Tema 1). La docente no lo cambia.
  const themeOf = Object.fromEntries(st.map((s) => [s.id, s.configured ? 2 : 1]));
  const THEMES = [1, 2];
  const themeItems = (th) => items.filter((it) => it.theme === th);
  const hasPts = (sid, its) => its.some((it) => (pts[sid]?.[it.key] ?? "") !== "");

  main().innerHTML = `
    <div class="toolbar"><button id="back">← Volver</button><div class="spacer"></div>
      ${a && editable ? `<button class="danger" id="del">Eliminar evaluación</button>` : ""}</div>
    <div class="panel">
      <h2>${a ? "Evaluación" : "Nueva evaluación"} · ${esc(courseName(S.course))}</h2>
      <div class="row">
        <label>Nombre de la evaluación <input id="e-name" ${dis} maxlength="120" placeholder="Ej.: Dictado unidad 2, Oral lesson, Concepto…" value="${esc(a?.name)}"></label>
        <label>Materia <select id="e-subject" ${dis}>${S.subjects.map((s) => `<option value="${s.id}" ${s.id === (a?.subject_id ?? S.evalSubject) ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
        <label>Trimestre <select id="e-term" ${dis}>${[1, 2, 3].map((t) => `<option value="${t}" ${t === (a?.term ?? S.term) ? "selected" : ""}>${t}.º</option>`).join("")}</select></label>
        <label>Fecha <input type="date" id="e-date" ${dis} value="${a?.date ?? today()}"></label>
      </div>
      <div id="e-quick"></div>
      ${a ? `<div class="hint">Creada ${fmtTs(a.created_at)} · última modificación ${fmtTs(a.updated_at)}</div>` : ""}
    </div>
    <div id="e-items-panel"></div>
    <div id="e-grid"></div>
    ${editable ? `<div class="toolbar" style="margin-top:1rem"><div class="spacer"></div><button class="primary" id="save">Guardar evaluación</button></div>` : ""}`;

  // --- Panel de ítems: por tema, cantidad, nombre y puntaje de cada uno ---
  const totalMax = (th) => themeItems(th).reduce((t, it) => t + (it.max > 0 ? it.max : 0), 0);
  function renderItemsPanel() {
    const box = $("#e-items-panel");
    if (!itemMode) return (box.innerHTML = "");
    box.innerHTML = `<div class="panel">
      <h3>Planilla de la práctica</h3>
      <p class="hint">La práctica tiene dos temas, cada uno con sus ítems y puntajes. A cada alumno se le asigna el tema que hizo y su nota sale de los ítems de ese tema: puntos obtenidos ÷ total del tema × 10.</p>
      ${THEMES.map((th) => `<div class="theme-def theme-${th}" data-th="${th}">
        <div class="row" style="align-items:end">
          <h4 class="theme-title">Tema ${th}</h4>
          <label style="max-width:180px">Cantidad de ítems <input type="number" class="i-count" min="1" max="30" ${dis} value="${themeItems(th).length}"></label>
          <div class="hint theme-total" style="margin-bottom:.8rem">Total: <b>/${fmt(totalMax(th))}</b> puntos</div>
        </div>
        <div class="items-def">${themeItems(th).map((it, k) => `<div class="item-def" data-key="${it.key}">
          <span class="item-num">${k + 1}</span>
          <input class="i-name" ${dis} maxlength="80" placeholder="Nombre (ej.: Vocabulary)" value="${esc(it.name)}">
          <span class="hint">/</span><input class="i-max" ${dis} inputmode="decimal" placeholder="pts" value="${it.max > 0 ? esc(fmt(it.max)) : ""}">
        </div>`).join("")}</div>
      </div>`).join("")}
    </div>`;
    $$(".theme-def", box).forEach((blk) => {
      const th = Number(blk.dataset.th);
      $(".i-count", blk).addEventListener("change", (e) => {
        const cur = themeItems(th), n = Math.max(1, Math.min(30, Math.floor(Number(e.target.value) || 1)));
        if (n < cur.length) {
          const gone = cur.slice(n);
          if (st.some((s) => hasPts(s.id, gone)) && !confirm(`Se van a quitar los ítems ${n + 1} a ${cur.length} del Tema ${th} con los puntajes ya cargados. ¿Seguir?`)) { e.target.value = cur.length; return; }
          const keys = new Set(gone.map((it) => it.key));
          items = items.filter((it) => !keys.has(it.key));
          st.forEach((s) => keys.forEach((k) => pts[s.id] && delete pts[s.id][k]));
        }
        for (let i = cur.length; i < n; i++) items.push(newItem(th));
        items.sort((x, y) => x.theme - y.theme);
        renderItemsPanel(); renderGrid();
      });
      $$(".item-def", blk).forEach((row) => {
        const it = items.find((x) => x.key === row.dataset.key);
        $(".i-name", row).addEventListener("input", (e) => { it.name = e.target.value; renderGridHead(); });
        $(".i-max", row).addEventListener("input", (e) => {
          const v = Number(e.target.value.replace(",", "."));
          it.max = v > 0 ? v : 0;
          e.target.classList.toggle("bad", e.target.value.trim() !== "" && !(v > 0));
          $(".theme-total b", blk).textContent = "/" + fmt(totalMax(th));
          renderGridHead(); refreshAllFinals();
        });
      });
    });
  }

  // --- Grilla de alumnos ---
  function renderGridHead() {
    const head = $("#e-grid thead"); if (!head || !itemMode) return;
    head.innerHTML = gridHead();
  }
  const recHead = (rs = "") => `<th class="num rec-col" ${rs} title="Solo para notas menores que ${REC_MAX}. Reemplaza a la nota en el promedio.">Recuperatorio<div class="item-max">si la nota es &lt; ${REC_MAX}</div></th>`;
  const gridHead = () => itemMode
    ? `<tr><th rowspan="2">#</th><th rowspan="2">Alumno</th><th rowspan="2" class="num theme-col">Tema</th>
         ${THEMES.map((th) => `<th class="num theme-head theme-${th}" colspan="${themeItems(th).length}">Tema ${th} <span class="item-max">/${fmt(totalMax(th))}</span></th>`).join("")}
         <th rowspan="2" class="num official">Final</th><th rowspan="2" class="num official">Nota</th>${recHead('rowspan="2"')}<th rowspan="2">Observación</th></tr>
       <tr>${items.map((it) => `<th class="num item-col theme-${it.theme}" title="${esc(it.name)}">${themeItems(it.theme).indexOf(it) + 1}<div class="item-max">/${it.max > 0 ? fmt(it.max) : "?"}</div>${it.name ? `<div class="item-name">${esc(it.name)}</div>` : ""}</th>`).join("")}</tr>`
    : `<tr><th>#</th><th>Alumno</th><th class="num">Nota (1–10)</th>${recHead()}<th>Observación</th></tr>`;
  // Nota original de la fila (la escrita o la calculada por ítems) y si admite recuperatorio.
  const baseOf = (tr) => itemMode ? finalFor(tr.dataset.sid).nota : parseScore($(".score", tr).value);
  function refreshRec(tr) {
    const inp = $("input.rec", tr); if (!inp) return;
    const base = baseOf(tr), v = parseScore(inp.value);
    const can = base != null && !Number.isNaN(base) && base < REC_MAX;
    inp.disabled = !editable || (!can && v === null);
    inp.placeholder = can && editable ? "—" : "";
    inp.classList.toggle("bad", Number.isNaN(v) || (v !== null && !can));
    inp.classList.toggle("low", isLow(v));
    tr.classList.toggle("has-rec", v !== null && !Number.isNaN(v));
  }
  function finalFor(sid) {
    const th = themeOf[sid];
    if (!th) return { sum: 0, any: false, nota: null };
    const its = themeItems(th);
    const raw = its.map((it) => parsePoints(pts[sid]?.[it.key], it.max > 0 ? it.max : Infinity));
    const sum = raw.reduce((t, p) => t + (p > 0 ? p : 0), 0);
    return { sum, any: raw.some((p) => p !== null), nota: its.every((it) => it.max > 0) ? practicePreview(raw, its) : null };
  }
  function refreshFinal(tr) {
    const sid = tr.dataset.sid, th = themeOf[sid], f = finalFor(sid);
    // Solo se cargan puntos en los ítems del tema del alumno.
    $$("input.pts", tr).forEach((inp) => {
      const on = th === Number(inp.dataset.th);
      inp.disabled = !editable || !on;
      inp.closest("td").classList.toggle("off", !on);
    });
    $(".f-sum", tr).textContent = f.any ? fmt(f.sum) : "";
    $(".f-nota", tr).innerHTML = f.nota != null ? grade(f.nota) : (f.any ? '<span class="hint">incompleta</span>' : (th ? "" : '<span class="hint">elegí el tema</span>'));
    refreshRec(tr);
  }
  const refreshAllFinals = () => $$("#e-grid tr[data-sid]").forEach(refreshFinal);
  function renderGrid() {
    $("#e-grid").innerHTML = `<div class="table-wrap"><table class="${itemMode ? "grades-matrix" : ""}">
      <thead>${gridHead()}</thead>
      <tbody>${st.map((s, i) => `<tr data-sid="${s.id}">
        <td class="idx">${i + 1}</td><td class="name">${esc(s.full_name)}${s.active ? "" : ' <span class="chip">inactivo</span>'}</td>
        ${itemMode
          ? `<td class="num theme-col"><span class="theme-badge t${themeOf[s.id]}" title="${themeOf[s.id] === 2 ? "Alumno configurado por Dirección" : "Examen normal"}">Tema ${themeOf[s.id]}</span></td>` +
            items.map((it) => `<td class="num theme-${it.theme}"><input class="pts" data-key="${it.key}" data-th="${it.theme}" inputmode="decimal" ${dis} value="${esc(pts[s.id]?.[it.key] ?? "")}"></td>`).join("") +
            `<td class="num official f-sum"></td><td class="num official f-nota"></td>`
          : `<td class="num"><input class="score ${isLow(byStudent[s.id]?.score) ? "low" : ""}" inputmode="decimal" ${dis} value="${esc(fmt(byStudent[s.id]?.score))}"></td>`}
        <td class="num rec-col"><input class="rec" inputmode="decimal" ${dis} value="${esc(fmt(byStudent[s.id]?.recovery_score))}"></td>
        <td><input class="obs" ${dis} maxlength="500" value="${esc(byStudent[s.id]?.observation)}"></td></tr>`).join("")}</tbody>
    </table></div>
    ${itemMode ? `<p class="hint">El Tema 1 es el examen normal; el Tema 2 lo hacen los alumnos configurados por Dirección (${st.filter((s) => s.configured).length} en este curso). La asignación es automática y no se puede cambiar desde acá. Cargá los puntos de los ítems del tema de cada alumno: la nota la calcula el sistema cuando están todos (mínimo 1). Si un alumno no hizo un ítem, poné 0.</p>` : ""}
    <p class="hint">Recuperatorio: se habilita solo para quien sacó menos de ${REC_MAX}. La nota original queda guardada y a la vista; para el promedio cuenta solo la del recuperatorio.</p>`;
    if (itemMode) {
      $$("#e-grid select.theme").forEach((sel) => sel.addEventListener("change", () => {
        const tr = sel.closest("tr"), sid = tr.dataset.sid, prev = themeOf[sid], next = sel.value ? Number(sel.value) : null;
        const lost = prev && prev !== next ? themeItems(prev).filter((it) => (pts[sid]?.[it.key] ?? "") !== "") : [];
        if (lost.length && !confirm(`Se van a borrar los puntos que tiene cargados en el Tema ${prev}. ¿Seguir?`)) { sel.value = prev ?? ""; return; }
        lost.forEach((it) => { delete pts[sid][it.key]; const inp = $(`input.pts[data-key="${it.key}"]`, tr); inp.value = ""; inp.classList.remove("bad"); });
        themeOf[sid] = next;
        refreshFinal(tr);
      }));
      $$("#e-grid input.pts").forEach((inp) => inp.addEventListener("input", () => {
        const tr = inp.closest("tr"), it = items.find((x) => x.key === inp.dataset.key);
        (pts[tr.dataset.sid] ??= {})[it.key] = inp.value;
        inp.classList.toggle("bad", Number.isNaN(parsePoints(inp.value, it.max > 0 ? it.max : Infinity)));
        refreshFinal(tr);
      }));
      refreshAllFinals();
    } else {
      bindScoreInputs($("#e-grid"));
      $$("#e-grid input.score").forEach((inp) => inp.addEventListener("input", () => refreshRec(inp.closest("tr"))));
      $$("#e-grid tr[data-sid]").forEach(refreshRec);
    }
    $$("#e-grid input.rec").forEach((inp) => inp.addEventListener("input", () => refreshRec(inp.closest("tr"))));
  }

  // --- Modo por ítems: en Use of English / Literature, para Prácticas autónomas ---
  const setItemMode = (on) => {
    if (on === itemMode) return;
    itemMode = on;
    if (on && !items.length) items = [newItem(1), newItem(2)];
    renderItemsPanel(); renderGrid(); updateQuick();
  };
  const updateQuick = async () => {
    const box = $("#e-quick"); if (!box) return;
    const subject = $("#e-subject").value, term = Number($("#e-term").value);
    if (!editable || !PRACTICE_SUBJECTS.includes(subject)) { box.innerHTML = ""; return; }
    const same = await fetchAll(() => sb.from("assessments").select("id, name").eq("course_id", S.course).eq("subject_id", subject).eq("term", term));
    const nums = same.filter((x) => x.id !== a?.id).map((x) => practiceNumber(x.name)).filter((n) => n !== null);
    const next = nums.length ? Math.max(...nums) + 1 : 1;
    box.innerHTML = `<div class="quick">
      ${a ? "" : `<button type="button" id="e-practice">+ Práctica autónoma ${next}</button>`}
      <label class="check"><input type="checkbox" id="e-itemmode" ${itemMode ? "checked" : ""}> Planilla por ítems con Tema 1 y Tema 2</label>
      <span class="hint">${nums.length ? `${a ? "Hay otras" : "Ya hay"} ${nums.length} práctica${nums.length > 1 ? "s" : ""} en este trimestre.` : ""}</span></div>`;
    $("#e-practice")?.addEventListener("click", () => { $("#e-name").value = `Práctica autónoma ${next}`; setItemMode(true); $(".i-count")?.focus(); });
    $("#e-itemmode").onchange = (e) => {
      if (!e.target.checked && items.length && st.some((s) => hasPts(s.id, items))) {
        if (!confirm("Se van a quitar los ítems y sus puntajes. ¿Seguir?")) { e.target.checked = true; return; }
      }
      setItemMode(e.target.checked);
    };
  };
  $("#e-subject").addEventListener("change", () => {
    if (itemMode && !PRACTICE_SUBJECTS.includes($("#e-subject").value) && !dbItems.length) setItemMode(false);
    run(updateQuick);
  });
  $("#e-term").addEventListener("change", () => run(updateQuick));
  renderItemsPanel(); renderGrid(); run(updateQuick);

  $("#back").onclick = () => run(() => renderEvaluaciones());
  $("#del")?.addEventListener("click", () => run(async () => {
    if (!confirm(`¿Eliminar la evaluación “${a.name}” y todas sus notas? No se puede deshacer.`)) return;
    check(await sb.from("assessments").delete().eq("id", a.id));
    toast("Evaluación eliminada · notas trimestrales recalculadas"); refreshAlertBadge(); renderEvaluaciones();
  }));

  $("#save")?.addEventListener("click", () => run(async () => {
    const name = $("#e-name").value.trim();
    if (!name) return toast("Escribí el nombre de la evaluación.", true);
    const date = $("#e-date").value;
    if (!date) return toast("Elegí la fecha.", true);
    const obs = Object.fromEntries($$("#e-grid tr[data-sid]").map((tr) => [tr.dataset.sid, $(".obs", tr).value.trim() || null]));
    const rec = Object.fromEntries($$("#e-grid tr[data-sid]").map((tr) => [tr.dataset.sid, parseScore($(".rec", tr).value)]));
    if (Object.values(rec).some(Number.isNaN)) return toast("Hay notas de recuperatorio inválidas (en rojo). Deben ser números entre 1 y 10.", true);
    const recBad = $$("#e-grid tr[data-sid]").filter((tr) => {
      const b = baseOf(tr);
      return rec[tr.dataset.sid] !== null && !(b != null && !Number.isNaN(b) && b < REC_MAX);
    });
    if (recBad.length) return toast(`El recuperatorio es solo para notas menores que ${REC_MAX}: revisá ${recBad.map((tr) => $(".name", tr).textContent.trim()).join(", ")}.`, true);

    let simple = [], points = [];
    if (itemMode) {
      for (const th of THEMES) {
        if (!themeItems(th).length || themeItems(th).some((it) => !(it.max > 0))) return toast(`Completá los puntos de cada ítem del Tema ${th} (deben ser mayores que 0).`, true);
      }
      const noTheme = st.filter((s) => !themeOf[s.id] && hasPts(s.id, items));
      if (noTheme.length) return toast(`Elegí el tema de ${noTheme.map((s) => s.full_name).join(", ")}: tiene puntos cargados.`, true);
      for (const s of st) for (const it of items) {
        const mine = themeOf[s.id] === it.theme;
        const p = mine ? parsePoints(pts[s.id]?.[it.key], it.max) : null;
        if (Number.isNaN(p)) points.bad = true; else points.push({ sid: s.id, it, p });
      }
      if (points.bad) return toast("Hay puntajes inválidos (en rojo): deben estar entre 0 y el máximo del ítem.", true);
    } else {
      simple = $$("#e-grid tr[data-sid]").map((tr) => ({ student_id: tr.dataset.sid, score: parseScore($(".score", tr).value), recovery_score: rec[tr.dataset.sid], observation: obs[tr.dataset.sid] }));
      if (simple.some((r) => Number.isNaN(r.score))) return toast("Hay notas inválidas (marcadas en rojo). Deben ser números entre 1 y 10.", true);
    }

    const btn = $("#save"); btn.disabled = true;
    try {
      const fields = { course_id: S.course, subject_id: $("#e-subject").value, term: Number($("#e-term").value), date, name };
      const saved = a
        ? check(await sb.from("assessments").update(fields).eq("id", a.id).select().single())
        : check(await sb.from("assessments").insert(fields).select().single());

      if (itemMode) {
        // 1) Ítems que se quitaron (primero, así sus lugares quedan libres), nuevos, y los que suben de máximo o cambian de nombre.
        const removed = dbItems.filter((d) => !items.some((it) => it.id === d.id)).map((d) => d.id);
        if (removed.length) check(await sb.from("assessment_items").delete().in("id", removed));
        for (const th of THEMES) for (const [k, it] of themeItems(th).entries()) {
          if (!it.id) {
            it.id = check(await sb.from("assessment_items").insert({ assessment_id: saved.id, theme: th, position: k + 1, name: it.name.trim() || null, max_points: it.max }).select().single()).id;
          } else if (it.max > it.origMax || it.name !== it.origName) {
            check(await sb.from("assessment_items").update({ name: it.name.trim() || null, ...(it.max > it.origMax ? { max_points: it.max } : {}) }).eq("id", it.id));
          }
        }
        // Recuperatorios que se borran: antes de los puntajes (si no, la base no deja subir la nota a 7 o más).
        const recOff = st.filter((s) => byStudent[s.id]?.recovery_score != null && rec[s.id] === null).map((s) => s.id);
        if (recOff.length) check(await sb.from("assessment_scores").update({ recovery_score: null }).eq("assessment_id", saved.id).in("student_id", recOff));
        // 2) Tema de cada alumno (antes de los puntajes: la nota se calcula con los ítems de su tema).
        const themeRows = st.filter((s) => (themeOf[s.id] ?? null) !== (byStudent[s.id]?.theme ?? null))
          .map((s) => ({ assessment_id: saved.id, student_id: s.id, theme: themeOf[s.id] ?? null }));
        if (themeRows.length) check(await sb.from("assessment_scores").upsert(themeRows));
        // 3) Puntajes. Se borran los vacíos y los del otro tema.
        const prev = new Set(dbPoints.map((p) => p.item_id + "|" + p.student_id));
        const up = points.filter((x) => x.p !== null).map((x) => ({ item_id: x.it.id, student_id: x.sid, points: x.p }));
        const del = points.filter((x) => x.p === null && prev.has(x.it.id + "|" + x.sid));
        if (up.length) check(await sb.from("item_scores").upsert(up));
        for (const id of new Set(del.map((x) => x.it.id)))
          check(await sb.from("item_scores").delete().eq("item_id", id).in("student_id", del.filter((x) => x.it.id === id).map((x) => x.sid)));
        // 4) Ítems que bajan de máximo.
        for (const it of items) if (it.origMax !== undefined && it.max < it.origMax) check(await sb.from("assessment_items").update({ max_points: it.max }).eq("id", it.id));
        // 5) Observaciones y recuperatorios (la nota la pone la base).
        const obsRows = st.filter((s) => (obs[s.id] ?? null) !== (byStudent[s.id]?.observation ?? null)
            || (rec[s.id] !== null && rec[s.id] !== Number(byStudent[s.id]?.recovery_score ?? NaN)))
          .map((s) => ({ assessment_id: saved.id, student_id: s.id, observation: obs[s.id], recovery_score: rec[s.id] }));
        if (obsRows.length) check(await sb.from("assessment_scores").upsert(obsRows));
      } else {
        if (dbItems.length) check(await sb.from("assessment_items").delete().eq("assessment_id", saved.id));
        const keep = simple.filter((r) => r.score !== null || r.observation);
        const drop = simple.filter((r) => r.score === null && !r.observation && byStudent[r.student_id]).map((r) => r.student_id);
        if (keep.length) check(await sb.from("assessment_scores").upsert(keep.map((r) => ({ ...r, assessment_id: saved.id }))));
        if (drop.length) check(await sb.from("assessment_scores").delete().eq("assessment_id", saved.id).in("student_id", drop));
      }
      toast("Evaluación guardada · notas trimestrales recalculadas");
      refreshAlertBadge();
      S.term = saved.term; $("#sel-term").value = S.term;
      await renderEvaluaciones();
    } finally { btn.disabled = false; }
  }));
}

// ---------- Notas trimestrales (automáticas) ----------
// Por materia: todas las notas de las evaluaciones del trimestre y el promedio (= nota trimestral),
// que calcula la base. Para cambiar una nota se corrige la evaluación (tocando su columna).
async function renderTrimestrales(subject = S.tgSubject ?? S.subjects[0]?.id) {
  S.tgSubject = subject;
  const ids = S.students.map((s) => s.id);
  const [assessments, grades] = await Promise.all([
    fetchAll(() => sb.from("assessments").select("*").eq("course_id", S.course).eq("subject_id", subject).eq("term", S.term).order("date").order("created_at")),
    fetchAll(() => sb.from("term_grades").select("student_id, score").eq("term", S.term).eq("subject_id", subject).in("student_id", ids)),
  ]);
  const scores = assessments.length
    ? await fetchAll(() => sb.from("assessment_scores").select("assessment_id, student_id, score, recovery_score").in("assessment_id", assessments.map((a) => a.id)))
    : [];
  const sc = {}; scores.forEach((r) => ((sc[r.student_id] ??= {})[r.assessment_id] = r));
  const g = Object.fromEntries(grades.map((r) => [r.student_id, r.score]));
  const st = S.students.filter((s) => s.active || g[s.id] != null);
  const sub = S.subjects.find((s) => s.id === subject);

  main().innerHTML = `
    <div class="toolbar">
      <label class="inline-lbl">Materia <select id="t-subject">${S.subjects.map((s) => `<option value="${s.id}" ${s.id === subject ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      <div class="hint" style="align-self:center">${isEs() ? "Forma parte del promedio general." : sub?.in_official_avg ? "Forma parte del promedio oficial de Inglés." : "No forma parte del promedio oficial (queda registrada igual)."}</div>
      <div class="spacer"></div>
    </div>
    <div class="banner-info">El <b>promedio</b> es la nota trimestral: se calcula solo con todas las notas de ${esc(sub?.name)} del ${S.term}.º trimestre. Si hubo recuperatorio (<span class="rec-tag">R</span>), cuenta esa nota y la original se ve tachada. Para corregir una nota, tocá el nombre de la evaluación.</div>
    ${assessments.length ? `<div class="table-wrap"><table class="grades-matrix">
      <thead><tr><th>#</th><th>Alumno</th>
        ${assessments.map((a) => `<th class="num eval-col"><button class="link" data-eval="${a.id}" title="Abrir para corregir">${esc(a.name)}</button><div class="eval-date">${fmtDate(a.date).slice(0, 5)}${aulaTag(a)}</div></th>`).join("")}
        <th class="num official">Promedio</th></tr></thead>
      <tbody>${st.map((s, i) => `<tr>
        <td class="idx">${i + 1}</td><td class="name">${esc(s.full_name)}</td>
        ${assessments.map((a) => `<td class="num">${sc[s.id]?.[a.id]?.score != null ? scoreCell(sc[s.id][a.id]) : '<span class="hint">—</span>'}</td>`).join("")}
        <td class="num official">${g[s.id] != null ? grade(g[s.id]) : '<span class="hint">—</span>'}</td></tr>`).join("")}</tbody>
    </table></div>` : `<div class="empty">Todavía no hay evaluaciones de ${esc(sub?.name)} en el ${S.term}.º trimestre.</div>`}`;
  $("#t-subject").onchange = (e) => run(() => renderTrimestrales(e.target.value));
  $$("[data-eval]").forEach((b) => b.addEventListener("click", () => run(() => {
    S.tab = "evaluaciones"; S.evalSubject = subject;
    $$("button[data-tab]").forEach((x) => x.classList.toggle("active", x.dataset.tab === "evaluaciones"));
    return editEvaluacion(assessments.find((a) => a.id === b.dataset.eval));
  })));
}

// ---------- Report Cards ----------
// Por descriptor y trimestre: C = Consistently, U = Usually, S = Sometimes, N = Not yet.
const MARKS = { C: "Consistently", U: "Usually", S: "Sometimes", N: "Not yet" };
const TERM_EN = { 1: "1st Term", 2: "2nd Term", 3: "3rd Term" };
const mdBold = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
const plain = (t) => String(t ?? "").replace(/\*\*/g, "");
async function loadDescriptors() {
  if (!S.descriptors) {
    const rows = await fetchAll(() => sb.from("report_descriptors").select("*").eq("active", true).order("position"));
    S.descriptors = rows.sort((a, b) => S.subjects.findIndex((s) => s.id === a.subject_id) - S.subjects.findIndex((s) => s.id === b.subject_id) || a.position - b.position);
  }
  return S.descriptors;
}

async function renderReportCards() {
  S.rcMode ??= "carga";
  await loadDescriptors();
  const modes = `<div class="seg">
      <button data-rc="carga" class="${S.rcMode === "carga" ? "on" : ""}">Cargar por materia</button>
      <button data-rc="boletin" class="${S.rcMode === "boletin" ? "on" : ""}">Report Card por alumno</button>
      <button data-rc="consolidado" class="${S.rcMode === "consolidado" ? "on" : ""}">Consolidado del curso</button>
    </div>`;
  if (S.rcMode === "carga") await renderRcCarga(modes);
  else if (S.rcMode === "consolidado") await renderRcConsolidado(modes);
  else await renderRcBoletin(modes);
  $$("[data-rc]").forEach((b) => b.addEventListener("click", () => { S.rcMode = b.dataset.rc; run(renderReportCards); }));
}

// Planilla: un curso, una materia, un trimestre → alumnos × descriptores.
async function renderRcCarga(modes) {
  S.rcSubject ??= S.subjects[0]?.id;
  const subject = S.rcSubject;
  const desc = S.descriptors.filter((d) => d.subject_id === subject);
  const editable = canEdit(); const dis = editable ? "" : "disabled";
  const st = activeStudents();
  const ids = st.map((s) => s.id);
  const [marks, grades] = await Promise.all([
    desc.length && ids.length ? fetchAll(() => sb.from("report_marks").select("student_id, descriptor_id, mark").eq("term", S.term).in("descriptor_id", desc.map((d) => d.id)).in("student_id", ids)) : [],
    ids.length ? fetchAll(() => sb.from("term_grades").select("student_id, score").eq("term", S.term).eq("subject_id", subject).in("student_id", ids)) : [],
  ]);
  const m = {}; marks.forEach((r) => ((m[r.student_id] ??= {})[r.descriptor_id] = r.mark));
  const g = Object.fromEntries(grades.map((r) => [r.student_id, r.score]));
  const opts = (sel) => `<option value=""></option>${Object.keys(MARKS).map((k) => `<option value="${k}" ${sel === k ? "selected" : ""}>${k}</option>`).join("")}`;
  const subjectN = subjectName(subject);
  const filled = st.reduce((t, s) => t + desc.filter((d) => m[s.id]?.[d.id]).length, 0);

  main().innerHTML = `
    <div class="toolbar">
      ${modes}
      <label>Materia <select id="rc-subject">${S.subjects.map((s) => `<option value="${s.id}" ${s.id === subject ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      <div class="spacer"></div>
      <div class="hint">${filled} de ${st.length * desc.length} valoraciones cargadas · ${TERM_EN[S.term]}</div>
    </div>
    <div class="rc-legend">${Object.entries(MARKS).map(([k, v]) => `<span class="mk mk-${k}">${k}</span> ${v}`).join(" · ")}</div>
    <ol class="rc-desc-list">${desc.map((d) => `<li>${mdBold(d.text)}</li>`).join("")}</ol>
    <div class="table-wrap"><table class="rc-grid">
      <thead><tr><th>#</th><th>Alumno</th><th class="num official">${esc(subjectN)}<div class="item-max">nota</div></th>
        ${desc.map((d, i) => `<th class="num rc-col" title="${esc(plain(d.text))}">${i + 1}<div class="item-name">${esc(plain(d.text)).slice(0, 34)}${plain(d.text).length > 34 ? "…" : ""}</div></th>`).join("")}</tr>
        ${editable ? `<tr class="rc-fill"><th></th><th class="hint">Completar vacíos con</th><th></th>
          ${desc.map((d) => `<th class="num"><select data-fill="${d.id}">${opts("")}</select></th>`).join("")}</tr>` : ""}
      </thead>
      <tbody>${st.map((s, i) => `<tr data-sid="${s.id}">
        <td class="idx">${i + 1}</td><td class="name">${esc(s.full_name)}</td>
        <td class="num official">${g[s.id] != null ? grade(g[s.id]) : '<span class="hint">—</span>'}</td>
        ${desc.map((d) => `<td class="num"><select class="mark mk-${m[s.id]?.[d.id] ?? ""}" data-d="${d.id}" ${dis}>${opts(m[s.id]?.[d.id])}</select></td>`).join("")}
      </tr>`).join("")}</tbody>
    </table></div>
    ${editable ? `<div class="toolbar" style="margin-top:1rem"><div class="spacer"></div><button class="primary" id="rc-save">Guardar ${esc(subjectN)} · ${TERM_EN[S.term]}</button></div>` : ""}`;

  $("#rc-subject").onchange = (e) => { S.rcSubject = e.target.value; run(renderReportCards); };
  $$("select.mark").forEach((sel) => sel.addEventListener("change", () => (sel.className = `mark mk-${sel.value}`)));
  $$("[data-fill]").forEach((f) => f.addEventListener("change", () => {
    if (!f.value) return;
    $$(`select.mark[data-d="${f.dataset.fill}"]`).forEach((sel) => { if (!sel.value) { sel.value = f.value; sel.className = `mark mk-${f.value}`; } });
    f.value = "";
  }));
  $("#rc-save")?.addEventListener("click", () => run(async () => {
    const up = [], del = [];
    $$("tr[data-sid]").forEach((tr) => $$("select.mark", tr).forEach((sel) => {
      const sid = tr.dataset.sid, did = sel.dataset.d, old = m[sid]?.[did] ?? "";
      if (sel.value === old) return;
      if (sel.value) up.push({ student_id: sid, descriptor_id: did, term: S.term, mark: sel.value });
      else del.push([sid, did]);
    }));
    if (!up.length && !del.length) return toast("No hay cambios para guardar.");
    const btn = $("#rc-save"); btn.disabled = true;
    try {
      if (up.length) check(await sb.from("report_marks").upsert(up));
      for (const did of new Set(del.map((x) => x[1])))
        check(await sb.from("report_marks").delete().eq("term", S.term).eq("descriptor_id", did).in("student_id", del.filter((x) => x[1] === did).map((x) => x[0])));
      toast(`${up.length + del.length} valoraciones guardadas`);
      await renderReportCards();
    } finally { btn.disabled = false; }
  }));
}

// HTML de un Report Card (se usa en la vista por alumno y al imprimir todo el curso).
// m[descriptor][term] = 'C'|'U'|'S'|'N' ; g[subject][term] = nota trimestral
function reportCardHTML(s, m, g, c = {}, editable = false) {
  return `<article class="report-card">
      <header class="rc-head">
        <img src="img/logo-completo.png" alt="Farmingdale College">
        <div class="rc-who"><div class="rc-title">English Report Card · ${CAL.year}</div>
          <div class="rc-student">${esc(s.full_name)}</div><div class="hint">${esc(courseName(s.course_id))}</div></div>
      </header>
      <table class="rc-table">
        <thead><tr><th></th>${[1, 2, 3].map((t) => `<th class="num ${t === S.term ? "current" : ""}">${TERM_EN[t].replace(" ", "<br>")}</th>`).join("")}</tr></thead>
        <tbody>${S.subjects.map((sub) => `
          <tr class="rc-subject"><td>${esc(sub.name.toUpperCase())}</td>${[1, 2, 3].map((t) => `<td class="num">${g[sub.id]?.[t] != null ? grade(g[sub.id][t]) : ""}</td>`).join("")}</tr>
          ${S.descriptors.filter((d) => d.subject_id === sub.id).map((d) => `<tr><td>${mdBold(d.text)}</td>
            ${[1, 2, 3].map((t) => `<td class="num rc-mark">${m[d.id]?.[t] ? `<span class="mk mk-${m[d.id][t]}">${MARKS[m[d.id][t]]}</span>` : ""}</td>`).join("")}</tr>`).join("")}`).join("")}
        </tbody>
      </table>
      <p class="rc-scale"><span class="mk mk-C">C</span> Consistently · <span class="mk mk-U">U</span> Usually · <span class="mk mk-S">S</span> Sometimes · <span class="mk mk-N">N</span> Not yet</p>
      <section class="rc-comments">
        <h3>Comments</h3>
        ${[1, 2, 3].map((t) => `<div class="rc-cm">
          <label class="rc-cm-label">${TERM_EN[t]}</label>
          ${editable
            ? `<textarea class="rc-cm-input" data-cm-term="${t}" maxlength="2000" rows="3" placeholder="Student learning report">${esc(c[t] ?? "")}</textarea>`
            : `<div class="rc-cm-text">${c[t] ? esc(c[t]).replace(/\n/g, "<br>") : '<span class="hint">—</span>'}</div>`}
        </div>`).join("")}
        ${editable ? `<div class="rc-cm-actions no-print"><button class="primary" id="rc-cm-save">Guardar comentarios</button></div>` : ""}
      </section>
    </article>`;
}

// Trae valoraciones y notas de todos los trimestres para una lista de alumnos.
async function loadCourseReportData(students) {
  const ids = students.map((s) => s.id);
  const [marks, grades, comments] = ids.length ? await Promise.all([
    fetchAll(() => sb.from("report_marks").select("student_id, descriptor_id, term, mark").in("student_id", ids)),
    fetchAll(() => sb.from("term_grades").select("student_id, subject_id, term, score").in("student_id", ids)),
    fetchAll(() => sb.from("report_comments").select("student_id, term, comment").eq("department", "en").in("student_id", ids)),
  ]) : [[], [], []];
  const M = {}, G = {}, C = {};
  marks.forEach((r) => (((M[r.student_id] ??= {})[r.descriptor_id] ??= {})[r.term] = r.mark));
  grades.forEach((r) => (((G[r.student_id] ??= {})[r.subject_id] ??= {})[r.term] = r.score));
  comments.forEach((r) => ((C[r.student_id] ??= {})[r.term] = r.comment));
  return { M, G, C };
}

// Imprime los Report Cards de todo el curso, uno por hoja.
async function printAllReportCards() {
  await loadDescriptors();
  const st = activeStudents();
  const { M, G, C } = await loadCourseReportData(st);
  let box = $("#print-all");
  if (!box) { box = document.createElement("div"); box.id = "print-all"; document.body.appendChild(box); }
  box.innerHTML = st.map((s) => `<div class="print-page">${reportCardHTML(s, M[s.id] ?? {}, G[s.id] ?? {}, C[s.id] ?? {})}</div>`).join("");
  document.body.classList.add("printing-all");
  const done = () => { document.body.classList.remove("printing-all"); box.innerHTML = ""; window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  // esperar a que carguen los logos antes de abrir el diálogo de impresión
  await Promise.all([...box.querySelectorAll("img")].map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })));
  window.print();
}

// Boletín de un alumno, como el PDF.
async function renderRcBoletin(modes) {
  const st = activeStudents();
  if (!st.length) return (main().innerHTML = `<div class="toolbar">${modes}</div><div class="empty">No hay alumnos en este curso.</div>`);
  if (!st.some((s) => s.id === S.rcStudent)) S.rcStudent = st[0].id;
  const s = st.find((x) => x.id === S.rcStudent);
  const pos = st.indexOf(s), prev = st[pos - 1], next = st[pos + 1];
  const { M, G, C } = await loadCourseReportData([s]);
  const editable = canEdit(s.course_id);

  main().innerHTML = `
    <div class="toolbar no-print">
      ${modes}
      <label>Alumno <select id="rc-student">${st.map((x) => `<option value="${x.id}" ${x.id === s.id ? "selected" : ""}>${esc(x.full_name)}</option>`).join("")}</select></label>
      <button id="rc-prev" ${prev ? "" : "disabled"}>‹ Anterior</button>
      <button id="rc-next" ${next ? "" : "disabled"}>Siguiente ›</button>
      <div class="spacer"></div>
      <button onclick="window.print()">Imprimir este</button>
      <button id="rc-print-all">Imprimir todo el curso</button>
    </div>
    ${reportCardHTML(s, M[s.id] ?? {}, G[s.id] ?? {}, C[s.id] ?? {}, editable)}`;
  $("#rc-cm-save")?.addEventListener("click", () => run(async () => {
    const up = [], del = [];
    $$("textarea[data-cm-term]").forEach((ta) => {
      const t = Number(ta.dataset.cmTerm), v = ta.value.trim(), old = C[s.id]?.[t] ?? "";
      if (v === old) return;
      if (v) up.push({ student_id: s.id, term: t, comment: v }); else del.push(t);
    });
    if (!up.length && !del.length) return toast("No hay cambios para guardar.");
    const btn = $("#rc-cm-save"); btn.disabled = true;
    try {
      if (up.length) check(await sb.from("report_comments").upsert(up));
      for (const t of del) check(await sb.from("report_comments").delete().eq("student_id", s.id).eq("term", t).eq("department", "en"));
      toast("Comentarios guardados");
      await renderReportCards();
    } finally { btn.disabled = false; }
  }));
  $("#rc-student").onchange = (e) => { S.rcStudent = e.target.value; run(renderReportCards); };
  $("#rc-prev").onclick = () => { S.rcStudent = prev.id; run(renderReportCards); };
  $("#rc-next").onclick = () => { S.rcStudent = next.id; run(renderReportCards); };
  $("#rc-print-all").onclick = () => run(printAllReportCards);
}

// Consolidado del curso en el trimestre: todos los alumnos × todos los descriptores, con la nota de cada materia.
async function renderRcConsolidado(modes) {
  const st = activeStudents();
  const { M, G } = await loadCourseReportData(st);
  const T = S.term;
  const subs = S.subjects.map((sub) => ({ sub, desc: S.descriptors.filter((d) => d.subject_id === sub.id) }));
  const totalDesc = S.descriptors.length;
  const done = (sid) => S.descriptors.filter((d) => M[sid]?.[d.id]?.[T]).length;
  const complete = st.filter((s) => done(s.id) === totalDesc).length;
  const missingCol = (d) => st.filter((s) => !M[s.id]?.[d.id]?.[T]).length;
  const avg = (subId) => {
    const v = st.map((s) => G[s.id]?.[subId]?.[T]).filter((x) => x != null).map(Number);
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null;
  };
  const dist = (d) => Object.keys(MARKS).map((k) => st.filter((s) => M[s.id]?.[d.id]?.[T] === k).length);
  S.rcConsData = { st, M, G, subs, T };

  main().innerHTML = `
    <div class="toolbar">
      ${modes}
      <div class="spacer"></div>
      <button id="rc-csv">Exportar a Excel (CSV)</button>
      <button id="rc-print-all">Imprimir todos los Report Cards</button>
    </div>
    <h2 class="print-title">${esc(courseName(S.course))} · Report Cards · ${TERM_EN[T]}</h2>
    <div class="stats">
      <span>${esc(courseName(S.course))} · <b>${TERM_EN[T]}</b></span>
      <span>Report Cards completos: <b>${complete}</b> de ${st.length}</span>
      <span>Valoraciones cargadas: <b>${st.reduce((t, s) => t + done(s.id), 0)}</b> de ${st.length * totalDesc}</span>
    </div>
    <div class="rc-legend">${Object.entries(MARKS).map(([k, v]) => `<span class="mk mk-${k}">${k}</span> ${v}`).join(" · ")} · Pasá el mouse sobre un número para ver el descriptor.</div>
    <div class="table-wrap"><table class="rc-cons">
      <thead>
        <tr class="grp"><th rowspan="2">#</th><th rowspan="2">Alumno</th>
          ${subs.map(({ sub, desc }) => `<th class="num grp-h" colspan="${desc.length + 1}">${esc(sub.name)}</th>`).join("")}
          <th rowspan="2" class="num">Completo</th></tr>
        <tr class="sub">${subs.map(({ desc }) => `<th class="num nota">Nota</th>${desc.map((d, i) => `<th class="num" title="${esc(plain(d.text))}">${i + 1}</th>`).join("")}`).join("")}</tr>
      </thead>
      <tbody>${st.map((s, i) => `<tr>
        <td class="idx">${i + 1}</td><td class="name"><button class="link" data-rcs="${s.id}">${esc(s.full_name)}</button></td>
        ${subs.map(({ sub, desc }) => `<td class="num nota">${G[s.id]?.[sub.id]?.[T] != null ? grade(G[s.id][sub.id][T]) : '<span class="hint">—</span>'}</td>
          ${desc.map((d) => { const k = M[s.id]?.[d.id]?.[T]; return `<td class="num">${k ? `<span class="mk mk-${k}" title="${MARKS[k]}">${k}</span>` : '<span class="miss">·</span>'}</td>`; }).join("")}`).join("")}
        <td class="num">${done(s.id) === totalDesc ? '<span class="mk mk-C">✓</span>' : `<span class="hint">${done(s.id)}/${totalDesc}</span>`}</td>
      </tr>`).join("")}</tbody>
      <tfoot>
        <tr><td></td><td><b>Promedio / faltantes</b></td>
          ${subs.map(({ sub, desc }) => `<td class="num nota"><b>${avg(sub.id) != null ? grade(avg(sub.id)) : "—"}</b></td>
            ${desc.map((d) => { const n = missingCol(d); return `<td class="num">${n ? `<span class="miss-n" title="${n} sin cargar">${n}</span>` : '<span class="ok-n">✓</span>'}</td>`; }).join("")}`).join("")}
          <td></td></tr>
        <tr class="dist"><td></td><td class="hint">C · U · S · N</td>
          ${subs.map(({ desc }) => `<td></td>${desc.map((d) => `<td class="num hint" title="Consistently · Usually · Sometimes · Not yet">${dist(d).join("·")}</td>`).join("")}`).join("")}
          <td></td></tr>
      </tfoot>
    </table></div>
    <p class="hint">“·” = sin cargar. En la fila de faltantes, el número indica cuántos alumnos no tienen esa valoración.</p>`;

  $("#rc-print-all").onclick = () => run(printAllReportCards);
  $("#rc-csv").onclick = exportRcCsv;
  $$("[data-rcs]").forEach((b) => b.addEventListener("click", () => { S.rcStudent = b.dataset.rcs; S.rcMode = "boletin"; run(renderReportCards); }));
}

function exportRcCsv() {
  const { st, M, G, subs, T } = S.rcConsData;
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const num = (v) => (v == null ? "" : String(v).replace(".", ","));
  const head = ["Alumno"], rows = [];
  subs.forEach(({ sub, desc }) => { head.push(`${sub.name} - Nota`); desc.forEach((d, i) => head.push(`${sub.name} ${i + 1}: ${plain(d.text)}`)); });
  st.forEach((s) => {
    const r = [q(s.full_name)];
    subs.forEach(({ sub, desc }) => { r.push(num(G[s.id]?.[sub.id]?.[T])); desc.forEach((d) => r.push(q(MARKS[M[s.id]?.[d.id]?.[T]] ?? ""))); });
    rows.push(r.join(";"));
  });
  const csv = "﻿" + [head.map(q).join(";"), ...rows].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `ReportCards_${courseName(S.course).replace(/\s/g, "_")}_T${T}_${CAL.year}.csv`;
  a.click(); URL.revokeObjectURL(a.href);
}

// ---------- Alumnos ----------
async function renderAlumnos() {
  if (S.ficha && S.students.some((s) => s.id === S.ficha)) return renderFicha(S.ficha);
  const st = S.students;
  const disc = !!window.DISC?.canRegister(S.course);
  main().innerHTML = `
    <div class="toolbar"><div><h2>${esc(courseName(S.course))} · ${activeStudents().length} alumnos</h2>
      <div class="hint">Tocá un alumno para ver su ficha con todas sus notas.${isDir() ? " Los alumnos nuevos se agregan desde Admisiones → Matricular." : ""}</div></div><div class="spacer"></div>
      </div>
    <div class="table-wrap"><table>
      <thead><tr><th>#</th><th>Apellido, Nombre</th><th class="num" title="Alumnos configurados: hacen el Tema 2 en los exámenes con dos temas">Tema 2</th>${disc ? "<th></th>" : ""}${isDir() ? "<th></th>" : ""}</tr></thead>
      <tbody>${st.map((s, i) => `<tr class="clickable ${s.active ? "" : "inactive"}" data-ficha="${s.id}"><td class="idx">${i + 1}</td><td>${esc(s.full_name)}</td>
        <td class="num">${isDir() ? `<label class="check" style="justify-content:center;margin:0" title="Configurado: hace el Tema 2"><input type="checkbox" data-cfg="${s.id}" ${s.configured ? "checked" : ""}></label>`
          : s.configured ? '<span class="chip cfg-chip">Configurado</span>' : ""}</td>
        ${disc ? `<td class="num"><button class="link" data-disc="${s.id}" title="Registrar una falta de disciplina">⚠ Falta</button></td>` : ""}
        ${isDir() ? `<td class="num"><button class="link" data-toggle="${s.id}">${s.active ? "Dar de baja" : "Reactivar"}</button></td>` : ""}</tr>`).join("")}</tbody>
    </table></div>
    <p class="hint">Tema 2: ${isDir() ? "marcá a los alumnos configurados; en los exámenes con dos temas el sistema les asigna el Tema 2 solo (las docentes lo ven, no lo cambian)." : "los alumnos configurados por Dirección hacen el Tema 2 en los exámenes con dos temas."}</p>`;
  $$("[data-toggle]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); run(async () => {
    const s = st.find((x) => x.id === b.dataset.toggle);
    if (s.active) {
      // Padres que se quedan sin hijos en el colegio: su cuenta se desactiva con la baja (migración 072).
      const left = (await sb.schema("familias").rpc("parents_left_without_kids", { p_student: s.id })).data ?? [];
      const extra = left.length ? `\n\nNo tiene hermanos en el colegio: también se desactiva el acceso de ${left.map((p) => p.full_name).join(", ")}. Si lo reactivás, vuelven a tener acceso.` : "";
      if (!confirm(`¿Dar de baja a ${s.full_name}? Sus notas se conservan.${extra}`)) return;
      if (left.length) toast(`Baja hecha. Se desactivó el acceso de ${left.length === 1 ? "1 padre" : left.length + " padres"}.`);
    }
    check(await sb.from("students").update({ active: !s.active }).eq("id", s.id));
    await loadCourse();
  }); }));
  $$("[data-cfg]").forEach((c) => {
    c.addEventListener("click", (e) => e.stopPropagation());
    c.addEventListener("change", () => run(async () => {
      check(await sb.from("students").update({ configured: c.checked }).eq("id", c.dataset.cfg));
      toast(c.checked ? "Alumno configurado: hace el Tema 2" : "Vuelve al Tema 1"); await loadCourse();
    }));
  });
  $$("tr[data-ficha]").forEach((tr) => tr.addEventListener("click", () => { S.ficha = tr.dataset.ficha; render(); }));
  $$("[data-disc]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); window.DISC.form(S.students.find((x) => x.id === b.dataset.disc)); }));
}

// Ficha del alumno: notas trimestrales y nota oficial de los 3 trimestres,
// y el detalle de evaluaciones del trimestre elegido arriba.
async function renderFicha(id) {
  const s = S.students.find((x) => x.id === id);
  const [grades, official, assessments, scores] = await Promise.all([
    fetchAll(() => sb.from("term_grades").select("subject_id, term, score, observation").eq("student_id", id)),
    fetchAll(() => sb.from(officialView()).select("term, official_avg, notas_cargadas").eq("student_id", id)),
    fetchAll(() => sb.from("assessments").select("id, subject_id, term, date, name, source").eq("course_id", s.course_id).order("date")),
    fetchAll(() => sb.from("assessment_scores").select("assessment_id, score, recovery_score, observation").eq("student_id", id)),
  ]);
  const g = {}; grades.forEach((r) => ((g[r.subject_id] ??= {})[r.term] = r));
  const o = Object.fromEntries(official.map((r) => [r.term, r]));
  const sc = Object.fromEntries(scores.map((r) => [r.assessment_id, r]));
  const idx = S.students.filter((x) => x.active || x.id === id);
  const pos = idx.findIndex((x) => x.id === id);
  const prev = idx[pos - 1], next = idx[pos + 1];

  const cell = (r) => r ? `${grade(r.score)}${r.observation ? `<div class="cell-obs">${esc(r.observation)}</div>` : ""}` : "";
  const detail = S.subjects.map((sub) => {
    const list = assessments.filter((a) => a.subject_id === sub.id && a.term === S.term);
    return `<div class="ficha-subject">
      <h3>${esc(sub.name)}${sub.in_official_avg ? ` <span class="chip">${isEs() ? "promedio general" : "promedio oficial"}</span>` : ""}</h3>
      ${list.length ? `<table>
        <thead><tr><th>Fecha</th><th>Evaluación</th><th class="num">Nota</th><th>Observación</th></tr></thead>
        <tbody>${list.map((a) => `<tr><td class="name">${fmtDate(a.date)}</td><td>${esc(a.name)}${aulaTag(a)}</td>
          <td class="num">${sc[a.id]?.score != null ? scoreCell(sc[a.id]) : '<span class="hint">—</span>'}</td>
          <td>${esc(sc[a.id]?.observation)}</td></tr>`).join("")}</tbody>
        <tfoot><tr><td></td><td><b>Nota trimestral</b> <span class="hint">(promedio automático)</span></td><td class="num"><b>${grade(g[sub.id]?.[S.term]?.score)}</b></td><td>${esc(g[sub.id]?.[S.term]?.observation)}</td></tr></tfoot>
      </table>` : `<p class="hint">Sin evaluaciones en el ${S.term}.º trimestre.${g[sub.id]?.[S.term] ? ` Nota trimestral: <b>${grade(g[sub.id][S.term].score)}</b>` : ""}</p>`}
    </div>`;
  }).join("");

  main().innerHTML = `
    <div class="toolbar no-print">
      <button id="f-back">← ${({ general: "Vista general", alertas: "Alertas", inicio: "Inicio" })[S.fichaFrom] ?? "Listado"}</button>
      <button id="f-prev" ${prev ? "" : "disabled"}>‹ Anterior</button>
      <button id="f-next" ${next ? "" : "disabled"}>Siguiente ›</button>
      <div class="spacer"></div>
      ${window.MSG?.composeFor && ["direccion", "preceptoria", "docente"].includes(S.profile?.role) && sectionOn("mensajes") ? `<button class="primary" id="f-write">✉ Escribir a la familia</button>` : ""}
      ${window.DISC?.canRegister(s.course_id) ? `<button id="f-disc">⚠ Registrar falta</button>` : ""}
      <button onclick="window.print()">Imprimir ficha</button>
    </div>
    <div class="panel">
      <h2 style="font-size:1.4rem">${esc(s.full_name)}</h2>
      <div class="hint">${esc(courseName(s.course_id))} · ${CAL.year}${s.active ? "" : " · dado de baja"}</div>
    </div>
    <h2>Notas trimestrales</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>Materia</th>${[1, 2, 3].map((t) => `<th class="num ${t === S.term ? "current" : ""}">${t}.º trimestre</th>`).join("")}</tr></thead>
      <tbody>${S.subjects.map((sub) => `<tr><td class="${sub.in_official_avg ? "inavg" : ""}">${esc(sub.name)}${sub.in_official_avg ? " *" : ""}</td>
        ${[1, 2, 3].map((t) => `<td class="num ${t === S.term ? "current" : ""}">${cell(g[sub.id]?.[t])}</td>`).join("")}</tr>`).join("")}
        <tr><td class="official">${isEs() ? "Promedio general" : "Nota oficial de Inglés"}</td>${[1, 2, 3].map((t) => `<td class="num official">${o[t]?.official_avg != null ? grade(o[t].official_avg) : `<span class="hint">${o[t]?.notas_cargadas ?? 0}/4</span>`}</td>`).join("")}</tr>
      </tbody>
    </table></div>
    <p class="hint">* Forman la nota oficial: (Oral Work + Use of English + Reading + Writing) ÷ 4.</p>
    <h2 style="margin-top:1.5rem">Evaluaciones del ${S.term}.º trimestre</h2>
    <p class="hint no-print">Para ver otro trimestre, cambialo arriba.</p>
    <div class="ficha-grid">${detail}</div>`;
  $("#f-back").onclick = () => {
    S.ficha = null;
    if (S.fichaFrom && S.fichaFrom !== "alumnos") {
      S.tab = S.fichaFrom;
      $$("button[data-tab]").forEach((x) => x.classList.toggle("active", x.dataset.tab === S.tab));
    }
    S.fichaFrom = null;
    render();
  };
  $("#f-write")?.addEventListener("click", () => window.MSG.composeFor({ course: s.course_id, student: s.id }));
  $("#f-disc")?.addEventListener("click", () => window.DISC.form(s));
  $("#f-prev").onclick = () => { S.ficha = prev.id; render(); };
  $("#f-next").onclick = () => { S.ficha = next.id; render(); };
  window.scrollTo(0, 0);
}

// ---------- Alertas: notas trimestrales de 6 o menos, agrupadas por alumno (solo Dirección) ----------
async function refreshAlertBadge() {
  if (!isDir()) return;
  const dsub = deptSubjectIds();
  const rows = (await fetchAll(() => sb.from("low_grade_alerts").select("student_id, subject_id").eq("pending", true)).catch(() => [])).filter((r) => dsub.has(r.subject_id));
  const n = new Set(rows.map((r) => r.student_id)).size;   // alumnos con algo pendiente
  const b = $("#alert-badge");
  b.textContent = n; b.hidden = n === 0;
}

async function renderAlertas() {
  if (!isDir()) return (main().innerHTML = `<div class="empty">Solo Dirección.</div>`);
  S.alertCourse ??= "";
  S.alertShowSeen ??= false;
  const dsub = deptSubjectIds();
  const all = (await fetchAll(() => sb.from("low_grade_alerts").select("*"))).filter((a) => dsub.has(a.subject_id));
  const pendStudents = [1, 2, 3].map((t) => new Set(all.filter((a) => a.term === t && a.pending).map((a) => a.student_id)).size);
  const subjIdx = (id) => (S.allSubjects ?? S.subjects).findIndex((x) => x.id === id);

  // Una fila por alumno con todas sus materias en 6 o menos del trimestre elegido.
  const byStudent = new Map();
  for (const a of all) {
    if (a.term !== S.term || (S.alertCourse && a.course_id !== S.alertCourse)) continue;
    if (!byStudent.has(a.student_id)) byStudent.set(a.student_id, { student_id: a.student_id, full_name: a.full_name, course_id: a.course_id, items: [] });
    byStudent.get(a.student_id).items.push(a);
  }
  const groups = [...byStudent.values()]
    .map((g) => ({ ...g, items: g.items.sort((x, y) => subjIdx(x.subject_id) - subjIdx(y.subject_id)), pending: g.items.filter((a) => a.pending) }))
    .filter((g) => S.alertShowSeen || g.pending.length)
    .sort((x, y) => y.items.length - x.items.length || x.course_id.localeCompare(y.course_id) || x.full_name.localeCompare(y.full_name, "es"));
  const allPending = groups.flatMap((g) => g.pending);

  const chip = (a) => `<span class="chip alert ${a.pending ? "" : "seen"}" title="${esc(
    [`Cargada por ${a.updated_by_email ?? "—"} el ${fmtTs(a.updated_at)}`, a.observation && `Observación: ${a.observation}`,
     !a.pending && `Vista${a.reviewed_by_email ? " por " + a.reviewed_by_email : ""} el ${fmtTs(a.reviewed_at)}`].filter(Boolean).join("\n"))}">
    ${esc(subjectName(a.subject_id))} <b>${fmt(a.score)}</b>${a.observation ? " 💬" : ""}</span>`;

  main().innerHTML = `
    <div class="toolbar">
      <div><h2>Alumnos con notas trimestrales de 6 o menos · ${S.term}.º trimestre</h2>
        <div class="hint">Primero los alumnos con más materias en 6 o menos. Pasá el mouse sobre una materia para ver quién cargó la nota y la observación (💬).</div></div>
    </div>
    <div class="stats">${[1, 2, 3].map((t) => `<span>${t}.º trimestre: <b>${pendStudents[t - 1]}</b> alumnos con alertas pendientes</span>`).join("")}</div>
    <div class="toolbar">
      <label>Curso <select id="al-course"><option value="">Todos los cursos</option>
        ${S.courses.map((c) => `<option value="${c.id}" ${c.id === S.alertCourse ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
      <label class="check"><input type="checkbox" id="al-seen" ${S.alertShowSeen ? "checked" : ""}> Mostrar también las ya vistas</label>
      <div class="spacer"></div>
      ${allPending.length ? `<button id="al-all">Marcar todo como visto (${groups.filter((g) => g.pending.length).length} alumnos)</button>` : ""}
    </div>
    ${groups.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Curso</th><th>Alumno</th><th class="num">Materias</th><th>Materias en 6 o menos</th><th></th></tr></thead>
      <tbody>${groups.map((g) => `<tr class="${g.pending.length ? "" : "seen"}">
        <td>${esc(g.course_id)}</td>
        <td class="name"><button class="link" data-open="${g.student_id}" data-course="${g.course_id}">${esc(g.full_name)}</button></td>
        <td class="num"><b class="${g.items.length >= 3 ? "low" : ""}">${g.items.length}</b> / ${S.subjects.length}</td>
        <td>${g.items.map(chip).join("")}</td>
        <td class="num">${g.pending.length ? `<button data-seen="${g.student_id}">Marcar como visto</button>` : '<span class="hint">Visto</span>'}
          ${g.items.length > g.pending.length ? `<br><button class="link" data-unseen="${g.student_id}">Marcar como no visto</button>` : ""}</td>
      </tr>`).join("")}</tbody>
    </table></div>` : `<div class="empty">${S.alertShowSeen ? "Ningún alumno tiene notas de 6 o menos" : "No hay alertas pendientes"} en el ${S.term}.º trimestre${S.alertCourse ? " de " + esc(courseName(S.alertCourse)) : ""}.</div>`}`;

  const markSeen = async (rows, label) => {
    check(await sb.from("alert_reviews").upsert(rows.map((a) => ({ student_id: a.student_id, subject_id: a.subject_id, term: a.term, reviewed_score: a.score }))));
    toast(label);
    refreshAlertBadge(); renderAlertas();
  };
  $("#al-course").onchange = (e) => { S.alertCourse = e.target.value; render(); };
  $("#al-seen").onchange = (e) => { S.alertShowSeen = e.target.checked; render(); };
  $("#al-all")?.addEventListener("click", () => run(async () => {
    const n = groups.filter((g) => g.pending.length).length;
    if (!confirm(`¿Marcar como vistas las alertas de ${n} alumnos?`)) return;
    await markSeen(allPending, `Alertas de ${n} alumnos marcadas como vistas`);
  }));
  $$("[data-seen]").forEach((b) => b.addEventListener("click", () => run(() => {
    const g = groups.find((x) => x.student_id === b.dataset.seen);
    return markSeen(g.pending, `${g.full_name}: marcado como visto`);
  })));
  $$("[data-unseen]").forEach((b) => b.addEventListener("click", () => run(async () => {
    const g = groups.find((x) => x.student_id === b.dataset.unseen);
    const seen = g.items.filter((a) => !a.pending).map((a) => a.subject_id);
    check(await sb.from("alert_reviews").delete().eq("student_id", g.student_id).eq("term", S.term).in("subject_id", seen));
    toast(`${g.full_name}: vuelve a pendiente`);
    refreshAlertBadge(); renderAlertas();
  })));
  $$("[data-open]").forEach((b) => b.addEventListener("click", () => run(() => openFicha(b.dataset.open, b.dataset.course, "alertas"))));
}

// ---------- Administración (solo Dirección) ----------
// Usuarios que la pantalla no muestra: el Super Administrador, para todos menos para él mismo (030_super_oculto.sql).
async function hiddenUsers() {
  const { data, error } = await sb.rpc("hidden_users");
  if (error) console.warn("hidden_users:", error.message);
  return new Set((data ?? []).map((r) => (typeof r === "string" ? r : r.hidden_users)));
}
async function renderAdmin() {
  if (!isDir()) return (main().innerHTML = `<div class="empty">Solo Dirección.</div>`);
  const [allUsers, access, hidden] = await Promise.all([
    fetchAll(() => sb.from("profiles").select("*").order("role").order("email")),
    fetchAll(() => sb.from("course_access").select("*")),
    hiddenUsers(),
    loadCustomRoles(),
  ]);
  const accBy = {}; access.forEach((a) => (accBy[a.user_id] ??= []).push(a));
  // Las cuentas de padres también se listan (rol Padres, 067): desde Editar se vinculan con sus hijos.
  const famCount = 0;
  // El Super Administrador no aparece en el listado (salvo para él mismo).
  const users = allUsers.filter((u) => !hidden.has(u.id));

  main().innerHTML = `
    <div class="panel">
      <h2>Agregar usuario</h2>
      <p class="hint">Se crea al instante con una contraseña provisoria, <b>sin mandar ningún mail</b>: pasale el usuario y la contraseña a la persona. La primera vez que entre va a tener que elegir la suya. Después asignale los cursos abajo.<br>
        Si la persona no tiene email, escribí solo un nombre de usuario (por ejemplo <b>lperez</b>): entra con ese usuario.</p>
      <div class="row">
        <label>Usuario o email <input id="i-email" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="lperez o nombre@mail.com"></label>
        <label>Nombre <input id="i-name"></label>
        <label>Rol <select id="i-role">${roleOptions("c:" + ((S.customRoles.find((c) => c.base_role === "docente") ?? S.customRoles[0])?.id ?? ""), { family: true })}</select></label>
      </div>
      <div class="row">
        <label>Contraseña provisoria <input id="i-pass" autocomplete="off" minlength="8"></label>
        <div style="align-self:end;margin-bottom:.7rem"><button id="i-gen" type="button">Generar otra</button></div>
      </div>
      <p class="hint" id="i-famhint" hidden>Padres: con <b>email</b>, tiene que ser el de un responsable cargado en el legajo y la cuenta se vincula sola con sus hijos. <b>Sin email</b> (solo un usuario, ej. pbiondi), elegí abajo qué responsable es.</p>
      <div id="i-guardian" class="gp" hidden></div>
      <div class="toolbar"><button class="primary" id="i-create">Crear usuario</button><span class="spacer"></span>
        <button class="link" id="i-send" title="Le llega un mail para elegir su contraseña">o enviar una invitación por mail</button></div>
      <div id="i-done"></div>
    </div>
    <div class="toolbar"><h2 style="margin:0">Usuarios</h2><span class="spacer"></span>
      <label style="margin:0;min-width:260px">Buscar <input id="u-search" placeholder="Nombre, email o rol…" autocomplete="off"></label></div>
    <div class="table-wrap"><table>
      <thead><tr><th>Usuario</th><th>Rol</th><th>Cursos</th><th></th></tr></thead>
      <tbody>${users.map((u) => `<tr class="${u.active ? "" : "inactive"}" data-search="${esc([u.full_name, shownUser(u.email), roleLabelOf(u) ?? "sin rol", ROLE_LABEL[u.role] ?? "", ...(accBy[u.id] ?? []).map((a) => a.course_id)].join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase())}">
        <td>${esc(u.full_name || "—")}<br><span class="hint">${isNoMail(u.email) ? "usuario: " + esc(shownUser(u.email)) + " · sin email" : esc(u.email)}</span></td>
        <td>${u.role ? esc(roleLabelOf(u)) + (u.custom_role_id ? `<br><span class="hint">base: ${ROLE_LABEL[u.role]}</span>` : "") : '<span class="hint">sin rol</span>'}${u.active ? "" : " · inactivo"}</td>
        <td>${u.role === "direccion" ? '<span class="chip edit">Todos (edición)</span>' : u.role === "preceptoria" ? '<span class="chip">Todos (asistencia y familias)</span>' :
          (accBy[u.id] ?? []).sort((a, b) => (a.department ?? "en").localeCompare(b.department ?? "en") || a.course_id.localeCompare(b.course_id)).map((a) => `<span class="chip ${a.can_edit ? "edit" : ""}" title="${a.department === "es" ? "Castellano" : "Inglés"}">${a.department === "es" ? "Cast. " + esc(courseLabel(S.courses.find((c) => c.id === a.course_id), "es") || a.course_id) : esc(a.course_id)}${a.can_edit ? " ✎" : ""}</span>`).join("") || '<span class="hint">ninguno</span>'}</td>
        <td class="num"><div class="row-actions">${u.active && u.role && u.id !== S.user.id && (u.role !== "direccion" || S.isSuper)
          ? `<button data-view-as="${u.id}" title="Abre en una pestaña nueva la sesión de este usuario">Ver como</button>`
          : `<button class="slot" tabindex="-1" aria-hidden="true">Ver como</button>`}<button data-edit="${u.id}">Editar</button></div></td></tr>`).join("")}</tbody>
    </table></div>
    <p class="hint">✎ = puede cargar y modificar notas. Sin ✎ = solo lectura.${famCount ? ` · Además hay ${famCount} cuentas de familias: se administran desde Families &amp; Attendance → App familias.` : ""}</p>
    <div id="user-editor"></div>
    <h2 style="margin-top:1.5rem">Registro de cambios</h2>
    <p class="hint">Qué se cambió, quién, cuándo y dónde.</p>
    <div class="toolbar"><button id="load-log">Ver los últimos cambios</button></div>
    <div id="log"></div>`;

  // Contraseña provisoria sugerida: 10 caracteres fáciles de dictar (sin 0/O ni 1/l).
  const genPass = () => { const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"; const r = crypto.getRandomValues(new Uint32Array(10)); return [...r].map((x) => abc[x % abc.length]).join(""); };
  $("#i-pass").value = genPass();
  $("#i-gen").onclick = () => ($("#i-pass").value = genPass());
  let pickedGuardian = null;
  const syncFam = () => {
    const fam = pickRole($("#i-role").value).role === "familia", noMail = !$("#i-email").value.includes("@");
    $("#i-famhint").hidden = !fam;
    const box = $("#i-guardian"), show = fam && noMail;
    if (show && box.hidden) { pickedGuardian = null; run(() => guardianPicker(box, (g) => { pickedGuardian = g;
      box.innerHTML = `<div class="gp-row">Responsable: ${guardianLine(g)} <button class="link" id="gp-change">Cambiar</button></div>`;
      if (!$("#i-name").value.trim()) $("#i-name").value = `${g.first_name ?? ""} ${g.last_name ?? ""}`.trim();
      $("#gp-change").onclick = () => { box.hidden = true; syncFam(); }; })); }
    box.hidden = !show;
  };
  $("#i-role").onchange = syncFam;
  $("#i-email").addEventListener("input", syncFam);
  $("#i-create").onclick = () => run(async () => {
    const raw = $("#i-email").value.trim().toLowerCase(), password = $("#i-pass").value.trim(), { role, custom_role_id } = pickRole($("#i-role").value);
    if (!raw) return toast("Escribí un nombre de usuario o un email.", true);
    if (!raw.includes("@") && !/^[a-z0-9][a-z0-9._-]{2,39}$/.test(raw))
      return toast("El usuario va sin espacios ni acentos: letras, números, punto o guion (mínimo 3). Ej.: lperez", true);
    if (!raw.includes("@") && role === "familia" && !pickedGuardian) return toast("Sin email, elegí qué responsable del legajo es (así se vincula con sus hijos).", true);
    if (!raw.includes("@") && !$("#i-name").value.trim()) return toast("Sin email, escribí también el nombre de la persona.", true);
    const email = toLogin(raw), login = raw;
    if (password.length < 8) return toast("La contraseña provisoria tiene que tener al menos 8 caracteres.", true);
    const r = await adminCall({ action: "create", email, password, full_name: $("#i-name").value.trim(), role, ...(role === "familia" && !raw.includes("@") && pickedGuardian ? { guardian_id: pickedGuardian.id } : {}) });
    guardianData = null;
    if (custom_role_id) check(await sb.from("profiles").update({ custom_role_id }).eq("id", r.user_id));
    $("#i-done").innerHTML = `<div class="banner-info">Usuario creado${r.linked ? ` y vinculado a ${r.linked} tutor${r.linked > 1 ? "es" : ""}` : ""}. Pasale estos datos (la contraseña no se vuelve a mostrar):<br>
      Usuario: <b>${esc(login)}</b> · Contraseña provisoria: <b>${esc(password)}</b> <button class="link" id="i-copy">Copiar</button></div>`;
    $("#i-copy").onclick = () => navigator.clipboard.writeText(`Usuario: ${login}\nContraseña provisoria: ${password}\nEntrá en ${location.origin + location.pathname}`).then(() => toast("Copiado"));
    toast("Usuario creado");
    $("#i-email").value = ""; $("#i-name").value = ""; $("#i-pass").value = genPass();
    setTimeout(() => { const keep = $("#i-done").innerHTML; renderAdmin().then(() => { $("#i-done").innerHTML = keep; $("#i-copy")?.addEventListener("click", () => navigator.clipboard.writeText(`Usuario: ${login}\nContraseña provisoria: ${password}\nEntrá en ${location.origin + location.pathname}`).then(() => toast("Copiado"))); }); }, 50);
  });
  $("#u-search").oninput = (e) => {
    const q = e.target.value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    $$("tr[data-search]").forEach((tr) => (tr.hidden = !!q && !tr.dataset.search.includes(q)));
  };
  $("#i-send").onclick = () => run(async () => {
    const email = $("#i-email").value.trim();
    if (!email.includes("@")) return toast("Para invitar por mail hace falta un email. Sin email, usá “Crear usuario”.", true);
    if (pickRole($("#i-role").value).role === "familia") return toast("A las familias se las invita desde Families & Attendance → App familias.", true);
    const { role, custom_role_id } = pickRole($("#i-role").value);
    const r = await adminCall({ action: "invite", email, full_name: $("#i-name").value.trim(), role, redirect_to: location.origin + location.pathname });
    if (r.user_id) check(await sb.from("profiles").update({ custom_role_id }).eq("id", r.user_id));
    toast("Invitación enviada a " + email); renderAdmin();
  });
  // Ver como: la pestaña se abre en el clic (si no, el navegador la bloquea) y después recibe el acceso.
  $$("[data-view-as]").forEach((b) => b.addEventListener("click", async () => {
    const tab = window.open("", "_blank");
    if (!tab) return toast("El navegador bloqueó la pestaña nueva: permití las ventanas emergentes para este sitio.");
    // Aviso sin document.write: escribir así le cambiaba la dirección a la pestaña (la de esta página) y el
    // salto posterior al mismo sitio con #ver-como no la recargaba; quedaba en "Abriendo…" hasta refrescar.
    try { tab.document.title = "Abriendo la sesión…"; tab.document.body.innerHTML = '<p style="font:15px system-ui;padding:24px">Abriendo la sesión…</p>'; } catch { /* sin aviso */ }
    try {
      const { token_hash } = await adminCall({ action: "view_as", user_id: b.dataset.viewAs });
      tab.location.replace(location.href.split("#")[0] + "#ver-como=" + encodeURIComponent(token_hash));
    } catch (e) { tab.close(); toast(e.message); }
  }));
  $$("[data-edit]").forEach((b) => b.addEventListener("click", () => editUser(users.find((u) => u.id === b.dataset.edit), accBy[b.dataset.edit] ?? [])));
  $("#load-log").onclick = () => run(() => loadLog());
}

// Color de cada casilla de acceso: verde claro = Edición, amarillo claro = Solo lectura.
function paintAcc(sel) {
  sel.classList.remove("acc-edit", "acc-read", "acc-none");
  sel.classList.add(sel.value === "edit" ? "acc-edit" : sel.value === "read" ? "acc-read" : "acc-none");
}

function editUser(u, acc) {
  const cur = Object.fromEntries(acc.map((a) => [(a.department ?? "en") + ":" + a.course_id, a.can_edit ? "edit" : "read"]));
  const gridCourses = (d) => S.courses.filter((c) => courseInDept(c, d) && (!S.dirScoped || (S.dirLevels ?? []).includes(c.stage === "jardin" ? "jardin" : c.stage + "_" + d)));
  const grid = (d) => !gridCourses(d).length ? "" : `<h4 style="margin:.8rem 0 .2rem">${d === "es" ? "Departamento de Castellano" : "English Department"}</h4>
      <div class="toolbar" style="margin:.2rem 0"><button data-all="none" data-dept="${d}">Ninguno</button><button data-all="read" data-dept="${d}">Todos solo lectura</button><button data-all="edit" data-dept="${d}">Todos con edición</button></div>
      <div class="grid-access">${gridCourses(d).map((c) => { const v = cur[d + ":" + c.id]; return `<div>${esc(courseLabel(c, d))}
        <select data-course="${c.id}" data-dept="${d}" class="acc-sel acc-${v === "edit" ? "edit" : v === "read" ? "read" : "none"}"><option value="">Sin acceso</option><option value="read" ${v === "read" ? "selected" : ""}>Solo lectura</option><option value="edit" ${v === "edit" ? "selected" : ""}>Edición</option></select></div>`; }).join("")}</div>`;
  const self = u.id === S.user.id;
  const box = $("#user-editor");
  box.innerHTML = `<div class="panel" style="margin-top:1rem">
    <h2>${esc(u.full_name || shownUser(u.email))}</h2>
    <div class="row">
      <label>Nombre <input id="u-name" value="${esc(u.full_name)}"></label>
      <label>Rol <select id="u-role" ${self ? "disabled" : ""}>
        ${roleOptions(u.custom_role_id ? "c:" + u.custom_role_id : u.role, { family: true, labels: ROLE_LABEL })}</select></label>
    </div>
    <div id="u-guardians" hidden></div>
    <p class="hint" id="u-fam-hint" hidden>Rol Padres: entra al portal de familias y ve mensajes, notas y asistencia <b>solo de sus hijos</b>. Para que los vea, su email tiene que estar cargado como responsable en el legajo del alumno (Legajos → Responsables) y la cuenta se vincula al invitarlo desde <b>App de familias</b>.</p>
    <div id="u-courses">
      <div class="hint">Cursos por departamento (Dirección ve y edita todos; no hace falta asignarle). Una docente puede tener un curso en Inglés, en Castellano o en los dos.</div>
      ${grid("en")}${grid("es")}
    </div>
    <div class="toolbar">
      <button class="primary" id="u-save">Guardar cambios</button>
      ${self ? "" : `<button id="u-active" class="${u.active ? "danger" : ""}">${u.active ? "Desactivar usuario" : "Reactivar usuario"}</button>`}
      ${u.active && !isNoMail(u.email) ? `<button id="u-reset">Enviar mail para nueva contraseña</button>` : ""}
      ${u.active && !self ? `<button id="u-setpass">Poner contraseña provisoria</button>` : ""}
      <div class="spacer"></div><button id="u-close">Cerrar</button>
    </div>
    <div id="u-pass-done"></div>
    <p class="hint">Cambiar asignaciones o desactivar un usuario no borra ninguna nota.</p>
  </div>`;
  box.scrollIntoView({ behavior: "smooth" });
  // Dirección y Preceptoría ven todos los cursos e Impresión no usa cursos: a ninguno se le asignan cursos.
  const baseRole = () => pickRole($("#u-role").value).role;
  const syncRole = () => { $("#u-courses").hidden = ["direccion", "impresion", "preceptoria", "familia"].includes(baseRole()); $("#u-fam-hint").hidden = baseRole() !== "familia";
    $("#u-guardians").hidden = !(baseRole() === "familia" && u.role === "familia"); };
  // Padres ya guardados: con qué responsables está vinculada la cuenta (y vincular otro, para quien no tiene email).
  const paintGuardians = async () => {
    if (u.role !== "familia") return;
    const el = $("#u-guardians"), mine = (await loadGuardians(true)).filter((g) => g.user_id === u.id);
    el.innerHTML = `<h3>Hijos vinculados</h3>${mine.map((g) => `<div class="gp-row">${guardianLine(g)} <button class="link" data-unlink="${g.id}">Desvincular</button></div>`).join("") || '<p class="hint">Todavía no está vinculado a ningún responsable: no ve a ningún alumno.</p>'}
      <div class="gp" id="u-gp"></div>`;
    $$("[data-unlink]", el).forEach((b) => (b.onclick = () => run(async () => {
      check(await sb.schema("familias").rpc("link_guardian", { p_guardian: b.dataset.unlink, p_user: u.id, p_link: false })); toast("Desvinculado"); paintGuardians(); })));
    await guardianPicker($("#u-gp"), (g) => run(async () => {
      check(await sb.schema("familias").rpc("link_guardian", { p_guardian: g.id, p_user: u.id, p_link: true })); toast("Vinculado"); paintGuardians(); }), { selfId: u.id });
  };
  run(paintGuardians);
  $("#u-role").onchange = () => {
    // Un usuario de consulta nunca edita: se fuerzan sus cursos a solo lectura.
    if (baseRole() === "consulta") $$("[data-course]", box).forEach((s) => s.value === "edit" && (s.value = "read"));
    $$("[data-course]", box).forEach(paintAcc);
    syncRole();
  };
  // Cada casilla se pinta al abrir y cambia de color al elegir otro permiso.
  $$("[data-course]", box).forEach((s) => s.addEventListener("change", () => paintAcc(s)));
  syncRole();
  $$("[data-all]", box).forEach((b) => b.addEventListener("click", () => {
    const v = b.dataset.all === "none" ? "" : (baseRole() === "consulta" && b.dataset.all === "edit" ? "read" : b.dataset.all);
    $$(`[data-course][data-dept="${b.dataset.dept}"]`, box).forEach((s) => { s.value = v; paintAcc(s); });
  }));
  $("#u-close").onclick = () => (box.innerHTML = "");
  $("#u-save").onclick = () => run(async () => {
    const { role, custom_role_id } = self ? { role: u.role, custom_role_id: u.custom_role_id } : pickRole($("#u-role").value);
    check(await sb.from("profiles").update({ full_name: $("#u-name").value.trim() || null, ...(self ? {} : { role, custom_role_id }) }).eq("id", u.id));
    const want = ["direccion", "impresion", "preceptoria", "familia"].includes(role) ? [] : $$("[data-course]", box).filter((s) => s.value).map((s) => ({ user_id: u.id, course_id: s.dataset.course, department: s.dataset.dept, can_edit: role === "docente" && s.value === "edit" }));
    const wantKeys = want.map((w) => w.department + ":" + w.course_id);
    for (const d of ["en", "es"]) {
      const remove = acc.filter((a) => (a.department ?? "en") === d && !wantKeys.includes(d + ":" + a.course_id)).map((a) => a.course_id);
      if (remove.length) check(await sb.from("course_access").delete().eq("user_id", u.id).eq("department", d).in("course_id", remove));
    }
    if (want.length) check(await sb.from("course_access").upsert(want));
    toast("Usuario actualizado"); renderAdmin();
  });
  $("#u-active")?.addEventListener("click", () => run(async () => {
    if (u.active && !confirm(`¿Desactivar a ${u.full_name || shownUser(u.email)}? No podrá ingresar. Sus notas cargadas se conservan.`)) return;
    await adminCall({ action: "set_active", user_id: u.id, active: !u.active });
    toast(u.active ? "Usuario desactivado" : "Usuario reactivado"); renderAdmin();
  }));
  $("#u-reset")?.addEventListener("click", () => run(async () => {
    await adminCall({ action: "reset_password", email: u.email, redirect_to: location.origin + location.pathname });
    toast("Mail enviado a " + u.email);
  }));
  // Contraseña provisoria nueva (para quien no tiene email o no recibe el mail): al entrar la tiene que cambiar.
  $("#u-setpass")?.addEventListener("click", () => run(async () => {
    const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
    const password = [...crypto.getRandomValues(new Uint32Array(10))].map((x) => abc[x % abc.length]).join("");
    if (!confirm(`¿Poner una contraseña provisoria nueva a ${u.full_name || shownUser(u.email)}? La actual deja de funcionar.`)) return;
    await adminCall({ action: "set_password", user_id: u.id, password });
    const login = shownUser(u.email);
    $("#u-pass-done").innerHTML = `<div class="banner-info">Contraseña cambiada. Pasale estos datos (no se vuelven a mostrar):<br>
      Usuario: <b>${esc(login)}</b> · Contraseña provisoria: <b>${esc(password)}</b> <button class="link" id="u-copy">Copiar</button></div>`;
    $("#u-copy").onclick = () => navigator.clipboard.writeText(`Usuario: ${login}\nContraseña provisoria: ${password}\nEntrá en ${location.origin + location.pathname}`).then(() => toast("Copiado"));
    toast("Contraseña provisoria puesta");
  }));
}

// ---------- Registro de cambios ----------
// Cada cambio con: quién, qué hizo, sobre qué (alumno, evaluación, familia…), dónde, los campos que cambiaron
// (antes → después). Lo arma la función audit_feed (solo Dirección).
const LOG = { rows: [], offset: 0, user: "", area: "", people: true, users: null, more: false };
const LOG_PAGE = 100;
const LOG_TABLE = { assessments: "evaluación", assessment_scores: "nota de evaluación", assessment_items: "ítem de evaluación", item_scores: "puntos de un ítem",
  term_grades: "nota trimestral", profiles: "usuario", custom_roles: "rol personalizado", course_access: "cursos asignados", students: "alumno", report_marks: "Report Card", report_comments: "comentario de Report Card",
  attendance: "asistencia", families: "familia", guardians: "tutor", family_students: "alumno de una familia", monthly_reports: "informe mensual", days_off: "día sin clase",
  settings: "ajustes de asistencia", events: "evento", conversations: "conversación", invites: "invitación a la app", email_queue: "mail",
  units: "unidad", week_plans: "planificación semanal", timetables: "horario", print_jobs: "impresión" };
const LOG_ACTION = { INSERT: "Creó", UPDATE: "Modificó", DELETE: "Eliminó", INVITE: "Invitó al", CREATE: "Creó (contraseña provisoria)", SET_PASSWORD: "Puso una contraseña provisoria al", VIEW_AS: "Abrió la sesión del" };
const LOG_AREA = { eval: "Student Assessment & Progress", fam: "Families & Attendance", admin: "Administrator", plan: "Curriculum & Planning", actos: "Eventos Escolares" };
const LOG_FIELD = { score: "Nota", recovery_score: "Recuperatorio", theme: "Tema", points: "Puntos", mark: "Marca", comment: "Comentario", status: "Estado",
  justified: "Justificada", base_role: "Rol base", sections: "Secciones", custom_role_id: "Rol personalizado", description: "Descripción", reason: "Motivo", role: "Rol", active: "Activo", can_edit: "Puede editar", date: "Fecha", max_points: "Puntaje máximo",
  starts_at: "Fecha y hora", ends_at: "Termina", email: "Email", relation: "Vínculo", configured: "Configurado (Tema 2)", review_status: "Revisión",
  observation: "Observación", name: "Nombre", full_name: "Nombre", first_name: "Nombre", last_name: "Apellido", term: "Trimestre", title: "Título",
  location: "Lugar", description: "Descripción", data: "Contenido", attachments: "Adjuntos", objectives: "Objetivos", contents: "Contenidos",
  phone: "Teléfono", phone2: "Otro teléfono", address: "Domicilio", dni: "DNI", receives_reports: "Recibe informes", emergency: "Contacto de emergencia",
  can_pick_up: "Puede retirar", notes: "Notas", review_comment: "Comentario de revisión", must_change_password: "Debe cambiar la contraseña",
  late_weight: "Valor de la llegada tarde", early_weight: "Valor del retiro", yearly_limit: "Límite de faltas", warn_pct: "Aviso (%)", auto_send: "Envío automático",
  auto_send_day: "Día del envío", audience: "Destinatarios", notify: "Avisar a las familias", remind: "Recordatorio", all_day: "Todo el día", subject: "Asunto",
  weeks: "Semanas", start_date: "Inicio", grade: "Grado", week: "Semana", approved_days: "Días aprobados", copies: "Copias", mail_enabled: "Mails activados",
  position: "Orden", kind: "Tipo", month: "Mes" };
const LOG_VALUE = { absent: "Ausente", late: "Tarde", early_leave: "Retiro", P: "Presente", present: "Presente", Approved: "Aprobado", "Under review": "En revisión",
  "Changes requested": "Con observaciones", Draft: "Borrador", pending: "Pendiente", sent: "Enviado", error: "Con error", queued: "En cola", cancelled: "Cancelado" };
function logVal(f, v) {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (f === "role") return ROLE_LABEL[v] ?? v;
  if (f === "email" && isNoMail(v)) return shownUser(v) + " (sin email)";
  if (typeof v === "number") return fmt(v);
  if (Array.isArray(v)) return v.length ? v.join(", ") : "—";
  if (typeof v === "object") return "(contenido)";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtDate(v);
  if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtTs(v);
  if (LOG_VALUE[v]) return LOG_VALUE[v];
  return v.length > 90 ? v.slice(0, 90) + "…" : v;
}
const logChanges = (r) => (r.changes ?? []).map((c) => {
  const f = LOG_FIELD[c.f] ?? c.f;
  if (c.big) return `<span class="log-ch"><b>${esc(f)}</b> modificado</span>`;
  if ("a" in c && "b" in c) return `<span class="log-ch"><b>${esc(f)}:</b> <s>${esc(logVal(c.f, c.a))}</s> → ${esc(logVal(c.f, c.b))}</span>`;
  return `<span class="log-ch"><b>${esc(f)}:</b> ${esc(logVal(c.f, "b" in c ? c.b : c.a))}</span>`;
}).join("");

async function loadLog(append = false) {
  if (!LOG.users) {
    const [all, hidden] = await Promise.all([sb.from("profiles").select("id, full_name, email, role").order("full_name"), hiddenUsers()]);
    LOG.users = (check(all) ?? []).filter((u) => u.role !== "familia" && !hidden.has(u.id));
  }
  if (!append) { LOG.offset = 0; LOG.rows = []; }
  const rows = check(await sb.rpc("audit_feed", { p_limit: LOG_PAGE, p_offset: LOG.offset, p_user: LOG.user || null, p_area: LOG.area || null, p_people_only: LOG.people })) ?? [];
  LOG.rows.push(...rows); LOG.offset += rows.length; LOG.more = rows.length === LOG_PAGE;
  $("#log").innerHTML = `<div class="toolbar">
      <label>Quién <select id="lg-user"><option value="">Todos</option>${LOG.users.map((u) => `<option value="${u.id}" ${LOG.user === u.id ? "selected" : ""}>${esc(u.full_name || shownUser(u.email))}</option>`).join("")}</select></label>
      <label>Dónde <select id="lg-area"><option value="">Todo el sistema</option>${Object.entries(LOG_AREA).map(([k, l]) => `<option value="${k}" ${LOG.area === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="check" style="align-self:end"><input type="checkbox" id="lg-people" ${LOG.people ? "checked" : ""}> Ocultar cambios automáticos del sistema</label>
    </div>
    ${LOG.rows.length ? `<div class="table-wrap"><table class="log-table">
      <thead><tr><th>Cuándo</th><th>Quién</th><th>Qué hizo</th><th>Detalle del cambio</th></tr></thead>
      <tbody>${LOG.rows.map((r) => `<tr>
        <td class="name">${fmtTs(r.at)}</td>
        <td>${esc(isNoMail(r.who) ? shownUser(r.who) : r.who)}</td>
        <td>${LOG_ACTION[r.action] ?? esc(r.action)} ${LOG_TABLE[r.table_name] ?? esc(r.table_name)}${r.item ? `<br><b>${esc(r.item.replace("@" + USER_DOMAIN, ""))}</b>` : ""}
          <br><span class="hint">${esc(LOG_AREA[r.area] ?? "")}${r.place ? " · " + esc(r.place) : ""}</span></td>
        <td class="log-changes">${logChanges(r) || '<span class="hint">—</span>'}</td></tr>`).join("")}</tbody>
    </table></div>
    ${LOG.more ? `<div class="toolbar"><button id="lg-more">Ver ${LOG_PAGE} cambios más</button></div>` : ""}`
    : `<div class="empty">Sin cambios registrados con esos filtros.</div>`}`;
  $("#lg-user").onchange = (e) => { LOG.user = e.target.value; run(() => loadLog()); };
  $("#lg-area").onchange = (e) => { LOG.area = e.target.value; run(() => loadLog()); };
  $("#lg-people").onchange = (e) => { LOG.people = e.target.checked; run(() => loadLog()); };
  $("#lg-more")?.addEventListener("click", () => run(() => loadLog(true)));
}

start();
