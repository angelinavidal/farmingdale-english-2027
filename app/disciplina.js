/* Farmingdale – Disciplina de alumnos (migración 079).
 * Escalera: llamadas de atención → amonestación → suspensión de X días → suspensión definitiva
 * (la rematriculación del año siguiente queda sujeta a la aprobación del director del área).
 * - Registrar falta: desde la ficha del alumno y la lista del curso (docentes del curso, Preceptoría, Dirección).
 *   La llamada queda confirmada; la amonestación del docente queda "propuesta" hasta que Dirección la confirma.
 * - Sección Disciplina (Dirección y Preceptoría): Pendientes, Historial, Rematriculación y Ajustes.
 * - Pestaña "Disciplina" en el legajo del alumno.
 * Los permisos los aplica la base. */
"use strict";
(function () {
  const KIND = { llamada: "Llamada de atención", amonestacion: "Amonestación", suspension: "Suspensión", definitiva: "Suspensión definitiva" };
  const KCLS = { llamada: "", amonestacion: "warn", suspension: "alert", definitiva: "alert" };
  const STATUS = { propuesta: ["Propuesta", "warn"], confirmada: ["Confirmada", "ok"], rechazada: ["Rechazada", ""], anulada: ["Anulada", ""] };
  const SEV = { leve: "Leve", moderada: "Moderada", grave: "Grave" };
  const HOLD = { pendiente: ["Pendiente de aprobación", "warn"], aprobada: ["Aprobada", "ok"], rechazada: ["Rechazada", "alert"] };
  const D = { tab: "pend", q: "", course: "", kind: "", cfg: null };
  const role = () => S.profile?.role;
  const dir = () => role() === "direccion";
  const fdate = (d) => (d ? new Date(String(d).length === 10 ? d + "T12:00" : d).toLocaleDateString("es-AR") : "—");
  const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  const chip = (t, c) => `<span class="chip ${c ?? ""}">${esc(t)}</span>`;
  let names = null;
  async function staffNames() {
    if (names) return names;
    const r = await sb.from("profiles").select("id, full_name, email");
    names = Object.fromEntries((r.data ?? []).map((p) => [p.id, p.full_name || shownUser(p.email)]));
    return names;
  }
  async function settings() {
    D.cfg = check(await sb.from("discipline_settings").select("*").maybeSingle()) ?? { calls_per_warning: 3, warnings_per_suspension: 3, suspension_days: 2, warnings_to_expel: 9, reset_yearly: true };
    return D.cfg;
  }

  // ---------- ventana genérica ----------
  function modal(html, onReady) {
    document.querySelector(".msg-modal.disc")?.remove();
    const m = document.createElement("div");
    m.className = "msg-modal disc";
    m.innerHTML = `<div class="msg-modal-box" style="padding-bottom:1rem">${html}</div>`;
    const close = () => { m.remove(); document.removeEventListener("keydown", esc_); };
    const esc_ = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc_);
    m.addEventListener("click", (e) => { if (e.target === m) close(); });
    document.body.append(m);
    $$("[data-close]", m).forEach((b) => (b.onclick = close));
    onReady?.(m, close);
    return m;
  }

  // ---------- registrar una falta ----------
  // s: { id, full_name, course_id }. after(): para volver a dibujar donde se abrió.
  async function form(s, after) {
    const cfg = D.cfg ?? (await settings());
    const counts = (await sb.rpc("discipline_counts", { p_student: s.id })).data;
    const isDir = dir();
    modal(`<h2>⚠ Registrar falta</h2>
      <p class="hint"><b>${esc(s.full_name)}</b> · ${esc(courseName(s.course_id))}${counts ? ` · este año: ${counts.calls_free} de ${cfg.calls_per_warning} llamadas · ${counts.warnings_free} de ${cfg.warnings_per_suspension} amonestaciones` : ""}</p>
      <div class="seg" id="df-kind" style="margin:.4rem 0 .8rem"><button data-k="llamada" class="on">Llamada de atención</button><button data-k="amonestacion">Amonestación directa</button></div>
      <p class="hint" id="df-kind-hint"></p>
      <div class="grid2" style="display:grid;grid-template-columns:1fr 1fr;gap:.6rem">
        <label>Fecha<input id="df-date" type="date" value="${today()}" max="${today()}"></label>
        <label>Materia o clase<input id="df-subj" maxlength="80" placeholder="Ej.: Inglés, recreo"></label>
      </div>
      <label>Gravedad<select id="df-sev"><option value="leve">Leve</option><option value="moderada">Moderada</option><option value="grave">Grave</option></select></label>
      <label>Qué ocurrió<textarea id="df-desc" data-draft="disc:${s.id}" rows="4" maxlength="2000" placeholder="Describí el hecho con objetividad: qué pasó, cuándo y con quién."></textarea></label>
      <label class="check" style="display:flex;gap:.4rem;align-items:center;margin:.5rem 0"><input type="checkbox" id="df-notify" checked> Avisar a la familia por Mensajes</label>
      <p style="display:flex;gap:.5rem;justify-content:flex-end"><button data-close>Cancelar</button><button class="primary" id="df-save">Registrar</button></p>`,
    (m, close) => {
      let kind = "llamada";
      const hint = () => ($("#df-kind-hint", m).textContent = kind === "llamada"
        ? `Queda registrada enseguida. Con ${cfg.calls_per_warning} llamadas se convierte en una amonestación.`
        : isDir ? "Como Dirección, la amonestación queda confirmada al registrarla."
          : "Para faltas graves. Queda propuesta hasta que Dirección la confirme; el aviso a la familia sale al confirmarla.");
      hint();
      $$("#df-kind [data-k]", m).forEach((b) => (b.onclick = () => {
        kind = b.dataset.k; $$("#df-kind [data-k]", m).forEach((x) => x.classList.toggle("on", x === b));
        if (kind === "amonestacion") $("#df-sev", m).value = "grave";
        hint();
      }));
      $("#df-sev", m).onchange = (e) => { if (e.target.value === "grave" && kind === "llamada") toast("Si es grave, podés registrar una amonestación directa."); };
      $("#df-save", m).onclick = () => run(async () => {
        const desc = $("#df-desc", m).value.trim();
        if (!desc) { toast("Describí lo ocurrido."); return $("#df-desc", m).focus(); }
        check(await sb.rpc("discipline_add", { p_student: s.id, p_kind: kind, p_severity: $("#df-sev", m).value, p_occurred: $("#df-date", m).value || null,
          p_subject: $("#df-subj", m).value, p_description: desc, p_notify: $("#df-notify", m).checked }));
        window.NXNET?.clearDraft("disc:" + s.id);
        close();
        toast(kind === "amonestacion" && !isDir ? "Amonestación propuesta. Dirección la va a revisar." : "Falta registrada");
        after?.();
      });
      setTimeout(() => $("#df-desc", m).focus(), 50);
    });
  }

  // ---------- tabla de faltas ----------
  function rowsTable(list, opts = {}) {
    const n = names ?? {};
    if (!list.length) return `<p class="hint">${opts.empty ?? "Sin sanciones."}</p>`;
    return `<div class="table-wrap"><table><thead><tr><th>Fecha</th>${opts.student ? "<th>Alumno</th>" : ""}<th>Tipo</th><th>Detalle</th><th>Cargó</th><th>Estado</th>${opts.actions ? "<th></th>" : ""}</tr></thead><tbody>
      ${list.map((r) => `<tr class="${r.status === "anulada" || r.status === "rechazada" ? "inactive" : ""}">
        <td>${fdate(r.occurred_on)}</td>
        ${opts.student ? `<td>${esc(r._name ?? "")}<br><span class="hint">${esc(courseName(r.course_id))}</span></td>` : ""}
        <td>${chip(KIND[r.kind], KCLS[r.kind])}${r.severity ? `<br><span class="hint">${SEV[r.severity]}</span>` : ""}</td>
        <td style="max-width:30rem;white-space:pre-wrap">${r.subject ? `<b>${esc(r.subject)}</b> · ` : ""}${esc(r.description)}${r.days ? `<br><span class="hint">${r.days} día${r.days === 1 ? "" : "s"} desde el ${fdate(r.starts_on)}</span>` : ""}
          ${r.used_in ? '<br><span class="hint">Computada para la sanción siguiente</span>' : ""}${r.family_notified ? '<br><span class="hint">✉ Familia avisada</span>' : ""}
          ${r.decision_note && r.decision_note !== "avisar" ? `<br><span class="hint">Nota de Dirección: ${esc(r.decision_note)}</span>` : ""}</td>
        <td>${esc(n[r.created_by] ?? "—")}</td>
        <td>${chip(STATUS[r.status][0], STATUS[r.status][1])}</td>
        ${opts.actions ? `<td>${r.status === "confirmada" && dir() ? `<button class="link" data-void="${r.id}">Anular</button>` : ""}</td>` : ""}</tr>`).join("")}</tbody></table></div>`;
  }
  function bindVoid(el, after) {
    $$("[data-void]", el).forEach((b) => (b.onclick = () => run(async () => {
      const why = prompt("Motivo de la anulación (queda registrado):"); if (!why?.trim()) return;
      check(await sb.rpc("discipline_void", { p_id: b.dataset.void, p_note: why })); toast("Sanción anulada"); after();
    })));
  }

  // ---------- pestaña del legajo ----------
  async function legajoTab(s, body) {
    const cfg = D.cfg ?? (await settings());
    const [recs, counts, holds] = await Promise.all([
      sb.from("discipline_records").select("*").eq("student_id", s.id).order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).then(check),
      sb.rpc("discipline_counts", { p_student: s.id }).then((r) => r.data),
      sb.from("reenrollment_holds").select("*").eq("student_id", s.id).order("school_year", { ascending: false }).then(check), staffNames()]);
    const year = CAL?.year ?? new Date().getFullYear();
    const cur = (recs ?? []).filter((r) => r.school_year === year), old = (recs ?? []).filter((r) => r.school_year !== year);
    const hold = (holds ?? []).find((h) => h.status !== "aprobada");
    const can = ["direccion", "preceptoria", "docente"].includes(role());
    body.innerHTML = `
      ${hold ? `<div class="panel" style="border-left:4px solid #c0392b"><b>⚠ Rematriculación ${year + 1} condicionada.</b> ${chip(HOLD[hold.status][0], HOLD[hold.status][1])}
        <br><span class="hint">Por la suspensión definitiva del ciclo ${hold.school_year}, la matrícula queda sujeta a la aprobación expresa del director del área.</span></div>` : ""}
      <div class="panel"><h2>Disciplina ${year}</h2>
        ${counts ? `<div class="leg-kpis">
          <div class="${counts.calls_free >= cfg.calls_per_warning ? "warn" : ""}"><b>${counts.calls}</b><span>llamadas de atención (${counts.calls_free} de ${cfg.calls_per_warning} sin computar)</span></div>
          <div class="${counts.warnings_free >= cfg.warnings_per_suspension ? "warn" : ""}"><b>${counts.warnings}</b><span>amonestaciones (${counts.warnings} de ${cfg.warnings_to_expel} para la definitiva)</span></div>
          <div class="${counts.suspensions ? "alert" : ""}"><b>${counts.suspensions}</b><span>suspensiones</span></div>
          ${counts.proposed ? `<div class="warn"><b>${counts.proposed}</b><span>amonestaciones propuestas</span></div>` : ""}</div>` : ""}
        ${can ? '<p><button class="primary" id="dl-add">⚠ Registrar falta</button></p>' : ""}
        ${rowsTable(cur, { actions: true, empty: "Sin sanciones este año." })}</div>
      ${old.length ? `<details class="panel"><summary><b>Años anteriores (${old.length})</b></summary>${rowsTable(old)}</details>` : ""}`;
    const again = () => legajoTab(s, body);
    $("#dl-add")?.addEventListener("click", () => form(s, again));
    bindVoid(body, again);
  }

  // ---------- sección Disciplina ----------
  async function enter() {
    show("disc"); paintWho();
    window.scrollTo(0, 0);
    await run(async () => { await Promise.all([settings(), staffNames()]); render(); });
  }
  function tabs() {
    const t = [["pend", "Pendientes"], ["hist", "Historial"], ["rem", "Rematriculación"], ...(dir() ? [["cfg", "Ajustes"]] : [])];
    $("#disc-tabs").innerHTML = t.map(([k, l]) => `<button data-dtab="${k}" class="${D.tab === k ? "active" : ""}">${l}</button>`).join("");
    $$("[data-dtab]").forEach((b) => (b.onclick = () => { D.tab = b.dataset.dtab; render(); }));
  }
  const main = () => $("#disc-main");
  function render() { tabs(); run(() => ({ pend: pendientes, hist: historial, rem: rematricula, cfg: ajustes })[D.tab]()); }

  async function students(ids) {
    if (!ids.length) return {};
    const r = check(await sb.from("students").select("id, full_name, course_id").in("id", [...new Set(ids)]));
    return Object.fromEntries((r ?? []).map((s) => [s.id, s]));
  }

  async function pendientes() {
    const cfg = D.cfg;
    const list = check(await sb.rpc("discipline_pending")) ?? [];
    const ACT = { confirmar: ["Confirmar amonestación", "warn"], convertir: ["Convertir en amonestación", "warn"], suspender: ["Suspender", "alert"], definitiva: ["Suspensión definitiva", "alert"] };
    main().innerHTML = `<div class="panel"><h2>Pendientes de resolver</h2>
      <p class="hint">Reglas vigentes: ${cfg.calls_per_warning} llamadas = 1 amonestación · ${cfg.warnings_per_suspension} amonestaciones = suspensión de ${cfg.suspension_days} días · ${cfg.warnings_to_expel} amonestaciones = suspensión definitiva.${dir() ? "" : " Las decisiones las toma Dirección."}</p>
      <p><button class="primary" id="dp-add">⚠ Registrar falta</button></p>
      ${list.length ? `<div class="table-wrap"><table><thead><tr><th>Alumno</th><th>Curso</th><th>Qué corresponde</th><th></th></tr></thead><tbody>
        ${list.map((p, i) => `<tr><td><button class="link" data-leg="${p.student_id}">${esc(p.full_name)}</button></td><td>${esc(courseName(p.course_id))}</td>
          <td>${chip(ACT[p.action][0], ACT[p.action][1])}<br><span class="hint">${esc(p.detail)}</span></td>
          <td style="white-space:nowrap">${dir() ? (p.action === "confirmar"
            ? `<button class="primary" data-ok="${i}">Confirmar</button> <button data-no="${i}">Rechazar</button>`
            : `<button class="primary" data-do="${i}">${p.action === "convertir" ? "Convertir" : p.action === "suspender" ? "Suspender…" : "Aplicar…"}</button>`) : ""}</td></tr>`).join("")}</tbody></table></div>`
        : '<p class="hint">No hay nada pendiente. 👍</p>'}</div>`;
    $("#dp-add").onclick = () => pickStudent();
    $$("[data-leg]").forEach((b) => (b.onclick = () => run(async () => { const st = await students([b.dataset.leg]); openStudent(st[b.dataset.leg]); })));
    $$("[data-ok],[data-no]").forEach((b) => (b.onclick = () => run(async () => {
      const p = list[b.dataset.ok ?? b.dataset.no], yes = !!b.dataset.ok;
      const note = yes ? null : prompt("Motivo del rechazo (lo ve el docente):"); if (!yes && !note?.trim()) return;
      check(await sb.rpc("discipline_decide", { p_id: p.record_id, p_confirm: yes, p_note: note })); toast(yes ? "Amonestación confirmada" : "Propuesta rechazada"); render();
    })));
    $$("[data-do]").forEach((b) => (b.onclick = () => {
      const p = list[b.dataset.do];
      if (p.action === "convertir") return run(async () => { check(await sb.rpc("discipline_convert_calls", { p_student: p.student_id })); toast("Se registró la amonestación"); render(); });
      suspendForm(p, p.action === "definitiva");
    }));
  }

  function suspendForm(p, definitive) {
    const cfg = D.cfg;
    modal(`<h2>${definitive ? "Suspensión definitiva" : "Suspensión"}</h2>
      <p class="hint"><b>${esc(p.full_name)}</b> · ${esc(courseName(p.course_id))} · ${esc(p.detail)}</p>
      ${definitive ? `<p style="background:#fdecea;padding:.6rem .8rem;border-radius:8px">El alumno queda suspendido de manera definitiva y su matriculación para el próximo año queda <b>sujeta a la aprobación expresa del director del área</b> (pestaña Rematriculación).</p>`
        : `<div style="display:grid;grid-template-columns:1fr 1fr;gap:.6rem"><label>Días<input id="ds-days" type="number" min="1" max="30" value="${cfg.suspension_days}"></label>
           <label>Desde<input id="ds-from" type="date" value="${today()}"></label></div>`}
      <label>Observaciones<textarea id="ds-note" data-draft="susp:${p.student_id}" rows="3" maxlength="2000" placeholder="Opcional: se agrega al registro y al aviso a la familia."></textarea></label>
      <label class="check" style="display:flex;gap:.4rem;align-items:center;margin:.5rem 0"><input type="checkbox" id="ds-notify" checked> Avisar a la familia por Mensajes</label>
      <p style="display:flex;gap:.5rem;justify-content:flex-end"><button data-close>Cancelar</button><button class="primary" id="ds-save">${definitive ? "Aplicar suspensión definitiva" : "Suspender"}</button></p>`,
    (m, close) => {
      $("#ds-save", m).onclick = () => run(async () => {
        if (definitive && !confirm(`¿Aplicar la suspensión definitiva a ${p.full_name}?`)) return;
        check(await sb.rpc("discipline_suspend", { p_student: p.student_id, p_days: definitive ? null : Number($("#ds-days", m).value) || cfg.suspension_days,
          p_starts: definitive ? today() : $("#ds-from", m).value || today(), p_definitive: definitive, p_note: $("#ds-note", m).value, p_notify: $("#ds-notify", m).checked }));
        window.NXNET?.clearDraft("susp:" + p.student_id);
        close(); toast(definitive ? "Suspensión definitiva aplicada" : "Suspensión registrada"); render();
      });
    });
  }

  async function historial() {
    let q = sb.from("discipline_records").select("*").order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).limit(500);
    if (D.course) q = q.eq("course_id", D.course);
    if (D.kind) q = q.eq("kind", D.kind);
    const list = check(await q) ?? [];
    const st = await students(list.map((r) => r.student_id));
    list.forEach((r) => (r._name = st[r.student_id]?.full_name ?? ""));
    const qq = D.q.trim().toLowerCase();
    const shown = qq ? list.filter((r) => `${r._name} ${r.description} ${r.subject ?? ""}`.toLowerCase().includes(qq)) : list;
    const courses = [...new Set(S.courses.map((c) => c.id))];
    main().innerHTML = `<div class="panel"><h2>Historial</h2>
      <div class="toolbar" style="gap:.5rem;flex-wrap:wrap">
        <input id="dh-q" type="search" placeholder="Buscar alumno o texto…" value="${esc(D.q)}" style="min-width:16rem">
        <select id="dh-course"><option value="">Todos los cursos</option>${courses.map((c) => `<option value="${esc(c)}" ${D.course === c ? "selected" : ""}>${esc(courseName(c))}</option>`).join("")}</select>
        <select id="dh-kind"><option value="">Todos los tipos</option>${Object.entries(KIND).map(([k, l]) => `<option value="${k}" ${D.kind === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        <span class="hint">${shown.length} registro${shown.length === 1 ? "" : "s"}</span></div>
      ${rowsTable(shown, { student: true, actions: true, empty: "No hay faltas registradas con esos filtros." })}</div>`;
    let t;
    $("#dh-q").oninput = (e) => { clearTimeout(t); t = setTimeout(() => { D.q = e.target.value; historial().then(() => { const i = $("#dh-q"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
    $("#dh-course").onchange = (e) => { D.course = e.target.value; run(historial); };
    $("#dh-kind").onchange = (e) => { D.kind = e.target.value; run(historial); };
    bindVoid(main(), () => run(historial));
  }

  async function rematricula() {
    const list = check(await sb.from("reenrollment_holds").select("*").order("created_at", { ascending: false })) ?? [];
    const st = await students(list.map((h) => h.student_id));
    main().innerHTML = `<div class="panel"><h2>Rematriculación condicionada</h2>
      <p class="hint">Alumnos con suspensión definitiva: su matrícula para el año siguiente necesita la aprobación expresa del director del área.</p>
      ${list.length ? `<div class="table-wrap"><table><thead><tr><th>Alumno</th><th>Curso</th><th>Ciclo de la sanción</th><th>Estado</th><th></th></tr></thead><tbody>
        ${list.map((h) => `<tr><td>${esc(st[h.student_id]?.full_name ?? "")}</td><td>${esc(courseName(st[h.student_id]?.course_id ?? ""))}</td>
          <td>${h.school_year} → matrícula ${h.school_year + 1}</td>
          <td>${chip(HOLD[h.status][0], HOLD[h.status][1])}${h.decided_at ? `<br><span class="hint">${esc(names?.[h.decided_by] ?? "")} · ${fdate(h.decided_at)}${h.note ? " · " + esc(h.note) : ""}</span>` : ""}</td>
          <td style="white-space:nowrap">${dir() && h.status === "pendiente" ? `<button class="primary" data-hold="${h.id}" data-yes="1">Aprobar</button> <button data-hold="${h.id}">Rechazar</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`
        : '<p class="hint">No hay alumnos con la rematriculación condicionada.</p>'}</div>`;
    $$("[data-hold]").forEach((b) => (b.onclick = () => run(async () => {
      const yes = !!b.dataset.yes, note = prompt(yes ? "Comentario (opcional):" : "Motivo del rechazo:");
      if (note === null || (!yes && !note.trim())) return;
      check(await sb.rpc("reenrollment_decide", { p_id: b.dataset.hold, p_approve: yes, p_note: note }));
      toast(yes ? "Rematriculación aprobada" : "Rematriculación rechazada"); render();
    })));
  }

  async function ajustes() {
    const c = await settings();
    const f = (k, l, h, max) => `<label>${l}<input type="number" min="1" max="${max}" data-cfg="${k}" value="${c[k]}"><span class="hint">${h}</span></label>`;
    main().innerHTML = `<div class="panel" style="max-width:44rem"><h2>Ajustes de disciplina</h2>
      <p class="hint">Definen cuándo una falta pasa al escalón siguiente. Solo los cambia la dirección general.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:.8rem">
        ${f("calls_per_warning", "Llamadas de atención para 1 amonestación", "Ej.: 3", 20)}
        ${f("warnings_per_suspension", "Amonestaciones para una suspensión", "Ej.: 3", 20)}
        ${f("suspension_days", "Días de suspensión (sugeridos)", "Dirección puede cambiarlos en cada caso", 30)}
        ${f("warnings_to_expel", "Amonestaciones para la suspensión definitiva", "Ej.: 9", 60)}
      </div>
      <label class="check" style="display:flex;gap:.4rem;align-items:center;margin:.8rem 0"><input type="checkbox" id="dc-reset" ${c.reset_yearly ? "checked" : ""}> Empezar de cero cada ciclo lectivo</label>
      <p><button class="primary" id="dc-save">Guardar</button></p></div>`;
    $("#dc-save").onclick = () => run(async () => {
      const row = { reset_yearly: $("#dc-reset").checked, updated_at: new Date().toISOString() };
      $$("[data-cfg]", main()).forEach((i) => (row[i.dataset.cfg] = Math.max(1, Number(i.value) || 1)));
      if (row.warnings_to_expel < row.warnings_per_suspension) return toast("La definitiva debe pedir al menos tantas amonestaciones como una suspensión.");
      const r = check(await sb.from("discipline_settings").update(row).eq("id", true).select());
      if (!r?.length) return toast("No tenés permiso para cambiar estos ajustes.");
      toast("Ajustes guardados"); await settings();
    });
  }

  // Buscar un alumno para registrarle una falta desde la sección.
  async function pickStudent() {
    const all = check(await sb.from("students").select("id, full_name, course_id").eq("active", true).order("full_name")) ?? [];
    modal(`<h2>Registrar falta</h2><label>Alumno<input id="dk-q" type="search" placeholder="Escribí el nombre…" autocomplete="off"></label><div id="dk-list" style="max-height:50vh;overflow:auto"></div>
      <p style="text-align:right"><button data-close>Cancelar</button></p>`, (m, close) => {
      const paint = () => {
        const q = $("#dk-q", m).value.trim().toLowerCase();
        const l = (q ? all.filter((s) => s.full_name.toLowerCase().includes(q)) : all).slice(0, 40);
        $("#dk-list", m).innerHTML = l.map((s) => `<p style="margin:.2rem 0"><button class="link" data-pick="${s.id}">${esc(s.full_name)}</button> <span class="hint">${esc(courseName(s.course_id))}</span></p>`).join("") || '<p class="hint">Sin resultados.</p>';
        $$("[data-pick]", m).forEach((b) => (b.onclick = () => { close(); form(all.find((s) => s.id === b.dataset.pick), render); }));
      };
      $("#dk-q", m).oninput = paint; paint(); setTimeout(() => $("#dk-q", m).focus(), 50);
    });
  }

  // Abre el legajo del alumno en la pestaña Disciplina.
  function openStudent(s) {
    if (!s || !window.LEG?.openDisciplina) return;
    window.LEG.openDisciplina(s.id);
  }

  // Para el inicio de Dirección: decisiones pendientes (sanciones y rematriculaciones).
  async function pendingCount() {
    const [p, h] = await Promise.all([sb.rpc("discipline_pending").then((r) => r.data ?? [], () => []),
      sb.from("reenrollment_holds").select("id", { count: "exact", head: true }).eq("status", "pendiente").then((r) => r.count ?? 0, () => 0)]);
    return { n: p.length + h, sanciones: p.length, rematricula: h };
  }
  const openTab = (t) => { D.tab = t; };

  window.DISC = { form, legajoTab, enter, pendingCount, openTab, canRegister: (courseId) => ["direccion", "preceptoria"].includes(role()) || (role() === "docente" && (S.access ?? []).some((a) => a.course_id === courseId && a.can_edit)) };
})();
