/* Farmingdale – Mensajes para el celular (mensajes.html).
 * Es la misma bandeja que Families & Attendance → Mensajes y que el portal de familias, en pantallas
 * pensadas para el teléfono: lista → conversación a pantalla completa, respuesta fija abajo, botón "+".
 * Usa las mismas funciones de la base (migraciones 019 y 022): quién ve y escribe qué lo decide la base.
 * Desde un celular es lo único que se usa (dispositivo.js manda acá); exportar, imprimir, programar y el resto
 * del sistema quedan para la computadora. */
"use strict";
(function () {
  const CFG = window.FARMINGDALE_CONFIG;
  // Se captura antes de que supabase-js limpie la dirección (links de invitación y de "olvidé mi contraseña").
  const HASH = new URLSearchParams(location.hash.slice(1));
  let ARRIVAL = HASH.get("type"); const ARRIVAL_ERROR = HASH.get("error_code") || HASH.get("error");
  // "Ver como" (Dirección abre la sesión de otro usuario en una pestaña nueva): como en la app completa, la sesión
  // queda en sessionStorage (solo esa pestaña) y no reemplaza la de Dirección.
  const VIEW_AS = (() => {
    const token = HASH.get("ver-como"); let on = false;
    try { if (token) sessionStorage.setItem("fd_view_as", "1"); on = sessionStorage.getItem("fd_view_as") === "1"; } catch { /* sin almacenamiento */ }
    if (token) history.replaceState(null, "", location.pathname + location.search);
    return { on, token };
  })();
  const sb = VIEW_AS.on
    ? supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, { auth: { storage: window.sessionStorage, storageKey: "fd-view-as", detectSessionInUrl: false }, global: { fetch: (...a) => window.NX_FETCH(...a) } })
    : supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, { global: { fetch: (...a) => window.NX_FETCH(...a) } });   // red.js: reintentos ante cortes
  // Salir SIEMPRE deja afuera este teléfono: si el aviso a Supabase falla (sin señal, un bloqueador), supabase-js
  // no borra la sesión guardada y al recargar seguía adentro. En ese caso se borra a mano.
  async function signOutHere() {
    if (VIEW_AS.on) {   // "Ver como": se cierra la pestaña sin tocar la sesión de esa persona en otros dispositivos
      try { sessionStorage.removeItem("fd-view-as"); sessionStorage.removeItem("fd_view_as"); } catch { /* nada */ }
      window.close();
      return location.replace("./");
    }
    let error;
    try {
      ({ error } = await Promise.race([sb.auth.signOut({ scope: "local" }), new Promise((ok) => setTimeout(() => ok({ error: new Error("tiempo agotado") }), 6000))]));
    } catch (e) { error = e; }
    if (error) try { Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)).forEach((k) => localStorage.removeItem(k)); } catch { /* sin almacenamiento */ }
    location.replace(location.pathname);
  }
  const fa = () => sb.schema("familias");
  // Envíos con límite de tiempo: si la conexión o la sesión quedan colgadas, la pantalla no se queda tildada.
  // Al vencer se cancela el pedido, para que no salga más tarde por su cuenta.
  const inTime = (ms, work, cancel) => { let t; return Promise.race([work, new Promise((_, no) => (t = setTimeout(() => { cancel?.();
    no(new Error("No se pudo confirmar el envío. Fijate en la bandeja si salió; si no está, recargá la página y probá de nuevo.")); }, ms)))]).finally(() => clearTimeout(t)); };
  const sendRpc = (fn, args) => { const c = new AbortController(), q = fa().rpc(fn, args); q.abortSignal?.(c.signal); return inTime(20000, q, () => c.abort()); };
  // Vista Castellano (rol con tarjetas de Castellano y sin las de Inglés): "Primaria / Secundaria" en vez de "Junior / Senior".
  const deptNames = (t) => (S.es ? String(t ?? "").replace(/\bJunior (?=\d[AB])/g, "Primaria ").replace(/\bSenior (?=\d[AB])/g, "Secundaria ") : t);
  const deptRows = (rows) => rows.map((c) => (c.kind === "announcement" ? { ...c, title: deptNames(c.title) } : c));
  const BUCKET = "familias-adjuntos";
  const USER_DOMAIN = "usuarios.farmingdale.invalid";
  const S = { secs: {}, isSuper: false, mustSetPassword: false, user: null, profile: null, access: [], courses: [], box: "inbox", q: "", onlyMine: false, conv: null, list: [], thread: null };

  // ---------- utilidades ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (t) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const role = () => S.profile?.role;
  const isFamily = () => role() === "familia";
  const isDir = () => role() === "direccion";
  const isStaffUser = () => ["direccion", "preceptoria", "docente"].includes(role());
  const isStaffRole = () => ["direccion", "preceptoria"].includes(role());
  // Para un directivo de nivel (047), "todo" es su nivel: lo hace cumplir la base.
  const allLabel = () => {
    if (!S.dirScoped) return "Todo el colegio";
    const names = [["jardin", "Jardín"], ["primaria", "Primaria"], ["secundaria", "Secundaria"]].filter(([k]) => (S.dirLevels ?? []).some((l) => l.startsWith(k))).map(([, n]) => n);
    return names.length ? "Todo " + names.join(" y ") : "Todos tus cursos";
  };
  const canWrite = () => ["direccion", "preceptoria", "docente", "familia"].includes(role());
  const ROLE_ES = { direccion: "Dirección", preceptoria: "Preceptoría", docente: "Docente", consulta: "Consulta", familia: "Padres" };
  const COLORS = ["#E9EDEB"];   // un solo color para todas las iniciales (gris neutro; letras en tinta, ver styles.css)
  const color = (s) => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  const initials = (n) => String(n ?? "?").split(/[\s,–-]+/).filter((x) => /\p{L}/u.test(x)).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const parse = (s) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
  const monthName = (s) => { const t = parse(s.slice(0, 7) + "-01").toLocaleDateString("es-AR", { month: "long", year: "numeric" }); return t[0].toUpperCase() + t.slice(1); };
  const hhmm = (t) => new Date(t).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  const full = (t) => new Date(t).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
  const when = (t) => {
    if (!t) return "";
    const d = new Date(t), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return hhmm(t);
    if (d.toDateString() === y.toDateString()) return "Ayer";
    if (now - d < 6 * 864e5) return d.toLocaleDateString("es-AR", { weekday: "short" });
    return d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", ...(d.getFullYear() !== now.getFullYear() ? { year: "2-digit" } : {}) });
  };
  const dayLabel = (t) => {
    const d = new Date(t), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return "Hoy";
    if (d.toDateString() === y.toDateString()) return "Ayer";
    const s = d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
    return s[0].toUpperCase() + s.slice(1);
  };
  const size = (n) => (n >= 1048576 ? (n / 1048576).toLocaleString("es-AR", { maximumFractionDigits: 1 }) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
  const SEND_SVG = `<svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-2.5-6.5z"/></svg>`;
  const CLIP_SVG = `<svg viewBox="0 0 24 24"><path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/></svg>`;

  function toast(msg, error = false) {
    const t = $("#toast");
    t.textContent = msg; t.className = "mv-toast" + (error ? " error" : ""); t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), error ? 5000 : 2200);
  }
  function traducir(m) {
    if (/row-level security|permission denied/i.test(m)) return "No tenés permiso para hacer esto.";
    if (/Invalid login/i.test(m)) return "Email, usuario o contraseña incorrectos.";
    if (/Failed to fetch|NetworkError|network/i.test(m)) return "Sin conexión. Revisá internet y probá de nuevo.";
    if (/rate limit|too many|security purposes/i.test(m)) return "Demasiados intentos. Esperá unos minutos y probá de nuevo.";
    if (/should be different/i.test(m)) return "La nueva contraseña tiene que ser distinta de la anterior.";
    if (/at least \d+ characters|weak|too short/i.test(m)) return "La contraseña es muy corta: usá al menos 8 caracteres.";
    if (/Email not confirmed/i.test(m)) return "Todavía no confirmaste tu email: abrí el enlace de la invitación.";
    return m;
  }
  const check = ({ data, error }) => { if (error) throw new Error(traducir(error.message)); return data; };
  async function run(fn) { try { return await fn(); } catch (e) { console.error(e); toast(e.message, true); } }
  const toLogin = (x) => { x = String(x ?? "").trim().toLowerCase(); return x.includes("@") ? x : x + "@" + USER_DOMAIN; };

  function show(v) {
    for (const x of ["login", "password", "note", "inbox", "thread", "compose"]) $("#v-" + x).hidden = x !== v;
    document.documentElement.classList.toggle("mv-fixed", ["inbox", "thread", "compose"].includes(v));
  }
  // ¿El usuario está tocando o deslizando la pantalla? Mientras tanto no se redibuja la lista: si se reemplaza
  // lo que está bajo el dedo, el teléfono corta el gesto y el scroll "no reacciona".
  let touchingUntil = 0;
  const busy = () => Date.now() < touchingUntil;
  const markTouch = () => { touchingUntil = Date.now() + 800; };
  for (const ev of ["touchstart", "touchmove", "touchend"]) document.addEventListener(ev, markTouch, { passive: true });
  document.addEventListener("scroll", markTouch, { passive: true, capture: true });   // también la inercia después de soltar
  // Cambia el contenido solo si de verdad cambió (y no mientras se desliza: lo deja para cuando termine).
  function setHTML(el, html, after) {
    clearTimeout(el._wait);
    if (el._html === html) return;
    if (busy()) { el._wait = setTimeout(() => setHTML(el, html, after), 300); return; }
    el.innerHTML = html; el._html = html; after?.();
  }
  function note(text) {
    $("#note-text").textContent = text;
    const list = otherSections();
    $("#note-sections").innerHTML = list.map(([k, l]) => `<a class="mv-btn primary" href="./?seccion=${k}">${esc(l)}</a>`).join("");
    show("note");
  }

  // Otras secciones de la app completa a las que tiene acceso (misma regla que el inicio de la app completa).
  // Se abren en la app completa, que en el celular muestra un botón para volver a Mensajes.
  // Mismos nombres que el menú de la app completa (nav.js); la app completa vuelve a controlar el permiso al abrir.
  const STAFF = ["direccion", "preceptoria", "docente", "consulta"];
  const SECTIONS = [
    ["hub", "Inicio", STAFF, null],
    ["f:asis", "Asistencia", ["direccion", "preceptoria", "docente"], "familias"],
    ["f:fam", "Legajos", ["direccion", "preceptoria", "docente"], "familias"],
    ["f:inf", "Informes mensuales", ["direccion", "preceptoria", "docente"], "familias"],
    ["eval", "Evaluación y seguimiento", ["direccion", "docente", "consulta"], "evaluaciones"],
    ["plan", "Planificación", ["direccion", "docente", "consulta"], "planificacion"],
    ["plandia", "Planificación del día", ["direccion"], null],
    ["horarios", "Horarios", ["direccion", "docente", "consulta", "preceptoria"], "horarios"],
    ["actos", "Eventos escolares", ["direccion", "preceptoria", "docente"], "actos"],
    ["disciplina", "Disciplina", ["direccion", "preceptoria"], null],
    ["reuniones", "Reuniones con familias", ["direccion"], null],
    ["admisiones", "Admisiones", ["direccion", "preceptoria"], "admisiones"],
    ["vacantes", "Vacantes", ["direccion", "preceptoria"], "vacantes"],
    ["milegajo", "Mi legajo", ["docente"], null],
    ["admin", "Usuarios y roles", ["direccion"], "admin"],
    ["super", "Super administrador", [], null]];
  function otherSections() {
    const r = role();
    if (!r || r === "familia") return [];
    const on = (k) => !k || S.isSuper || S.secs?.[k] !== false;
    return SECTIONS.filter(([k, , roles, sec]) => (k === "super" ? S.isSuper : (S.isSuper || roles.includes(r)) && on(sec))).map(([k, l]) => [k, l]);
  }

  // Hoja que sube desde abajo (menús, selectores de destinatarios, informes).
  function sheet(title, html, { done } = {}) {
    const el = $("#sheet");
    el.innerHTML = `<div class="mv-sheet-box"><div class="mv-sheet-head"><b>${esc(title)}</b><button data-done>${esc(done ?? "Cerrar")}</button></div><div class="mv-sheet-body">${html}</div></div>`;
    el.hidden = false;
    const close = () => { el.hidden = true; el.innerHTML = ""; };
    el.onclick = (e) => { if (e.target === el) close(); };
    if (!done) $("[data-done]", el).onclick = close;
    return { el, close };
  }

  // ============================================================
  // Navegación: el botón "atrás" del teléfono vuelve a la pantalla anterior
  // ============================================================
  function go(view, conv = null) {
    history.pushState({ v: view, conv }, "");
    route({ v: view, conv });
  }
  function route(st) {
    $("#sheet").hidden = true;
    if (st?.v === "thread" && st.conv) { S.conv = st.conv; show("thread"); run(openThread); }
    else if (st?.v === "compose") { if ($("#v-compose").hidden) history.back(); }   // el formulario no se puede reabrir con "adelante"
    else { S.conv = null; show("inbox"); run(loadInbox); }
  }
  window.addEventListener("popstate", (e) => route(e.state));
  document.addEventListener("click", (e) => { if (e.target.closest("[data-back]")) history.back(); });

  // ============================================================
  // Ingreso
  // ============================================================
  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), btn = $("button[type=submit]", e.target);
    $("#login-msg").textContent = ""; btn.disabled = true;
    try {
      const { error } = await sb.auth.signInWithPassword({ email: toLogin(f.get("email")), password: f.get("password") });
      if (error) return ($("#login-msg").textContent = traducir(error.message));
      e.target.reset();
      await start();
    } finally { btn.disabled = false; }
  });
  // "Olvidé mi contraseña": el link del mail vuelve a la dirección de la app; en el celular, dispositivo.js lo trae acá.
  $("#forgot").addEventListener("click", async () => {
    const btn = $("#forgot"), m = $("#login-msg");
    const email = $("#login-form [name=email]").value.trim();
    m.className = "mv-err";
    if (!email) return (m.textContent = "Escribí tu email arriba y volvé a tocar “Olvidé mi contraseña”.");
    if (!email.includes("@")) return (m.textContent = "Tu usuario no tiene email: pedile al colegio una contraseña provisoria nueva.");
    btn.disabled = true; btn.textContent = "Enviando…";
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname.replace(/mensajes(\.html)?$/, "") });
    m.className = "mv-err" + (error ? "" : " ok");
    m.textContent = error ? traducir(error.message)
      : "Listo. Si el email está registrado te va a llegar un enlace para elegir una contraseña nueva (puede tardar unos minutos). Usá el del último mail.";
    let left = 60;
    const tick = () => {
      if (left <= 0) { btn.disabled = false; btn.textContent = "Olvidé mi contraseña"; return; }
      btn.textContent = `Podés pedir otro enlace en ${left} s`; left--; setTimeout(tick, 1000);
    };
    tick();
  });
  $("#password-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), btn = $("button[type=submit]", e.target);
    $("#password-msg").textContent = "";
    if (f.get("p1") !== f.get("p2")) return ($("#password-msg").textContent = "Las contraseñas no coinciden.");
    btn.disabled = true;
    try {
      const { error } = await sb.auth.updateUser({ password: f.get("p1") });
      if (error) return ($("#password-msg").textContent = traducir(error.message));
      S.mustSetPassword = false; ARRIVAL = null;   // ya eligió la contraseña: no volver a pedirla
      await sb.rpc("password_changed");   // si era provisoria, deja de pedirla
      e.target.reset();
      toast("Contraseña guardada");
      await start();
    } finally { btn.disabled = false; }
  });
  sb.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") { S.mustSetPassword = true; show("password"); } });
  document.addEventListener("click", async (e) => {
    if (!e.target.closest("[data-logout]")) return;
    await signOutHere();
  });

  // Personal: la misma barra de íconos que el Inicio de la app (nav.js), con Mensajes marcado.
  function tabBar() {
    const bar = $("#mv-tabbar"); if (!bar || role() === "familia") return;
    const keys = otherSections().map(([k]) => k);
    const IC = { hub: '<path d="M4 11l8-7 8 7v9h-5v-6h-6v6H4z"/>', mensajes: '<path d="M4 5h16v11H8l-4 4z"/>', asis: '<path d="M5 12l4 4 10-10"/>',
      fam: '<path d="M6 3h9l4 4v14H6zM14 3v5h5"/>', menu: '<path d="M4 6h16M4 12h16M4 18h16"/>' };
    const tabs = [["hub", "Inicio", "./?seccion=hub", IC.hub], ["mensajes", "Mensajes", null, IC.mensajes],
      ["f:asis", "Asistencia", "./?seccion=f:asis", IC.asis], ["f:fam", "Legajos", "./?seccion=f:fam", IC.fam]].filter(([k]) => k === "mensajes" || keys.includes(k));
    bar.innerHTML = tabs.map(([k, l, href, ic]) => `<a ${href ? `href="${href}"` : 'class="on" aria-current="page"'}><svg viewBox="0 0 24 24" aria-hidden="true">${ic}</svg><span>${l}</span></a>`).join("")
      + `<a href="./?seccion=hub&menu=1"><svg viewBox="0 0 24 24" aria-hidden="true">${IC.menu}</svg><span>Menú</span></a>`;
    bar.hidden = false;
    document.body.classList.add("mv-has-tabs");
  }
  function viewAsBar() {
    if (!VIEW_AS.on || $("#view-as-bar")) return;
    const bar = document.createElement("div");
    bar.id = "view-as-bar";
    bar.style.cssText = "position:sticky;top:0;z-index:100;background:#7c2d12;color:#fff;font-size:13px;padding:.5rem .8rem;line-height:1.4";
    bar.innerHTML = `Viendo como <b>${esc(S.profile?.full_name || S.user?.email || "")}</b> · lo que cambies acá queda a su nombre <button data-logout style="margin-left:.4rem;font:inherit;color:#fff;background:transparent;border:1px solid #fff;border-radius:6px;padding:.1rem .5rem">Cerrar esta pestaña</button>`;
    document.body.prepend(bar);
  }
  async function start() {
    if (VIEW_AS.token) {
      const { error } = await sb.auth.verifyOtp({ type: "magiclink", token_hash: VIEW_AS.token });
      VIEW_AS.token = null;
      if (error) { try { sessionStorage.removeItem("fd_view_as"); } catch { /* nada */ } show("login"); $("#login-msg").textContent = "No se pudo abrir la sesión de “Ver como”: el enlace venció. Probá de nuevo desde la computadora."; return; }
    }
    const { data: { session } } = await sb.auth.getSession();
    if (!session) {
      show("login");
      if (ARRIVAL_ERROR) {
        history.replaceState(null, "", location.pathname);
        $("#login-msg").textContent = "El enlace del mail venció o ya fue usado. Escribí tu email y tocá “Olvidé mi contraseña” para recibir uno nuevo.";
      }
      return;
    }
    S.user = session.user;
    // Llegó desde el mail de invitación o de "olvidé mi contraseña": primero elige la contraseña.
    if (S.mustSetPassword || ARRIVAL === "invite" || ARRIVAL === "recovery") {
      S.mustSetPassword = true;
      history.replaceState(null, "", location.pathname);
      $("#password-intro").textContent = ARRIVAL === "invite" ? "¡Bienvenido/a! Elegí la contraseña con la que vas a entrar." : "Elegí una contraseña nueva.";
      return show("password");
    }
    await run(async () => {
      S.profile = check(await sb.from("profiles").select("*").eq("id", S.user.id).maybeSingle());
      viewAsBar();
      tabBar();
      // Todos arrancan en su Inicio: las familias en el del portal; el personal en el Inicio nuevo (barra de íconos abajo,
      // con Mensajes como una pestaña más, que vuelve acá con ?bandeja).
      if (!new URLSearchParams(location.search).has("bandeja")) return location.replace(S.profile.role === "familia" ? "./?seccion=inicio" : "./?seccion=hub");
      if (!S.profile || !S.profile.active || !S.profile.role) return note("Tu cuenta todavía no está habilitada. Consultá con el colegio.");
      if (S.profile.must_change_password) {
        $("#password-intro").textContent = "Tu contraseña es provisoria: elegí una nueva para seguir.";
        return show("password");
      }
      // Secciones habilitadas por el Super Administrador (025).
      const [secs, sup] = await Promise.all([sb.from("app_sections").select("key, enabled"), sb.rpc("is_super")]);
      S.secs = Object.fromEntries((secs.data ?? []).map((r) => [r.key, r.enabled])); S.isSuper = sup.data === true;
      // Rol personalizado (029): lo que el rol no incluye queda como oculto.
      if (!S.isSuper && S.profile.custom_role_id) {
        const { data: cr } = await sb.from("custom_roles").select("name, sections").eq("id", S.profile.custom_role_id).maybeSingle();
        const has = (list) => (cr?.sections ?? []).some((k) => list.includes(k));
        S.es = has(["familias_es", "admin_es", "eval_es", "plan_es"]) && !has(["evaluaciones", "planificacion", "familias", "admin"]);
        if (cr) { S.customRoleName = cr.name; for (const k of Object.keys(S.secs)) if (!(cr.sections ?? []).includes(k)) S.secs[k] = false; }
      }
      const others = otherSections().length ? " Podés entrar a tus otras secciones:" : "";
      if (!["direccion", "preceptoria", "docente", "consulta", "familia"].includes(role())) return note("Tu usuario no usa Mensajes." + others);
      if (!S.isSuper && (S.secs[isFamily() ? "familias" : "mensajes"] === false || S.secs.fam_msg === false)) return note("Mensajes no está habilitado por el momento." + others);
      if (role() === "direccion") {
        const [sc, lv] = await Promise.all([sb.rpc("dir_scoped"), sb.rpc("act_my_levels")]);
        S.dirScoped = sc.data === true; S.dirLevels = lv.data ?? [];
      }
      if (!isFamily()) {
        S.access = check(await sb.from("course_access").select("course_id, can_edit, department").eq("user_id", S.user.id)) ?? [];
        // Idioma del perfil (misma regla que la app completa): directivo por sus niveles, docente por sus cursos.
        const one = (list) => list.length && list.every((d) => d === list[0]) ? list[0] : null;
        const byLevels = one((S.dirLevels ?? []).map((l) => (l === "jardin" || l.endsWith("_es") ? "es" : "en")));
        const byCourses = one(S.access.map((a) => a.department ?? "en"));
        const d = S.isSuper ? "en" : role() === "direccion" ? byLevels : byCourses;
        if (d) S.es = d === "es";
        S.courses = (check(await sb.from("courses").select("*").order("level").order("division")) ?? [])
          .sort((a, b) => ("KJS".indexOf(a.id[0]) - "KJS".indexOf(b.id[0])) || a.level - b.level || a.division.localeCompare(b.division));
        S.courses.forEach((c) => (c.name = deptNames(c.name)));
      }
      $("#who").textContent = `${S.profile.full_name || S.profile.email.replace("@" + USER_DOMAIN, "")} · ${S.customRoleName ?? ROLE_ES[role()] ?? ""}`;
      $("#btn-new").hidden = !canWrite();
      history.replaceState({ v: "inbox" }, "");
      show("inbox");
      paintInstall();
      await loadInbox();
    });
  }

  // ============================================================
  // Bandeja
  // ============================================================
  const BOXES = () => isFamily() ? [["inbox", "Todos"], ["announcements", "Comunicados"]]
    : [["inbox", "Todos"], ["announcements", "Comunicados"], ["scheduled", "Programados"], ["drafts", "Borradores"]];
  async function fetchBox() {
    const mine = isDir() && S.onlyMine;
    if (S.box !== "inbox") return deptRows(check(await fa().rpc("inbox", { p_box: S.box, p_only_mine: mine })) ?? []);
    const [a, b] = await Promise.all([fa().rpc("inbox", { p_box: "inbox", p_only_mine: mine }), fa().rpc("inbox", { p_box: "announcements", p_only_mine: mine })]);
    return deptRows([...(check(a) ?? []), ...(check(b) ?? [])]).sort((x, y) => String(y.last_at ?? "").localeCompare(String(x.last_at ?? "")));
  }
  async function loadInbox() {
    if (!S.list.length) { clearTimeout($("#list")._wait); $("#list").innerHTML = `<p class="mv-loading">Cargando…</p>`; $("#list")._html = null; }
    S.list = await fetchBox();
    paintInbox();
  }
  function paintInbox() {
    setHTML($("#boxes"), BOXES().map(([k, l]) => `<button data-box="${k}" class="${S.box === k ? "on" : ""}">${l}</button>`).join("")
      + (isDir() && S.onlyMine ? `<button data-mine class="on">Solo donde me copiaron ✕</button>` : ""), () => {
        $$("[data-box]").forEach((b) => (b.onclick = () => { S.box = b.dataset.box; S.list = []; run(loadInbox); }));
        $("[data-mine]")?.addEventListener("click", () => { S.onlyMine = false; S.list = []; run(loadInbox); });
      });
    const q = norm(S.q.trim());
    const shown = q ? S.list.filter((c) => norm(`${c.subject} ${c.title} ${c.student_name} ${c.last_body}`).includes(q)) : S.list;
    const unread = S.list.reduce((a, c) => a + (c.unread || 0), 0);
    document.title = (unread ? `(${unread}) ` : "") + "Mensajes · Nexo";
    setHTML($("#list"), shown.length ? shown.map((c) => {
      const av = c.kind === "announcement" ? '<svg class="av-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.3"/><path d="M3 19c.6-3.4 3-5.2 6-5.2s5.4 1.8 6 5.2"/><path d="M16 5a3.3 3.3 0 0 1 0 6.4M21 19c-.4-2.4-1.7-4-3.6-4.7"/></svg>' : c.internal ? '<svg class="av-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V10l7-5 7 5v11"/><path d="M10 21v-5h4v5M10 11h4"/></svg>' : esc(initials(String(c.title).replace(/^Familia /, "")));
      const tag = S.box === "scheduled" ? `<span class="mv-tag info">Programado</span>` : S.box === "drafts" ? `<span class="mv-tag warn">Borrador</span>` : "";
      return `<button class="mv-item ${c.unread ? "unread" : ""} ${c.id === S.lastConv ? "on" : ""}" data-conv="${c.id}">
        <span class="mv-av" style="${c.kind === "announcement" ? "background:#FEF3C7;color:#92400E" : c.internal ? "background:#F3F5F3;color:#4B5A57" : "background:" + color(c.title)}">${av}</span>
        <span class="mv-item-main">
          <span class="mv-row"><span class="who">${esc(c.title)}</span><span class="when">${when(c.pending_at ?? c.last_at)}</span></span>
          <span class="mv-subj">${esc(c.subject)}${c.has_attachments ? " 📎" : ""}</span>
          <span class="mv-row"><span class="mv-prev">${c.student_name ? esc(c.student_name) + " · " : ""}${esc(c.last_body ?? "")}</span>${tag}${c.unread ? `<span class="mv-badge">${c.unread}</span>` : ""}</span>
        </span></button>`;
    }).join("")
      : `<p class="mv-empty">${q ? "No hay resultados para esa búsqueda." : S.box === "inbox" ? "Todavía no hay mensajes." : S.box === "announcements" ? "No hay comunicados." : S.box === "scheduled" ? "No hay mensajes programados." : "No hay borradores."}</p>`,
      () => $$("[data-conv]").forEach((b) => (b.onclick = () => go("thread", b.dataset.conv))));
  }
  let qt; $("#q").addEventListener("input", (e) => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value; paintInbox(); }, 150); });
  $("#btn-refresh").onclick = () => run(async () => { await loadInbox(); toast("Actualizado"); });
  $("#btn-new").onclick = () => run(() => (isFamily() ? composeFamily() : composeStaff()));
  $("#btn-menu").onclick = () => {
    const s = sheet(S.profile.full_name || "Menú", `<div class="mv-menu">
      ${isDir() ? `<button data-m="mine">${S.onlyMine ? "Ver todos los mensajes" : "Ver solo donde me copiaron"}</button>` : ""}
      ${isFamily() && famOn("fam_notas") ? `<button data-m="notas">📊 Notas de mis hijos</button>` : ""}
      ${isFamily() && famOn("fam_asis") ? `<button data-m="asis">✓ Asistencia de mis hijos</button>` : ""}
      ${otherSections().length ? `<button data-m="secs">Otras secciones</button>` : ""}
      ${window.FDInstall && !FDInstall.standalone() ? `<button data-m="install">📲 Tener Nexo como app</button>` : ""}
      <button data-m="out" class="danger">Salir</button></div>`);
    $$("[data-m]", s.el).forEach((b) => (b.onclick = () => {
      s.close();
      const k = b.dataset.m;
      if (k === "secs") {
        sheet("Otras secciones", `<p class="mv-hint" style="margin:0 0 .7rem">Se abren en la versión completa del sistema. Para volver, tocá <b>💬 Mensajes</b> abajo a la izquierda.</p>
          <div class="mv-menu">${otherSections().map(([s, l]) => `<button data-sec="${s}">${esc(l)}</button>`).join("")}</div>`);
        $$("[data-sec]").forEach((x) => (x.onclick = () => { location.href = "./?seccion=" + x.dataset.sec; }));
      }
      if (k === "notas" || k === "asis") run(() => pickKid(k === "notas" ? openGrades : (id) => openAttendance(id, iso(new Date()).slice(0, 8) + "01", true)));
      if (k === "mine") { S.onlyMine = !S.onlyMine; S.list = []; run(loadInbox); }
      if (k === "out") signOutHere();
      if (k === "install") installApp();
    }));
  };

  // ============================================================
  // Tener la app en el celular (instalar.js): aviso en la bandeja, link en el ingreso y opción del menú.
  // El aviso aparece mientras no se use desde el ícono; "Ahora no" lo oculta 30 días, "Ya la tengo" para siempre.
  // ============================================================
  const FI = window.FDInstall;
  async function installApp() {
    if (!FI) return;
    const r = await FI.install();
    if (r === "accepted") { toast("¡Listo! Ya tenés el ícono Nexo en tu pantalla de inicio."); paintInstall(); }
  }
  function installSnoozed() {
    try {
      if (localStorage.getItem("fd_inst_never") === "1") return true;
      return Date.now() - Number(localStorage.getItem("fd_inst_later") || 0) < 30 * 864e5;
    } catch { return false; }
  }
  function paintInstall() {
    const box = $("#install-card");
    const on = FI && FI.env.phoneOrTablet && !FI.standalone() && !FI.installed() && !installSnoozed();
    if (!on) { box.hidden = true; box.innerHTML = ""; return; }
    box.innerHTML = `<img src="img/apple-touch-icon.png" alt="">
      <div class="t"><b>Tené Nexo como app</b>Un ícono en tu celular para entrar directo.<br>
      <button data-inst="later">Ahora no</button> · <button data-inst="never">Ya la tengo</button></div>
      <button class="go" data-inst="go">Instalar</button>`;
    box.hidden = false;
    $$("[data-inst]", box).forEach((b) => (b.onclick = () => {
      const k = b.dataset.inst;
      if (k === "go") return installApp();
      try { localStorage.setItem(k === "never" ? "fd_inst_never" : "fd_inst_later", k === "never" ? "1" : String(Date.now())); } catch { /* sin almacenamiento */ }
      paintInstall();
    }));
  }
  if (FI) {
    FI.onChange(() => { if (S.profile) paintInstall(); });
    const li = $("#login-install");
    li.hidden = !FI.env.phoneOrTablet || FI.standalone();
    li.onclick = installApp;
  }

  // Se actualiza sola: al volver a la pestaña y cada minuto.
  const refresh = () => {
    if (document.hidden || !S.profile) return;
    if (!$("#v-inbox").hidden) run(loadInbox);
    else if (!$("#v-thread").hidden) run(() => openThread(true));
  };
  document.addEventListener("visibilitychange", refresh);
  setInterval(refresh, 60000);

  // ============================================================
  // Adjuntos
  // ============================================================
  const OK_TYPES = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
  function tray(el) {
    const items = [];
    const paint = () => {
      el.innerHTML = items.map((it, i) => {
        const img = it.file.type.startsWith("image/");
        return `<div class="mv-att"><span class="ic ${img ? "img" : ""}">${img ? `<img src="${it.url}" alt="">` : "PDF"}</span>
          <span class="t"><b>${esc(it.file.name)}</b><small>${img ? "Imagen" : "PDF"} · ${size(it.file.size)}</small></span>
          <button type="button" class="x" data-rm="${i}" aria-label="Quitar">×</button></div>`;
      }).join("");
      el.hidden = !items.length;
      $$("[data-rm]", el).forEach((b) => (b.onclick = () => { const [x] = items.splice(Number(b.dataset.rm), 1); if (x.url) URL.revokeObjectURL(x.url); paint(); }));
    };
    return {
      add(list) {
        for (const f of list) {
          if (!OK_TYPES[f.type]) { toast(`${f.name}: solo PDF, JPG o PNG.`, true); continue; }
          if (f.size > 10 * 1024 * 1024) { toast(`${f.name}: el máximo es 10 MB.`, true); continue; }
          if (items.length >= 10) { toast("Máximo 10 adjuntos.", true); break; }
          items.push({ file: f, url: f.type.startsWith("image/") ? URL.createObjectURL(f) : null });
        }
        paint();
      },
      count: () => items.length,
      async upload() {
        const out = [];
        for (const { file: f } of items) {
          const safe = f.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.\-]+/g, "_").slice(-80);
          const path = `u/${S.user.id}/${crypto.randomUUID()}-${safe.replace(/\.[^.]*$/, "")}.${OK_TYPES[f.type]}`;
          const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type });
          if (error) throw new Error(`${f.name}: ${error.message}`);
          out.push({ path, name: f.name, type: f.type, size: f.size });
        }
        return out;
      },
    };
  }
  function attHTML(a) {
    if (a.path) {
      const img = (a.type ?? "").startsWith("image/");
      return `<button class="mv-att" data-file="${esc(a.path)}"><span class="ic ${img ? "img" : ""}">${img ? "IMG" : "PDF"}</span><span class="t"><b>${esc(a.name)}</b>${a.size ? `<small>${size(a.size)}</small>` : ""}</span></button>`;
    }
    if (a.kind === "report") return `<button class="mv-att" data-report="${esc(a.student_id)}|${esc(a.month)}|${esc(a.department ?? "en")}"><span class="ic rep">INF</span><span class="t"><b>Informe mensual${a.department === "es" ? " de Castellano" : ""} · ${esc(monthName(a.month))}</b><small>${esc(a.student_name ?? "")}</small></span></button>`;
    if (a.kind === "attendance") return `<button class="mv-att" data-attendance="${esc(a.student_id)}|${esc(a.month)}"><span class="ic asis">AS</span><span class="t"><b>Asistencia · ${esc(monthName(a.month))}</b><small>${esc(a.student_name ?? "")}</small></span></button>`;
    return "";
  }
  function bindAtts(root) {
    $$("[data-file]", root).forEach((b) => (b.onclick = () => run(async () => {
      // La pestaña se abre antes de pedir el link: si no, el teléfono la bloquea como ventana emergente.
      const w = window.open("", "_blank");
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(b.dataset.file, 300);
      if (error) { w?.close(); throw new Error("No se pudo abrir el archivo."); }
      if (w) w.location.href = data.signedUrl; else location.href = data.signedUrl;
    })));
    $$("[data-report]", root).forEach((b) => (b.onclick = () => run(() => openReport(...b.dataset.report.split("|")))));
    $$("[data-attendance]", root).forEach((b) => (b.onclick = () => run(() => openAttendance(...b.dataset.attendance.split("|")))));
  }
  // Informe mensual: el aprobado (familia) o el del sistema (colegio), armado para leer en el teléfono.
  async function openReport(student, month, dept = "en") {
    let d, rep;
    if (isFamily()) {
      const all = check(await fa().rpc("my_reports", { p_student: student })) ?? [];
      const r = all.find((x) => x.month === month && (x.department ?? "en") === dept) ?? all.find((x) => x.month === month);
      if (!r) throw new Error("Ese informe todavía no está publicado.");
      d = r.snapshot; rep = { comment: r.comment, status: "Approved", reviewed_at: r.reviewed_at };
    } else {
      // Jardín es solo de Castellano: si piden el de Inglés de un alumno de Jardín, se abre el de Castellano.
      if (dept !== "es") {
        const sc = check(await sb.from("students").select("course_id").eq("id", student).maybeSingle());
        if (S.courses?.find((c) => c.id === sc?.course_id)?.stage === "jardin") dept = "es";
      }
      rep = check(await fa().from("monthly_reports").select("*").eq("student_id", student).eq("month", month).eq("department", dept).maybeSingle());
      d = rep?.status === "Approved" ? rep.snapshot : check(await fa().rpc("report_data", { p_student: student, p_month: month, p_dept: dept }));
    }
    if (!d) throw new Error("No hay datos para ese informe.");
    const num = (n) => (n == null || n === "" ? "–" : Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 }));
    const grade = (n) => `<span class="${n != null && Number(n) <= 6 ? "mv-low" : ""}">${num(n)}</span>`;
    const a = d.attendance ?? {}, ev = d.evaluations ?? [], tg = (d.term_grades ?? []).filter((t) => t.score != null);
    const sc = (e) => e.recovery_score != null ? `<s style="color:var(--muted);font-weight:400">${num(e.score)}</s> ${grade(e.recovery_score)}` : grade(e.score);
    const es = d.department === "es", CM = { L: "Logrado", EP: "En proceso", NL: "No logrado" };
    sheet(es ? "Informe mensual de Castellano" : "Informe mensual", `<div class="mv-report">
      <div class="mv-rep-head"><img src="img/escudo.png" alt=""><div><b>${esc(d.student?.full_name ?? "")}</b><small>${esc(d.student?.course ?? "")} · ${esc(monthName(d.month ?? month))}</small></div></div>
      ${es && d.stage === "jardin" ? `<h4>Informe conceptual</h4><div class="mv-rows">${(d.concept ?? []).map((x) => `<div><span>${esc(x.subject)}${x.comment ? `<small>${esc(x.comment)}</small>` : ""}</span><b>${x.mark ? CM[x.mark] : "–"}</b></div>`).join("")}</div>` : ""}
      <h4>Evaluaciones del mes</h4>
      ${ev.length ? `<div class="mv-rows">${ev.map((e) => `<div><span>${esc(e.subject)}<small>${esc(e.name)}${e.date ? " · " + e.date.split("-").reverse().join("/") : ""}${e.recovery_score != null ? " · recuperatorio" : ""}</small></span><b>${sc(e)}</b></div>`).join("")}</div>` : `<p class="mv-hint">No hubo evaluaciones en el mes.</p>`}
      <h4>Promedio parcial del trimestre</h4>
      ${tg.length ? `<div class="mv-rows">${tg.map((t) => `<div><span>${esc(t.subject)}</span><b>${grade(t.score)}</b></div>`).join("")}
        ${d.official_avg != null ? `<div class="off"><span><b style="font-size:.9rem">${es ? "Promedio general" : "Nota oficial de Inglés"}</b><small>parcial</small></span><b>${grade(d.official_avg)}</b></div>` : ""}</div>` : `<p class="mv-hint">Todavía no hay notas del trimestre.</p>`}
      <h4>Asistencia</h4>
      <div class="mv-stats"><div><b>${a.absent ?? 0}</b>ausencias</div><div><b>${a.late ?? 0}</b>tardes</div><div><b>${a.early_leave ?? 0}</b>retiros</div></div>
      <p class="mv-hint" style="margin:0">${a.school_days ?? 0} días de clase · ${num(a.year_total)} de ${num(a.yearly_limit)} faltas en el año</p>
      ${rep?.comment?.trim() ? `<h4>Comentarios de la docente</h4><p class="mv-rep-comment">${esc(rep.comment)}</p>` : ""}
      ${rep?.status === "Approved" && rep.reviewed_at ? `<p class="mv-rep-foot">Aprobado por Dirección el ${full(rep.reviewed_at)}</p>` : isFamily() ? "" : `<p class="mv-rep-foot">Todavía no fue aprobado por Dirección.</p>`}
    </div>`);
  }
  // ---------- Familias: notas y asistencia de sus hijos (desde el menú) ----------
  const famOn = (k) => S.isSuper || (S.secs?.familias !== false && S.secs?.[k] !== false);
  async function pickKid(open) {
    const kids = (check(await fa().rpc("my_home"))?.children) ?? [];
    if (!kids.length) return sheet("Mis hijos", "<p>Todavía no hay alumnos vinculados a tu cuenta. Avisale al colegio.</p>");
    if (kids.length === 1) return open(kids[0].id);
    const s = sheet("¿De quién?", `<div class="mv-menu">${kids.map((k) => `<button data-kid="${k.id}">${esc(k.full_name)}<small> · ${esc(k.course ?? "")}</small></button>`).join("")}</div>`);
    $$("[data-kid]", s.el).forEach((b) => (b.onclick = () => run(() => open(b.dataset.kid))));
  }
  async function openGrades(student) {
    const g = check(await fa().rpc("my_grades", { p_student: student }));
    const f = (n) => (n == null ? "–" : Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 }));
    const cell = (sub, t) => sub.grading === "conceptual" ? esc(g.concepts.find((x) => x.subject_id === sub.id && x.term === t)?.mark ?? "–") : f(g.terms.find((x) => x.subject_id === sub.id && x.term === t)?.score);
    const dep = (d, title) => { const l = g.subjects.filter((x) => (x.department ?? "en") === d); return !l.length ? "" : `<h4>${title}</h4>
      ${l.map((sub) => { const ev = g.assessments.filter((a) => a.subject_id === sub.id);
        return `<details class="mv-grade"><summary><span>${esc(sub.name)}</span><b>${[1, 2, 3].map((t) => cell(sub, t)).join(" · ")}</b></summary>
          ${ev.length ? `<ul>${ev.map((a) => `<li>${a.date.split("-").reverse().join("/")} · ${esc(a.name)}: <b>${f(a.recovery_score ?? a.score)}</b>${a.recovery_score != null ? ` (recuperatorio; antes ${f(a.score)})` : ""}${a.observation ? ` — ${esc(a.observation)}` : ""}</li>`).join("")}</ul>` : "<p>Sin evaluaciones con nota.</p>"}</details>`; }).join("")}`; };
    sheet("Notas", `<div class="mv-report"><p class="mv-hint">Nota de cada trimestre (1.º · 2.º · 3.º). Tocá una materia para ver sus evaluaciones.</p>
      ${g.subjects.length ? dep("en", "Inglés") + dep("es", "Castellano") : "<p>Todavía no hay notas cargadas.</p>"}</div>`);
  }

  async function openAttendance(student, month, nav = false) {
    const d0 = parse(month), m1 = iso(new Date(d0.getFullYear(), d0.getMonth() + 1, 0));
    const rows = check(await fa().from("attendance").select("date, status, justified, reason").eq("student_id", student).gte("date", month).lte("date", m1)) ?? [];
    const L = { absent: "Ausente", late: "Llegó tarde", early_leave: "Se retiró antes" };
    const n = (k) => rows.filter((r) => r.status === k).length;
    const step = (k) => iso(new Date(d0.getFullYear(), d0.getMonth() + k, 1));
    const s = sheet("Asistencia", `<div class="mv-report">${nav ? `<div class="mv-monthnav"><button data-mm="${step(-1)}">‹</button><h3>${esc(monthName(month))}</h3><button data-mm="${step(1)}" ${step(1) > iso(new Date()) ? "disabled" : ""}>›</button></div>` : `<h3>${esc(monthName(month))}</h3>`}
      <div class="mv-stats"><div><b>${n("absent")}</b>ausencias</div><div><b>${n("late")}</b>tardes</div><div><b>${n("early_leave")}</b>retiros</div></div>
      ${rows.length ? `<ul>${rows.sort((a, b) => (a.date < b.date ? -1 : 1)).map((r) => `<li>${r.date.split("-").reverse().join("/")} · ${L[r.status]}${r.justified ? " (justificada)" : ""}${r.reason ? " — " + esc(r.reason) : ""}</li>`).join("")}</ul>` : "<p>Asistencia perfecta en el mes. 🎉</p>"}</div>`);
    $$("[data-mm]", s.el).forEach((b) => (b.onclick = () => run(() => openAttendance(student, b.dataset.mm, true))));
  }

  // ============================================================
  // Conversación
  // ============================================================
  async function openThread(quiet = false) {
    S.lastConv = S.conv;   // para resaltarla al volver a la lista
    const id = S.conv;
    if (!quiet) {
      const c = S.list.find((x) => x.id === id);
      $("#th-title").innerHTML = `<b>${esc(c?.subject ?? "")}</b><small>${esc(c?.title ?? "")}</small>`;
      $("#th-body").innerHTML = `<p class="mv-loading">Cargando…</p>`; $("#th-foot").innerHTML = "";
    }
    const th = check(await fa().rpc("thread", { p_conv: id }));
    th.audience_label = deptNames(th.audience_label);
    // Los mensajes que ya marqué para Dirección.
    // Avisos automáticos (reuniones): no se marcan.
    th.automatic = isFamily() ? [] : ((await fa().rpc("msg_authors", { p_conv: id })).data?.automatic ?? []);
    th.marked = isFamily() ? [] : ((await fa().from("message_flags").select("message_id, source, flagged_by").eq("conversation_id", id)).data ?? [])
      .filter((f) => f.source === "manual" && f.flagged_by === S.user?.id).map((f) => f.message_id);
    if (S.conv !== id) return;   // el usuario ya se fue de esta conversación
    await fa().rpc("mark_read", { p_conv: id });
    const c = S.list.find((x) => x.id === id); if (c) c.unread = 0;
    const changed = !S.thread || S.thread.id !== th.id || S.thread.messages.length !== th.messages.length;
    const same = quiet && !changed && JSON.stringify(S.thread) === JSON.stringify(th);
    S.thread = th;
    if (same) return;   // la actualización automática no trajo nada nuevo: no se toca la pantalla
    if (quiet && busy()) { setTimeout(() => { if (S.conv === id && S.thread === th) paintThread(th, changed); }, 900); return; }
    paintThread(th, !quiet || changed);
    if (!quiet) paintFoot(th);
  }
  function headOf(th) {
    const fam = isFamily(), staff = th.staff.join(", ");
    return th.kind === "announcement" ? `Comunicado · ${th.audience_label} · de ${th.created_by_name}`
      : fam ? `Con ${staff || "el colegio"}`
      : th.internal ? `Interno · ${staff}`
      : `Familia ${th.family_name}${th.guardians?.length ? ` (solo ${th.guardians.join(", ")})` : ""}${staff ? " · " + staff : ""}`;
  }
  function readsOf(th) {
    const fam = isFamily();
    return fam ? (th.reads?.school_read_at ? `✓✓ Leído por el colegio · ${full(th.reads.school_read_at)}` : "")
      : th.internal ? (th.reads.staff_readers?.length ? `✓✓ Leído por ${th.reads.staff_readers.map((r) => r.name).join(", ")}` : "Todavía no lo leyeron")
      : th.kind === "announcement" ? `Leído por ${th.reads.read} de ${th.reads.total} cuentas de familias`
      : th.reads.total ? (th.reads.read ? `✓✓ Leído por ${th.reads.readers.map((r) => r.name).join(", ")}` : "Todavía no lo leyó la familia")
      : "La familia todavía no tiene cuenta en la app: no lo va a ver hasta que la invites.";
  }
  function paintThread(th, scroll) {
    const head = headOf(th);
    $("#th-title").innerHTML = `<b>${esc(th.subject)}</b><small>${esc(head)}</small>`;
    let lastDay = "";
    const bubbles = th.messages.map((m) => {
      const day = new Date(m.send_at).toDateString(), sep = day !== lastDay ? `<div class="mv-day">${esc(dayLabel(m.send_at))}</div>` : "";
      lastDay = day;
      return `${sep}<div class="mv-bub ${m.mine ? "mine" : m.from_family ? "fam" : ""} ${m.status !== "sent" ? "pend" : ""}">
        ${m.mine ? "" : `<div class="au">${esc(m.author ?? "")}</div>`}
        ${m.body ? `<div class="tx">${esc(m.body)}</div>` : ""}
        ${(m.attachments ?? []).map(attHTML).join("")}
        <div class="tm">${m.status === "scheduled" ? `<span class="mv-tag info">Programado · ${full(m.send_at)}</span>` : m.status === "draft" ? `<span class="mv-tag warn">Borrador</span>` : hhmm(m.send_at)}
          ${isStaffUser() && m.status === "sent" && !th.automatic?.includes(m.id) ? (th.marked?.includes(m.id) ? `<span class="mv-flagged">⚑ Marcado</span>` : `<button class="mv-flag" data-flag="${m.id}">⚑ Marcar para Dirección</button>`) : ""}</div>
        ${m.mine && m.status !== "sent" ? `<div class="acts"><button data-pub="${m.id}">Enviar ahora</button><button class="del" data-del="${m.id}">Borrar</button></div>` : ""}
      </div>`;
    }).join("");
    const reads = readsOf(th);
    const body = $("#th-body"), atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
    body.innerHTML = `<div class="mv-info">${esc(head)}${th.student_name ? `<br>Alumno: <b>${esc(th.student_name)}</b>` : ""}${isStaffUser() && th.kind !== "announcement" ? `<br><button class="mv-add" data-addstaff>+ Agregar destinatario</button>` : ""}<br><button class="mv-add" data-unread>Marcar como no leído</button></div>
      ${bubbles}${reads ? `<div class="mv-info" ${!isFamily() && th.reads.readers?.length ? "data-reads" : ""}>${esc(reads)}</div>` : ""}`;
    if (scroll || atBottom) body.scrollTop = body.scrollHeight;
    bindAtts(body);
    $$("[data-flag]", body).forEach((b) => (b.onclick = () => flagSheet(b.dataset.flag)));
    $("[data-unread]", body)?.addEventListener("click", () => run(async () => {
      check(await fa().rpc("mark_unread", { p_conv: th.id }));
      S.conv = null; S.list = []; toast("Marcado como no leído"); history.back();
    }));
    $("[data-addstaff]", body)?.addEventListener("click", () => run(() => addStaffSheet(th)));
    $("[data-reads]", body)?.addEventListener("click", () => sheet("Quién lo leyó", `<div class="mv-report"><ul>${th.reads.readers.map((r) => `<li>${esc(r.name)} · ${full(r.at)}</li>`).join("")}</ul><p>${th.reads.read} de ${th.reads.total}.</p></div>`));
    $$("[data-pub]", body).forEach((b) => (b.onclick = () => run(async () => { check(await fa().rpc("publish_message", { p_msg: b.dataset.pub })); toast("Enviado"); openThread(true); })));
    $$("[data-del]", body).forEach((b) => (b.onclick = () => run(async () => {
      if (!confirm("¿Borrar este mensaje?")) return;
      check(await fa().rpc("delete_message", { p_msg: b.dataset.del })); toast("Borrado"); S.list = []; history.back();
    })));
  }
  // Marcar un mensaje para que Dirección intervenga.
  function flagSheet(msg) {
    const sh = sheet("Marcar para Dirección", `<p class="mv-hint">Dirección va a ver este mensaje en Mensajes › Marcados. La familia no se entera.</p>
      <textarea class="mv-why" rows="3" maxlength="500" placeholder="¿Por qué lo marcás?"></textarea><button class="mv-primary" data-ok>Marcar</button>`);
    $("[data-ok]", sh.el).onclick = () => run(async () => {
      const why = $(".mv-why", sh.el).value.trim(); if (!why) return toast("Contá brevemente por qué lo marcás.", true);
      check(await fa().rpc("flag_message", { p_msg: msg, p_reason: why }));
      sh.close(); toast("Marcado. Dirección lo va a revisar."); S.thread = null; openThread(true);
    });
  }
  async function addStaffSheet(th) {
    const list = (check(await fa().rpc("staff_directory")) ?? []).filter((p) => !th.staff_ids.includes(p.user_id) && p.role !== "consulta");
    if (!list.length) return toast("No queda nadie para agregar.");
    const rol = { direccion: "Dirección", preceptoria: "Preceptoría", docente: "Docente" };
    const sh = sheet("Agregar destinatario", `<p class="mv-hint">Quien agregues va a ver toda la conversación, desde el primer mensaje.</p>
      <div class="mv-pick">${list.map((p) => `<label><input type="checkbox" value="${p.user_id}"><span>${esc(p.name)}<small>${esc(rol[p.role] ?? p.role)}${p.courses ? " · " + esc(p.courses) : ""}</small></span></label>`).join("")}</div>
      <button class="mv-primary" data-ok>Agregar</button>`);
    $("[data-ok]", sh.el).onclick = () => run(async () => {
      const ids = $$(".mv-pick input:checked", sh.el).map((x) => x.value);
      if (!ids.length) return toast("Elegí al menos una persona.", true);
      check(await fa().rpc("add_staff", { p_conv: th.id, p_staff: ids }));
      sh.close(); toast("Agregado: ya puede ver toda la conversación."); S.thread = null; openThread(true);
    });
  }
  function paintFoot(th) {
    const foot = $("#th-foot");
    if (th.can_post) {
      foot.innerHTML = `<div class="mv-reply"><div class="mv-tray" id="r-tray" hidden></div>
        <div class="mv-reply-row">
          <label class="mv-clip" aria-label="Adjuntar archivo">${CLIP_SVG}<input type="file" id="r-files" multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"></label>
          <textarea id="r-txt" data-draft="reply:${th.id}" rows="1" placeholder="${th.kind === "announcement" ? "Agregar al comunicado…" : "Mensaje"}"></textarea>
          <button class="mv-send" id="r-send" aria-label="Enviar">${SEND_SVG}</button></div></div>`;
      const t = tray($("#r-tray")), txt = $("#r-txt");
      const grow = () => { txt.style.height = "auto"; txt.style.height = Math.min(txt.scrollHeight, 140) + "px"; };
      txt.addEventListener("input", grow);
      $("#r-files").onchange = (e) => { t.add([...e.target.files]); e.target.value = ""; };
      $("#r-send").onclick = () => run(async () => {
        const text = txt.value.trim();
        if (!text && !t.count()) return txt.focus();
        const b = $("#r-send"); b.disabled = true;
        try {
          const atts = await inTime(120000, t.upload());
          check(await sendRpc("post_message", { p_conv: th.id, p_body: text, p_attachments: atts }));
          window.NXNET?.clearDraft("reply:" + th.id);
          S.list = [];
          await openThread();
        } finally { if ($("#r-send")) $("#r-send").disabled = false; }
      });
    } else if (isFamily() && th.kind === "announcement") {
      foot.innerHTML = `<div class="mv-reply"><div class="mv-reply-note"><span>Los comunicados no se responden en grupo.</span><button id="r-private">Responder en privado</button></div></div>`;
      $("#r-private").onclick = () => run(() => composeFamily({ subject: "Re: " + th.subject, to: th.created_by }));
    } else { const fam = isFamily(); foot.innerHTML = `<div class="mv-reply"><div class="mv-reply-note"><span>${th.block === "nobody" ? "Hay una restricción en el legajo: esta conversación ya no le llega a ningún responsable." : th.block === "shared" ? "Los padres se comunican por separado: esta conversación compartida quedó solo de lectura. Escribí un mensaje nuevo y se crea uno para cada uno." : fam ? "Esta conversación es solo de lectura. Si necesitás, escribí un mensaje nuevo." : "Solo lectura."}</span></div></div>`; }
  }

  // ============================================================
  // Mensaje nuevo
  // ============================================================
  function openCompose(title, html) {
    $("#cm-title").textContent = title;
    $("#cm-body").innerHTML = html;
    history.pushState({ v: "compose" }, "");
    show("compose");
    $("#cm-body").scrollTop = 0;
  }
  const fileField = (id) => `<div class="mv-field"><div class="mv-tray" id="${id}-tray" hidden></div>
    <label class="mv-filebtn">${CLIP_SVG} Adjuntar PDF o foto<input type="file" id="${id}-files" multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"></label></div>`;
  async function sent(id, msg) {
    toast(msg);
    S.box = "inbox"; S.list = [];
    // Reemplaza el formulario en el historial: "atrás" desde la conversación vuelve a la bandeja.
    if (id) { history.replaceState({ v: "thread", conv: id }, ""); route({ v: "thread", conv: id }); }
    else { history.replaceState({ v: "inbox" }, ""); route({ v: "inbox" }); }
  }

  // ---------- familia: a Dirección, Preceptoría o docentes de sus hijos ----------
  async function composeFamily(pre = {}) {
    const c = check(await fa().rpc("my_contacts"));
    const groups = [["direccion", "Dirección"], ["preceptoria", "Preceptoría"], ["docente", "Docentes de tus hijos"]];
    openCompose("Escribir al colegio", `
      <div class="mv-field">Para <span>(podés elegir a más de una persona)</span>
        <div class="mv-checks">${groups.map(([r, l]) => {
          const list = c.teachers.filter((t) => (t.role ?? "docente") === r);
          return list.length ? `<div class="mv-group">${l}</div>${list.map((t) => `<label class="mv-check"><input type="checkbox" data-to="${t.user_id}" ${pre.to === t.user_id ? "checked" : ""}><span>${esc(t.name)}${r === "docente" && t.courses ? `<small>${esc(t.courses)}</small>` : ""}</span></label>`).join("")}` : "";
        }).join("") || `<p class="mv-empty">No hay contactos disponibles.</p>`}</div></div>
      ${c.families.length > 1 ? `<label>Familia<select id="cf-fam">${c.families.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</select></label>` : ""}
      <label>Asunto<input id="cf-subj" maxlength="150" value="${esc(pre.subject ?? "")}"></label>
      <label>Mensaje<textarea id="cf-text"></textarea></label>
      ${fileField("cf")}
      <p class="mv-hint">Lo ven solo las personas que elegiste.</p>`);
    const t = tray($("#cf-tray"));
    $("#cf-files").onchange = (e) => { t.add([...e.target.files]); e.target.value = ""; };
    $("#cm-send").onclick = () => run(async () => {
      const to = $$("[data-to]:checked").map((x) => x.dataset.to);
      const subject = $("#cf-subj").value.trim(), body = $("#cf-text").value.trim();
      if (!to.length) return toast("Elegí a quién le escribís.", true);
      if (!subject) return toast("Escribí el asunto.", true);
      if (!body && !t.count()) return toast("Escribí el mensaje.", true);
      const b = $("#cm-send"); b.disabled = true; b.textContent = "Enviando…";
      try {
        const atts = await inTime(120000, t.upload());
        const id = check(await sendRpc("start_conversation", { p_subject: subject, p_body: body, p_family: $("#cf-fam")?.value ?? null, p_staff: to, p_attachments: atts }));
        await sent(id, "Mensaje enviado");
      } finally { b.disabled = false; b.textContent = "Enviar"; }
    });
  }

  // ---------- colegio: a personal y/o familias, o comunicado a cursos ----------
  async function composeStaff() {
    const staff = (check(await fa().rpc("staff_directory")) ?? []).filter((p) => p.user_id !== S.user.id);
    const myCourses = role() === "docente" ? S.courses.filter((c) => S.access.some((a) => a.course_id === c.id)) : S.courses;
    const annCourses = role() === "docente" ? S.courses.filter((c) => S.access.some((a) => a.course_id === c.id && a.can_edit)) : S.courses;
    const sel = { staff: new Map(), fams: new Map(), courses: new Set(), all: true };
    // Tutores elegidos de una familia: null = todos (toda la familia).
    const guardIds = (f) => (!f.guard || f.guard.size >= (f.all?.length ?? 0) ? null : [...f.guard]);
    let kind = "msg";
    openCompose("Mensaje nuevo", `
      ${annCourses.length ? `<div class="mv-seg" id="cm-kind"><button data-k="msg" class="on">Mensaje</button><button data-k="ann">Comunicado</button></div>` : ""}
      <div class="mv-field" id="cm-aud" hidden>Familias de<div class="mv-to" id="cm-aud-chips"></div><button class="mv-add" id="cm-aud-pick">Elegir cursos</button></div>
      <div class="mv-field"><span id="cm-tolabel">Para</span><div class="mv-to" id="cm-chips"></div>
        <button class="mv-add" id="cm-add-staff">+ Personal del colegio</button>
        <button class="mv-add" id="cm-add-fam">+ Familias</button></div>
      <p class="mv-hint" id="cm-note"></p>
      <label>Asunto<input id="cm-subj" maxlength="150"></label>
      <label>Mensaje<textarea id="cm-text" data-draft="compose:body"></textarea></label>
      ${fileField("cm")}`);
    const t = tray($("#cm-tray"));
    $("#cm-files").onchange = (e) => { t.add([...e.target.files]); e.target.value = ""; };

    const paint = () => {
      const chips = [...[...sel.staff].map(([id, n]) => `<span class="mv-chip">${esc(n)}<button data-unstaff="${id}" aria-label="Quitar">×</button></span>`),
        ...[...sel.fams].map(([id, f]) => `<span class="mv-chip fam">${esc(f.label)}${guardIds(f) ? ` · solo ${esc(f.all.filter((g) => f.guard.has(g.id)).map((g) => g.relation).join(" y "))}` : ""}<button data-unfam="${id}" aria-label="Quitar">×</button></span>`)];
      $("#cm-chips").innerHTML = chips.join("") || `<span class="ph">${kind === "ann" ? "Nadie (opcional)" : "Elegí los destinatarios"}</span>`;
      $$("[data-unstaff]").forEach((b) => (b.onclick = () => { sel.staff.delete(b.dataset.unstaff); paint(); }));
      $$("[data-unfam]").forEach((b) => (b.onclick = () => { sel.fams.delete(b.dataset.unfam); paint(); }));
      $("#cm-aud").hidden = kind !== "ann"; $("#cm-add-fam").hidden = kind === "ann";
      $("#cm-tolabel").textContent = kind === "ann" ? "Copia al personal del colegio" : "Para";
      $("#cm-aud-chips").innerHTML = isStaffRole() && sel.all ? `<span class="mv-chip">${esc(allLabel())}</span>`
        : [...sel.courses].map((id) => `<span class="mv-chip fam">${esc(S.courses.find((c) => c.id === id)?.name ?? id)}</span>`).join("") || `<span class="ph">Elegí los cursos</span>`;
      const nf = sel.fams.size;
      $("#cm-note").textContent = kind === "ann" ? "Lo ven las familias de los cursos elegidos y el personal que copies. Las familias no responden en grupo."
        : nf > 1 ? `Se crean ${nf} conversaciones separadas: cada familia ve solo la suya.`
        : "Lo ven solo los destinatarios que elegiste (y Dirección, que supervisa todo).";
    };
    $$("#cm-kind button").forEach((b) => (b.onclick = () => {
      kind = b.dataset.k; $$("#cm-kind button").forEach((x) => x.classList.toggle("on", x === b));
      if (kind === "ann") { sel.fams.clear(); if (!isStaffRole()) sel.all = false; }
      paint();
    }));

    // Personal del colegio: lista con buscador.
    $("#cm-add-staff").onclick = () => {
      const s = sheet("Personal del colegio", `<div class="mv-search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/></svg><input id="pk-q" type="search" placeholder="Buscar por nombre o curso"></div><div class="mv-checks" id="pk-list"></div>`, { done: "Listo" });
      const draw = () => {
        const q = norm($("#pk-q").value.trim());
        const hits = staff.filter((p) => !q || norm(`${p.name} ${ROLE_ES[p.role]} ${p.courses ?? ""}`).includes(q));
        $("#pk-list").innerHTML = hits.map((p) => `<label class="mv-check"><input type="checkbox" data-p="${p.user_id}" ${sel.staff.has(p.user_id) ? "checked" : ""}><span>${esc(p.name)}<small>${ROLE_ES[p.role] ?? ""}${p.courses ? " · " + esc(p.courses) : ""}</small></span></label>`).join("") || `<p class="mv-empty">Sin resultados.</p>`;
        $$("[data-p]", s.el).forEach((c) => (c.onchange = () => { const p = staff.find((x) => x.user_id === c.dataset.p); if (c.checked) sel.staff.set(p.user_id, p.name); else sel.staff.delete(p.user_id); }));
      };
      $("#pk-q").oninput = draw; draw();
      $("[data-done]", s.el).onclick = () => { s.close(); paint(); };
    };

    // Familias: por curso, con buscador y "elegir todas".
    $("#cm-add-fam").onclick = () => {
      if (!myCourses.length) return toast("No tenés cursos asignados.", true);
      const s = sheet("Familias", `<label class="mv-field">Curso<select id="fk-course">${myCourses.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label>
        <div class="mv-search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/></svg><input id="fk-q" type="search" placeholder="Buscar alumno o familia"></div>
        <div id="fk-list"></div>`, { done: "Listo" });
      let fams = [];
      const label = (f) => `${f.family_name} (${f.student_name})`;
      // Al elegir una familia le llega a todos sus tutores; se puede dejar solo al padre o a la madre.
      // Los bloqueados por una restricción del legajo no se pueden tildar (el motivo solo lo ven Dirección y Preceptoría).
      const locked = (f) => !!f.guardian_list?.length && f.guardian_list.every((g) => g.blocked);
      const lock = (g) => `🔒 ${{ none: "sin comunicación", info_only: "solo informativo" }[g.level] ?? "no disponible"}`;
      const pick = (f) => sel.fams.set(f.family_id, { student_id: f.student_id, label: label(f), all: f.guardian_list ?? [], guard: new Set((f.guardian_list ?? []).filter((g) => !g.blocked).map((g) => g.id)) });
      const draw = () => {
        const q = norm($("#fk-q").value.trim());
        const hits = fams.filter((f) => !q || norm(`${f.student_name} ${f.family_name}`).includes(q));
        $("#fk-list").innerHTML = fams.length ? `${!q ? `<button class="mv-add" id="fk-all" style="margin:0 0 .5rem">Elegir todas las familias del curso (${fams.length})</button>` : ""}
          <div class="mv-checks">${hits.map((f) => { const sf = sel.fams.get(f.family_id);
            return `<label class="mv-check"><input type="checkbox" data-f="${f.family_id}" ${sf ? "checked" : ""} ${locked(f) ? "disabled" : ""}><span>${esc(f.student_name)}<small>Familia ${esc(f.family_name)}${locked(f) ? " · 🔒 no disponible" : f.with_app ? "" : " · todavía sin la app"}</small></span></label>`
              + (sf && (sf.all.length > 1 || sf.all.some((g) => g.blocked)) ? `<div class="mv-guard"><small>Le llega a:</small>${sf.all.map((g) => `<label class="mv-check"><input type="checkbox" data-g="${f.family_id}|${g.id}" ${sf.guard.has(g.id) ? "checked" : ""} ${g.blocked ? "disabled" : ""}><span>${esc(g.relation)}<small>${esc(g.name)}${g.blocked ? " · " + lock(g) : g.with_app ? "" : " · todavía sin la app"}</small></span></label>`).join("")}${sf.all[0]?.separate ? "<small>Van por separado: un mensaje para cada uno.</small>" : ""}</div>` : ""); }).join("") || `<p class="mv-empty">Sin resultados.</p>`}</div>`
          : `<p class="mv-empty">No hay familias cargadas en este curso.</p>`;
        $$("[data-f]", s.el).forEach((c) => (c.onchange = () => {
          const f = fams.find((x) => x.family_id === c.dataset.f);
          if (c.checked) pick(f); else sel.fams.delete(f.family_id);
          draw();
        }));
        $$("[data-g]", s.el).forEach((c) => (c.onchange = () => {
          const [famId, gId] = c.dataset.g.split("|"), sf = sel.fams.get(famId);
          if (c.checked) sf.guard.add(gId); else if (sf.guard.size > 1) sf.guard.delete(gId); else { c.checked = true; toast("Tiene que llegarle al menos a un tutor.", true); }
        }));
        $("#fk-all")?.addEventListener("click", () => { fams.filter((f) => !locked(f)).forEach(pick); draw(); });
      };
      const load = () => run(async () => { $("#fk-list").innerHTML = `<p class="mv-loading">Cargando…</p>`; fams = check(await fa().rpc("families_of_course", { p_course: $("#fk-course").value })) ?? []; draw(); });
      $("#fk-course").onchange = load; $("#fk-q").oninput = draw; load();
      $("[data-done]", s.el).onclick = () => { s.close(); paint(); };
    };

    // Cursos del comunicado.
    $("#cm-aud-pick").onclick = () => {
      const s = sheet("Familias de", `${isStaffRole() ? `<div class="mv-checks" style="margin-bottom:.7rem"><label class="mv-check"><input type="checkbox" id="ak-all" ${sel.all ? "checked" : ""}><span><b>${esc(allLabel())}</b></span></label></div>` : ""}
        <div class="mv-checks" id="ak-list">${annCourses.map((c) => `<label class="mv-check"><input type="checkbox" data-c="${c.id}" ${sel.courses.has(c.id) ? "checked" : ""}><span>${esc(c.name)}</span></label>`).join("")}</div>`, { done: "Listo" });
      const sync = () => { const all = $("#ak-all")?.checked; $$("[data-c]", s.el).forEach((x) => (x.disabled = !!all)); $("#ak-list").style.opacity = all ? .45 : 1; };
      $("#ak-all")?.addEventListener("change", sync); sync();
      $("[data-done]", s.el).onclick = () => {
        sel.all = !!$("#ak-all")?.checked;
        sel.courses = new Set($$("[data-c]:checked", s.el).map((x) => x.dataset.c));
        s.close(); paint();
      };
    };
    paint();

    $("#cm-send").onclick = () => run(async () => {
      const subject = $("#cm-subj").value.trim(), body = $("#cm-text").value.trim(), staffIds = [...sel.staff.keys()];
      if (kind === "msg" && !staffIds.length && !sel.fams.size) return toast("Elegí al menos un destinatario.", true);
      if (kind === "ann" && !sel.all && !sel.courses.size) return toast("Elegí al menos un curso.", true);
      if (!subject) return toast("Escribí el asunto.", true);
      if (!body && !t.count()) return toast("Escribí el mensaje.", true);
      if (kind === "msg" && sel.fams.size > 1 && !confirm(`Se envía a ${sel.fams.size} familias (una conversación por familia). ¿Seguir?`)) return;
      if (kind === "ann" && !confirm("¿Enviar el comunicado?")) return;
      const b = $("#cm-send"); b.disabled = true; b.textContent = "Enviando…";
      try {
        const atts = await inTime(120000, t.upload());
        let id;
        if (kind === "ann") id = check(await sendRpc("send_announcement", { p_subject: subject, p_body: body, p_courses: isStaffRole() && sel.all ? null : [...sel.courses], p_attachments: atts, p_send_at: null, p_draft: false, p_staff: staffIds }));
        else if (!sel.fams.size) id = check(await sendRpc("start_conversation", { p_subject: subject, p_body: body, p_staff: staffIds, p_attachments: atts, p_send_at: null, p_draft: false }));
        else for (const [famId, f] of sel.fams)
          id = check(await sendRpc("start_conversation", { p_subject: subject, p_body: body, p_family: famId, p_student: f.student_id, p_staff: staffIds, p_attachments: atts, p_send_at: null, p_draft: false, p_guardians: guardIds(f) }));
        await sent(sel.fams.size > 1 ? null : id, kind === "ann" ? "Comunicado enviado" : sel.fams.size > 1 ? `Enviado a ${sel.fams.size} familias` : "Enviado");
      } finally { b.disabled = false; b.textContent = "Enviar"; }
    });
  }

  start();
})();
