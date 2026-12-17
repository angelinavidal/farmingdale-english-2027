/* Farmingdale – Resumen de la planificación diaria por curso (migración 080). Solo Dirección:
 * la dirección general ve todos los cursos; el director de área, los de su nivel y departamento (lo filtra la base).
 * Para una fecha muestra, curso por curso, la unidad, la semana, el foco del día, las actividades y el estado. */
"use strict";
(function () {
  const P = { date: null, dept: "all", only: "all", q: "" };
  const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  const addDays = (d, n) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + n); return x.toLocaleDateString("sv-SE"); };
  const isWeekend = (d) => [0, 6].includes(new Date(d + "T12:00").getDay());
  const nextSchoolDay = (d, step) => { let x = addDays(d, step); while (isWeekend(x)) x = addDays(x, step); return x; };
  const longDate = (d) => { const t = new Date(d + "T12:00").toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); return t[0].toUpperCase() + t.slice(1); };

  // Estado del día: aprobado, entregado (en revisión), cambios pedidos, borrador o sin planificar.
  function state(r) {
    if (!r.unit_title) return ["Sin unidad en curso", "alert", "none"];
    if (!r.teacher && !r.plan_status) return ["Semana sin planificar", "alert", "none"];
    if (r.day_approved) return ["Aprobado", "ok", "ok"];
    if (r.review_status === "Changes requested") return ["Cambios pedidos", "warn", "pend"];
    if (r.plan_status === "Submitted" || r.submitted_at) return ["Entregado · por revisar", "warn", "pend"];
    return ["Borrador del docente", "", "pend"];
  }

  async function enter() {
    show("pday"); paintWho(); window.scrollTo(0, 0);
    P.date ??= isWeekend(today()) ? nextSchoolDay(today(), 1) : today();
    await run(render);
  }

  async function render() {
    const main = $("#pday-main");
    main.innerHTML = `<p class="hint" style="padding:1rem">Cargando…</p>`;
    const rows = check(await sb.schema("planificacion").rpc("daily_summary", { p_date: P.date })) ?? [];
    const st = rows.map((r) => ({ r, s: state(r) }));
    const depts = [...new Set(rows.map((r) => r.department))];
    const q = P.q.trim().toLowerCase();
    const shown = st.filter(({ r, s }) => (P.dept === "all" || r.department === P.dept) && (P.only === "all" || s[2] === P.only)
      && (!q || `${r.course_name} ${r.unit_title ?? ""} ${r.teacher ?? ""} ${r.focus ?? ""} ${(r.activities ?? []).map((a) => a.title).join(" ")}`.toLowerCase().includes(q)));
    const n = (k) => st.filter(({ r, s }) => (P.dept === "all" || r.department === P.dept) && s[2] === k).length;
    const weekend = isWeekend(P.date);
    main.innerHTML = `
      <div class="toolbar" style="flex-wrap:wrap;gap:.5rem;margin:1rem 0">
        <button id="pd-prev" title="Día hábil anterior">‹</button>
        <input type="date" id="pd-date" value="${P.date}">
        <button id="pd-next" title="Día hábil siguiente">›</button>
        <button id="pd-today">Hoy</button>
        <h2 style="margin:0 .6rem">${esc(longDate(P.date))}</h2>
        <div class="spacer"></div>
        ${depts.length > 1 ? `<div class="seg">${[["all", "Ambos"], ["en", "Inglés"], ["es", "Castellano"]].map(([k, l]) => `<button data-pd-dept="${k}" class="${P.dept === k ? "on" : ""}">${l}</button>`).join("")}</div>` : ""}
        <input type="search" id="pd-q" placeholder="Buscar curso, docente o actividad…" value="${esc(P.q)}" style="min-width:15rem">
        <button onclick="window.print()">Imprimir</button>
      </div>
      ${weekend ? '<div class="panel"><p class="hint">Es fin de semana: no hay clases. Elegí un día hábil.</p></div>' : `
      <div class="leg-kpis" style="margin-bottom:1rem">
        <div class="${P.only === "ok" ? "on" : ""}" data-pd-only="ok" style="cursor:pointer"><b>${n("ok")}</b><span>aprobados</span></div>
        <div class="${n("pend") ? "warn" : ""}" data-pd-only="pend" style="cursor:pointer"><b>${n("pend")}</b><span>por revisar o en borrador</span></div>
        <div class="${n("none") ? "alert" : ""}" data-pd-only="none" style="cursor:pointer"><b>${n("none")}</b><span>sin planificar</span></div>
        <div data-pd-only="all" style="cursor:pointer"><b>${n("ok") + n("pend") + n("none")}</b><span>cursos${P.only !== "all" ? " · ver todos" : ""}</span></div>
      </div>
      ${rows.length ? "" : '<div class="panel"><p class="hint">No hay cursos de primaria dentro de tu nivel.</p></div>'}
      <div class="pd-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:1rem">
        ${shown.map(({ r, s }) => card(r, s)).join("") || (rows.length ? '<p class="hint">Ningún curso coincide con el filtro.</p>' : "")}
      </div>`}`;
    $("#pd-date").onchange = (e) => { P.date = e.target.value || today(); run(render); };
    $("#pd-prev").onclick = () => { P.date = nextSchoolDay(P.date, -1); run(render); };
    $("#pd-next").onclick = () => { P.date = nextSchoolDay(P.date, 1); run(render); };
    $("#pd-today").onclick = () => { P.date = today(); run(render); };
    $$("[data-pd-dept]").forEach((b) => (b.onclick = () => { P.dept = b.dataset.pdDept; run(render); }));
    $$("[data-pd-only]").forEach((b) => (b.onclick = () => { P.only = P.only === b.dataset.pdOnly ? "all" : b.dataset.pdOnly; run(render); }));
    let t; $("#pd-q").oninput = (e) => { clearTimeout(t); t = setTimeout(() => { P.q = e.target.value; run(render).then(() => { const i = $("#pd-q"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
  }

  function card(r, s) {
    const acts = (r.activities ?? []).filter((a) => a && (a.title || a.type));
    const mins = acts.reduce((m, a) => m + (Number(a.minutes) || 0), 0);
    return `<div class="panel" style="margin:0;border-top:4px solid ${s[1] === "ok" ? "#2e7d4f" : s[1] === "warn" ? "#d08a00" : s[1] === "alert" ? "#c0392b" : "#9aa5b1"}">
      <div style="display:flex;gap:.5rem;align-items:baseline;flex-wrap:wrap"><h2 style="margin:0">${esc(r.course_name)}</h2>
        <span class="hint">${r.department === "es" ? "Castellano" : "Inglés"}</span><span class="spacer" style="flex:1"></span><span class="chip ${s[1]}">${esc(s[0])}</span></div>
      ${r.unit_title ? `<p class="hint" style="margin:.3rem 0">${esc(r.unit_title)} · semana ${r.week}${r.teacher ? " · " + esc(r.teacher) : ""}</p>` : ""}
      ${r.focus ? `<p style="margin:.5rem 0 .3rem"><b>${esc(r.focus)}</b>${mins ? ` <span class="hint">· ${mins} min</span>` : ""}</p>` : ""}
      ${acts.length ? `<ul style="margin:.2rem 0 .4rem;padding-left:1.1rem">${acts.map((a) => `<li>${esc(a.title || a.type)}${a.minutes ? ` <span class="hint">(${esc(a.minutes)}′)</span>` : ""}${a.resources && a.resources !== "—" ? `<br><span class="hint">${esc(a.type ? a.type + " · " : "")}${esc(a.resources)}</span>` : a.type ? `<br><span class="hint">${esc(a.type)}</span>` : ""}</li>`).join("")}</ul>`
        : r.unit_title ? '<p class="hint">El docente todavía no cargó actividades para este día.</p>' : '<p class="hint">No hay una unidad planificada para esta fecha.</p>'}
      ${r.notes ? `<p class="hint" style="margin:.3rem 0">📝 ${esc(r.notes)}</p>` : ""}
    </div>`;
  }

  window.PLANDIA = { enter };
})();
