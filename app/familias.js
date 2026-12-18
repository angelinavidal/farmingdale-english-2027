/* Farmingdale – Families & Attendance (migración 014, esquema "familias").
 * Se carga ANTES que app.js y usa sus utilidades (sb, S, $, esc, check, run, toast…) solo al ejecutarse,
 * nunca al cargar. Los permisos reales los aplica la base; acá solo se arma la pantalla coherente con el rol. */
"use strict";
(function () {
  const F = { tab: "msg", view: "lista", course: null, date: null, calMonth: null, calWho: "curso",
    famCourse: null, famStudent: null, famQuery: "", repMonth: null, repOpen: null, imp: null };
  const fa = () => sb.schema("familias");
  const role = () => S.profile?.role;
  const isStaff = () => ["direccion", "preceptoria"].includes(role());
  const box = () => $("#fam-main");

  // ---------- fechas (hora local, no UTC) ----------
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const todayIso = () => iso(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const monthStart = (s) => s.slice(0, 7) + "-01";
  const monthEnd = (s) => { const d = parse(monthStart(s)); return iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
  const addMonths = (s, n) => { const d = parse(monthStart(s)); return iso(new Date(d.getFullYear(), d.getMonth() + n, 1)); };
  const isWeekend = (s) => [0, 6].includes(parse(s).getDay());
  const longDate = (s) => { const t = parse(s).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); return t[0].toUpperCase() + t.slice(1); };
  const monthName = (s) => { const t = parse(monthStart(s)).toLocaleDateString("es-AR", { month: "long", year: "numeric" }); return t[0].toUpperCase() + t.slice(1); };
  const monthEn = (s) => parse(monthStart(s)).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const num = (n) => Number(n ?? 0).toLocaleString("es-AR", { maximumFractionDigits: 2 });

  const ST = { absent: "Ausente", late: "Tarde", early_leave: "Retiro" };
  const ST_SHORT = { absent: "aus.", late: "tarde", early_leave: "ret." };
  const REP = { Draft: "Borrador", "Under review": "En revisión", "Changes requested": "Observado", Approved: "Aprobado" };
  const REP_CLS = { Draft: "", "Under review": "info", "Changes requested": "warn", Approved: "ok" };

  // ---------- informes a las familias (todo por mensajes; el único mail es la invitación) ----------
  // Envía informes aprobados a las familias como mensaje (con el informe adjunto).
  async function shareReports(ids, resend) {
    const r = check(await fa().rpc("share_reports", { p_report_ids: ids, p_resend: resend }));
    const parts = [`${r.reports} ${r.reports === 1 ? "informe enviado" : "informes enviados"} a ${r.families} ${r.families === 1 ? "familia" : "familias"}`];
    if (r.already_sent) parts.push(`${r.already_sent} ya se habían enviado`);
    if (r.no_family?.length) parts.push(`sin familia cargada: ${r.no_family.slice(0, 5).join("; ")}${r.no_family.length > 5 ? "…" : ""}`);
    toast(parts.join(" · "), !!r.no_family?.length);
    return r;
  }

  // ---------- invitaciones al portal de familias (017/018) ----------
  async function inviteCall() {
    const { data, error } = await sb.functions.invoke("family-invites", { body: { action: "process" } });
    if (error) { const d = await error.context?.json?.().catch(() => null); throw new Error(d?.error || error.message); }
    if (data?.error) throw new Error(data.error);
    return data;
  }
  async function queueInvites(ids, resend = false) {
    const r = check(await fa().rpc("queue_invites", { p_guardian_ids: ids, p_resend: resend }));
    const parts = [`${r.queued} invitaciones en la cola`];
    if (r.already_active) parts.push(`${r.already_active} ya tenían cuenta`);
    if (r.already_pending) parts.push(`${r.already_pending} ya estaban en la cola`);
    if (r.restricted) parts.push(`${r.restricted} con restricción (no se invitan)`);
    if (r.no_email) parts.push(`${r.no_email} sin email`);
    toast(parts.join(" · "));
    if (r.queued) {
      try { const p = await inviteCall(); toast(`Invitaciones enviadas: ${p.sent}${p.failed ? ` · ${p.failed} con error` : ""}${p.pending ? ` · ${p.pending} salen en las próximas tandas` : ""}${p.note ? " · " + p.note : ""}`, !!p.failed); }
      catch (e) { toast("Quedaron en la cola: " + e.message, true); }
    }
  }
  function accessChip(a) {
    if (!a) return "";
    if (a.user_id && a.last_sign_in_at) return `<span class="chip ok" title="Último ingreso ${fmtTs(a.last_sign_in_at)}">App: activa</span>`;
    if (["pending", "sending"].includes(a.invite_status)) return `<span class="chip info">App: invitación en cola</span>`;
    if (a.invite_status === "failed") return `<span class="chip alert" title="${esc(a.invite_error)}">App: error al invitar</span>`;
    if (a.user_id) return `<span class="chip warn" title="Invitado ${a.invite_at ? fmtTs(a.invite_at) : ""}">App: invitado, no entró</span>`;
    return `<span class="chip">App: sin invitar</span>`;
  }
  // ---------- datos compartidos ----------
  const cache = { settings: null, daysOff: null, students: {} };
  async function settings() {
    if (!cache.settings) cache.settings = check(await fa().from("settings").select("*").maybeSingle()) ?? { late_weight: 0.5, early_weight: 0.5, yearly_limit: 20, warn_pct: 80 };
    return cache.settings;
  }
  async function daysOff() {
    if (!cache.daysOff) cache.daysOff = Object.fromEntries((await fetchAll(() => fa().from("days_off").select("*").order("date"))).map((d) => [d.date, d.reason]));
    return cache.daysOff;
  }
  async function students(course) {
    if (!cache.students[course]) cache.students[course] = await fetchAll(() => sb.from("students").select("id, course_id, last_name, first_name, full_name, active").eq("course_id", course).order("last_name").order("first_name"));
    return cache.students[course].filter((s) => s.active);
  }
  const weight = (cfg, st) => (st === "absent" ? 1 : st === "late" ? Number(cfg.late_weight) : st === "early_leave" ? Number(cfg.early_weight) : 0);
  // Asistencia del año de la fecha para los alumnos dados (solo excepciones).
  async function yearAttendance(ids, dateStr) {
    if (!ids.length) return [];
    const y = dateStr.slice(0, 4);
    return fetchAll(() => fa().from("attendance").select("*").in("student_id", ids).gte("date", `${y}-01-01`).lte("date", `${y}-12-31`));
  }
  function meter(total, cfg) {
    const lim = Number(cfg.yearly_limit), p = Math.min(100, (total / lim) * 100);
    const cls = p >= 100 ? "bad" : p >= Number(cfg.warn_pct) ? "bad" : p >= 50 ? "warn" : "";
    return `<span class="fam-meter" title="${num(total)} de ${num(lim)} faltas"><i class="${cls}" style="width:${p}%"></i></span> ${num(total)}/${num(lim)}`;
  }

  // ---------- entrada al módulo ----------
  // Lo que usa Legajos (legajos.js).
  window.FAMX = { asisCourses: () => asisCourses(), canTake: (id) => canTake(id), get F() { return F; }, get famData() { return famData; }, box, courseSelect: (...a) => courseSelect(...a), courseName: (id) => courseName(id),
    loadFamilies: () => loadFamilies(), allStudents: () => allStudents(), renderFamilyDetail: (sid) => renderFamilyDetail(sid), renderFam: () => renderFam() };

  // mode "msg" = tarjeta Mensajes (Mensajes + Calendario); "fam" = Families & Attendance (lo demás).
  window.enterFam = async function enterFam(mode = "fam", dept = "en") {
    show("fam");
    paintWho();
    F.mode = mode; F.dept = dept;
    window.setDept?.(dept);
    $("#fam-brand").textContent = mode === "msg" ? "Mensajes" : dept === "es" ? "Familias y Asistencia" : "Families & Attendance";
    F.course ??= S.course && S.courses.some((c) => c.id === S.course) ? S.course : S.courses[0]?.id ?? null;
    F.date ??= todayIso();
    F.calMonth ??= monthStart(F.date);
    // Mensajes abre en Publicaciones, salvo que se venga a abrir una conversación (campana, ficha, avisos…).
    if (mode === "msg") F.tab = F.wantTab ?? "pub";
    F.wantTab = null;
    F.repMonth ??= addMonths(todayIso(), -1);
    const tabs = mode === "msg" ? [["pub", "Publicaciones"], ["msg", "Mensajes"], ["cal", "Calendario"]] : [["asis", "Asistencia"], ["fam", isStaff() ? "Legajos" : "Contactos"], ["inf", "Informes mensuales"]];
    if (mode !== "msg" && isStaff()) tabs.push(["app", "App familias"], ["imp", "Importar Excel"], ["cfg", "Ajustes"]);
    for (let i = tabs.length - 1; i >= 0; i--) if (!sectionOn("fam_" + (tabs[i][0] === "pub" ? "msg" : tabs[i][0]))) tabs.splice(i, 1);   // 025
    if (!tabs.some(([k]) => k === F.tab)) F.tab = tabs[0]?.[0] ?? null;
    if (!F.tab) return (box().innerHTML = `<div class="empty">No hay secciones habilitadas acá.</div>`, $("#fam-tabs").innerHTML = "");
    $("#fam-tabs").innerHTML = tabs.map(([k, l]) => `<button data-fam-tab="${k}" class="${F.tab === k ? "active" : ""}">${l}</button>`).join("");
    renderFam();
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fam-tab]"); if (!b) return;
    F.tab = b.dataset.famTab; F.repOpen = null; F.famStudent = null;
    $$("[data-fam-tab]").forEach((x) => x.classList.toggle("active", x === b));
    renderFam();
  });
  function renderFam() {
    if (!F.tab || !sectionOn("fam_" + (F.tab === "pub" ? "msg" : F.tab))) return (box().innerHTML = `<div class="empty">Esta sección no está habilitada.</div>`);
    const v = { msg: () => window.MSG.inbox(box()), pub: () => window.PUB.render(box()), cal: () => window.MSG.calendar(box()), asis: renderAsis, fam: isStaff() ? window.LEG.render : renderContactos, inf: renderInformes, app: renderAppFamilias, imp: renderImport, cfg: renderAjustes }[F.tab];
    run(v);
  }
  const courseSelect = (id, val, list = S.courses) => `<label>Curso <select id="${id}">${window.courseOptions(list, val)}</select></label>`;

  // ============================================================
  // Asistencia: Lista (un día) y Calendario (un mes)
  // ============================================================
  // En Jardín y Primaria la toman las docentes del curso; Preceptoría, solo en Secundaria; Dirección, en todos.
  function canTake(id) {
    const c = S.courses.find((x) => x.id === id), r = role();
    if (!c) return false;
    if (r === "direccion") return true;
    if (r === "preceptoria") return c.stage === "secundaria";
    return r === "docente" && ["jardin", "primaria"].includes(c.stage) && S.access.some((a) => a.course_id === id && a.can_edit);
  }
  const asisCourses = () => (role() === "preceptoria" ? S.courses.filter((c) => c.stage === "secundaria") : S.courses);

  async function renderAsis() {
    if (role() === "preceptoria" && !asisCourses().some((c) => c.id === F.course)) F.course = asisCourses()[0]?.id ?? null;
    if (!F.course) return (box().innerHTML = `<div class="empty">No tenés cursos asignados.</div>`);
    const sw = `<div class="seg">${[["lista", "Lista"], ["cal", "Calendario"]].map(([k, l]) => `<button data-asis-view="${k}" class="${F.view === k ? "on" : ""}">${l}</button>`).join("")}</div>`;
    const head = (extra) => `<div class="toolbar">${courseSelect("fa-course", F.course, asisCourses())}${extra}<div class="spacer"></div>${sw}</div>`;
    const bind = () => {
      $("#fa-course").onchange = (e) => { F.course = e.target.value; F.calWho = "curso"; renderFam(); };
      $$("[data-asis-view]").forEach((b) => (b.onclick = () => { F.view = b.dataset.asisView; renderFam(); }));
    };
    if (F.view === "cal") return renderCal(head, bind);
    return renderLista(head, bind);
  }

  // Asistencia: lo descargado se guarda acá para que marcar a un alumno se vea al instante (el guardado va en segundo plano).
  const ATT = { key: null, at: 0, rows: [], taken: {}, missing: {}, local: false };
  // Marcas que quedaron sin enviar por un corte: se muestran igual (están en el dispositivo hasta que se guardan).
  const attPending = () => (window.NXNET?.pending() ?? []).filter((p) => p.kind === "att").map((p) => p.payload);
  function withPending(rows) {
    const pend = attPending(); if (!pend.length) return rows;
    const keys = new Set(pend.map((p) => p.sid + "|" + p.d));
    return [...rows.filter((r) => !keys.has(r.student_id + "|" + r.date)),
      ...pend.filter((p) => p.status !== "P").map((p) => ({ student_id: p.sid, date: p.d, status: p.status, justified: p.justified, reason: p.reason, pending: true }))];
  }
  const attHandler = async (p) => {
    if (p.status === "P") check(await fa().from("attendance").delete().eq("student_id", p.sid).eq("date", p.d));
    else check(await fa().from("attendance").upsert({ student_id: p.sid, date: p.d, status: p.status, justified: p.justified, reason: p.reason }));
    check(await fa().from("attendance_days").upsert({ course_id: p.course, date: p.d }));
  };
  window.addEventListener("nx-flushed", () => { ATT.at = 0; if (F.tab === "asis" && !$("#view-fam")?.hidden) renderFam(); });
  async function renderLista(head, bind) {
    const d = F.date, edit = canTake(F.course);
    if (!ATT.handled && window.NXNET) { ATT.handled = true; NXNET.handle("att", attHandler); }   // ya con sesión: envía lo pendiente
    const yk = F.course + "|" + d.slice(0, 4), local = ATT.local && ATT.key === yk; ATT.local = false;
    if (!local && (ATT.key !== yk || Date.now() - ATT.at > 30000)) ATT.taken = {}, ATT.missing = {};
    const [cfg, off, st] = await Promise.all([settings(), daysOff(), students(F.course)]);
    const nav = `<label>Día <input type="date" id="fa-date" value="${d}"></label>
      <button id="fa-prev" title="Día anterior">‹</button><button id="fa-next" title="Día siguiente">›</button>
      ${d !== todayIso() ? `<button id="fa-today">Hoy</button>` : ""}`;
    const noClass = isWeekend(d) ? "Fin de semana: no hay clases." : off[d] ? `Día sin clases: ${esc(off[d])}.` : null;
    let body;
    if (noClass) body = `<div class="empty">${noClass}</div>`;
    else if (!st.length) body = `<div class="empty">No hay alumnos activos en este curso.</div>`;
    else {
      const fresh = !local && (ATT.key !== yk || Date.now() - ATT.at > 30000);
      const [rows, taken, missing] = await Promise.all([
        fresh ? yearAttendance(st.map((s) => s.id), d) : ATT.rows,
        d in ATT.taken ? ATT.taken[d] : fa().from("attendance_days").select("*").eq("course_id", F.course).eq("date", d).maybeSingle().then(check),
        !(edit && d <= todayIso()) ? null : d in ATT.missing ? ATT.missing[d] : fa().from("attendance_days").select("course_id").eq("date", d).then(check),
      ]);
      if (fresh) { ATT.key = yk; ATT.at = Date.now(); }
      ATT.rows = withPending(rows); ATT.taken[d] = taken; ATT.missing[d] = missing;
      const byDay = Object.fromEntries(rows.filter((r) => r.date === d).map((r) => [r.student_id, r]));
      const m0 = monthStart(d), m1 = monthEnd(d);
      const tot = (sid, from, to) => rows.filter((r) => r.student_id === sid && r.date >= from && r.date <= to).reduce((a, r) => a + weight(cfg, r.status), 0);
      const y0 = d.slice(0, 4) + "-01-01", y1 = d.slice(0, 4) + "-12-31";
      const pend = missing ? S.courses.filter((c) => canTake(c.id) && !missing.some((m) => m.course_id === c.id)) : [];
      const counts = { absent: 0, late: 0, early_leave: 0 };
      Object.values(byDay).forEach((r) => counts[r.status]++);
      const phone = document.body.classList.contains("is-phone");
      const OPTS = [["P", "Presente", "✓"], ["absent", "Ausente", "A"], ["late", "Tarde", "T"], ["early_leave", "Retiro", "R"]];
      if (phone) body = `
        <div class="att-m-stats"><b>${longDate(d)}</b><span class="att-m-c ok">${st.length - counts.absent} presentes</span><span class="att-m-c bad">${counts.absent} ausentes</span>${counts.late ? `<span class="att-m-c warn">${counts.late} tarde</span>` : ""}${counts.early_leave ? `<span class="att-m-c warn">${counts.early_leave} retiros</span>` : ""}</div>
        ${edit ? `<p class="att-m-tip">Todos arrancan presentes: tocá solo a quien falta, llegó tarde o se retiró. Se guarda solo.</p>` : `<p class="hint">Solo lectura.</p>`}
        <div class="att-m-list">${st.map((s, i) => { const r = byDay[s.id], cur = r?.status ?? "P"; return `<div class="att-m-row st-${cur}" data-sid="${s.id}">
          <div class="att-m-top"><span class="att-m-i">${i + 1}</span><b>${esc(s.full_name)}</b><small>${num(tot(s.id, y0, y1))} en el año</small></div>
          <div class="att-m-seg">${OPTS.map(([k, l, ic]) => `<button data-att="${k}" class="st-${k} ${cur === k ? "on" : ""}" ${edit ? "" : "disabled"} aria-label="${l}"><i>${ic}</i>${l}</button>`).join("")}</div>
          ${r ? `<div class="att-m-extra"><label class="check"><input type="checkbox" data-just ${r.justified ? "checked" : ""} ${edit ? "" : "disabled"}> Justificada</label>
            <input data-reason maxlength="300" value="${esc(r.reason)}" placeholder="Motivo (opcional)" ${edit ? "" : "disabled"}></div>` : ""}
        </div>`; }).join("")}</div>
        ${edit ? `<div class="att-m-bar"><span>${taken ? "Tomada " + (taken.taken_at ? fmtTs(taken.taken_at) : "✓") : "Sin confirmar"}</span><button class="primary" id="fa-take">${taken ? "Tomada ✓" : "Confirmar asistencia"}</button></div>` : ""}`;
      else body = `
        ${edit && pend.length ? pendBox(pend) : ""}
        <div class="stats"><span>${longDate(d)}</span><span><b>${st.length - counts.absent}</b> presentes</span><span><b>${counts.absent}</b> ausentes</span><span><b>${counts.late}</b> tarde</span><span><b>${counts.early_leave}</b> retiros</span>
          <span>${taken ? `<span class="chip edit">Asistencia tomada ${taken.taken_at ? "· " + fmtTs(taken.taken_at) : ""}</span>` : `<span class="chip warn">Sin tomar</span>`}</span></div>
        <div class="table-wrap"><table class="fam-att">
          <thead><tr><th>#</th><th>Alumno</th><th>Hoy</th><th>Justificada</th><th>Motivo</th><th class="num">Mes</th><th>Año</th></tr></thead>
          <tbody>${st.map((s, i) => { const r = byDay[s.id], cur = r?.status ?? "P"; return `<tr data-sid="${s.id}">
            <td class="idx">${i + 1}</td><td class="name">${esc(s.full_name)}</td>
            <td><span class="seg att">${[["P", "Presente"], ["absent", "Ausente"], ["late", "Tarde"], ["early_leave", "Retiro"]].map(([k, l]) =>
              `<button data-att="${k}" class="st-${k} ${cur === k ? "on" : ""}" ${edit ? "" : "disabled"}>${l}</button>`).join("")}</span></td>
            <td>${r ? `<label class="check"><input type="checkbox" data-just ${r.justified ? "checked" : ""} ${edit ? "" : "disabled"}> Sí</label>` : '<span class="muted">—</span>'}</td>
            <td>${r ? `<input class="fam-reason" data-reason maxlength="300" value="${esc(r.reason)}" placeholder="${edit ? "Motivo (opcional)" : ""}" ${edit ? "" : "disabled"}>` : ""}</td>
            <td class="num">${num(tot(s.id, m0, m1))}</td><td class="nowrap">${meter(tot(s.id, y0, y1), cfg)}</td></tr>`; }).join("")}</tbody>
        </table></div>
        ${edit ? `<div class="toolbar" style="margin-top:.8rem"><span class="hint">Todos arrancan en Presente: marcá solo las excepciones. Cada cambio se guarda solo.
          Ausente = 1 falta · Tarde = ${num(cfg.late_weight)} · Retiro = ${num(cfg.early_weight)}.</span><div class="spacer"></div>
          <button class="primary" id="fa-take">${taken ? "Asistencia tomada ✓" : "Confirmar asistencia del día"}</button></div>`
          : `<p class="hint">Solo lectura: en Jardín y Primaria la asistencia la toman las docentes del curso; en Secundaria, Preceptoría.</p>`}`;
      // Guardado inmediato de cada cambio.
      setTimeout(() => {
        const markTaken = () => fa().from("attendance_days").upsert({ course_id: F.course, date: d }).then(check);
        $$("[data-sid]", box()).forEach((tr) => {
          const sid = tr.dataset.sid, cur = byDay[sid];
          $$("[data-att]", tr).forEach((b) => (b.onclick = () => {
            const k = b.dataset.att, prev = ATT.rows, prevTaken = ATT.taken[d];
            if ((cur?.status ?? "P") === k) return;
            // 1) Se ve al instante: cambia la copia local y se redibuja sin ir a la base.
            const rest = ATT.rows.filter((r) => !(r.student_id === sid && r.date === d));
            ATT.rows = k === "P" ? rest : [...rest, { student_id: sid, date: d, status: k, justified: cur?.justified ?? false, reason: cur?.reason ?? null }];
            if (!ATT.taken[d]) ATT.taken[d] = { course_id: F.course, date: d, taken_at: new Date().toISOString() };
            ATT.local = true; renderFam();
            // 2) Se guarda en segundo plano; si falla, se vuelve atrás y se avisa.
            const save = k === "P" ? (cur ? fa().from("attendance").delete().eq("student_id", sid).eq("date", d) : Promise.resolve({}))
              : fa().from("attendance").upsert({ student_id: sid, date: d, status: k, justified: cur?.justified ?? false, reason: cur?.reason ?? null });
            Promise.all([save.then(check), prevTaken ? null : markTaken()]).catch((e) => {
              if (window.NXNET?.isOffline(e)) {   // corte de internet: queda en el dispositivo y se guarda solo al volver
                NXNET.queue("att", sid + "|" + d, { sid, d, course: F.course, status: k, justified: cur?.justified ?? false, reason: cur?.reason ?? null });
                ATT.local = true; renderFam();
                return;
              }
              ATT.rows = prev; ATT.taken[d] = prevTaken; ATT.local = true; renderFam();
              toast("No se pudo guardar: " + (e.message ?? e), true);
            });
          }));
          const j = $("[data-just]", tr), rs = $("[data-reason]", tr);
          if (j) j.onchange = () => run(async () => { check(await fa().from("attendance").update({ justified: j.checked }).eq("student_id", sid).eq("date", d)); cur.justified = j.checked; toast("Guardado"); });
          if (rs) rs.onchange = () => run(async () => { check(await fa().from("attendance").update({ reason: rs.value.trim() || null }).eq("student_id", sid).eq("date", d)); cur.reason = rs.value.trim(); toast("Guardado"); });
        });
        const tk = $("#fa-take"); if (tk) tk.onclick = () => run(async () => { await markTaken(); delete ATT.taken[d]; toast("Asistencia del día confirmada"); ATT.local = true; renderFam(); });
        $$("[data-goto-course]").forEach((b) => (b.onclick = () => { F.course = b.dataset.gotoCourse; renderFam(); }));
      });
    }
    box().innerHTML = head(nav) + body;
    box().classList.toggle("att-phone", document.body.classList.contains("is-phone"));
    bind();
    $("#fa-date").onchange = (e) => { if (e.target.value) { F.date = e.target.value; F.calMonth = monthStart(F.date); renderFam(); } };
    const step = (n) => { let x = addDays(F.date, n); while (isWeekend(x)) x = addDays(x, n); F.date = x; F.calMonth = monthStart(x); renderFam(); };
    $("#fa-prev").onclick = () => step(-1); $("#fa-next").onclick = () => step(1);
    $("#fa-today")?.addEventListener("click", () => { F.date = todayIso(); F.calMonth = monthStart(F.date); renderFam(); });
  }

  async function renderCal(head, bind) {
    const [cfg, off, st] = await Promise.all([settings(), daysOff(), students(F.course)]);
    if (F.calWho !== "curso" && !st.some((s) => s.id === F.calWho)) F.calWho = "curso";
    const m0 = F.calMonth, m1 = monthEnd(m0), today = todayIso();
    const [rows, taken] = await Promise.all([
      yearAttendance(st.map((s) => s.id), m0),
      fetchAll(() => fa().from("attendance_days").select("date").eq("course_id", F.course).gte("date", m0).lte("date", m1)),
    ]);
    const takenSet = new Set(taken.map((t) => t.date));
    const mRows = rows.filter((r) => r.date >= m0 && r.date <= m1);
    const who = F.calWho;
    const nav = `<button id="fc-prev">‹</button><b class="fam-month">${monthName(m0)}</b><button id="fc-next">›</button>
      <label>Ver <select id="fc-who"><option value="curso">Curso completo</option>${st.map((s) => `<option value="${s.id}" ${who === s.id ? "selected" : ""}>${esc(s.full_name)}</option>`).join("")}</select></label>`;
    const first = parse(m0), lead = first.getDay(), days = parse(m1).getDate();
    const cells = Array.from({ length: lead }, () => `<div class="cal-day empty"></div>`);
    const tot = { absent: 0, late: 0, early_leave: 0, just: 0, school: 0, w: 0 };
    for (let n = 1; n <= days; n++) {
      const ds = m0.slice(0, 8) + String(n).padStart(2, "0");
      let cls = "cal-day", inner = "", click = "";
      if (isWeekend(ds)) cls += " off";
      else if (off[ds]) { cls += " off"; inner = `<small>${esc(off[ds])}</small>`; }
      else if (ds > today) cls += " future";
      else if (who === "curso") {
        tot.school++;
        const dr = mRows.filter((r) => r.date === ds), c = { absent: 0, late: 0, early_leave: 0 };
        dr.forEach((r) => c[r.status]++);
        Object.keys(c).forEach((k) => (tot[k] += c[k]));
        const pct = st.length ? Math.round(((st.length - c.absent) / st.length) * 100) : 100;
        inner = takenSet.has(ds) || dr.length
          ? `<span class="cal-pct">${pct}% presentes</span>${Object.entries(c).filter(([, v]) => v).map(([k, v]) => `<span class="cal-dot st-${k}">${v} ${ST_SHORT[k]}</span>`).join("") || '<span class="cal-dot st-P">Completo</span>'}`
          : `<span class="cal-dot st-none">Sin tomar</span>`;
        cls += " click"; click = `data-cal-day="${ds}"`;
      } else {
        tot.school++;
        const r = mRows.find((x) => x.student_id === who && x.date === ds);
        if (r) { tot[r.status]++; if (r.justified) tot.just++; tot.w += weight(cfg, r.status); cls += " has-" + r.status;
          inner = `<span class="cal-dot st-${r.status}">${ST[r.status]}${r.justified ? " · J" : ""}</span>`; }
        cls += " click"; click = `data-cal-day="${ds}"`;
      }
      cells.push(`<div class="${cls}" ${click}><b>${n}</b>${inner}</div>`);
    }
    const yearTot = who === "curso" ? 0 : rows.filter((r) => r.student_id === who && r.date <= m1).reduce((a, r) => a + weight(cfg, r.status), 0);
    const summary = who === "curso"
      ? `${tot.school} días de clase · ${tot.absent} ausencias · ${tot.late} llegadas tarde · ${tot.early_leave} retiros`
      : `${tot.school} días de clase · ${tot.absent} ausencias · ${tot.late} llegadas tarde · ${tot.early_leave} retiros · ${tot.just} justificadas · faltas del mes: ${num(tot.w)} · en el año: ${meter(yearTot, cfg)}`;
    box().innerHTML = head(nav) + `
      <div class="panel">
        <h2>${who === "curso" ? esc(courseName(F.course)) + " · curso completo" : esc(st.find((s) => s.id === who).full_name)}</h2>
        <div class="cal-grid">${["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"].map((x) => `<div class="cal-head">${x}</div>`).join("")}${cells.join("")}</div>
        <p class="hint" style="margin-top:.7rem">${summary}</p>
        <p class="hint">${who === "curso" ? "Tocá un día para abrir la lista de ese día." : "J = justificada. Tocá un día para abrir la lista."} Gris: fin de semana o día sin clases.</p>
      </div>`;
    bind();
    $("#fc-prev").onclick = () => { F.calMonth = addMonths(F.calMonth, -1); renderFam(); };
    $("#fc-next").onclick = () => { F.calMonth = addMonths(F.calMonth, 1); renderFam(); };
    $("#fc-who").onchange = (e) => { F.calWho = e.target.value; renderFam(); };
    $$("[data-cal-day]").forEach((c) => (c.onclick = () => { F.date = c.dataset.calDay; F.view = "lista"; renderFam(); }));
  }

  // ============================================================
  // Familias (Dirección y Preceptoría)
  // ============================================================
  const famData = { families: [], guardians: [], links: [], all: [] };
  async function loadFamilies() {
    const [families, guardians, links] = await Promise.all([
      fetchAll(() => fa().from("families").select("*").order("name")),
      fetchAll(() => fa().from("guardians").select("*").order("last_name")),
      fetchAll(() => fa().from("family_students").select("*")),
    ]);
    Object.assign(famData, { families, guardians, links });
  }
  async function allStudents() {
    if (!famData.all.length) famData.all = await fetchAll(() => sb.from("students").select("id, course_id, full_name, active").eq("active", true).order("full_name"));
    return famData.all;
  }

  // Cursos sin asistencia tomada: agrupados por nivel (Sala, Junior, Senior…), cada grupo en su fila.
  function pendBox(pend) {
    const groups = new Map();
    pend.forEach((c) => { const k = String(c.name).split(" ")[0]; groups.set(k, [...(groups.get(k) ?? []), c]); });
    return `<div class="pend-box"><div class="pend-h"><b>Sin asistencia tomada</b><span>${pend.length} ${pend.length === 1 ? "curso" : "cursos"} · tocá uno para abrirlo</span></div>
      ${[...groups].map(([k, cs]) => `<div class="pend-row"><span class="pend-lv">${esc(k)}</span><div class="pend-chips">${cs.map((c) => `<button class="pend-chip" data-goto-course="${c.id}">${esc(String(c.name).replace(new RegExp("^" + k + "\\s*(de\\s*)?"), ""))}</button>`).join("")}</div></div>`).join("")}</div>`;
  }
  async function renderFamilyDetail(sid) {
    const gids = famData.guardians.filter((g) => famData.links.some((l) => l.student_id === sid && l.family_id === g.family_id)).map((g) => g.id);
    famData.access = Object.fromEntries((gids.length ? check(await fa().rpc("guardian_access", { p_guardian_ids: gids })) : []).map((a) => [a.guardian_id, a]));
    const s = famData.all.find((x) => x.id === sid);
    const fams = famData.links.filter((l) => l.student_id === sid).map((l) => famData.families.find((f) => f.id === l.family_id)).filter(Boolean);
    const el = $("#ff-detail");
    const kidsOf = (fid) => famData.links.filter((l) => l.family_id === fid).map((l) => famData.all.find((x) => x.id === l.student_id) ?? { id: l.student_id, full_name: "(alumno dado de baja)", course_id: "" });
    el.innerHTML = `
      <div class="panel"><div class="toolbar" style="margin:0"><div><h2>${esc(s.full_name)}</h2><span class="hint">${esc(courseName(s.course_id))}</span></div><div class="spacer"></div>
        <button data-att-cal="${sid}" ${sectionOn("fam_asis") ? "" : "hidden"}>Ver asistencia</button>
        <button id="ff-newfam">${fams.length ? "+ Otra familia (padres separados)" : "+ Crear familia"}</button>
        <button id="ff-joinfam">Sumar a una familia existente</button></div>
        ${fams.length ? "" : `<p class="hint">Este alumno todavía no tiene familia cargada. Creala o sumalo a la de un hermano.</p>`}
      </div>
      ${fams.map((f) => `<div class="panel fam-card" data-fid="${f.id}">
        <div class="toolbar" style="margin-bottom:.4rem"><label>Familia <input data-fname value="${esc(f.name)}"></label><div class="spacer"></div>
          <button data-unlink title="Quita a ${esc(s.full_name)} de esta familia">Quitar al alumno</button>
          ${kidsOf(f.id).length <= 1 ? `<button class="danger" data-delfam>Eliminar familia</button>` : ""}</div>
        <div><b>Hijos:</b> ${kidsOf(f.id).map((k) => `<span class="chip">${esc(k.full_name)} · ${esc(k.course_id)}</span>`).join("")}</div>
        <div class="fam-guardians">${famData.guardians.filter((g) => g.family_id === f.id).map(guardianCard).join("") || '<p class="hint">Sin tutores cargados.</p>'}</div>
        <button data-addg>+ Agregar tutor</button>
        <label style="margin-top:.6rem">Notas internas <textarea data-fnotes rows="2" maxlength="2000">${esc(f.notes)}</textarea></label>
      </div>`).join("")}
      <div id="ff-editor"></div>`;
    $("[data-att-cal]", el).onclick = () => { F.tab = "asis"; F.view = "cal"; F.course = s.course_id; F.calWho = sid; $$("[data-fam-tab]").forEach((x) => x.classList.toggle("active", x.dataset.famTab === "asis")); renderFam(); };
    $("#ff-newfam").onclick = () => run(async () => {
      const name = prompt("Nombre de la familia (por ejemplo, los apellidos):", s.full_name.split(",")[0]);
      if (!name?.trim()) return;
      const f = check(await fa().from("families").insert({ name: name.trim() }).select().single());
      check(await fa().from("family_students").insert({ family_id: f.id, student_id: sid }));
      toast("Familia creada"); renderFam();
    });
    $("#ff-joinfam").onclick = () => pickFamily(sid);
    $$(".fam-card", el).forEach((card) => {
      const fid = card.dataset.fid;
      $("[data-fname]", card).onchange = (e) => run(async () => { if (!e.target.value.trim()) return toast("El nombre no puede quedar vacío.", true); check(await fa().from("families").update({ name: e.target.value.trim() }).eq("id", fid)); toast("Guardado"); await loadFamilies(); });
      $("[data-fnotes]", card).onchange = (e) => run(async () => { check(await fa().from("families").update({ notes: e.target.value.trim() || null }).eq("id", fid)); toast("Guardado"); });
      $("[data-unlink]", card).onclick = () => run(async () => {
        if (!confirm(`¿Quitar a ${s.full_name} de esta familia? Los tutores quedan cargados.`)) return;
        check(await fa().from("family_students").delete().eq("family_id", fid).eq("student_id", sid)); renderFam();
      });
      $("[data-delfam]", card)?.addEventListener("click", () => run(async () => {
        if (!confirm("¿Eliminar la familia y todos sus tutores? No se puede deshacer.")) return;
        check(await fa().from("families").delete().eq("id", fid)); toast("Familia eliminada"); renderFam();
      }));
      $("[data-addg]", card).onclick = () => editGuardian({ family_id: fid, receives_reports: true });
      $$("[data-editg]", card).forEach((b) => (b.onclick = () => editGuardian(famData.guardians.find((g) => g.id === b.dataset.editg))));
      $$("[data-invite]", card).forEach((b) => (b.onclick = () => run(async () => {
        const resend = b.dataset.resend === "1";
        if (resend && !confirm("Se le manda un mail para que vuelva a elegir su contraseña. ¿Seguir?")) return;
        await queueInvites([b.dataset.invite], resend); renderFam();
      })));
    });
  }
  function guardianCard(g) {
    const tags = [g.receives_reports ? '<span class="chip edit">Recibe informes</span>' : '<span class="chip">No recibe informes</span>',
      g.emergency ? '<span class="chip alert">Emergencia</span>' : "", g.can_pick_up ? '<span class="chip info">Puede retirar</span>' : ""].join("");
    const dl = [["Teléfono", g.phone], ["Otro teléfono", g.phone2], ["Email", g.email], ["DNI", g.dni], ["Dirección", g.address], ["Notas", g.notes]]
      .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("");
    const a = famData.access?.[g.id];
    const inv = !g.email ? "" : a?.user_id ? `<button class="link" data-invite="${g.id}" data-resend="1">Reenviar acceso</button>`
      : ["pending", "sending"].includes(a?.invite_status) ? "" : `<button class="link" data-invite="${g.id}">Invitar a la app</button>`;
    return `<div class="fam-guardian"><div class="toolbar" style="margin:0"><b>${esc(g.last_name)}, ${esc(g.first_name)}</b><span class="muted">${esc(g.relation)}</span><div class="spacer"></div><button class="link" data-editg="${g.id}">Editar</button></div>
      <div>${tags}${g.email ? accessChip(a) : '<span class="chip" title="Sin email no se puede invitar a la app">App: sin email</span>'} ${inv}</div>${dl ? `<dl>${dl}</dl>` : ""}</div>`;
  }
  function editGuardian(g) {
    const el = $("#ff-editor");
    const v = (k) => esc(g[k] ?? "");
    el.innerHTML = `<div class="panel"><h2>${g.id ? "Editar tutor" : "Nuevo tutor"}</h2>
      <div class="row"><label>DNI (primero: si ya está cargado, avisa) <input id="g-dni" value="${v("dni")}" inputmode="numeric" maxlength="12"></label></div>
      <div class="row"><label>Apellido <input id="g-last" value="${v("last_name")}" maxlength="80"></label><label>Nombre <input id="g-first" value="${v("first_name")}" maxlength="80"></label>
        <label>Vínculo <input id="g-rel" list="g-rels" value="${v("relation") || "Madre"}" maxlength="40"><datalist id="g-rels"><option>Madre</option><option>Padre</option><option>Tutor/a</option><option>Abuela</option><option>Abuelo</option></datalist></label></div>
      <div class="row"><label>Email <input id="g-email" type="email" value="${v("email")}"></label></div>
      <div class="row"><label>Teléfono <input id="g-phone" value="${v("phone")}" maxlength="40"></label><label>Otro teléfono <input id="g-phone2" value="${v("phone2")}" maxlength="40"></label></div>
      <div class="row"><label>Dirección <input id="g-addr" value="${v("address")}" maxlength="200"></label><label>Ciudad <input id="g-city" value="${v("city")}" maxlength="80"></label><label>Código postal <input id="g-zip" value="${v("postal_code")}" maxlength="12"></label></div>
      <div class="row"><label>Nacionalidad <input id="g-nat" value="${v("nationality")}" maxlength="60"></label><label>Ocupación <input id="g-occ" value="${v("occupation")}" maxlength="80"></label><label>Empresa <input id="g-comp" value="${v("company")}" maxlength="80"></label></div>
      <div class="row"><label class="check"><input type="checkbox" id="g-rep" ${g.receives_reports ? "checked" : ""}> Recibe informes</label>
        <label class="check"><input type="checkbox" id="g-em" ${g.emergency ? "checked" : ""}> Contacto de emergencia</label>
        <label class="check"><input type="checkbox" id="g-pick" ${g.can_pick_up ? "checked" : ""}> Puede retirar al alumno</label></div>
      <label>Notas <textarea id="g-notes" rows="2" maxlength="1000">${v("notes")}</textarea></label>
      <div class="toolbar"><button class="primary" id="g-save">Guardar</button>${g.id ? `<button class="danger" id="g-del">Eliminar tutor</button>` : ""}<div class="spacer"></div><button id="g-cancel">Cancelar</button></div></div>`;
    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    $("#g-cancel").onclick = () => (el.innerHTML = "");
    $("#g-dni").onchange = (e) => {
      const dni = e.target.value.replace(/\D/g, ""), other = dni && famData.guardians.find((x) => x.dni === dni && x.id !== g.id);
      if (other) toast(`Ese DNI ya es de ${other.last_name}, ${other.first_name} (familia ${famData.families.find((f) => f.id === other.family_id)?.name ?? ""}). Usá "Sumar a una familia existente" en vez de cargarlo de nuevo.`, true);
    };
    $("#g-save").onclick = () => run(async () => {
      const row = { family_id: g.family_id, last_name: $("#g-last").value.trim(), first_name: $("#g-first").value.trim(), relation: $("#g-rel").value.trim() || "Tutor/a",
        dni: $("#g-dni").value.replace(/\D/g, "") || null, email: $("#g-email").value.trim().toLowerCase() || null, phone: $("#g-phone").value.trim() || null,
        phone2: $("#g-phone2").value.trim() || null, address: $("#g-addr").value.trim() || null, receives_reports: $("#g-rep").checked,
        city: $("#g-city").value.trim() || null, postal_code: $("#g-zip").value.trim() || null, nationality: $("#g-nat").value.trim() || null,
        occupation: $("#g-occ").value.trim() || null, company: $("#g-comp").value.trim() || null,
        emergency: $("#g-em").checked, can_pick_up: $("#g-pick").checked, notes: $("#g-notes").value.trim() || null };
      if (!row.last_name || !row.first_name) return toast("Completá apellido y nombre.", true);
      if (row.dni && !/^\d{6,9}$/.test(row.dni)) return toast("El DNI tiene que tener entre 6 y 9 números.", true);
      if (row.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) return toast("El email no es válido.", true);
      const res = g.id ? await fa().from("guardians").update(row).eq("id", g.id) : await fa().from("guardians").insert(row);
      if (res.error && /guardians_dni|duplicate/i.test(res.error.message)) return toast("Ya hay otro tutor con ese DNI. Buscalo y sumá el alumno a esa familia.", true);
      check(res); toast("Tutor guardado"); renderFam();
    });
    $("#g-del")?.addEventListener("click", () => run(async () => {
      if (!confirm(`¿Eliminar a ${g.last_name}, ${g.first_name}? No se puede deshacer.`)) return;
      check(await fa().from("guardians").delete().eq("id", g.id)); toast("Tutor eliminado"); renderFam();
    }));
  }
  function pickFamily(sid) {
    const el = $("#ff-editor");
    const kids = (fid) => famData.links.filter((l) => l.family_id === fid).map((l) => famData.all.find((x) => x.id === l.student_id)?.full_name).filter(Boolean);
    el.innerHTML = `<div class="panel"><h2>Sumar a una familia existente</h2>
      <label>Buscar por apellido de la familia, de un tutor o de un hermano <input id="pf-q" placeholder="Escribí al menos 2 letras"></label>
      <div id="pf-res"></div><button id="pf-cancel">Cancelar</button></div>`;
    const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    $("#pf-q").oninput = (e) => {
      const q = norm(e.target.value.trim());
      if (q.length < 2) return ($("#pf-res").innerHTML = "");
      const hits = famData.families.filter((f) => !famData.links.some((l) => l.family_id === f.id && l.student_id === sid)
        && (norm(f.name).includes(q) || famData.guardians.some((g) => g.family_id === f.id && norm(g.last_name + " " + g.first_name).includes(q)) || kids(f.id).some((k) => norm(k).includes(q)))).slice(0, 15);
      $("#pf-res").innerHTML = hits.length ? `<div class="table-wrap"><table><tbody>${hits.map((f) => `<tr><td><b>${esc(f.name)}</b><br><span class="hint">Tutores: ${esc(famData.guardians.filter((g) => g.family_id === f.id).map((g) => g.first_name + " " + g.last_name).join(", ") || "—")} · Hijos: ${esc(kids(f.id).join(", "))}</span></td><td class="num"><button data-pick="${f.id}">Sumar</button></td></tr>`).join("")}</tbody></table></div>` : `<p class="hint">Sin resultados.</p>`;
      $$("[data-pick]").forEach((b) => (b.onclick = () => run(async () => { check(await fa().from("family_students").insert({ family_id: b.dataset.pick, student_id: sid })); toast("Alumno sumado a la familia"); renderFam(); })));
    };
    $("#pf-cancel").onclick = () => (el.innerHTML = "");
    $("#pf-q").focus();
  }

  // ============================================================
  // App familias: quién tiene cuenta, invitaciones (Dirección y Preceptoría)
  // ============================================================
  async function renderAppFamilias() {
    await Promise.all([loadFamilies(), allStudents()]);
    cache.settings = null;
    const [acc, queue, cfg] = await Promise.all([
      fa().rpc("guardian_access", { p_guardian_ids: null }).then(check),
      fetchAll(() => fa().from("invites").select("*").in("status", ["pending", "sending", "failed"]).order("queued_at")),
      settings(),
    ]);
    const A = Object.fromEntries((acc ?? []).map((a) => [a.guardian_id, a]));
    const state = (g) => { const a = A[g.id]; if (!g.email) return "noemail"; if (a?.user_id && a.last_sign_in_at) return "active";
      if (["pending", "sending"].includes(a?.invite_status)) return "queued"; if (a?.invite_status === "failed") return "failed"; if (a?.user_id) return "invited"; return "none"; };
    const coursesOf = (g) => [...new Set(famData.links.filter((l) => l.family_id === g.family_id).map((l) => famData.all.find((s) => s.id === l.student_id)?.course_id).filter(Boolean))];
    const count = (list, k) => list.filter((g) => state(g) === k).length;
    const G = famData.guardians;
    const missing = (list) => list.filter((g) => state(g) === "none");
    const pend = queue.filter((q) => q.status !== "failed"), fail = queue.filter((q) => q.status === "failed");
    box().innerHTML = `
      <div class="panel"><h2>App de familias</h2>
        <p class="hint">Cada padre o tutor con email recibe una invitación para entrar con su usuario y ver a sus hijos: asistencia e informes aprobados. Las invitaciones salen de a tandas (máximo ${cfg.invite_hourly_limit} por hora, por el límite del mail del login).</p>
        <div class="stats"><span><b>${count(G, "active")}</b> ya entraron</span><span><b>${count(G, "invited")}</b> invitados que todavía no entraron</span>
          <span><b>${count(G, "queued")}</b> en la cola</span><span><b>${count(G, "none")}</b> sin invitar</span><span><b>${count(G, "noemail")}</b> sin email</span><span><b class="${fail.length ? "low" : ""}">${count(G, "failed")}</b> con error</span></div>
        <div class="toolbar"><button class="primary" id="ap-all" ${missing(G).length ? "" : "disabled"}>Invitar a todos los que faltan (${missing(G).length})</button>
          <button id="ap-process" ${pend.length ? "" : "disabled"}>Enviar la cola ahora (${pend.length})</button>
          ${isDir() ? `<label>Máximo por hora <input type="number" id="ap-limit" min="1" max="1000" value="${cfg.invite_hourly_limit}" style="width:6rem"></label><button id="ap-limit-save">Guardar</button>` : ""}</div>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Curso</th><th class="num">Tutores con email</th><th class="num">Entraron</th><th class="num">Invitados sin entrar</th><th class="num">Sin invitar</th><th class="num">Sin email</th><th></th></tr></thead>
        <tbody>${S.courses.map((c) => { const list = G.filter((g) => coursesOf(g).includes(c.id)); const m = missing(list);
          return `<tr><td class="name">${esc(c.name)}</td><td class="num">${list.filter((g) => g.email).length}</td><td class="num">${count(list, "active")}</td><td class="num">${count(list, "invited")}</td>
            <td class="num">${m.length}</td><td class="num">${count(list, "noemail")}</td><td class="num">${m.length ? `<button data-inv-course="${c.id}">Invitar (${m.length})</button>` : ""}</td></tr>`; }).join("")}</tbody></table></div>
      <p class="hint">Un tutor puede figurar en más de un curso (hermanos): se lo invita una sola vez.</p>
      ${fail.length ? `<div class="panel" style="margin-top:1rem"><h2>Invitaciones con error</h2><div class="table-wrap"><table><tbody>${fail.map((q) => `<tr><td>${esc(q.email)}</td><td class="hint">${esc(q.last_error)}</td></tr>`).join("")}</tbody></table></div>
        <div class="toolbar" style="margin-top:.5rem"><button id="ap-retry">Reintentar</button><button id="ap-cancel">Descartar</button><span class="hint">Si el error es por el email, corregilo en la ficha de la familia y volvé a invitar.</span></div></div>` : ""}`;
    $("#ap-all").onclick = () => run(async () => {
      const ids = missing(G).map((g) => g.id);
      if (!confirm(`Se invita a ${ids.length} tutores a la app. Salen de a ${cfg.invite_hourly_limit} por hora. ¿Seguir?`)) return;
      await queueInvites(ids); renderFam();
    });
    $$("[data-inv-course]").forEach((b) => (b.onclick = () => run(async () => {
      const ids = missing(G.filter((g) => coursesOf(g).includes(b.dataset.invCourse))).map((g) => g.id);
      await queueInvites(ids); renderFam();
    })));
    $("#ap-process").onclick = () => run(async () => { const p = await inviteCall(); toast(`Enviadas ${p.sent}${p.failed ? ` · ${p.failed} con error` : ""} · ${p.pending} en la cola${p.note ? " · " + p.note : ""}`, !!p.failed); renderFam(); });
    $("#ap-limit-save")?.addEventListener("click", () => run(async () => { check(await fa().from("settings").update({ invite_hourly_limit: Number($("#ap-limit").value) }).eq("id", 1)); toast("Guardado"); renderFam(); }));
    $("#ap-retry")?.addEventListener("click", () => run(async () => { const n = check(await fa().rpc("retry_invites", { p_ids: fail.map((q) => q.id) })); toast(`${n} vuelven a la cola`); renderFam(); }));
    $("#ap-cancel")?.addEventListener("click", () => run(async () => { const n = check(await fa().rpc("cancel_invites", { p_ids: fail.map((q) => q.id) })); toast(`${n} descartadas`); renderFam(); }));
  }

  // Docentes y Consulta: contactos de sus cursos (nombre, vínculo y teléfono).
  // Diseño A: una tarjeta por alumno con sus responsables; el teléfono se toca para llamar.
  async function renderContactos() {
    if (!F.course) return (box().innerHTML = `<div class="empty">No tenés cursos asignados.</div>`);
    const [st, cc] = await Promise.all([students(F.course), fa().rpc("course_contacts", { p_course: F.course }).then(check)]);
    const by = {}; (cc ?? []).forEach((c) => (by[c.student_id] ??= []).push(c));
    // Primero quien es contacto de emergencia.
    Object.values(by).forEach((g) => g.sort((x, y) => (y.emergency ? 1 : 0) - (x.emergency ? 1 : 0)));
    const fold = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const ini = (n) => String(n ?? "").replace(",", "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
    const tel = (p) => p ? `<a class="ct-tel" href="tel:${esc(String(p).replace(/[^\d+]/g, ""))}" title="Llamar al ${esc(p)}">${esc(p)}</a>` : "";
    const person = (c) => `<div class="ct-person">
        <div><div class="ct-pname"><b>${esc(c.full_name)}</b><span>${esc(c.relation ?? "")}</span></div>
          <div class="ct-tags">${c.emergency ? '<em class="ct-tag em">Emergencia</em>' : ""}${c.can_pick_up ? '<em class="ct-tag pk">Puede retirar</em>' : ""}</div></div>
        <div class="ct-phones">${tel(c.phone) || '<span class="ct-none">Sin teléfono</span>'}${c.phone2 ? tel(c.phone2) : ""}</div></div>`;
    const card = (s) => { const g = by[s.id] ?? [];
      return `<article class="ct-card" data-q="${esc(fold(s.full_name + " " + g.map((c) => c.full_name).join(" ")))}">
        <header><span class="ct-av">${esc(ini(s.full_name))}</span><h3>${esc(s.full_name)}</h3></header>
        ${g.length ? g.map(person).join("") : '<p class="ct-none">Sin datos cargados</p>'}</article>`; };
    const missing = st.filter((s) => !(by[s.id] ?? []).length).length;
    box().innerHTML = `<div class="ct-wrap"><div class="ct-bar">${courseSelect("fc-course", F.course)}
        <label class="ct-search"><input id="fc-q" placeholder="Buscar alumno o responsable" autocomplete="off"></label>
        <span class="ct-count">${st.length} alumnos${missing ? ` · ${missing} sin datos` : ""}</span></div>
      <p class="ct-note">Para urgencias: tocá un teléfono para llamar. El resto de los datos de las familias los tiene Preceptoría.</p>
      <div class="ct-grid">${st.map(card).join("") || '<div class="empty">No hay alumnos en este curso.</div>'}</div>
      <p class="empty ct-nohit" hidden>Nadie coincide con la búsqueda.</p></div>`;
    $("#fc-course").onchange = (e) => { F.course = e.target.value; renderFam(); };
    $("#fc-q").oninput = (e) => {
      const q = fold(e.target.value).split(/[^a-z0-9ñ]+/).filter(Boolean); let n = 0;
      $$(".ct-card").forEach((c) => { const ok = q.every((w) => c.dataset.q.includes(w)); c.hidden = !ok; n += ok; });
      $(".ct-nohit").hidden = !!n;
    };
  }

  // ============================================================
  // Importar desde Excel
  // ============================================================
  const COLS = [
    ["student", "Alumno (Apellido, Nombre)", ["alumno", "alumno (apellido, nombre)", "alumno apellido nombre", "estudiante"]],
    ["course", "Curso", ["curso", "division", "grado"]],
    ["relation", "Vínculo", ["vinculo", "parentesco", "relacion"]],
    ["last_name", "Apellido tutor", ["apellido tutor", "apellido", "apellido del tutor"]],
    ["first_name", "Nombre tutor", ["nombre tutor", "nombre", "nombre del tutor", "nombres"]],
    ["dni", "DNI", ["dni", "documento", "dni tutor"]],
    ["email", "Email", ["email", "mail", "correo", "e-mail"]],
    ["phone", "Teléfono", ["telefono", "celular", "tel"]],
    ["phone2", "Otro teléfono", ["otro telefono", "telefono 2", "telefono alternativo"]],
    ["address", "Dirección", ["direccion", "domicilio"]],
    ["receives_reports", "Recibe informes", ["recibe informes", "informes"]],
    ["emergency", "Emergencia", ["emergencia", "contacto de emergencia"]],
    ["can_pick_up", "Puede retirar", ["puede retirar", "retira", "autorizado a retirar"]],
  ];
  const normH = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  let xlsxReady;
  function loadXlsx() {
    xlsxReady ??= new Promise((ok, err) => {
      if (window.XLSX) return ok();
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
      s.onload = ok; s.onerror = () => { xlsxReady = null; err(new Error("No se pudo cargar el lector de Excel. Revisá la conexión.")); };
      document.head.appendChild(s);
    });
    return xlsxReady;
  }
  async function renderImport() {
    const r = F.imp;
    box().innerHTML = `
      <div class="panel"><h2>Importar padres y tutores desde Excel</h2>
        <p class="hint">Una fila por tutor y por alumno (si un tutor tiene dos hijos, va en dos filas). Nada se guarda hasta que confirmes la vista previa.
          Volver a importar el mismo archivo actualiza los datos, no duplica.</p>
        <div class="toolbar"><label>Archivo (.xlsx, .xls o .csv) <input type="file" id="imp-file" accept=".xlsx,.xls,.csv"></label>
          <button id="imp-tpl">Descargar plantilla</button></div>
        <p class="hint">Columnas: ${COLS.map((c) => c[1]).join(" · ")}. "Recibe informes", "Emergencia" y "Puede retirar": Sí o No. El DNI se guarda solo con números.</p>
      </div>
      ${r ? importResult(r) : ""}`;
    $("#imp-tpl").onclick = () => run(async () => {
      await loadXlsx();
      const ws = XLSX.utils.aoa_to_sheet([COLS.map((c) => c[1]), ["Pérez, Juan", "J1A", "Madre", "Gómez", "María", "28456112", "maria@ejemplo.com", "11 5555-0101", "", "Calle 123", "Sí", "Sí", "Sí"]]);
      ws["!cols"] = COLS.map((c) => ({ wch: Math.max(14, c[1].length + 2) }));
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Familias");
      XLSX.writeFile(wb, "plantilla_familias.xlsx");
    });
    $("#imp-file").onchange = (e) => run(async () => {
      const file = e.target.files[0]; if (!file) return;
      await loadXlsx();
      // Un CSV puede venir en UTF-8 o en el formato de Excel en Windows (acentos en latin-1): se prueba UTF-8 primero.
      const buf = await file.arrayBuffer();
      let wb;
      if (/\.csv$/i.test(file.name)) {
        let text; try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { text = new TextDecoder("windows-1252").decode(buf); }
        wb = XLSX.read(text.replace(/^﻿/, ""), { type: "string" });
      } else wb = XLSX.read(buf, { type: "array" });
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
      const hi = aoa.findIndex((row) => row.some((c) => ["alumno", "curso"].includes(normH(c).split(" (")[0])));
      if (hi < 0) throw new Error("No encontré la fila de títulos (tiene que tener al menos las columnas Alumno y Curso).");
      const head = aoa[hi].map(normH);
      const idx = Object.fromEntries(COLS.map(([k, , al]) => [k, head.findIndex((h) => al.includes(h) || al.includes(h.split(" (")[0]))]));
      const missing = COLS.filter(([k]) => ["student", "course", "last_name", "first_name"].includes(k) && idx[k] < 0).map((c) => c[1]);
      if (missing.length) throw new Error("Faltan columnas: " + missing.join(", "));
      const rows = aoa.slice(hi + 1).map((row, i) => ({ row: hi + i + 2, ...Object.fromEntries(COLS.map(([k]) => [k, idx[k] >= 0 ? String(row[idx[k]] ?? "").trim() : ""])) }))
        .filter((x) => x.student || x.last_name || x.first_name);
      if (!rows.length) throw new Error("El archivo no tiene filas con datos.");
      const res = check(await fa().rpc("import_guardians", { p_rows: rows, p_dry_run: true }));
      F.imp = { file: file.name, rows, res, done: false };
      renderImport();
    });
    if (r && !r.done) {
      $("#imp-go")?.addEventListener("click", () => run(async () => {
        const bad = new Set(r.res.rows.filter((x) => x.status === "error").map((x) => x.row));
        const good = r.rows.filter((x) => !bad.has(x.row));
        const res = check(await fa().rpc("import_guardians", { p_rows: good, p_dry_run: false }));
        F.imp = { ...r, res: { ...res, errors: r.res.errors, rows: [...res.rows, ...r.res.rows.filter((x) => x.status === "error")] }, done: true };
        toast(`Importación lista: ${res.new} tutores nuevos, ${res.updated} actualizados`);
        renderImport();
      }));
      $("#imp-cancel")?.addEventListener("click", () => { F.imp = null; renderImport(); });
    }
    $("#imp-err")?.addEventListener("click", () => {
      const byRow = Object.fromEntries(r.rows.map((x) => [x.row, x]));
      const lines = [["Fila", "Error", ...COLS.map((c) => c[1])], ...r.res.rows.filter((x) => x.status === "error").map((x) => [x.row, x.message, ...COLS.map(([k]) => byRow[x.row]?.[k] ?? "")])];
      const csv = "﻿" + lines.map((l) => l.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "errores_importacion.csv"; a.click();
    });
  }
  function importResult(r) {
    const res = r.res, rows = [...res.rows].sort((a, b) => (a.status === "error") === (b.status === "error") ? a.row - b.row : a.status === "error" ? -1 : 1);
    const byRow = Object.fromEntries(r.rows.map((x) => [x.row, x]));
    const label = { new: ["edit", "Nuevo"], update: ["info", "Actualiza"], error: ["alert", "Error"] };
    return `<div class="panel"><h2>${r.done ? "Resultado" : "Vista previa"} · ${esc(r.file)}</h2>
      <div class="stats"><span><b>${res.new}</b> tutores nuevos</span><span><b>${res.updated}</b> ya cargados (se actualizan)</span><span><b>${res.new_families}</b> familias nuevas</span><span><b class="${res.errors ? "low" : ""}">${res.errors}</b> filas con error</span></div>
      ${r.done ? `<p class="banner-info">Se guardaron las filas válidas.${res.errors ? " Las filas con error no se importaron: corregilas en el Excel y volvé a importarlo." : ""}</p>` : ""}
      <div class="table-wrap fam-imp"><table><thead><tr><th>Fila</th><th>Alumno</th><th>Curso</th><th>Tutor</th><th>Resultado</th></tr></thead>
      <tbody>${rows.map((x) => { const o = byRow[x.row] ?? {}; const [c, l] = label[x.status] ?? ["", x.status]; return `<tr class="${x.status === "error" ? "err" : ""}"><td class="idx">${x.row}</td><td>${esc(o.student)}</td><td>${esc(o.course)}</td>
        <td>${esc(o.last_name)}, ${esc(o.first_name)} <span class="muted">${esc(o.relation)}</span></td><td><span class="chip ${c}">${l}</span> ${esc(x.message)}</td></tr>`; }).join("")}</tbody></table></div>
      <div class="toolbar" style="margin-top:.8rem">${res.errors ? `<button id="imp-err">Descargar errores (Excel)</button>` : ""}<div class="spacer"></div>
        ${r.done ? "" : `<button id="imp-cancel">Cancelar</button><button class="primary" id="imp-go" ${res.new + res.updated ? "" : "disabled"}>Importar ${res.new + res.updated} filas válidas</button>`}</div></div>`;
  }

  // ============================================================
  // Informes mensuales
  // ============================================================
  async function renderInformes() {
    if (F.repOpen) return renderReportView();
    if (!F.course) return (box().innerHTML = `<div class="empty">No tenés cursos asignados.</div>`);
    if ((F.dept ?? "en") === "en" && S.courses.find((c) => c.id === F.course)?.stage === "jardin")
      return (box().innerHTML = `<div class="toolbar">${courseSelect("fr-course", F.course)}</div><div class="empty">Jardín no tiene informe mensual de Inglés: es solo del Departamento de Castellano (tarjeta Familias y Asistencia).</div>`,
        $("#fr-course").onchange = (e) => { F.course = e.target.value; renderFam(); });
    const m = F.repMonth, dir = isDir(), teacher = canEdit(F.course) && !dir, staff = isStaff();
    const st = await students(F.course);
    const [reps, cfg, att] = await Promise.all([
      st.length ? fetchAll(() => fa().from("monthly_reports").select("*").in("student_id", st.map((s) => s.id)).eq("month", m).eq("department", F.dept ?? "en")) : [],
      settings(), yearAttendance(st.map((s) => s.id), m),
    ]);
    const R = Object.fromEntries(reps.map((r) => [r.student_id, r]));
    // Envío a la familia por el sistema de mensajes (Dirección y Preceptoría).
    const RC = {};
    if (staff && st.length) {
      const links = await fetchAll(() => fa().from("family_students").select("*").in("student_id", st.map((s) => s.id)));
      links.forEach((l) => (RC[l.student_id] = (RC[l.student_id] ?? 0) + 1));
    }
    const shareCell = (s) => {
      const r = R[s.id];
      if (!r || r.status !== "Approved") return '<span class="muted">—</span>';
      if (r.shared_at) return `<span class="chip ok">Enviado · ${fmtTs(r.shared_at)}</span>`;
      return RC[s.id] ? '<span class="muted">Sin enviar</span>' : '<span class="chip warn" title="El alumno no tiene familia cargada">Sin familia</span>';
    };
    const unsent = st.filter((s) => R[s.id]?.status === "Approved" && !R[s.id].shared_at && RC[s.id]);
    const mTot = (sid) => att.filter((r) => r.student_id === sid && r.date >= m && r.date <= monthEnd(m)).reduce((a, r) => a + weight(cfg, r.status), 0);
    const count = (k) => st.filter((s) => (R[s.id]?.status ?? "Draft") === k).length;
    const canWrite = dir || teacher;
    box().innerHTML = `
      <div class="toolbar">${courseSelect("fr-course", F.course)}
        <label>Mes <input type="month" id="fr-month" value="${m.slice(0, 7)}"></label><div class="spacer"></div>
        ${teacher ? `<button class="primary" id="fr-present">Presentar todos los que tienen comentario</button>` : ""}
        ${dir ? `<button class="primary" id="fr-approve" ${count("Under review") ? "" : "disabled"}>Aprobar todos los en revisión (${count("Under review")})</button>` : ""}
        ${count("Approved") ? `<button id="fr-print">Imprimir aprobados del curso</button>` : ""}
        ${staff && unsent.length ? `<button class="primary" id="fr-share">Enviar los aprobados a las familias (${unsent.length})</button>` : ""}</div>
      <div class="stats"><span><b>${monthName(m)}</b> · ${esc(courseName(F.course))} · ${F.dept === "es" ? "Departamento de Castellano" : "English Department"}</span>${Object.entries(REP).map(([k, l]) => `<span class="chip ${REP_CLS[k]}">${count(k)} ${l.toLowerCase()}</span>`).join("")}</div>
      <p class="hint">${dir ? "Revisá cada informe y aprobalo u observalo, igual que el Daily Plan. Al aprobar se guarda una foto de notas y asistencia."
        : teacher ? "Escribí el comentario de cada alumno (se guarda solo) y presentalo. Si cambiás un informe aprobado, vuelve a revisión."
        : staff ? "Preceptoría ve los informes aprobados para imprimirlos y marcarlos como entregados." : "Solo lectura."}</p>
      <div class="table-wrap"><table class="fam-rep"><thead><tr><th>Alumno</th><th>Estado</th><th>Comentario de la docente</th><th class="num">Faltas mes</th>${staff ? "<th>Enviado a la familia</th>" : ""}<th></th></tr></thead>
      <tbody>${st.map((s) => { const r = R[s.id], status = r?.status ?? "Draft"; return `<tr data-sid="${s.id}">
        <td class="name">${esc(s.full_name)}</td>
        <td><span class="chip ${REP_CLS[status]}">${REP[status]}</span>${r?.review_comment && status === "Changes requested" ? `<div class="hint">Dirección: “${esc(r.review_comment)}”</div>` : ""}
          ${r?.delivered_at ? `<div class="hint">Entregado ${fmtTs(r.delivered_at)}</div>` : ""}</td>
        <td>${canWrite ? `<textarea data-comment data-draft="rep:${m}:${s.id}" rows="2" maxlength="3000" placeholder="Comentario del mes…">${esc(r?.comment)}</textarea>` : esc(r?.comment) || '<span class="muted">—</span>'}</td>
        <td class="num">${num(mTot(s.id))}</td>
        ${staff ? `<td>${shareCell(s)}</td>` : ""}
        <td class="row-actions">
          ${staff && !dir && status !== "Approved" ? "" : `<button data-view>Ver</button>`}
          ${teacher && ["Draft", "Changes requested"].includes(status) ? `<button data-present>Presentar</button>` : ""}
          ${dir && status === "Under review" ? `<button class="primary" data-approve>Aprobar</button><button data-observe>Observar</button>` : ""}
          ${dir && status === "Approved" ? `<button data-observe>Observar</button>` : ""}
          ${staff && status === "Approved" && RC[s.id] ? (r.shared_at ? `<button data-share="resend">Reenviar</button>` : `<button data-share="send">Enviar a la familia</button>`) : ""}
          ${staff && status === "Approved" ? `<label class="check"><input type="checkbox" data-delivered ${r.delivered_at ? "checked" : ""}> Entregado</label>` : ""}
        </td></tr>`; }).join("")}</tbody></table></div>`;
    $("#fr-course").onchange = (e) => { F.course = e.target.value; renderFam(); };
    $("#fr-month").onchange = (e) => { if (e.target.value) { F.repMonth = e.target.value + "-01"; renderFam(); } };
    const save = async (sid, patch) => {
      const r = R[sid];
      return r ? check(await fa().from("monthly_reports").update(patch).eq("id", r.id).select().single())
        : check(await fa().from("monthly_reports").insert({ student_id: sid, month: m, department: F.dept ?? "en", ...patch }).select().single());
    };
    $$("tr[data-sid]", box()).forEach((tr) => {
      const sid = tr.dataset.sid, r = R[sid];
      const ta = $("[data-comment]", tr);
      if (ta) ta.onchange = () => run(async () => {
        if (r?.status === "Approved" && !dir && !confirm("Este informe ya está aprobado. Si lo cambiás, vuelve a revisión de Dirección. ¿Seguir?")) { ta.value = r.comment ?? ""; return; }
        R[sid] = await save(sid, { comment: ta.value.trim() || null }); window.NXNET?.clearDraft("rep:" + m + ":" + sid); toast("Comentario guardado");
        if (r?.status === "Approved" && !dir) renderFam();
      });
      $("[data-view]", tr)?.addEventListener("click", () => { F.repOpen = sid; renderFam(); });
      $("[data-present]", tr)?.addEventListener("click", () => run(async () => {
        if (!(ta?.value.trim())) return toast("Escribí el comentario antes de presentar.", true);
        await save(sid, { comment: ta.value.trim(), status: "Under review" }); toast("Informe presentado"); renderFam();
      }));
      $("[data-approve]", tr)?.addEventListener("click", () => run(async () => { await save(sid, { status: "Approved" }); toast("Informe aprobado"); renderFam(); }));
      $("[data-observe]", tr)?.addEventListener("click", () => run(async () => {
        const c = prompt("Observación para la docente:", r?.review_comment ?? ""); if (c === null) return;
        await save(sid, { status: "Changes requested", review_comment: c.trim() || null }); toast("Informe observado"); renderFam();
      }));
      $("[data-share]", tr)?.addEventListener("click", (e) => run(async () => {
        const resend = e.target.dataset.share === "resend";
        if (resend && !confirm(`¿Volver a mandarle el informe de ${st.find((x) => x.id === sid)?.full_name} a su familia?`)) return;
        await shareReports([r.id], resend); renderFam();
      }));
      $("[data-delivered]", tr)?.addEventListener("change", (e) => run(async () => {
        check(await fa().from("monthly_reports").update({ delivered_at: e.target.checked ? new Date().toISOString() : null }).eq("id", r.id)); toast("Guardado"); renderFam();
      }));
    });
    $("#fr-present")?.addEventListener("click", () => run(async () => {
      const todo = st.filter((s) => ["Draft", "Changes requested"].includes(R[s.id]?.status ?? "Draft") && R[s.id]?.comment?.trim());
      const empty = st.filter((s) => !R[s.id]?.comment?.trim()).length;
      if (!todo.length) return toast("No hay informes con comentario para presentar.", true);
      if (!confirm(`Se presentan ${todo.length} informes.${empty ? ` ${empty} alumnos no tienen comentario y quedan en borrador.` : ""} ¿Seguir?`)) return;
      for (const s of todo) await save(s.id, { status: "Under review" });
      toast(`${todo.length} informes presentados`); renderFam();
    }));
    $("#fr-approve")?.addEventListener("click", () => run(async () => {
      const todo = st.filter((s) => R[s.id]?.status === "Under review");
      if (!confirm(`¿Aprobar ${todo.length} informes de ${courseName(F.course)}?`)) return;
      for (const s of todo) await save(s.id, { status: "Approved" });
      toast(`${todo.length} informes aprobados`); renderFam();
    }));
    $("#fr-share")?.addEventListener("click", () => run(async () => {
      if (!confirm(`Se envía el informe de ${monthName(m)} por mensaje a las familias de ${unsent.length} alumnos de ${courseName(F.course)}. ¿Seguir?`)) return;
      await shareReports(unsent.map((s) => R[s.id].id), false); renderFam();
    }));
    $("#fr-print")?.addEventListener("click", () => run(async () => {
      const ok = st.filter((s) => R[s.id]?.status === "Approved");
      printReports(ok.map((s) => ({ data: R[s.id].snapshot, rep: R[s.id] })));
    }));
  }

  // Un informe: la foto aprobada o, mientras no está aprobado, la vista previa con los datos de hoy.
  async function renderReportView() {
    const sid = F.repOpen, m = F.repMonth;
    const rep = check(await fa().from("monthly_reports").select("*").eq("student_id", sid).eq("month", m).eq("department", F.dept ?? "en").maybeSingle());
    let data = rep?.status === "Approved" ? rep.snapshot : null;
    if (!data && role() === "preceptoria") { F.repOpen = null; return renderInformes(); }
    data ??= check(await fa().rpc("report_data", { p_student: sid, p_month: m, p_dept: F.dept ?? "en" }));
    const st = await students(F.course), pos = st.findIndex((s) => s.id === sid), prev = st[pos - 1], next = st[pos + 1];
    box().innerHTML = `<div class="toolbar no-print"><button id="rv-back">← Volver a la lista</button>
      <button id="rv-prev" ${prev ? "" : "disabled"}>‹ Anterior</button><button id="rv-next" ${next ? "" : "disabled"}>Siguiente ›</button>
      <span class="chip ${REP_CLS[rep?.status ?? "Draft"]}">${REP[rep?.status ?? "Draft"]}${rep?.status === "Approved" && rep.reviewed_at ? " · " + fmtTs(rep.reviewed_at) : ""}</span>
      ${rep?.status === "Approved" ? "" : `<span class="hint">Vista previa con los datos de hoy: la versión final se guarda al aprobar.</span>`}
      <div class="spacer"></div><button id="rv-print">Imprimir</button>${isStaff() && rep?.status === "Approved" ? `<button id="rv-family">Imprimir familia (todos los hermanos)</button>` : ""}</div>
      ${reportHTML(data, rep)}`;
    $("#rv-back").onclick = () => { F.repOpen = null; renderFam(); };
    $("#rv-prev").onclick = () => { F.repOpen = prev.id; renderFam(); };
    $("#rv-next").onclick = () => { F.repOpen = next.id; renderFam(); };
    $("#rv-print").onclick = () => printReports([{ data, rep }]);
    $("#rv-family")?.addEventListener("click", () => run(async () => {
      const fams = (await fetchAll(() => fa().from("family_students").select("*").eq("student_id", sid))).map((l) => l.family_id);
      if (!fams.length) return toast("Este alumno no tiene familia cargada: se imprime solo su informe.", true), printReports([{ data, rep }]);
      const kids = [...new Set((await fetchAll(() => fa().from("family_students").select("*").in("family_id", fams))).map((l) => l.student_id))];
      const reps = await fetchAll(() => fa().from("monthly_reports").select("*").in("student_id", kids).eq("month", m).eq("department", F.dept ?? "en"));
      const ok = reps.filter((r) => r.status === "Approved");
      const missing = kids.length - ok.length;
      if (missing && !confirm(`${missing} de los ${kids.length} hermanos todavía no tienen el informe de ${monthName(m)} aprobado. ¿Imprimir los ${ok.length} aprobados?`)) return;
      printReports(ok.sort((a, b) => a.snapshot.student.full_name.localeCompare(b.snapshot.student.full_name)).map((r) => ({ data: r.snapshot, rep: r })));
    }));
  }

  function reportHTML(d, rep) {
    if (!d) return `<div class="empty">Sin datos.</div>`;
    const a = d.attendance ?? {};
    const fam = (d.families ?? []).map((f) => f.name).join(" / ");
    const gs = (d.families ?? []).flatMap((f) => f.guardians ?? []);
    const ev = d.evaluations ?? [];
    const tg = (d.term_grades ?? []).filter((t) => t.score != null);
    const sc = (e) => e.recovery_score != null ? `<s class="muted">${num(e.score)}</s> ${grade(e.recovery_score)} <span class="rec-tag">R</span>` : grade(e.score);
    const es = d.department === "es", jardin = es && d.stage === "jardin";
    const CM = { L: "Logrado", EP: "En proceso", NL: "No logrado" };
    const concept = (d.concept ?? []);
    return `<article class="mreport">
      <header class="mr-head"><div><img src="img/escudo.png" alt="" class="mr-crest"><div><h3>${es ? `Informe mensual · ${esc(monthName(d.month))}` : `Monthly Report · ${esc(monthEn(d.month))}`}</h3><div>Farmingdale College · ${es ? "Departamento de Castellano" : "English Department"}</div></div></div>
        <div class="mr-who"><b>${esc(d.student.full_name)}</b><br>${esc(d.student.course)}${fam ? `<br><small>Familia ${esc(fam)}</small>` : ""}${gs.length ? `<br><small>${esc(gs.map((g) => `${g.name} (${g.relation})`).join(" · "))}</small>` : ""}</div></header>
      ${jardin ? `<h4>Informe conceptual · ${d.term}.º trimestre</h4>
      ${concept.some((x) => x.mark) ? `<table><thead><tr><th>Área</th><th>Valoración</th><th>Observación</th></tr></thead><tbody>${concept.map((x) => `<tr><td>${esc(x.subject)}</td><td>${x.mark ? `<span class="cm cm-${x.mark}">${CM[x.mark]}</span>` : "—"}</td><td>${esc(x.comment ?? "")}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">Todavía no hay valoraciones del trimestre.</p>`}` : `
      <h4>Evaluaciones del mes</h4>
      ${ev.length ? `<table><thead><tr><th>Materia</th><th>Evaluación</th><th>Fecha</th><th class="num">Nota</th></tr></thead>
        <tbody>${ev.map((e) => `<tr><td>${esc(e.subject)}</td><td>${esc(e.name)}</td><td>${fmtDate(e.date)}</td><td class="num">${sc(e)}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">No hubo evaluaciones cargadas en el mes.</p>`}
      <h4>${es ? `Promedio parcial · ${d.term}.º trimestre` : `Promedio parcial · ${["", "1st", "2nd", "3rd"][d.term] ?? ""} Term`}</h4>
      ${tg.length ? `<table><tbody>${tg.map((t) => `<tr><td>${esc(t.subject)}</td><td class="num">${grade(t.score)}</td></tr>`).join("")}
        ${d.official_avg != null ? `<tr class="mr-official"><td><b>${es ? "Promedio general" : "Nota oficial de Inglés"}</b> <small class="muted">(parcial)</small></td><td class="num"><b>${grade(d.official_avg)}</b></td></tr>` : ""}</tbody></table>` : `<p class="muted">Todavía no hay notas del trimestre.</p>`}`}
      <h4>Asistencia</h4>
      <div class="mr-stats">
        <div><b>${a.school_days ?? 0}</b><span>días de clase</span></div>
        <div><b>${a.absent ?? 0}</b><span>ausencias${a.absent_justified ? ` (${a.absent_justified} justificada${a.absent_justified > 1 ? "s" : ""})` : ""}</span></div>
        <div><b>${a.late ?? 0}</b><span>llegadas tarde</span></div>
        <div><b>${a.early_leave ?? 0}</b><span>retiros anticipados</span></div>
        <div><b>${num(a.year_total)} / ${num(a.yearly_limit)}</b><span>faltas en el año</span></div>
      </div>
      ${rep?.comment?.trim() ? `<h4>Comentarios de la docente</h4>
      <p class="mr-comment">${esc(rep.comment).replace(/\n/g, "<br>")}</p>` : ""}
      ${rep?.status === "Approved" && rep.reviewed_at ? `<p class="mr-foot">Aprobado por Dirección el ${fmtTs(rep.reviewed_at)}</p>` : ""}
    </article>`;
  }

  // El portal de familias usa el mismo informe e impresión.
  window.famReportHTML = (d, rep) => reportHTML(d, rep);
  window.famPrintReports = (list) => printReports(list);
  async function printReports(list) {
    if (!list.length) return toast("No hay informes aprobados para imprimir.", true);
    let pb = $("#print-all");
    if (!pb) { pb = document.createElement("div"); pb.id = "print-all"; document.body.appendChild(pb); }
    pb.innerHTML = list.map((x) => `<div class="print-page">${reportHTML(x.data, x.rep)}</div>`).join("");
    document.body.classList.add("printing-all");
    const done = () => { document.body.classList.remove("printing-all"); pb.innerHTML = ""; window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    await Promise.all([...pb.querySelectorAll("img")].map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })));
    window.print();
  }

  // ============================================================
  // Ajustes: días sin clase (Dirección y Preceptoría) y cómputo de faltas (Dirección)
  // ============================================================
  // Envío automático de los informes del mes por mensaje (sin mail).
  function renderAutoPanel(cfg, dir) {
    const el = $("#mail-panel");
    el.innerHTML = `<h2>Envío automático de informes</h2>
      <p class="hint">Todo se comunica por el sistema de mensajes. Los mails que manda el sistema son la invitación de los padres para crear su usuario y, si se activa abajo, los mensajes a quienes todavía no usan la app.</p>
      <div class="row"><label class="check"><input type="checkbox" id="au-on" ${cfg.auto_send ? "checked" : ""} ${dir ? "" : "disabled"}> Enviar solos los informes aprobados del mes anterior</label>
        <label>Día del mes <input id="au-day" type="number" min="1" max="28" value="${cfg.auto_send_day}" style="max-width:6rem" ${dir ? "" : "disabled"}></label></div>
      <p class="hint">Ese día, a las 9, cada familia recibe un mensaje con el informe aprobado de su hijo (los que todavía no se enviaron). Los que se aprueben después se envían desde Informes mensuales.</p>
      <h2 style="margin-top:1.2rem">Mail a quienes no usan la app</h2>
      <div class="row"><label class="check"><input type="checkbox" id="na-on" ${cfg.noapp_mail ? "checked" : ""} ${dir ? "" : "disabled"}> Mandar por mail los mensajes y comunicados a los responsables que todavía no entraron a la app</label></div>
      <p class="hint">El mail lleva el mensaje completo y explica cómo crear la contraseña, instalar la app y responder desde ahí. Respeta las restricciones de comunicación del legajo. Sale por el proveedor de mail del colegio (tiene que estar configurado) y comparte el límite diario de ${cfg.daily_limit ?? "—"} mails.</p>
      <label>Contacto del colegio para dudas (va al pie del mail) <input id="na-contact" maxlength="200" value="${esc(cfg.school_contact ?? "")}" placeholder="Ej.: Preceptoría, preceptoria@colegio.edu.ar · (011) 4000-0000" ${dir ? "" : "disabled"}></label>
      <h2 style="margin-top:1.2rem">Revisión de mensajes con IA</h2>
      <div class="row"><label class="check"><input type="checkbox" id="ai-on" ${cfg.ai_moderation ? "checked" : ""} ${dir ? "" : "disabled"}> Revisar con IA los mensajes y marcar los violentos, irrespetuosos o de riesgo legal</label></div>
      <p class="hint">Analiza cada mensaje que se envía (de familias y del personal) con Claude Haiku 5.5 y marca los que conviene leer: faltas de respeto, agresiones, amenazas, discriminación, acoso y situaciones de riesgo legal o institucional para el colegio (demandas, cartas documento, abogados, denuncias, reclamos por accidentes, acusaciones contra el personal). El mensaje llega igual; las marcas las ve solo Dirección en Mensajes › Marcados. A la IA se le manda solo el texto y si lo escribió una familia o el colegio, sin nombres.</p>
      ${dir ? `<p class="hint" id="ai-status">Revisando la conexión con la IA…</p>
      <details class="ai-test"><summary>Probar con un texto</summary>
        <textarea id="ai-text" rows="3" maxlength="4000" placeholder="Escribí un mensaje de ejemplo para ver qué detecta"></textarea>
        <div class="row"><label class="check"><input type="radio" name="ai-from" value="familia" checked> Lo escribe una familia</label><label class="check"><input type="radio" name="ai-from" value="colegio"> Lo escribe el colegio</label>
          <button id="ai-try">Probar</button></div>
        <div id="ai-out"></div></details>` : ""}
      ${dir ? `<button class="primary" id="au-save">Guardar</button>` : ""}`;
    $("#au-save")?.addEventListener("click", () => run(async () => {
      check(await fa().from("settings").update({ auto_send: $("#au-on").checked, auto_send_day: Number($("#au-day").value),
        noapp_mail: $("#na-on").checked, school_contact: $("#na-contact").value.trim() || null, ai_moderation: $("#ai-on").checked }).eq("id", 1));
      cache.settings = null; toast("Guardado");
    }));
    if (!dir) return;
    const ai = (body) => sb.functions.invoke("moderate-messages", { body }).then(({ data, error }) => {
      if (error) return error.context?.json?.().then((j) => { throw new Error(j?.error ?? error.message); }, () => { throw new Error(error.message); });
      return data;
    });
    ai({ action: "status" }).then((r) => {
      const st = $("#ai-status"); if (!st) return;
      st.innerHTML = r?.configured ? `✓ Conectada a la IA (${esc(r.model)}).` : `<b>Falta cargar la clave de la API de Claude</b> en Supabase (Edge Functions → Secrets → ANTHROPIC_API_KEY). Hasta entonces no se analiza nada.`;
    }, () => { const st = $("#ai-status"); if (st) st.innerHTML = "<b>Todavía no está instalada la función de la IA.</b>"; });
    $("#ai-try").onclick = () => run(async () => {
      const text = $("#ai-text").value.trim(); if (!text) return toast("Escribí un texto para probar.", true);
      $("#ai-out").innerHTML = `<p class="hint">Analizando…</p>`;
      const r = (await ai({ action: "test", text, from: $("input[name=ai-from]:checked").value })).result;
      $("#ai-out").innerHTML = r.revisar
        ? `<p class="ai-res bad"><b>Lo marcaría: ${esc(FLAG_CAT[r.categoria] ?? r.categoria)} · gravedad ${esc(r.gravedad)}.</b> ${esc(r.motivo)}</p>`
        : `<p class="ai-res ok"><b>No lo marcaría.</b> ${esc(r.motivo)}</p>`;
    });
  }
  const FLAG_CAT = { falta_de_respeto: "Falta de respeto", agresion: "Agresión", amenaza: "Amenaza", discriminacion: "Discriminación", acoso: "Acoso", riesgo_legal: "Riesgo legal o institucional", otro: "Otro" };

  async function renderAjustes() {
    cache.settings = null; cache.daysOff = null;
    const [cfg, off] = await Promise.all([settings(), daysOff()]);
    const dir = isDir();
    const y = F.date.slice(0, 4);
    const dis = dir ? "" : "disabled";
    const tr = (n) => `<div class="row"><b style="min-width:8rem">${["", "1.er", "2.º", "3.er"][n]} trimestre</b><label>Desde <input type="date" id="cy-t${n}s" value="${cfg[`t${n}_start`] ?? ""}" ${dis}></label><label>Hasta <input type="date" id="cy-t${n}e" value="${cfg[`t${n}_end`] ?? ""}" ${dis}></label></div>`;
    box().innerHTML = `
      <div class="panel"><h2>Ciclo lectivo y trimestres</h2>
        <p class="hint">${dir ? "Solo Dirección puede cambiarlo." : "Lo define Dirección."} Con estas fechas Inicio muestra el trimestre en curso o el receso, y Evaluación abre en el trimestre actual. El año aparece en el menú, los boletines y las exportaciones.</p>
        <div class="row"><label>Ciclo lectivo <input id="cy-year" type="number" min="2020" max="2100" value="${cfg.school_year ?? window.CAL?.year ?? ""}" style="max-width:7rem" ${dis}></label></div>
        ${tr(1)}${tr(2)}${tr(3)}
        ${dir ? `<button class="primary" id="cy-save">Guardar</button>` : ""}
      </div>
      <div class="fam-grid two">
        <div class="panel"><h2>Días sin clase</h2>
          <p class="hint">Feriados, jornadas y vacaciones. No se carga asistencia y no cuentan como días de clase.</p>
          <div class="row"><label>Desde <input type="date" id="do-from"></label><label>Hasta (opcional) <input type="date" id="do-to"></label></div>
          <div class="row"><label>Motivo <input id="do-reason" maxlength="120" placeholder="Ej.: Feriado · Día de la Bandera"></label></div>
          <button class="primary" id="do-add">Agregar</button>
          <div class="table-wrap" style="margin-top:.8rem"><table><tbody>${Object.entries(off).filter(([d]) => d.startsWith(y)).map(([d, r]) => `<tr><td class="nowrap">${fmtDate(d)}</td><td>${esc(r)}</td><td class="num"><button class="link" data-deloff="${d}">Quitar</button></td></tr>`).join("") || `<tr><td class="muted">Sin días cargados en ${y}.</td></tr>`}</tbody></table></div>
        </div>
        <div class="panel"><h2>Cómputo de faltas</h2>
          <p class="hint">${dir ? "Solo Dirección puede cambiarlo." : "Lo define Dirección."} Un ausente vale 1 falta.</p>
          <div class="row"><label>Llegada tarde vale <input id="st-late" type="number" step="0.25" min="0" max="1" value="${cfg.late_weight}" ${dir ? "" : "disabled"}></label>
            <label>Retiro anticipado vale <input id="st-early" type="number" step="0.25" min="0" max="1" value="${cfg.early_weight}" ${dir ? "" : "disabled"}></label></div>
          <div class="row"><label>Límite de faltas por año <input id="st-limit" type="number" step="1" min="1" value="${cfg.yearly_limit}" ${dir ? "" : "disabled"}></label>
            <label>Avisar al llegar al (%) <input id="st-warn" type="number" step="5" min="1" max="100" value="${cfg.warn_pct}" ${dir ? "" : "disabled"}></label></div>
          ${dir ? `<button class="primary" id="st-save">Guardar</button>` : ""}
        </div>
      </div>
      ${dir && sectionOn("fam_fam") ? '<div class="panel" id="lg-doctypes"></div>' : ""}
      <div class="panel" id="mail-panel"></div>`;
    renderAutoPanel(cfg, dir);
    if ($("#lg-doctypes")) run(() => window.LEG.settings($("#lg-doctypes")));
    $("#do-add").onclick = () => run(async () => {
      const from = $("#do-from").value, to = $("#do-to").value || from, reason = $("#do-reason").value.trim();
      if (!from || !reason) return toast("Elegí la fecha y escribí el motivo.", true);
      if (to < from) return toast("La fecha final es anterior a la inicial.", true);
      const rows = []; for (let d = from; d <= to; d = addDays(d, 1)) if (!isWeekend(d)) rows.push({ date: d, reason });
      if (rows.length > 60) return toast("Máximo 60 días por vez.", true);
      if (rows.length) check(await fa().from("days_off").upsert(rows));
      toast(`${rows.length} días sin clase agregados`); renderFam();
    });
    $("#cy-save")?.addEventListener("click", () => run(async () => {
      const year = Number($("#cy-year").value), row = { school_year: year };
      if (!(year >= 2020 && year <= 2100)) return toast("Revisá el año del ciclo.", true);
      for (const n of [1, 2, 3]) {
        const a = $(`#cy-t${n}s`).value || null, b = $(`#cy-t${n}e`).value || null;
        if (!a !== !b) return toast(`Completá las dos fechas del ${n}.º trimestre (o dejá las dos vacías).`, true);
        if ((a && a.slice(0, 4) !== String(year)) || (b && b.slice(0, 4) !== String(year))) return toast(`Las fechas del ${n}.º trimestre tienen que ser del ${year}.`, true);
        if (a && b < a) return toast(`En el ${n}.º trimestre la fecha final es anterior a la inicial.`, true);
        if (n > 1 && a && row[`t${n - 1}_end`] && a <= row[`t${n - 1}_end`]) return toast(`El ${n}.º trimestre tiene que empezar después de que termine el anterior.`, true);
        row[`t${n}_start`] = a; row[`t${n}_end`] = b;
      }
      check(await fa().from("settings").update(row).eq("id", 1));
      await window.loadCalendar?.();
      toast("Guardado"); renderFam();
    }));
    $$("[data-deloff]").forEach((b) => (b.onclick = () => run(async () => { check(await fa().from("days_off").delete().eq("date", b.dataset.deloff)); renderFam(); })));
    $("#st-save")?.addEventListener("click", () => run(async () => {
      check(await fa().from("settings").update({ late_weight: Number($("#st-late").value), early_weight: Number($("#st-early").value),
        yearly_limit: Number($("#st-limit").value), warn_pct: Number($("#st-warn").value) }).eq("id", 1));
      toast("Guardado"); renderFam();
    }));
  }
})();
