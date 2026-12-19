/* Nexo – Diseño A: menú lateral fijo e inicio nuevo.
 * Reemplaza el botón "← Inicio" y las tarjetas del inicio por un menú agrupado por área, igual en todas las secciones.
 * Solo cambia cómo se navega: cada sección se sigue abriendo con goSection() / enterFam() como antes,
 * y los permisos los siguen decidiendo roleSections(), sectionOn() y la base.
 * En el celular (secciones abiertas desde Mensajes) el menú es un panel que se abre con el botón "☰ Menú". */
"use strict";
(function () {
  const PHONE = !!window.FD_IS_PHONE;
  if (PHONE) {
    document.body.classList.add("is-phone");
    // En el celular el que se desplaza es el cuerpo (ver tema-suave.css): "volver arriba" lo mueve a él.
    { const b = document.body; window.scrollTo = (x, y) => b.scrollTo(typeof x === "object" ? x : { left: x, top: y }); }
    // Barra de íconos abajo (como el portal de las familias): Inicio, Mensajes, Asistencia, Legajos y Menú.
    const bar = document.createElement("nav");
    bar.id = "nx-tabbar"; bar.hidden = true;
    document.body.appendChild(bar);
    // Tocar una opción o fuera del panel lo cierra.
    document.addEventListener("click", (e) => {
      if (!document.body.classList.contains("side-drawer") || e.target.closest("#nx-tabbar")) return;
      if (e.target.closest("[data-nav], .sn-item") || !e.target.closest("#side-nav")) document.body.classList.remove("side-drawer");
    }, true);
  }
  const NAV_VIEWS = ["hub", "super", "plan", "admin", "app", "fam", "actos", "adm", "leg", "hor", "disc", "pday", "reu", "aula"];
  const P = {
    hub: '<path d="M4 11l8-7 8 7v9h-5v-6h-6v6H4z"/>',
    alumnos: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>',
    docentes: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
    eval: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    plan: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    mensajes: '<path d="M4 5h16v11H8l-4 4z"/>',
    asis: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1h11"/>',
    fam: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h5"/>',
    inf: '<path d="M5 4h14v16H5z"/><path d="M9 9h6M9 13h6M9 17h3"/>',
    app: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
    imp: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    admisiones: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M19 7v6M16 10h6"/>',
    vacantes: '<path d="M4 11V6a2 2 0 012-2h12a2 2 0 012 2v5"/><path d="M3 11h18v5H3zM6 16v4M18 16v4"/>',
    plandia: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M9 13h6M9 16h4"/>',
    reuniones: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><circle cx="12" cy="15" r="2"/>',
    disciplina: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
    aula: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/><path d="M22 9v6"/>',
    horarios: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11M15 9v11"/>',
    actos: '<path d="M3 4h18v3H3z"/><path d="M5 7c0 5 1.5 9 4 13M19 7c0 5-1.5 9-4 13M9 20h6"/>',
    admin: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.5a3.5 3.5 0 010 7M18.5 14.8c1.7.8 2.8 2.5 3 5.2"/>',
    cfg: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
    super: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    star: '<path d="M12 4l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.4 7.2 18.9l.9-5.4L4.2 9.7l5.4-.8z"/>', bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    left: '<path d="M15 6l-6 6 6 6"/>', right: '<path d="M9 6l6 6-6 6"/>',
    panel: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>', out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  };
  const ic = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[k] ?? P.hub}</svg>`;

  // Entradas del menú. "kind" agrupa la tarjeta de Inglés y la de Castellano en una sola entrada.
  const NAV = [
    ["", [["hub", "Inicio"]]],
    ["Académico", [["eval", "Evaluación y seguimiento"], ["plan", "Planificación"], ["plandia", "Planificación del día"], ["aula", "Aula virtual"], ["alumnos", "Alumnos"], ["docentes", "Docentes"], ["milegajo", "Mi legajo"]]],
    ["Familias", [["mensajes", "Mensajes"], ["f:asis", "Asistencia"], ["f:fam", "Legajos"], ["f:inf", "Informes mensuales"], ["f:app", "App de familias"], ["f:imp", "Importar Excel"]]],
    ["Ingresos", [["admisiones", "Admisiones"], ["vacantes", "Vacantes"]]],
    ["Colegio", [["horarios", "Horarios"], ["actos", "Eventos escolares"], ["disciplina", "Disciplina"], ["reuniones", "Reuniones con familias"]]],
    ["Administración", [["admin", "Usuarios y roles"], ["f:cfg", "Ajustes"], ["super", "Super administrador"]]],
  ];
  const PAIRS = { eval: ["evaluaciones", "eval_es"], plan: ["planificacion", "plan_es"], fam: ["familias", "familias_es"], admin: ["admin", "admin_es"] };
  const role = () => S.profile?.role;
  const can = (card) => !!roleSections(role())[card] && sectionOn(card);
  const staff = () => ["direccion", "preceptoria"].includes(role());
  // Variantes (Inglés / Castellano) que el usuario puede abrir para una entrada.
  const variants = (key) => (PAIRS[key] ?? [key]).filter(can);
  // De las dos, la del idioma del perfil (window.profileDept); la otra se elige con los botones Inglés / Castellano.
  const mine = (v) => (window.profileDept?.() === "es" ? v.find((c) => c.endsWith("_es")) : v.find((c) => !c.endsWith("_es"))) ?? v[0];
  function target(key) {
    if (key === "hub") return { go: "hub" };
    if (key === "super") return S.isSuper ? { go: "super" } : null;
    // Alumnos y Docentes: atajos solo para directivos (Dirección).
    if (key === "alumnos") { const v = variants("eval"); return role() === "direccion" && v.length ? { go: mine(v), alumnos: true } : null; }
    if (key === "docentes") { const t = role() === "direccion" && window.LEGDOC ? target("f:fam") : null; return t && { ...t, docentes: true }; }
    if (key === "milegajo") return role() === "docente" && window.LEGDOC ? { go: "milegajo" } : null;
    if (key.startsWith("f:")) {
      const t = key.slice(2), v = variants("fam");
      if (!v.length || !sectionOn("fam_" + t)) return null;
      if (["app", "imp", "cfg"].includes(t) && !staff()) return null;
      return { go: mine(v), famTab: t };
    }
    const v = variants(key);
    return v.length ? { go: mine(v) } : null;
  }
  const label = (key, l) => (key === "f:fam" && !staff() ? "Contactos" : l);

  // Qué entrada está activa (se marca al navegar y al cambiar de pestaña dentro de Familias).
  let active = "hub", pin = null;   // pin: vino del atajo Alumnos o Docentes
  function activeFromView(view) {
    if (view === "hub") return "hub";
    if (view === "app") return pin === "alumnos" && S.tab === "alumnos" ? "alumnos" : "eval";
    if (view === "plan") return "plan";
    if (view === "admin") return "admin";
    if (view === "super") return "super";
    if (view === "actos") return "actos";
    if (view === "hor") return "horarios";
    if (view === "aula") return "aula";
    if (view === "disc") return "disciplina";
    if (view === "pday") return "plandia";
    if (view === "reu") return "reuniones";
    if (view === "leg") return "milegajo";
    if (view === "adm") return $("#adm-brand")?.textContent === "Vacantes" ? "vacantes" : "admisiones";
    if (view === "fam" && pin === "docentes" && window.LEGDOC?.active()) return "docentes";
    if (view === "fam") return window.FAMX?.F.mode === "msg" ? "mensajes" : "f:" + (window.FAMX?.F.tab ?? "asis");
    return active;
  }

  // ---------- menú ----------
  const side = document.createElement("aside");
  side.id = "side-nav";
  side.hidden = true;
  document.body.prepend(side);
  const mini = () => false;   // el menú ya no se achica
  const foldKey = () => "nx-fold-" + (S.user?.id ?? "");
  function folded() { try { return JSON.parse(localStorage.getItem(foldKey()) || "[]"); } catch { return []; } }
  function paintSide() {
    const favs = favorites().filter((k) => target(k));
    const item = (k, l) => { const lb = label(k, l);
      return `<button class="sn-item ${active === k ? "on" : ""}" data-nav="${k}" title="${esc(lb)}">${ic(k.startsWith("f:") ? k.slice(2) : k)}<span class="sn-t">${esc(lb)}</span>${k === "mensajes" ? '<em class="sn-count sn-late" data-late hidden title="Mensajes de familias sin responder hace más de 24 h hábiles"></em><em class="sn-count" data-unread hidden></em>' : ""}</button>`; };
    // Cada sección del menú se puede plegar (se recuerda por usuario). La opción activa se ve aunque su sección esté plegada.
    const shut = mini() || matchMedia("(max-width: 900px)").matches ? [] : folded();   // con el menú achicado se ven todos los íconos
    const head = (g, n) => `<button class="sn-group sn-fold ${shut.includes(g) ? "shut" : ""}" data-fold="${esc(g)}" aria-expanded="${!shut.includes(g)}" title="${shut.includes(g) ? "Mostrar" : "Ocultar"} ${esc(g)}"><span>${esc(g)}</span>${shut.includes(g) && n ? `<em>${n}</em>` : ""}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`;
    const block = (g, list) => (g ? head(g, list.length) : "") + list.filter(([k]) => !g || !shut.includes(g) || active === k).map(([k, l]) => item(k, l)).join("");
    const favHtml = favs.length ? block("Favoritos", favs.map((k) => [k, labelOf(k)])) : "";
    const groups = favHtml + NAV.map(([g, items]) => {
      const its = items.filter(([k]) => target(k) && !favs.includes(k));
      if (!its.length) return "";
      return block(g, its);
    }).join("");
    const name = S.profile?.full_name || S.profile?.email || "";
    const roleTxt = S.isSuper ? "Super administrador" : S.customRole?.name ?? ROLE_LABEL[role()] ?? "";
    const ini = name.split(/[\s@.]+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
    side.innerHTML = `
      <button class="sn-school" data-nav="hub" title="Inicio"><img src="img/escudo.png" alt=""><span class="sn-t"><b>Farmingdale College</b><small>Ciclo ${window.CAL?.year ?? ""}</small></span></button>
      <button class="sn-find" id="sn-find" title="Buscar (Ctrl K)">${ic("search")}<span class="sn-t">Buscar</span><kbd class="sn-t">Ctrl K</kbd></button>
      <nav class="sn-list">${groups}</nav>
      <div class="sn-foot">
        <div class="sn-me" title="${esc(name)}"><span class="sn-av">${esc(ini)}</span><span class="sn-t"><b>${esc(name)}</b><small>${esc(roleTxt)}</small></span></div>
        <button class="sn-item" id="sn-logout" title="Salir">${ic("out")}<span class="sn-t">Salir</span></button>
        <div class="sn-nexo"><img src="img/nexo-isotipo.svg" alt=""><span class="sn-t">nexo</span></div>
      </div>`;
    $$("[data-nav]", side).forEach((b) => (b.onclick = () => navigate(b.dataset.nav)));
    $$("[data-fold]", side).forEach((b) => (b.onclick = () => { const g = b.dataset.fold, f = folded(); localStorage.setItem(foldKey(), JSON.stringify(f.includes(g) ? f.filter((x) => x !== g) : [...f, g])); paintSide(); }));
    $("#sn-logout", side).onclick = () => $(".logout")?.click();
    $("#sn-find", side).onclick = openFind;
    paintTabbar();
    paintUnread();
    // Desde la barra de Mensajes del celular, "Menú" llega con ?menu=1: se abre el panel una vez.
    if (PHONE && !side.hidden && new URLSearchParams(location.search).get("menu") === "1") {
      history.replaceState(null, "", location.pathname + "?seccion=hub");
      document.body.classList.add("side-drawer"); paintTabbar();
    }
  }
  function paintTabbar() {
    const bar = $("#nx-tabbar"); if (!bar) return;
    bar.hidden = side.hidden;
    const tabs = [["hub", "Inicio"], ["mensajes", "Mensajes"], ["f:asis", "Asistencia"], ["f:fam", "Legajos"]].filter(([k]) => target(k));
    const open = document.body.classList.contains("side-drawer");
    bar.innerHTML = tabs.map(([k, l]) => `<button data-tb="${k}" class="${!open && active === k ? "on" : ""}">${ic(k.startsWith("f:") ? k.slice(2) : k)}<span>${l}</span>${k === "mensajes" ? '<em class="nx-tb-badge" data-unread hidden></em>' : ""}</button>`).join("")
      + `<button data-tb="menu" class="${open ? "on" : ""}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>Menú</span></button>`;
    $$("[data-tb]", bar).forEach((b) => (b.onclick = () => {
      const k = b.dataset.tb;
      if (k === "menu") { document.body.classList.toggle("side-drawer"); return paintTabbar(); }
      document.body.classList.remove("side-drawer");
      if (k === "mensajes") return (location.href = "mensajes.html?bandeja=1");   // la bandeja pensada para el teléfono
      navigate(k);
    }));
  }
  let seen = null;
  function paintUnread(force) {
    alerts(force).then((a) => {
      // Si llegó algo nuevo (una conversación sin leer que no estaba), se avisa a Mensajes para que actualice la lista.
      const keys = [...a.convs.map((c) => c.id + "|" + c.last_at), ...a.overdue.map((c) => "late|" + c.id), ...a.flags.map((f) => "flag|" + f.id)];
      if (seen && keys.some((k) => !seen.has(k))) window.dispatchEvent(new CustomEvent("msg-changed"));
      seen = new Set(keys);
      $$("[data-unread]").forEach((el) => { el.textContent = a.unread; el.hidden = !a.unread; });
      $$(".nx-bell-n").forEach((b) => { b.textContent = a.total; b.hidden = !a.total; });
      $$("[data-late]").forEach((el) => { el.textContent = a.overdue.length; el.hidden = !a.overdue.length; });
      const n = $("#nx-unread"); if (n) n.textContent = a.unread;
      const fl = $("#nx-flags"); if (fl) { fl.textContent = a.flags.length; fl.closest("button")?.classList.toggle("late", a.flags.length > 0); }
      const l = $("#nx-late"); if (l) { l.textContent = a.overdue.length; l.closest("button")?.classList.toggle("late", a.overdue.length > 0); }
    });
  }
  // El número de sin leer se vuelve a contar al leer una conversación, al volver a esta pestaña
  // y cada minuto (solo si la pestaña está a la vista).
  let unreadT;
  const recount = () => { clearTimeout(unreadT); unreadT = setTimeout(() => { if (S.user) paintUnread(true); }, 250); };
  // Al leer una conversación se descuenta sin volver a preguntarle a la base.
  window.addEventListener("msg-unread", (e) => {
    const id = e.detail?.conv;
    if (!id || !alertCache) return recount();
    const c = alertCache.convs.find((x) => x.id === id);
    if (c) { alertCache.unread -= c.unread; alertCache.total -= c.unread; alertCache.convs = alertCache.convs.filter((x) => x.id !== id); }
    paintUnread(false);
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) recount(); });
  setInterval(() => { if (!document.hidden) recount(); }, 60000);
  async function navigate(key, opts = {}) {
    const t = target(key); if (!t) return;
    await flushPlan();
    if (t.famTab && window.FAMX) { const F = window.FAMX.F; F.tab = t.famTab; F.wantTab = t.famTab; F.famStudent = opts.student ?? null; F.repOpen = null; if (opts.query != null) F.famQuery = opts.query; }
    if (opts.conv !== undefined) window.MSG?.focus(opts.conv);
    remember(key);
    pin = t.alumnos ? "alumnos" : t.docentes ? "docentes" : null;
    if (t.docentes) window.LEGDOC.toTeachers();
    if (t.alumnos) { await enterEvaluaciones(t.go === "eval_es" ? "es" : "en"); if (S.course) await openCourse(S.course, "alumnos"); }
    else goSection(t.go);
    if (opts.then) whenReady(opts.then.ready, opts.then.run);
  }
  // Espera (hasta 4 s) a que aparezca algo en pantalla y después hace la acción (p. ej., abrir "Nuevo mensaje").
  function whenReady(ready, run, tries = 40) {
    let el; try { el = ready(); } catch { el = null; }
    if (el) return run(el);
    if (tries > 0) setTimeout(() => whenReady(ready, run, tries - 1), 100);
  }
  const clickSel = (sel) => ({ ready: () => $(sel), run: (el) => el.click() });
  // Para la ficha 360° (ficha.js).
  window.NXNAV = { navigate: (k, o) => navigate(k, o), whenReady: (r, f) => whenReady(r, f), target: (k) => target(k) };

  // ---------- favoritos (por usuario, en este navegador) ----------
  const favKey = () => "nx-fav-" + (S.user?.id ?? "");
  // Las pestañas de Mensajes (Publicaciones, Mensajes, Calendario) se guardan como la sección "Mensajes".
  const favNorm = (k) => (["f:msg", "f:pub", "f:cal"].includes(k) ? "mensajes" : k);
  function favorites() { try { return [...new Set(JSON.parse(localStorage.getItem(favKey()) || "[]").map(favNorm))]; } catch { return []; } }
  function toggleFav(key) {
    key = favNorm(key);
    const f = favorites(), on = f.includes(key);
    try { localStorage.setItem(favKey(), JSON.stringify(on ? f.filter((x) => x !== key) : [...f, key])); } catch { /* sin almacenamiento */ }
    toast(on ? "Quitado de favoritos" : "Agregado a favoritos");
    paintSide(); paintActions(currentView());
  }
  function labelOf(k) { for (const [, its] of NAV) for (const [kk, l] of its) if (kk === k) return label(kk, l); return k; }
  const currentView = () => NAV_VIEWS.find((v) => $("#view-" + v) && !$("#view-" + v).hidden);

  // ---------- avisos: mensajes sin leer y consultas de admisión atrasadas ----------
  let alertCache = null, alertAt = 0, alertBusy = null;
  function alerts(force) {
    if (!force && alertCache && Date.now() - alertAt < 60000) return Promise.resolve(alertCache);
    if (alertBusy) return alertBusy;
    return (alertBusy = loadAlerts().finally(() => (alertBusy = null)));
  }
  async function loadAlerts() {
    const out = { unread: 0, convs: [], late: 0, total: 0, overdue: [], flags: [] };
    // Son consultas de fondo: no prenden la barra de "cargando" (carga.js).
    window.NX_QUIET = (window.NX_QUIET | 0) + 1;
    try {
      // Admisiones atrasadas: se pide a la vez que los mensajes.
      const lim = new Date(Date.now() - 7 * 86400000).toLocaleDateString("sv-SE");
      const lateP = target("admisiones") ? sb.schema("familias").from("admission_applicants").select("id", { count: "exact", head: true }).eq("step", "inquiry").lt("step_since", lim) : null;
      if (target("mensajes")) {
        const fa = sb.schema("familias");
        const [a, b, w, fl] = await Promise.all([fa.rpc("inbox", { p_box: "inbox" }), fa.rpc("inbox", { p_box: "announcements" }),
          S.profile?.role === "familia" ? { data: [] } : fa.rpc("unanswered"),
          S.profile?.role === "direccion" ? fa.rpc("flagged_messages", { p_all: false }) : { data: [] }]);
        out.overdue = (w.data ?? []).filter((x) => x.overdue);
        out.flags = (fl.data ?? []).filter((f) => f.status === "pendiente");
        const rows = [...(a.data ?? []), ...(b.data ?? [])].filter((c) => c.unread).sort((x, y) => String(y.last_at ?? "").localeCompare(String(x.last_at ?? "")));
        out.unread = rows.reduce((n, c) => n + c.unread, 0); out.convs = rows;
      }
      if (lateP) out.late = (await lateP).count ?? 0;
    } catch { /* sin conexión: se muestra lo que haya */ } finally { window.NX_QUIET = Math.max(0, (window.NX_QUIET | 0) - 1); }
    out.total = out.unread + out.late + out.overdue.length + out.flags.length;
    alertCache = out; alertAt = Date.now();
    return out;
  }
  const ago = (t) => { if (!t) return ""; const m = Math.round((Date.now() - new Date(t)) / 60000);
    return m < 60 ? `hace ${Math.max(m, 1)} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : new Date(t).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" }); };

  // ---------- Crear ----------
  // Niveles a cargo para eventos (se piden una vez; al llegar se vuelve a dibujar el botón Crear).
  let levels, levelsFor;
  function actLevels() {
    const uid = S.user?.id;
    if (!uid || role() !== "direccion") return [];
    if (levelsFor !== uid && Array.isArray(S.dirLevels) && S.sectionsAt) { levelsFor = uid; levels = S.dirLevels; }   // ya vinieron al entrar
    if (levelsFor !== uid) {
      levelsFor = uid; levels = undefined;
      sb.rpc("act_my_levels").then(({ data }) => {
        levels = data ?? [];
        if (levels.length) { paintActions(currentView()); if (currentView() === "hub" && $("#nx-home")) paintHome(); }
      }, () => (levels = []));
    }
    return levels;
  }
  function createItems() {
    const out = [];
    const write = ["direccion", "preceptoria", "docente"].includes(role());
    if (target("mensajes") && write) {
      // Se abren sobre la pantalla actual. En la ficha de un alumno, con su familia ya elegida.
      const here = () => { const v = currentView(), id = v === "app" ? S.ficha : null, st = id && S.students?.find((x) => x.id === id);
        return st ? { course: st.course_id, student: st.id } : {}; };
      const compose = (pre) => (window.MSG?.composeFor ? window.MSG.composeFor(pre) : (window.MSG?.wantInbox(), navigate("mensajes", { then: clickSel("#msg-new") })));
      out.push(["mensajes", "Mensaje", "A una familia o al personal", () => compose(here())]);
      out.push(["mensajes", "Comunicado", "A uno o más cursos", () => compose({ kind: "ann" })]);
    }
    // La lista la toman Dirección y Preceptoría (la base solo les deja cargar a ellas).
    if (target("f:asis") && staff()) out.push(["asis", "Asistencia de hoy", "Tomar la lista del curso", () => navigate("f:asis")]);
    if (target("eval") && ["direccion", "docente"].includes(role())) out.push(["eval", "Evaluación", "Cargar notas de una evaluación", () => navigate("eval", { then: { ready: () => [...$$("#view-app button")].find((b) => /Cargar evaluación/.test(b.textContent) && b.offsetParent), run: (b) => b.click() } })]);
    if (target("admisiones")) out.push(["admisiones", "Consulta de admisión", "Nueva familia interesada", () => navigate("admisiones", { then: clickSel("#ad-new") })]);
    // Eventos: solo un directivo con niveles a cargo (igual que el botón "+ Nuevo evento").
    if (target("actos") && role() === "direccion" && actLevels()?.length) out.push(["actos", "Evento escolar", "Acto, reunión o salida", () => navigate("actos", { then: clickSel("#ac-new") })]);
    return out;
  }

  // ---------- barra de acciones: favorito, avisos y Crear ----------
  function actionsHtml(key) {
    const fav = key && key !== "hub" && favorites().includes(favNorm(key));
    const items = createItems();
    return `${key && key !== "hub" ? `<button class="nx-ico nx-star ${fav ? "on" : ""}" data-fav="${key}" title="${fav ? "Quitar de favoritos" : "Agregar a favoritos"}">${ic("star")}</button>` : ""}
      <span class="nx-pop-wrap"><button class="nx-ico" data-pop="bell" title="Avisos">${ic("bell")}<i class="nx-bell-n" hidden></i></button><div class="nx-pop" data-popbox="bell"><div class="nx-pop-h">Avisos</div><div class="nx-bell-list"><p class="nx-pop-empty">Cargando…</p></div></div></span>
      ${items.length ? `<span class="nx-pop-wrap"><button class="nx-create" data-pop="new">${ic("plus")}Crear</button><div class="nx-pop" data-popbox="new">${items.map(([k, l, d], i) => `<button class="nx-pop-it" data-create="${i}">${ic(k)}<span><b>${esc(l)}</b><small>${esc(d)}</small></span></button>`).join("")}</div></span>` : ""}`;
  }
  function bindActions(box) {
    $$("[data-fav]", box).forEach((b) => (b.onclick = () => toggleFav(b.dataset.fav)));
    const items = createItems();
    $$("[data-create]", box).forEach((b) => (b.onclick = () => { closePops(); items[+b.dataset.create][3](); }));
    $$("[data-pop]", box).forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      const pop = b.parentElement.querySelector(".nx-pop"), open = !pop.classList.contains("on");
      closePops(); pop.classList.toggle("on", open);
      if (open && b.dataset.pop === "bell") paintBell(pop);
    }));
    paintUnread();
  }
  async function paintBell(pop) {
    const a = await alerts(true), list = $(".nx-bell-list", pop);
    const lateRow = (c) => `<button class="nx-pop-it late" data-bconv="${c.id}">${ic("mensajes")}<span><b>${esc(c.title)}</b><small>${esc(c.subject)} · sin responder desde ${ago(c.waiting_since)}</small></span><em>!</em></button>`;
    const CAT = { falta_de_respeto: "Falta de respeto", agresion: "Agresión", amenaza: "Amenaza", discriminacion: "Discriminación", acoso: "Acoso", riesgo_legal: "Riesgo legal", otro: "Para revisar" };
    const flagRow = (f) => `<button class="nx-pop-it late" data-bflag="${f.conversation_id}">${ic("mensajes")}<span><b>⚑ ${esc(CAT[f.category] ?? "Para revisar")} · ${esc(f.title)}</b><small>${esc(f.source === "ia" ? "Detectado por la IA" : "Marcado por " + (f.flagged_by_name ?? "el personal"))} · ${ago(f.created_at)}</small></span><em>!</em></button>`;
    const rows = [
      ...(a.flags.length ? [`<div class="nx-pop-sub late">Mensajes marcados para revisar</div>`, ...a.flags.slice(0, 5).map(flagRow),
        ...(a.flags.length > 5 ? [`<button class="nx-pop-it" data-bflag="">${ic("mensajes")}<span><b>Ver los ${a.flags.length}</b><small>Mensajes › Marcados</small></span></button>`] : [])] : []),
      ...(a.overdue.length ? [`<div class="nx-pop-sub late">Familias esperando respuesta (más de 24 h hábiles)</div>`, ...a.overdue.slice(0, 5).map(lateRow),
        ...(a.overdue.length > 5 ? [`<button class="nx-pop-it" data-blate>${ic("mensajes")}<span><b>Ver las ${a.overdue.length}</b><small>Mensajes › Sin responder</small></span></button>`] : [])] : []),
      ...(a.overdue.length && a.convs.length ? [`<div class="nx-pop-sub">Sin leer</div>`] : []),
      ...a.convs.slice(0, 6).map((c) => `<button class="nx-pop-it" data-bconv="${c.id}">${ic("mensajes")}<span><b>${esc(c.title)}</b><small>${esc(c.subject)} · ${ago(c.last_at)}</small></span><em>${c.unread}</em></button>`),
      ...(a.late ? [`<button class="nx-pop-it" data-badm>${ic("admisiones")}<span><b>Consultas de admisión sin responder</b><small>Hace más de 7 días en Consulta</small></span><em>${a.late}</em></button>`] : []),
    ];
    list.innerHTML = rows.join("") || '<p class="nx-pop-empty">No tenés avisos nuevos.</p>';
    $$("[data-bconv]", list).forEach((b) => (b.onclick = () => { closePops(); navigate("mensajes", { conv: b.dataset.bconv }); }));
    $("[data-badm]", list)?.addEventListener("click", () => { closePops(); navigate("admisiones"); });
    $("[data-blate]", list)?.addEventListener("click", () => { closePops(); window.MSG?.showLate(); navigate("mensajes"); });
    $$("[data-bflag]", list).forEach((b) => (b.onclick = () => { closePops(); window.MSG?.showFlags(b.dataset.bflag || null); navigate("mensajes"); }));
    paintUnread();
  }
  const closePops = () => $$(".nx-pop.on").forEach((p) => p.classList.remove("on"));
  document.addEventListener("click", (e) => { if (!e.target.closest(".nx-pop")) closePops(); });
  function paintActions(view) {
    $$(".topbar .nx-actions").forEach((x) => x.remove());
    if (!view || view === "hub") return;
    const bar = $(`#view-${view} .topbar`); if (!bar) return;
    const box = document.createElement("div");
    box.className = "nx-actions";
    box.innerHTML = actionsHtml(active);
    bar.appendChild(box);
    bindActions(box);
  }

  // ---------- Inglés / Castellano en la barra de la sección ----------
  const DEPT_OF = { app: "eval", plan: "plan", admin: "admin" };
  function paintDept(view) {
    $$(".dept-seg").forEach((x) => x.remove());
    const key = view === "fam" && window.FAMX?.F.mode !== "msg" ? "fam" : DEPT_OF[view];
    if (!key) return;
    const v = variants(key);
    if (v.length < 2) return;
    const bar = $(`#view-${view} .topbar`); if (!bar) return;
    const cur = (S.dept ?? "en") === "es" ? v[1] : v[0];
    const seg = document.createElement("div");
    seg.className = "dept-seg";
    seg.innerHTML = v.map((c, i) => `<button data-dept="${c}" class="${c === cur ? "on" : ""}">${i ? "Castellano" : "Inglés"}</button>`).join("");
    bar.querySelector(".spacer")?.after(seg);
    $$("[data-dept]", seg).forEach((b) => (b.onclick = async () => { if (b.classList.contains("on")) return; await flushPlan(); goSection(b.dataset.dept); }));
  }

  // ---------- "Seguir donde estabas" ----------
  function remember(key) {
    if (key === "hub") return;
    try {
      const list = JSON.parse(localStorage.getItem("nx-recent") || "[]").filter((x) => x !== key);
      localStorage.setItem("nx-recent", JSON.stringify([key, ...list].slice(0, 4)));
    } catch { /* sin almacenamiento */ }
  }
  const recent = () => { try { return JSON.parse(localStorage.getItem("nx-recent") || "[]"); } catch { return []; } };

  // ---------- se engancha en show(): menú visible y entrada activa ----------
  const baseShow = window.show;
  window.show = function (view) {
    baseShow(view);
    const on = NAV_VIEWS.includes(view) && !!S.profile && !["familia", "alumno"].includes(role());
    document.body.classList.toggle("has-side", on);
    document.body.classList.toggle("side-mini", on && mini());
    side.hidden = !on;
    if (!on) return;
    active = activeFromView(view);
    paintSide();
    // enterFam y otras pantallas terminan de armarse después de show(): se repasa al terminar.
    setTimeout(() => { active = activeFromView(view); $$("[data-nav]", side).forEach((b) => b.classList.toggle("on", b.dataset.nav === active)); paintDept(view); famHeader(view); paintActions(view); }, 0);
  };
  // En Familias (no en Mensajes) las pestañas ya están en el menú: se ocultan y el título es la sección.
  function famHeader(view) {
    const tabs = $("#fam-tabs"); if (!tabs) return;
    const fam = view === "fam" && window.FAMX?.F.mode !== "msg";
    tabs.hidden = fam;
    if (fam) {
      const k = "f:" + (window.FAMX?.F.tab ?? "asis");
      for (const [, its] of NAV) for (const [kk, l] of its) if (kk === k) $("#fam-brand").textContent = label(kk, l);
    }
  }
  // Cambiar de pestaña dentro de Familias también mueve la marca del menú.
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fam-tab]"); if (!b || side.hidden) return;
    active = "f:" + b.dataset.famTab; remember(active);
    $$("[data-nav]", side).forEach((x) => x.classList.toggle("on", x.dataset.nav === active));
    setTimeout(() => { famHeader("fam"); paintActions("fam"); }, 0);
  });

  // ---------- Inicio nuevo ----------
  const SUBS = { eval: "Notas, Report Cards y alumnos", plan: "Unidades y semanas", mensajes: "Mensajes, comunicados y calendario", "f:asis": "Lista del día y calendario",
    "f:fam": "Datos, responsables y documentos", "f:inf": "Informes del mes y envío", "f:app": "Invitaciones a las familias", "f:imp": "Padres y tutores desde Excel",
    admisiones: "Consultas y matriculación", vacantes: "Cupos y lista de espera", actos: "Agenda, lugares y avisos", aula: "Materiales, tareas y entregas", horarios: "Cursos, docentes y aulas", disciplina: "Faltas, suspensiones y rematriculación", plandia: "Resumen diario por curso", reuniones: "Agenda y horarios para familias", admin: "Usuarios, roles y registro", "f:cfg": "Asistencia, días sin clase, documentos", super: "Secciones habilitadas" };
  const TILE = { "Académico": "t1", "Familias": "t2", "Ingresos": "t3", "Colegio": "t3", "Administración": "t4" };
  function paintHome() {
    const box = $("#view-hub .hub-main"); if (!box || side.hidden) return;
    let home = $("#nx-home", box);
    if (!home) { home = document.createElement("div"); home.id = "nx-home"; box.prepend(home); }
    const areas = NAV.slice(1).map(([g, items]) => {
      const its = items.filter(([k]) => target(k));
      return its.length ? `<div class="nx-area"><h3>${g}</h3>${its.map(([k, l]) => `<button data-nav="${k}"><span class="nx-tile ${TILE[g]}">${ic(k.startsWith("f:") ? k.slice(2) : k)}</span><span><b>${esc(label(k, l))}</b><small>${SUBS[k] ?? ""}</small></span></button>`).join("")}</div>` : "";
    }).join("");
    const now = new Date(), h = now.getHours();
    const hi = h < 13 ? "Buen día" : h < 20 ? "Buenas tardes" : "Buenas noches";
    const first = (S.profile?.full_name || "").split(" ")[0];
    const day = now.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
    const term = window.CAL?.label(true) ?? "";
    const favs = favorites().filter((k) => target(k));
    // Disciplina: solo aparece si Dirección tiene decisiones pendientes (se completa después de pintar).
    const discBtn = S.profile?.role === "direccion" && target("disciplina") && window.DISC ? `<button data-disc-go hidden><span class="nx-tile t5">${ic("disciplina")}</span><span><b>Decisiones de disciplina</b><small id="nx-disc-sub">Sanciones y rematriculaciones por resolver</small></span><em id="nx-disc">…</em></button>` : "";
    const isDir = S.profile?.role === "direccion";
    const msgBtns = target("mensajes") ? `<button data-nav="mensajes"><span class="nx-tile t2">${ic("mensajes")}</span><span><b>Mensajes sin leer</b><small>Familias y personal del colegio</small></span><em id="nx-unread">…</em></button>${S.profile?.role === "familia" ? "" : `<button data-late-go><span class="nx-tile t5">${ic("mensajes")}</span><span><b>Familias esperando respuesta</b><small>Sin responder hace más de 24 h hábiles</small></span><em id="nx-late">…</em></button>`}${isDir ? `<button data-flags-go><span class="nx-tile t5">${ic("mensajes")}</span><span><b>Mensajes marcados para revisar</b><small>Detectados por la IA o por el personal</small></span><em id="nx-flags">…</em></button>` : ""}` : "";
    const favHtml = favs.length ? `<div class="nx-favs">${favs.map((k) => `<button data-nav="${k}">${ic(k.startsWith("f:") ? k.slice(2) : k)}<b>${esc(labelOf(k))}</b></button>`).join("")}</div>` : '<p class="nx-hint">Tocá la ☆ al lado del título de cualquier sección para tenerla acá.</p>';
    home.innerHTML = `
      <div class="nx-hello"><div><h1>${hi}${first ? ", " + esc(first) : ""}</h1><p>${esc(day[0].toUpperCase() + day.slice(1))}${term ? " · " + esc(term) : ""}</p></div><div class="nx-actions">${actionsHtml("hub")}</div></div>
      <div class="nx-dash ${isDir ? "dir" : ""}">
        <section class="nx-panel"><div class="nx-sect">Para atender</div>
          ${isDir ? '<div class="nx-todo" id="nx-approvals"></div>' : ""}
          ${discBtn || msgBtns ? `<div class="nx-todo">${discBtn}${msgBtns}</div>` : '<p class="nx-hint">No hay nada pendiente.</p>'}
        </section>
        <aside class="nx-side">
          ${isDir && target("reuniones") ? '<section class="nx-panel nx-meet"><div class="nx-sect">Reuniones con familias <button class="link" data-nav="reuniones">Ver agenda</button></div><div id="nx-meetings"><p class="nx-hint">Cargando…</p></div></section>' : ""}
          <section class="nx-panel"><div class="nx-sect">Favoritos</div>${favHtml}</section>
        </aside>
      </div>
      <div class="nx-sect">Todas tus secciones</div><div class="nx-areas">${areas}</div>`;
    if (isDir) paintDirHome(home);
    if (PHONE && !isDir && target("f:asis") && window.FAMX?.asisCourses) paintAttToday(home);   // Dirección ve lo mismo que en la computadora
    $$("[data-nav]", home).forEach((b) => (b.onclick = () => navigate(b.dataset.nav)));
    $("[data-late-go]", home)?.addEventListener("click", () => { window.MSG?.showLate(); navigate("mensajes"); });
    $("[data-flags-go]", home)?.addEventListener("click", () => { window.MSG?.showFlags(); navigate("mensajes"); });
    const dg = $("[data-disc-go]", home);
    if (dg) window.DISC.pendingCount().then((c) => {
      if (!c.n || !dg.isConnected) return;
      dg.hidden = false; dg.classList.add("late"); $("#nx-disc").textContent = c.n;
      $("#nx-disc-sub").textContent = [c.sanciones && `${c.sanciones} sanci${c.sanciones === 1 ? "ón" : "ones"}`, c.rematricula && `${c.rematricula} rematriculaci${c.rematricula === 1 ? "ón" : "ones"}`].filter(Boolean).join(" · ") + " por resolver";
      dg.onclick = () => { window.DISC.openTab(c.sanciones ? "pend" : "rem"); navigate("disciplina"); };
    });
    bindActions($(".nx-actions", home));
    paintUnread();
  }
  // Celular: cursos donde le toca tomar asistencia hoy, con su estado. Tocar un curso abre la lista.
  async function paintAttToday(home) {
    const X = window.FAMX, courses = X.asisCourses().filter((c) => X.canTake(c.id));
    if (!courses.length) return;
    const panel = document.createElement("section");
    panel.className = "nx-panel nx-att"; panel.innerHTML = '<div class="nx-sect">Asistencia de hoy</div><p class="nx-hint">Cargando…</p>';
    $(".nx-dash", home)?.prepend(panel);
    const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    let done = [];
    try { const r = await sb.schema("familias").from("attendance_days").select("course_id").eq("date", today); done = (r.data ?? []).map((x) => x.course_id); } catch { /* sin conexión */ }
    const weekend = [0, 6].includes(now.getDay());
    const pend = courses.filter((c) => !done.includes(c.id)).length;
    panel.innerHTML = `<div class="nx-sect">Asistencia de hoy ${weekend ? "" : `<span class="nx-att-sum ${pend ? "warn" : "ok"}">${pend ? pend + " sin tomar" : "Completa"}</span>`}</div>
      ${weekend ? '<p class="nx-hint">Hoy no hay clases.</p>' : `<div class="nx-att-list">${courses.map((c) => `<button data-att-course="${c.id}" class="${done.includes(c.id) ? "done" : ""}"><b>${esc(c.name)}</b><span>${done.includes(c.id) ? "Tomada ✓" : "Tomar"}</span></button>`).join("")}</div>`}`;
    $$("[data-att-course]", panel).forEach((b) => (b.onclick = () => { X.F.course = b.dataset.attCourse; X.F.date = today; X.F.view = "lista"; navigate("f:asis"); }));
  }
  // Inicio de Dirección (083): aprobaciones pendientes de su área y reuniones con familias de los próximos días.
  async function paintDirHome(home) {
    let d;
    try { const r = await sb.rpc("dir_home"); if (r.error) throw r.error; d = r.data ?? {}; } catch { d = null; }
    const box = $("#nx-approvals", home), mt = $("#nx-meetings", home);
    if (!home.isConnected || !d) { if (mt) mt.innerHTML = '<p class="nx-hint">No se pudo cargar.</p>'; return; }
    const plans = d.plans ?? [];
    const item = (attr, tile, title, sub, n) => `<button ${attr} class="late"><span class="nx-tile ${tile}">${ic(tile === "t1" ? "plan" : tile === "t3" ? "fam" : "actos")}</span><span><b>${title}</b><small>${sub}</small></span><em>${n}</em></button>`;
    const parts = [];
    if (plans.length && target("plan")) parts.push(item('data-nav="plan"', "t1", "Planificaciones para aprobar",
      esc(plans.slice(0, 2).map((p) => `${p.unit} · sem. ${p.week} (${p.course ?? p.grade + "º"}${p.department === "es" ? ", Castellano" : ""})`).join(" · ")) + (plans.length > 2 ? ` y ${plans.length - 2} más` : ""), plans.length));
    if (d.records && target("f:fam")) parts.push(item("data-rec-go", "t3", "Legajos de alumnos para aprobar", "Enviados a revisión por Preceptoría o Secretaría", d.records));
    if (d.reports && target("f:inf")) parts.push(item('data-nav="f:inf"', "t3", "Informes mensuales para aprobar", "Antes de enviarlos a las familias", d.reports));
    if (d.notices && target("actos")) parts.push(item('data-nav="actos"', "t4", "Avisos de eventos para revisar", "Antes de enviarlos a las familias", d.notices));
    if (box) {
      box.innerHTML = parts.join("");
      box.hidden = !parts.length;
      $$("[data-nav]", box).forEach((b) => (b.onclick = () => navigate(b.dataset.nav)));
      $("[data-rec-go]", box)?.addEventListener("click", () => window.LEG?.showReview ? window.LEG.showReview() : navigate("f:fam"));
    }
    if (mt) {
      const ms = d.meetings ?? [];
      const today = new Date(); const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
      const tom = new Date(today.getTime() + 864e5);
      const dayLabel = (s) => s === iso(today) ? "Hoy" : s === iso(tom) ? "Mañana" : (() => { const [y, m, dd] = s.split("-").map(Number); const t = new Date(y, m - 1, dd).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "numeric" }); return t[0].toUpperCase() + t.slice(1); })();
      const by = ms.reduce((a, m) => ((a[m.day] ??= []).push(m), a), {});
      mt.innerHTML = ms.length ? Object.entries(by).map(([day, list]) => `<div class="nx-mday"><h4>${esc(dayLabel(day))}</h4>${list.map((m) => `<button class="nx-mrow" data-nav="reuniones"><span class="nx-mtime">${String(m.start).slice(0, 5)}</span><span class="nx-minfo"><b>${esc(m.student)}</b> <small>${esc(m.course ?? "")} · pidió ${esc(m.requester)}</small><span class="nx-mwhy">${esc(m.reason)}</span></span></button>`).join("")}</div>`).join("")
        : '<p class="nx-hint">No hay reuniones en los próximos 14 días.</p>';
      $$("[data-nav]", mt).forEach((b) => (b.onclick = () => navigate(b.dataset.nav)));
    }
  }
  const baseHub = window.enterHub;
  window.enterHub = function () {
    baseHub();
    paintHome();
    setTimeout(paintHome, 400);   // enterHub vuelve a cargar las secciones: se repinta con lo que tenga habilitado
  };

  // ---------- búsqueda (Ctrl K) ----------
  const findBox = document.createElement("div");
  findBox.className = "nx-find-bg"; findBox.hidden = true;
  findBox.innerHTML = `<div class="nx-find" role="dialog" aria-label="Buscar"><input id="nx-find-q" placeholder="Buscar alumno, familia, sección o acción…" autocomplete="off"><div id="nx-find-list"></div>
    <div class="nx-find-tip">↑ ↓ para moverte · Enter para abrir · Esc para cerrar</div></div>`;
  document.body.appendChild(findBox);
  let pool = null, hits = [], sel = 0;
  // Sin tildes ni signos: "berasategui sim" encuentra "Berasategui, Simón".
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
  async function loadPool() {
    const out = [];
    try {
      const st = await fetchAll(() => sb.from("students").select("id, full_name, course_id").eq("active", true).order("full_name"));
      const cn = (id) => S.courses?.find((c) => c.id === id)?.name ?? id;
      for (const s of st) out.push(["Alumnos", "fam", s.full_name, cn(s.course_id) + (staff() ? " · Ficha" : ""), () => openStudent(s)]);
      if (staff() && target("f:fam")) {
        const fams = await fetchAll(() => sb.schema("familias").from("families").select("id, name").order("name"));
        for (const f of fams) out.push(["Familias", "admin", "Familia " + f.name, "Legajos", () => navigate("f:fam", { query: f.name })]);
      }
    } catch { /* sin permiso o sin conexión: solo secciones y acciones */ }
    return out;
  }
  function openStudent(s) {
    if (staff() && window.FICHA) return window.FICHA.open(s);
    if (staff() && target("f:fam")) return navigate("f:fam", { student: s.id });
    if (target("eval")) return navigate("eval", { then: { ready: () => !$("#view-app").hidden && S.students?.length && S.courses?.some((c) => c.id === s.course_id), run: () => openFicha(s.id, s.course_id, "general") } });
    if (target("f:fam")) return navigate("f:fam", { query: s.full_name });
  }
  function staticItems() {
    const secs = NAV.flatMap(([g, its]) => its.filter(([k]) => target(k) && k !== "hub").map(([k, l]) => ["Secciones", k.startsWith("f:") ? k.slice(2) : k, label(k, l), g, () => navigate(k)]));
    const acts = createItems().map(([k, l, d, fn]) => ["Acciones", "plus", "Nuevo: " + l, d, fn]);
    return [...secs, ...acts];
  }
  function drawFind() {
    const q = norm($("#nx-find-q").value.trim());
    const all = [...staticItems(), ...(pool ?? [])];
    const words = q.split(" ").filter(Boolean);
    hits = (q ? all.filter(([, , l, d]) => { const t = norm(l + " " + d); return words.every((w) => t.includes(w)); }) : staticItems()).slice(0, 12);
    sel = Math.min(sel, Math.max(hits.length - 1, 0));
    let last = "";
    $("#nx-find-list").innerHTML = hits.map(([g, k, l, d], i) => `${g !== last ? `<div class="nx-find-g">${last = g}</div>` : ""}<button class="nx-find-it ${i === sel ? "on" : ""}" data-hit="${i}">${ic(k)}<b>${esc(l)}</b><small>${esc(d)}</small></button>`).join("")
      || `<p class="nx-pop-empty">${pool ? "Sin resultados." : "Buscando…"}</p>`;
    $$("[data-hit]", findBox).forEach((b) => (b.onclick = () => pick(+b.dataset.hit)));
  }
  function pick(i) { const h = hits[i]; if (!h) return; closeFind(); h[4](); }
  async function openFind() {
    if (side.hidden) return;
    findBox.hidden = false; sel = 0; $("#nx-find-q").value = ""; drawFind(); $("#nx-find-q").focus();
    if (!pool) { pool = await loadPool(); if (!findBox.hidden) drawFind(); }
  }
  function closeFind() { findBox.hidden = true; }
  $("#nx-find-q").addEventListener("input", () => { sel = 0; drawFind(); });
  $("#nx-find-q").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { sel = Math.min(sel + 1, hits.length - 1); drawFind(); e.preventDefault(); }
    if (e.key === "ArrowUp") { sel = Math.max(sel - 1, 0); drawFind(); e.preventDefault(); }
    if (e.key === "Enter") { e.preventDefault(); pick(sel); }
  });
  findBox.addEventListener("click", (e) => { if (e.target === findBox) closeFind(); });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !side.hidden) { e.preventDefault(); openFind(); }
    if (e.key === "Escape" && !findBox.hidden) closeFind();
  });

  // Si la app ya mostró una pantalla antes de que cargara este archivo, se aplica el menú ahora.
  (function catchUp(tries) {
    const view = NAV_VIEWS.find((v) => $("#view-" + v) && !$("#view-" + v).hidden);
    if (view && S.profile) { window.show(view); if (view === "hub") paintHome(); return; }
    if (tries > 0) setTimeout(() => catchUp(tries - 1), 300);
  })(20);
})();
