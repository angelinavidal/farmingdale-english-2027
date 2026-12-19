/* Farmingdale – Portal de familias (migración 017). Lo ven los usuarios con rol "familia".
 * Se carga ANTES que app.js y usa sus utilidades (sb, S, $, esc, check, run, toast…) solo al ejecutarse.
 * La base solo le muestra a cada familia sus hijos: asistencia, informes aprobados y días sin clase. */
"use strict";
(function () {
  const P = { tab: "inicio", home: null, kid: null, month: null, report: null };
  const fa = () => sb.schema("familias");
  const main = () => $("#portal-main");
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const monthName = (s) => { const t = parse(s.slice(0, 7) + "-01").toLocaleDateString("es-AR", { month: "long", year: "numeric" }); return t[0].toUpperCase() + t.slice(1); };
  const num = (n) => Number(n ?? 0).toLocaleString("es-AR", { maximumFractionDigits: 2 });
  const COLORS = ["#E9EDEB"];   // un solo color para todas las iniciales (gris neutro; letras en tinta, ver styles.css)
  const initials = (n) => n.split(/[ ,]+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const ST = { absent: "Ausente", late: "Llegó tarde", early_leave: "Se retiró antes" };

  function meter(total, cfg) {
    const lim = Number(cfg.yearly_limit), p = Math.min(100, (total / lim) * 100);
    return `<span class="fam-meter"><i class="${p >= Number(cfg.warn_pct) ? "bad" : p >= 50 ? "warn" : ""}" style="width:${p}%"></i></span>`;
  }

  // Mensajes sin leer en la barra de abajo (y en el inicio).
  async function refreshUnread() {
    try { const n = await window.MSG.unread(); P.unread = n; const b = $("#pt-unread"); b.hidden = !n; b.textContent = n; } catch { /* sin conexión */ }
  }
  window.addEventListener("msg-unread", () => { if (S.profile?.role === "familia") refreshUnread(); });

  window.enterPortal = async function enterPortal() {
    show("portal");
    $("#portal-who").textContent = S.profile?.full_name || S.profile?.email || "";
    await run(async () => {
      P.home = check(await fa().rpc("my_home"));
      P.kid ??= P.home.children[0]?.id ?? null;
      P.month ??= P.home.today.slice(0, 7) + "-01";
      renderPortal();
    });
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ptab]"); if (!b) return;
    P.tab = b.dataset.ptab; P.report = null; renderPortal(); window.scrollTo(0, 0);
  });
  // Secciones habilitadas (025).
  const KEY = { aula: "aula", mensajes: "fam_msg", publicaciones: "fam_msg", calendario: "fam_cal", informes: "fam_inf", asistencia: "fam_asis", notas: "fam_notas" };
  const tabOn = (t) => sectionOn("familias") && (!KEY[t] || sectionOn(KEY[t]));
  function renderPortal() {
    $$(".pt-nav [data-ptab]").forEach((b) => (b.hidden = !tabOn(b.dataset.ptab)));
    if (!sectionOn("familias")) return (main().innerHTML = `<div class="pt-card"><h2>Bienvenido/a</h2><p>El portal no está disponible por el momento.</p></div>`);
    if (!tabOn(P.tab)) P.tab = "inicio";
    $$("[data-ptab]").forEach((b) => b.classList.toggle("on", b.dataset.ptab === P.tab));
    if (!P.home.children.length) return (main().innerHTML = `<div class="pt-card"><h2>Bienvenido/a</h2><p>Todavía no hay alumnos vinculados a tu cuenta. Avisale al colegio para que lo revisen.</p></div>`);
    run({ inicio: inicio, aula: () => window.AULA.renderPortal(main()), mensajes: () => window.MSG.inbox(main()), publicaciones: () => window.PUB.render(main()), calendario: () => window.MSG.calendar(main()), informes: informes, notas: notas, asistencia: asistencia }[P.tab]);
    if (tabOn("mensajes")) refreshUnread();
  }
  const kidChips = () => P.home.children.length < 2 ? "" : `<div class="pt-chips">${P.home.children.map((c) =>
    `<button data-kid="${c.id}" class="${c.id === P.kid ? "on" : ""}">${esc(c.first_name)}</button>`).join("")}</div>`;
  const bindKids = () => $$("[data-kid]").forEach((b) => (b.onclick = () => { P.kid = b.dataset.kid; P.report = null; renderPortal(); }));

  // ---------- Inicio ----------
  async function inicio() {
    const h = P.home, cfg = h.settings;
    const first = (h.guardians[0]?.name ?? "").split(" ")[0];
    main().innerHTML = `
      <h1 class="pt-hello">Hola${first ? ", " + esc(first) : ""}</h1>
      <p class="pt-sub">${esc(parse(h.today).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" }))}</p>
      <div id="pt-notice"></div>
      <div class="pt-home"><div class="pt-kids">
      ${h.children.map((c, i) => `<section class="pt-card">
        <div class="pt-kid"><span class="pt-av" style="background:${COLORS[i % COLORS.length]}">${esc(initials(c.full_name))}</span>
          <div><b>${esc(c.full_name)}</b><div class="pt-muted">${esc(c.course)}</div></div></div>
        <div class="pt-stats">
          <div><b>${num(c.month_total)}</b><span>faltas este mes</span></div>
          <div><b>${num(c.year_total)} / ${num(cfg.yearly_limit)}</b><span>faltas en el año</span>${meter(c.year_total, cfg)}</div>
          <div><b>${c.reports[0] ? esc(monthName(c.reports[0]).split(" ")[0]) : "—"}</b><span>último informe</span></div>
        </div>
        <div class="pt-actions">
          ${c.reports[0] && tabOn("informes") ? `<button data-open-report="${c.id}|${c.reports[0]}" class="primary">Ver informe de ${esc(monthName(c.reports[0]).split(" ")[0].toLowerCase())}</button>` : ""}
          <button data-open-att="${c.id}" ${tabOn("asistencia") ? "" : "hidden"}>Ver asistencia</button>
        </div>
      </section>`).join("")}
      </div><aside class="pt-aside"><div id="pt-meet"></div><div id="pt-events"></div>
      <section class="pt-card"><h2>Mis datos</h2>
        ${h.guardians.map((g) => `<p><b>${esc(g.name)}</b> · ${esc(g.relation)} · Familia ${esc(g.family)}<br><span class="pt-muted">${esc(g.email ?? "")}${g.phone ? " · " + esc(g.phone) : ""}</span></p>`).join("")}
        <p class="pt-muted">Si algún dato está mal, avisale a Preceptoría para que lo corrija.</p>
      </section></aside></div>`;
    // Novedades: mensajes sin leer y próximos eventos.
    run(async () => {
      const [n, evs] = await Promise.all([window.MSG.unread(), fetchAll(() => fa().from("events").select("id, title, starts_at, all_day")
        .gte("starts_at", new Date().toISOString()).lt("starts_at", new Date(Date.now() + 14 * 864e5).toISOString()).order("starts_at"))]);
      $("#pt-notice").innerHTML = n && tabOn("mensajes") ? `<button class="pt-notice" data-ptab="mensajes">🔔 Tenés ${n} ${n === 1 ? "mensaje nuevo" : "mensajes nuevos"} del colegio</button>` : "";
      $("#pt-events").innerHTML = (evs.length && tabOn("calendario") ? `<section class="pt-card"><h2>Próximos eventos</h2>${evs.slice(0, 4).map((e) => `<p><b>${new Date(e.starts_at).toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "numeric" })}</b> · ${esc(e.title)}</p>`).join("")}
            <button class="link" data-ptab="calendario">Ver el calendario</button></section>` : "");
    });
    if (window.REU) run(() => window.REU.familyCard($("#pt-meet"), h.children));
    $$("[data-open-report]").forEach((b) => (b.onclick = () => { const [kid, m] = b.dataset.openReport.split("|"); P.kid = kid; P.tab = "informes"; P.report = m; renderPortal(); }));
    $$("[data-open-att]").forEach((b) => (b.onclick = () => { P.kid = b.dataset.openAtt; P.tab = "asistencia"; renderPortal(); }));
  }

  // ---------- Informes ----------
  async function informes() {
    const kid = P.home.children.find((c) => c.id === P.kid);
    const reps = check(await fa().rpc("my_reports", { p_student: P.kid })) ?? [];
    const [pm, pd] = String(P.report ?? "").split("|");
    const open = P.report && reps.find((r) => r.month === pm && (!pd || (r.department ?? "en") === pd));
    if (open) {
      main().innerHTML = `<div class="pt-bar no-print"><button id="pt-back">← Informes</button><span class="spacer"></span><button id="pt-print">Descargar / imprimir</button></div>
        ${window.famReportHTML(open.snapshot, { comment: open.comment, status: "Approved", reviewed_at: open.reviewed_at })}`;
      $("#pt-back").onclick = () => { P.report = null; renderPortal(); };
      $("#pt-print").onclick = () => window.famPrintReports([{ data: open.snapshot, rep: { comment: open.comment, status: "Approved", reviewed_at: open.reviewed_at } }]);
      return;
    }
    main().innerHTML = `<h1 class="pt-hello">Informes</h1>${kidChips()}
      <p class="pt-sub">${esc(kid.full_name)} · ${esc(kid.course)}</p>
      ${reps.length ? reps.map((r) => `<button class="pt-row" data-rep="${r.month}|${r.department ?? "en"}"><span class="pt-doc">PDF</span><span><b>${esc(monthName(r.month))}</b><br><span class="pt-muted">Informe mensual · ${r.department === "es" ? "Castellano" : "Inglés"}</span></span><span class="pt-go">›</span></button>`).join("")
        : `<section class="pt-card"><p>Todavía no hay informes publicados de ${esc(kid.first_name)}.</p></section>`}`;
    bindKids();
    $$("[data-rep]").forEach((b) => (b.onclick = () => { P.report = b.dataset.rep; renderPortal(); }));
  }

  // ---------- Notas (066) ----------
  // Por materia: la nota de cada trimestre (o el concepto, en Jardín) y, al tocarla, cada evaluación.
  async function notas() {
    const kid = P.home.children.find((c) => c.id === P.kid);
    const g = check(await fa().rpc("my_grades", { p_student: P.kid }));
    const fmt = (n) => (n == null ? "—" : num(n));
    const T3 = [1, 2, 3];
    const term = (sid, t) => g.terms.find((x) => x.subject_id === sid && x.term === t);
    const conc = (sid, t) => g.concepts.find((x) => x.subject_id === sid && x.term === t);
    const cell = (s, t) => s.grading === "conceptual" ? esc(conc(s.id, t)?.mark ?? "—") : `<b>${fmt(term(s.id, t)?.score)}</b>`;
    const dept = (d) => g.subjects.filter((s) => (s.department ?? "en") === d);
    const block = (d, title) => !dept(d).length ? "" : `<section class="pt-card"><h2>${title}</h2>
      <table class="pt-grades"><thead><tr><th>Materia</th>${T3.map((t) => `<th>${t}.º trim.</th>`).join("")}</tr></thead><tbody>
      ${dept(d).map((s) => { const ev = g.assessments.filter((a) => a.subject_id === s.id);
        return `<tr><td>${esc(s.name)}</td>${T3.map((t) => `<td>${cell(s, t)}</td>`).join("")}</tr>` + (ev.length || T3.some((t) => term(s.id, t)?.observation || conc(s.id, t)?.comment) ? `<tr class="pt-ev"><td colspan="4"><details><summary>Ver evaluaciones y observaciones</summary>
          ${T3.map((t) => { const l = ev.filter((a) => a.term === t), ob = term(s.id, t)?.observation || conc(s.id, t)?.comment;
            return l.length || ob ? `<p class="pt-muted"><b>${t}.º trimestre</b></p>${l.map((a) => `<div class="pt-evrow"><span>${new Date(a.date + "T12:00").toLocaleDateString("es-AR")} · ${esc(a.name)}${a.observation ? `<br><span class="pt-muted">${esc(a.observation)}</span>` : ""}</span><b>${a.recovery_score != null ? `${fmt(a.recovery_score)} <span class="pt-muted">(recuperatorio; antes ${fmt(a.score)})</span>` : fmt(a.score)}</b></div>`).join("")}${ob ? `<p class="pt-muted">Observación: ${esc(ob)}</p>` : ""}` : ""; }).join("")}
          </details></td></tr>` : ""); }).join("")}</tbody></table></section>`;
    main().innerHTML = `<h1 class="pt-hello">Notas</h1>${kidChips()}
      <p class="pt-sub">${esc(kid.full_name)} · ${esc(kid.course)}</p>
      ${g.subjects.length ? block("en", "Inglés") + block("es", "Castellano") : `<section class="pt-card"><p>Todavía no hay notas cargadas de ${esc(kid.first_name)}.</p></section>`}
      <p class="pt-muted">La nota del trimestre es el promedio de las evaluaciones; si hubo recuperatorio, cuenta esa nota.</p>`;
    bindKids();
  }

  // ---------- Asistencia ----------
  async function asistencia() {
    const kid = P.home.children.find((c) => c.id === P.kid), cfg = P.home.settings;
    const m0 = P.month, d0 = parse(m0), m1 = iso(new Date(d0.getFullYear(), d0.getMonth() + 1, 0));
    const [rows, off] = await Promise.all([
      fetchAll(() => fa().from("attendance").select("date, status, justified, reason").eq("student_id", P.kid).gte("date", m0).lte("date", m1)),
      fetchAll(() => fa().from("days_off").select("date, reason").gte("date", m0).lte("date", m1)),
    ]);
    const R = Object.fromEntries(rows.map((r) => [r.date, r])), O = Object.fromEntries(off.map((o) => [o.date, o.reason]));
    const today = P.home.today, cells = [];
    // Solo lunes a viernes: si el mes empieza un sábado o domingo, la primera semana arranca el lunes siguiente.
    const wd = d0.getDay(), lead = wd >= 1 && wd <= 5 ? wd - 1 : 0;
    for (let i = 0; i < lead; i++) cells.push(`<div class="pt-day empty"></div>`);
    for (let n = 1; n <= parse(m1).getDate(); n++) {
      const ds = m0.slice(0, 8) + String(n).padStart(2, "0"), dow = parse(ds).getDay();
      if (dow === 0 || dow === 6) continue;
      const r = R[ds], cls = O[ds] ? "off" : ds > today ? "future" : r ? "st-" + r.status : "ok";
      cells.push(`<div class="pt-day ${cls}" title="${esc(O[ds] ?? (r ? ST[r.status] : ""))}"><b>${n}</b>${r ? `<i>${r.status === "absent" ? "A" : r.status === "late" ? "T" : "R"}${r.justified ? "·J" : ""}</i>` : O[ds] ? "<i>—</i>" : ""}</div>`);
    }
    const w = (st) => (st === "absent" ? 1 : st === "late" ? Number(cfg.late_weight) : Number(cfg.early_weight));
    const mt = rows.reduce((a, r) => a + w(r.status), 0);
    main().innerHTML = `<h1 class="pt-hello">Asistencia</h1>${kidChips()}
      <p class="pt-sub">${esc(kid.full_name)} · ${esc(kid.course)}</p>
      <section class="pt-card">
        <div class="pt-bar"><button id="pt-prev">‹</button><b>${esc(monthName(m0))}</b><button id="pt-next" ${m0 >= today.slice(0, 7) + "-01" ? "disabled" : ""}>›</button></div>
        <div class="pt-cal">${["Lun", "Mar", "Mié", "Jue", "Vie"].map((x) => `<div class="pt-dh">${x}</div>`).join("")}${cells.join("")}</div>
        <div class="pt-legend"><span><i class="st-absent"></i>Ausente</span><span><i class="st-late"></i>Tarde o retiro</span><span><i class="off"></i>Sin clases</span><span>J = justificada</span></div>
      </section>
      <section class="pt-card"><div class="pt-stats">
        <div><b>${rows.filter((r) => r.status === "absent").length}</b><span>ausencias</span></div>
        <div><b>${rows.filter((r) => r.status !== "absent").length}</b><span>llegadas tarde o retiros</span></div>
        <div><b>${num(mt)}</b><span>faltas del mes</span></div></div>
        <p class="pt-muted" style="margin:.6rem 0 0">En el año: ${num(kid.year_total)} de ${num(cfg.yearly_limit)} faltas permitidas. Ausente = 1 falta · llegada tarde = ${num(cfg.late_weight)} · retiro = ${num(cfg.early_weight)}.</p>
        ${rows.length ? `<ul class="pt-list">${rows.sort((a, b) => (a.date < b.date ? -1 : 1)).map((r) => `<li><b>${fmtDate(r.date)}</b> · ${ST[r.status]}${r.justified ? " (justificada)" : ""}${r.reason ? ` — <span class="pt-muted">${esc(r.reason)}</span>` : ""}</li>`).join("")}</ul>` : ""}
      </section>`;
    bindKids();
    const step = (n) => { const d = parse(P.month); P.month = iso(new Date(d.getFullYear(), d.getMonth() + n, 1)); renderPortal(); };
    $("#pt-prev").onclick = () => step(-1); $("#pt-next").onclick = () => step(1);
  }
})();
