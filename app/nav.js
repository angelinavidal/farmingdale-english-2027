/* Nexo – Diseño A: menú lateral fijo e inicio nuevo.
 * Reemplaza el botón "← Inicio" y las tarjetas del inicio por un menú agrupado por área, igual en todas las secciones.
 * Solo cambia cómo se navega: cada sección se sigue abriendo con goSection() / enterFam() como antes,
 * y los permisos los siguen decidiendo roleSections(), sectionOn() y la base.
 * En el celular no se usa (allí la app abre la versión de Mensajes). */
"use strict";
(function () {
  if (window.FD_IS_PHONE) return;
  const NAV_VIEWS = ["hub", "super", "plan", "admin", "app", "fam", "actos", "adm"];
  const P = {
    hub: '<path d="M4 11l8-7 8 7v9h-5v-6h-6v6H4z"/>',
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
    actos: '<path d="M3 4h18v3H3z"/><path d="M5 7c0 5 1.5 9 4 13M19 7c0 5-1.5 9-4 13M9 20h6"/>',
    admin: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.5a3.5 3.5 0 010 7M18.5 14.8c1.7.8 2.8 2.5 3 5.2"/>',
    cfg: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
    super: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    left: '<path d="M15 6l-6 6 6 6"/>', right: '<path d="M9 6l6 6-6 6"/>', out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  };
  const ic = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[k] ?? P.hub}</svg>`;

  // Entradas del menú. "kind" agrupa la tarjeta de Inglés y la de Castellano en una sola entrada.
  const NAV = [
    ["", [["hub", "Inicio"]]],
    ["Académico", [["eval", "Evaluación y seguimiento"], ["plan", "Planificación"]]],
    ["Familias", [["mensajes", "Mensajes"], ["f:asis", "Asistencia"], ["f:fam", "Legajos"], ["f:inf", "Informes mensuales"], ["f:app", "App de familias"], ["f:imp", "Importar Excel"]]],
    ["Ingresos", [["admisiones", "Admisiones"], ["vacantes", "Vacantes"]]],
    ["Colegio", [["actos", "Eventos escolares"]]],
    ["Administración", [["admin", "Usuarios y roles"], ["f:cfg", "Ajustes"], ["super", "Super administrador"]]],
  ];
  const PAIRS = { eval: ["evaluaciones", "eval_es"], plan: ["planificacion", "plan_es"], fam: ["familias", "familias_es"], admin: ["admin", "admin_es"] };
  const role = () => S.profile?.role;
  const can = (card) => !!roleSections(role())[card] && sectionOn(card);
  const staff = () => ["direccion", "preceptoria"].includes(role());
  // Variantes (Inglés / Castellano) que el usuario puede abrir para una entrada.
  const variants = (key) => (PAIRS[key] ?? [key]).filter(can);
  function target(key) {
    if (key === "hub") return { go: "hub" };
    if (key === "super") return S.isSuper ? { go: "super" } : null;
    if (key.startsWith("f:")) {
      const t = key.slice(2), v = variants("fam");
      if (!v.length || !sectionOn("fam_" + t)) return null;
      if (["app", "imp", "cfg"].includes(t) && !staff()) return null;
      return { go: v[0], famTab: t };
    }
    const v = variants(key);
    return v.length ? { go: v[0] } : null;
  }
  const label = (key, l) => (key === "f:fam" && !staff() ? "Contactos" : l);

  // Qué entrada está activa (se marca al navegar y al cambiar de pestaña dentro de Familias).
  let active = "hub";
  function activeFromView(view) {
    if (view === "hub") return "hub";
    if (view === "app") return "eval";
    if (view === "plan") return "plan";
    if (view === "admin") return "admin";
    if (view === "super") return "super";
    if (view === "actos") return "actos";
    if (view === "adm") return $("#adm-brand")?.textContent === "Vacantes" ? "vacantes" : "admisiones";
    if (view === "fam") return window.FAMX?.F.mode === "msg" ? "mensajes" : "f:" + (window.FAMX?.F.tab ?? "asis");
    return active;
  }

  // ---------- menú ----------
  const side = document.createElement("aside");
  side.id = "side-nav";
  side.hidden = true;
  document.body.prepend(side);
  const mini = () => localStorage.getItem("nx-mini") === "1";
  function paintSide() {
    const groups = NAV.map(([g, items]) => {
      const its = items.filter(([k]) => target(k));
      if (!its.length) return "";
      return `${g ? `<div class="sn-group">${g}</div>` : ""}${its.map(([k, l]) => {
        const lb = label(k, l);
        return `<button class="sn-item ${active === k ? "on" : ""}" data-nav="${k}" title="${esc(lb)}">${ic(k.startsWith("f:") ? k.slice(2) : k)}<span class="sn-t">${esc(lb)}</span>${k === "mensajes" ? '<em class="sn-count" id="sn-unread" hidden></em>' : ""}</button>`;
      }).join("")}`;
    }).join("");
    const name = S.profile?.full_name || S.profile?.email || "";
    const roleTxt = S.isSuper ? "Super administrador" : S.customRole?.name ?? ROLE_LABEL[role()] ?? "";
    const ini = name.split(/[\s@.]+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
    side.innerHTML = `
      <button class="sn-school" data-nav="hub" title="Inicio"><img src="img/escudo.png" alt=""><span class="sn-t"><b>Farmingdale College</b><small>Ciclo 2027</small></span></button>
      <nav class="sn-list">${groups}</nav>
      <div class="sn-foot">
        <div class="sn-me" title="${esc(name)}"><span class="sn-av">${esc(ini)}</span><span class="sn-t"><b>${esc(name)}</b><small>${esc(roleTxt)}</small></span></div>
        <button class="sn-item" id="sn-logout" title="Salir">${ic("out")}<span class="sn-t">Salir</span></button>
        <button class="sn-item" id="sn-mini" title="${mini() ? "Agrandar el menú" : "Achicar el menú"}">${ic(mini() ? "right" : "left")}<span class="sn-t">Achicar menú</span></button>
        <div class="sn-nexo"><img src="img/nexo-isotipo.svg" alt=""><span class="sn-t">nexo</span></div>
      </div>`;
    $$("[data-nav]", side).forEach((b) => (b.onclick = () => navigate(b.dataset.nav)));
    $("#sn-logout", side).onclick = () => $(".logout")?.click();
    $("#sn-mini", side).onclick = () => { localStorage.setItem("nx-mini", mini() ? "0" : "1"); document.body.classList.toggle("side-mini", mini()); paintSide(); };
    paintUnread();
  }
  async function paintUnread() {
    const el = $("#sn-unread", side);
    if (!el || !window.MSG?.unread) return;
    try { const n = await window.MSG.unread(); el.textContent = n; el.hidden = !n; } catch { /* sin conexión */ }
  }
  async function navigate(key) {
    const t = target(key); if (!t) return;
    await flushPlan();
    if (t.famTab && window.FAMX) { window.FAMX.F.tab = t.famTab; window.FAMX.F.famStudent = null; window.FAMX.F.repOpen = null; }
    remember(key);
    goSection(t.go);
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
    const on = NAV_VIEWS.includes(view) && !!S.profile && role() !== "familia";
    document.body.classList.toggle("has-side", on);
    document.body.classList.toggle("side-mini", on && mini());
    side.hidden = !on;
    if (!on) return;
    active = activeFromView(view);
    paintSide();
    // enterFam y otras pantallas terminan de armarse después de show(): se repasa al terminar.
    setTimeout(() => { active = activeFromView(view); $$("[data-nav]", side).forEach((b) => b.classList.toggle("on", b.dataset.nav === active)); paintDept(view); famHeader(view); }, 0);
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
    setTimeout(() => famHeader("fam"), 0);
  });

  // ---------- Inicio nuevo ----------
  const SUBS = { eval: "Notas, Report Cards y alumnos", plan: "Unidades y semanas", mensajes: "Mensajes, comunicados y calendario", "f:asis": "Lista del día y calendario",
    "f:fam": "Datos, responsables y documentos", "f:inf": "Informes del mes y envío", "f:app": "Invitaciones a las familias", "f:imp": "Padres y tutores desde Excel",
    admisiones: "Consultas y matriculación", vacantes: "Cupos y lista de espera", actos: "Agenda, lugares y avisos", admin: "Usuarios, roles y registro", "f:cfg": "Asistencia, días sin clase, documentos", super: "Secciones habilitadas" };
  const TILE = { "Académico": "t1", "Familias": "t2", "Ingresos": "t3", "Colegio": "t3", "Administración": "t4" };
  function paintHome() {
    const box = $("#view-hub .hub-main"); if (!box || side.hidden) return;
    let home = $("#nx-home", box);
    if (!home) { home = document.createElement("div"); home.id = "nx-home"; box.prepend(home); }
    const labelOf = (k) => { for (const [, its] of NAV) for (const [kk, l] of its) if (kk === k) return label(kk, l); return k; };
    const rec = recent().filter((k) => target(k));
    const areas = NAV.slice(1).map(([g, items]) => {
      const its = items.filter(([k]) => target(k));
      return its.length ? `<div class="nx-area"><h3>${g}</h3>${its.map(([k, l]) => `<button data-nav="${k}"><span class="nx-tile ${TILE[g]}">${ic(k.startsWith("f:") ? k.slice(2) : k)}</span><span><b>${esc(label(k, l))}</b><small>${SUBS[k] ?? ""}</small></span></button>`).join("")}</div>` : "";
    }).join("");
    const now = new Date(), h = now.getHours();
    const hi = h < 13 ? "Buen día" : h < 20 ? "Buenas tardes" : "Buenas noches";
    const first = (S.profile?.full_name || "").split(" ")[0];
    const day = now.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
    const term = ["", "Primer trimestre", "Segundo trimestre", "Tercer trimestre"][S.term] ?? "";
    home.innerHTML = `
      <div class="nx-hello"><h1>${hi}${first ? ", " + esc(first) : ""}</h1><p>${esc(day[0].toUpperCase() + day.slice(1))}${term ? " · " + term : ""}</p></div>
      ${rec.length ? `<div class="nx-sect">Seguir donde estabas</div><div class="nx-recent">${rec.map((k) => `<button data-nav="${k}">${ic(k.startsWith("f:") ? k.slice(2) : k)}<b>${esc(labelOf(k))}</b><svg viewBox="0 0 24 24" aria-hidden="true">${P.right}</svg></button>`).join("")}</div>` : ""}
      ${target("mensajes") ? `<div class="nx-sect">Para atender</div><div class="nx-todo"><button data-nav="mensajes"><span class="nx-tile t2">${ic("mensajes")}</span><span><b>Mensajes sin leer</b><small>Familias y personal del colegio</small></span><em id="nx-unread">…</em></button></div>` : ""}
      <div class="nx-sect">Todas tus secciones</div><div class="nx-areas">${areas}</div>`;
    $$("[data-nav]", home).forEach((b) => (b.onclick = () => navigate(b.dataset.nav)));
    if (target("mensajes") && window.MSG?.unread) window.MSG.unread().then((n) => { const el = $("#nx-unread"); if (el) el.textContent = n; }).catch(() => {});
  }
  const baseHub = window.enterHub;
  window.enterHub = function () {
    baseHub();
    paintHome();
    setTimeout(paintHome, 400);   // enterHub vuelve a cargar las secciones: se repinta con lo que tenga habilitado
  };

  // Si la app ya mostró una pantalla antes de que cargara este archivo, se aplica el menú ahora.
  (function catchUp(tries) {
    const view = NAV_VIEWS.find((v) => $("#view-" + v) && !$("#view-" + v).hidden);
    if (view && S.profile) { window.show(view); if (view === "hub") paintHome(); return; }
    if (tries > 0) setTimeout(() => catchUp(tries - 1), 300);
  })(20);
})();
