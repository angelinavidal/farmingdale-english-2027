/* Farmingdale – Admisiones (migración 046) y Vacantes (048). Dos tarjetas del inicio, en castellano.
 * Admisiones: tablero por etapas, ficha del postulante y paso a legajo. Vacantes: cupos y lista de espera. Carga manual.
 * Los permisos reales los aplica la base; acá solo se ocultan controles. */
"use strict";
(function () {
  const A = { mode: "adm", tab: "board", cycle: null, cfg: null, apps: [], guards: [], open: null, stage: "", level: "", q: "" };
  // Igual que la regla de la base (046): sin espacios, con @ y un punto después.
  const EMAIL_OK = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e).trim());
  const fa = () => sb.schema("familias");
  const box = () => $("#adm-main");
  const STEPS = [["inquiry", "Consulta"], ["visit", "Visita"], ["application", "Solicitud"], ["evaluation", "Evaluación"], ["resolution", "Resolución"], ["reserved", "Reserva"], ["enrolled", "Matriculado"]];
  const STEP = Object.fromEntries([...STEPS, ["withdrawn", "Desistió"]]);
  const RES = { admitted: ["Admitido", "ok"], waitlist: ["Lista de espera", "warn"], rejected: ["No admitido", "alert"] };
  const PRI = { sibling: "Hermano de alumno", staff: "Hijo del personal", alumni: "Hijo de exalumno", none: "Sin prioridad" };
  const PRI_ORDER = { sibling: 0, staff: 1, alumni: 2, none: 3 };
  const SOURCES = ["Recomendación", "Redes sociales", "Búsqueda web", "Vive cerca", "Visitó el colegio", "Otro"];
  const EV = { planned: ["Agendado", "warn"], done: ["Realizado", "ok"], missed: ["No asistió", "alert"] };
  const STAGE = { jardin: "Jardín", primaria: "Primaria", secundaria: "Secundaria" };
  const grade = (stage, level) => stage === "jardin" ? `Sala de ${level}` : stage === "primaria" ? `Primaria ${level}` : `Secundaria ${level}`;
  const GRADES = [...[2, 3, 4, 5].map((l) => ["jardin", l]), ...[1, 2, 3, 4, 5, 6].map((l) => ["primaria", l]), ...[1, 2, 3, 4, 5, 6].map((l) => ["secundaria", l])];
  const isDir = () => S.profile?.role === "direccion";
  // Un directivo de nivel ve solo su nivel (la base ya lo limita; acá también se ocultan las opciones de los demás).
  const stageOk = (s) => !S.dirScoped || (S.dirLevels ?? []).some((l) => l === s || l.startsWith(s + "_"));
  const myStages = () => Object.entries(STAGE).filter(([s]) => stageOk(s));
  const fullDir = () => isDir() && !S.dirScoped;
  const day = () => new Date().toLocaleDateString("sv-SE");
  const days = (d) => Math.max(0, Math.round((new Date(day()) - new Date(d)) / 86400000));
  const name = (a) => `${a.last_name}, ${a.first_name}`;
  const opts = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(v ?? "") ? "selected" : ""}>${esc(l)}</option>`).join("");
  const input = (k, label, v, { type = "text", max = 200 } = {}) => `<label>${label}<input data-f="${k}" type="${type}" maxlength="${max}" value="${esc(v ?? "")}"></label>`;
  const select = (k, label, list, v) => `<label>${label}<select data-f="${k}">${opts(list, v)}</select></label>`;
  const read = (root) => Object.fromEntries($$("[data-f]", root).map((i) => [i.dataset.f, i.type === "checkbox" ? i.checked : i.value.trim() || null]));
  const digits = (v) => (v ? v.replace(/\D/g, "") || null : null);
  const waText = (p) => { const n = String(p ?? "").replace(/\D/g, ""); return n.length >= 8 ? `https://wa.me/${n.startsWith("54") ? n : "54" + n}` : null; };

  function modal(html) {
    const m = document.createElement("div");
    m.className = "msg-modal";
    m.innerHTML = `<div class="msg-modal-box">${html}</div>`;
    document.body.appendChild(m);
    m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) m.remove(); });
    return m;
  }

  async function load() {
    A.cfg = check(await fa().from("admission_settings").select("*").eq("id", 1).maybeSingle()) ?? { cycle: 2028, reserve_days: 7, documents: [], evaluations: [] };
    A.cycle ??= A.cfg.cycle;
    [A.apps, A.guards] = await Promise.all([
      fetchAll(() => fa().from("admission_applicants").select("*").eq("cycle", A.cycle).order("last_name")),
      fetchAll(() => fa().from("admission_guardians").select("*").order("last_name")),
    ]);
  }
  const guardsOf = (id) => A.guards.filter((g) => g.applicant_id === id);

  window.ADM = {
    // mode "adm" = tarjeta Admisiones; "vac" = tarjeta Vacantes.
    async enter(mode = "adm") {
      show("adm"); paintWho(); A.open = null; A.mode = mode;
      A.tab = mode === "vac" ? "vac" : "board";
      $("#adm-brand").textContent = mode === "vac" ? "Vacantes" : "Admisiones";
      await run(async () => { await load(); await render(); });
    },
  };
  const reload = async () => { await load(); await render(); };

  function tabs() {
    const t = A.mode === "vac" ? [["vac", "Vacantes"]] : [["board", "Tablero"]];
    if (A.mode !== "vac" && fullDir()) t.push(["cfg", "Ajustes"]);
    $("#adm-tabs").innerHTML = t.map(([k, l]) => `<button data-dtab="${k}" class="${A.tab === k && !A.open ? "active" : ""}">${l}</button>`).join("");
    $$("[data-dtab]").forEach((b) => (b.onclick = () => { A.tab = b.dataset.dtab; A.open = null; run(reload); }));
  }
  async function render() {
    tabs();
    if (A.open) return ficha(A.apps.find((a) => a.id === A.open));
    if (A.tab === "vac") return vacancies();
    if (A.tab === "cfg") return settings();
    return board();
  }

  // ---------- tablero ----------
  const cycles = () => [...new Set([A.cfg.cycle - 1, A.cfg.cycle, A.cfg.cycle + 1, A.cycle])].filter((y) => y >= 2027).sort();
  const filtered = () => {
    const q = norm(A.q);
    return A.apps.filter((a) => (!A.stage || a.stage === A.stage) && (!A.level || `${a.stage}-${a.level}` === A.level)
      && (!q || norm(`${a.last_name} ${a.first_name} ${a.dni ?? ""} ${guardsOf(a.id).map((g) => g.last_name + " " + g.first_name).join(" ")}`).includes(q)));
  };
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const late = (a) => (a.next_date && a.next_date < day()) || (a.step === "inquiry" && days(a.step_since) > 7) || (a.offered_until && a.step === "resolution" && a.resolution === "admitted" && a.offered_until < day());
  function cardOf(a) {
    const bits = [grade(a.stage, a.level), days(a.step_since) ? `hace ${days(a.step_since)} días` : "hoy"];
    if (siblingsOf(a).length) bits.push("con hermano/a");
    const next = a.next_action ? `${a.next_action}${a.next_date ? ` · ${fmtDate(a.next_date)}` : ""}` : "";
    return `<button class="adm-lead ${late(a) ? "late" : ""}" data-app="${a.id}"><b>${esc(name(a))}</b><span class="hint">${esc(bits.join(" · "))}</span>
      ${next ? `<span class="hint">→ ${esc(next)}</span>` : ""}<span>${a.priority !== "none" ? `<span class="chip info">${PRI[a.priority]}</span>` : ""}${a.resolution ? ` <span class="chip ${RES[a.resolution][1]}">${RES[a.resolution][0]}</span>` : ""}</span></button>`;
  }
  function board() {
    const live = A.apps.filter((a) => a.step !== "withdrawn");
    const kpi = (l, n, bad) => `<div class="adm-kpi">${l}<b class="${bad && n ? "bad" : ""}">${n}</b></div>`;
    box().innerHTML = `
      <div class="adm-kpis">${kpi("Consultas del ciclo", A.apps.length)}${kpi("En proceso", live.filter((a) => a.step !== "enrolled").length)}
        ${kpi("Admitidos", live.filter((a) => a.resolution === "admitted").length)}${kpi("Vacante reservada o matriculado", live.filter((a) => ["reserved", "enrolled"].includes(a.step)).length)}
        ${kpi("Para atender", live.filter(late).length, true)}</div>
      <div class="panel toolbar">
        <label>Ciclo <select id="ad-cycle">${opts(cycles().map((y) => [y, y]), A.cycle)}</select></label>
        ${myStages().length > 1 ? `<label>Nivel <select id="ad-stage">${opts([["", "Todos"], ...myStages()], A.stage)}</select></label>` : ""}
        <label>Sala / grado <select id="ad-level">${opts([["", "Todos"], ...GRADES.filter(([s]) => stageOk(s) && (!A.stage || s === A.stage)).map(([s, l]) => [`${s}-${l}`, grade(s, l)])], A.level)}</select></label>
        <label>Buscar <input id="ad-q" type="search" placeholder="Alumno, familia o DNI" value="${esc(A.q)}"></label>
        <span class="spacer"></span><button class="primary" id="ad-new">+ Nueva consulta</button></div>
      <div id="ad-cols"></div>`;
    const paint = () => {
      const list = filtered(), gone = list.filter((a) => a.step === "withdrawn");
      $("#ad-cols").innerHTML = `<div class="adm-board">${STEPS.map(([k, l]) => { const c = list.filter((a) => a.step === k);
        return `<div class="adm-col"><h3><span>${l}</span><span>${c.length}</span></h3>${c.map(cardOf).join("") || '<p class="hint">—</p>'}</div>`; }).join("")}</div>
        ${gone.length ? `<details class="panel"><summary>Desistieron (${gone.length})</summary><div class="adm-gone">${gone.map(cardOf).join("")}</div></details>` : ""}`;
      $$("[data-app]").forEach((b) => (b.onclick = () => { A.open = b.dataset.app; run(render); window.scrollTo(0, 0); }));
    };
    $("#ad-cycle").onchange = (e) => { A.cycle = Number(e.target.value); run(reload); };
    $("#ad-stage")?.addEventListener("change", (e) => { A.stage = e.target.value; A.level = ""; board(); });
    $("#ad-level").onchange = (e) => { A.level = e.target.value; paint(); };
    $("#ad-q").oninput = (e) => { A.q = e.target.value; paint(); };
    $("#ad-new").onclick = newInquiry;
    paint();
  }

  const gradeOptions = () => GRADES.filter(([s]) => stageOk(s)).map(([s, l]) => [`${s}-${l}`, grade(s, l)]);
  // Un bloque por hijo o hija.
  const childFields = (last = "") => `<div class="adm-child leg-fields">
    ${input("first_name", "Nombre *", "", { max: 80 })}${input("last_name", "Apellido *", last, { max: 80 })}
    ${select("grade", "Sala / grado al que ingresa *", [["", "Elegí…"], ...gradeOptions()], "")}${input("dni", "DNI", "", { max: 12 })}
    ${input("birth_date", "Fecha de nacimiento", "", { type: "date" })}${input("prev_school", "Colegio del que viene", "", { max: 120 })}</div>`;
  const adultFields = (relation) => `<fieldset class="adm-adult"><legend>${relation}</legend><div class="leg-fields">
    ${input("first_name", "Nombre", "", { max: 80 })}${input("last_name", "Apellido", "", { max: 80 })}
    ${select("relation", "Vínculo", ["Madre", "Padre", "Tutor/a"].map((x) => [x, x]), relation)}${input("phone", "Teléfono", "", { max: 40 })}
    ${input("phone2", "Otro teléfono", "", { max: 40 })}${input("email", "Email", "", { type: "email" })}
    ${input("occupation", "¿A qué se dedica?", "", { max: 80 })}${input("company", "¿Dónde trabaja?", "", { max: 80 })}
    </div><div class="adm-own" hidden>${input("address", "Domicilio de " + (relation === "Madre" ? "la madre" : "el padre"), "")}</div></fieldset>`;

  function newInquiry() {
    const m = modal(`<h3>Nueva consulta · ciclo ${A.cycle}</h3>
      <h4>Hijos o hijas que ingresan</h4><div id="ad-children">${childFields()}</div>
      <button type="button" id="ad-morechild">+ Agregar otro hijo o hija</button>
      <h4>Datos de la madre y el padre</h4>${adultFields("Madre")}${adultFields("Padre")}
      <h4>Domicilio</h4><div id="ad-home" class="leg-fields">${input("address", "Domicilio familiar", "")}${input("city", "Localidad", "", { max: 80 })}</div>
      <label class="check"><input type="checkbox" id="ad-apart"> La madre y el padre no viven juntos (cargar el domicilio de cada uno)</label>
      <h4>Consulta</h4><div id="ad-common" class="leg-fields">
      ${select("priority", "Prioridad", Object.entries(PRI), "none")}${select("source", "¿Cómo nos conoció?", [["", "—"], ...SOURCES.map((x) => [x, x])], "")}
      ${input("notes", "Comentario", "", { max: 500 })}</div>
      <label class="check"><input type="checkbox" id="ad-consent"> La familia acepta que el colegio use estos datos para la admisión.</label>
      <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="ad-save">Guardar</button></div>`);
    $("#ad-morechild", m).onclick = () => {
      const last = $$(".adm-child", m).at(-1), box = $("#ad-children", m);
      box.insertAdjacentHTML("beforeend", childFields(read(last).last_name ?? ""));
      const el = $$(".adm-child", m).at(-1);
      el.insertAdjacentHTML("beforeend", '<button type="button" class="link adm-drop">Quitar</button>');
      $(".adm-drop", el).onclick = () => el.remove();
      $("[data-f=first_name]", el).focus();
    };
    $("#ad-apart", m).onchange = (e) => $$(".adm-own", m).forEach((x) => (x.hidden = !e.target.checked));
    $("#ad-save", m).onclick = () => run(async () => {
      const apart = $("#ad-apart", m).checked;
      const children = [];
      for (const el of $$(".adm-child", m)) {
        const c = read(el);
        if (!c.first_name || !c.last_name || !c.grade) return toast("De cada hijo o hija hacen falta nombre, apellido y sala o grado.", true);
        c.dni = digits(c.dni);
        if (c.dni && !/^\d{6,9}$/.test(c.dni)) return toast("El DNI tiene que tener entre 6 y 9 números.", true);
        const [stage, level] = c.grade.split("-"); delete c.grade;
        children.push({ ...c, stage, level: Number(level) });
      }
      const adults = [];
      for (const el of $$(".adm-adult", m)) {
        const g = read(el);
        if (!apart) g.address = null;
        if (![g.first_name, g.last_name, g.phone, g.phone2, g.email, g.occupation, g.company, g.address].some(Boolean)) continue;
        if (!g.first_name || !g.last_name) return toast("Completá nombre y apellido de la madre y del padre.", true);
        if (g.email && !EMAIL_OK(g.email)) return toast("Revisá el email: tiene que ser como nombre@dominio.com.", true);
        adults.push(g);
      }
      if (!adults.length) return toast("Cargá los datos de la madre, el padre o el tutor.", true);
      if (!adults.some((g) => g.phone || g.phone2 || g.email)) return toast("Dejá un teléfono o un email para contactarlos.", true);
      const home = apart ? { address: null, city: null } : read($("#ad-home", m));
      check(await fa().rpc("admission_new", { p_cycle: A.cycle, p_children: children, p_adults: adults,
        p_common: { ...home, ...read($("#ad-common", m)), consent: $("#ad-consent", m).checked } }));
      m.remove(); toast(children.length > 1 ? `Consulta cargada: ${children.length} hijos` : "Consulta cargada"); await reload();
    });
  }

  // Hermanos cargados en la misma familia.
  const siblingsOf = (a) => (a.family_group ? A.apps.filter((x) => x.family_group === a.family_group && x.id !== a.id) : []);
  function siblingForm(a) {
    const m = modal(`<h3>Agregar hijo o hija de la familia ${esc(a.last_name)}</h3><p class="hint">Toma los responsables y el domicilio ya cargados.</p>${childFields(a.last_name)}
      <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="ad-save">Agregar</button></div>`);
    $("#ad-save", m).onclick = () => run(async () => {
      const c = read($(".adm-child", m));
      if (!c.first_name || !c.last_name || !c.grade) return toast("Completá nombre, apellido y sala o grado.", true);
      c.dni = digits(c.dni);
      if (c.dni && !/^\d{6,9}$/.test(c.dni)) return toast("El DNI tiene que tener entre 6 y 9 números.", true);
      const [stage, level] = c.grade.split("-"); delete c.grade;
      check(await fa().rpc("admission_add_sibling", { p_id: a.id, p_child: { ...c, stage, level: Number(level) } }));
      m.remove(); toast("Agregado"); await reload();
    });
  }

  // ---------- ficha ----------
  const patch = async (a, values, ok = "Guardado") => { check(await fa().from("admission_applicants").update(values).eq("id", a.id).select("id")); toast(ok); await reload(); };
  function nextButtons(a) {
    if (a.step === "enrolled") return "";
    if (a.step === "withdrawn") return `<button class="primary" data-to="inquiry">Retomar</button>`;
    const i = STEPS.findIndex(([k]) => k === a.step), prev = i > 0 ? STEPS[i - 1] : null;
    let main = "";
    if (["inquiry", "visit", "application"].includes(a.step)) main = `<button class="primary" data-to="${STEPS[i + 1][0]}">Pasar a ${STEPS[i + 1][1]}</button>`;
    else if (a.step === "evaluation") main = `<button class="primary" data-to="resolution">Pasar a Resolución</button>`;
    else if (a.step === "resolution") main = a.resolution === "admitted" ? `<button class="primary" id="ad-reserve">Registrar reserva</button>` : "";
    else if (a.step === "reserved") main = `<button class="primary" id="ad-enroll">Matricular</button>`;
    return `${main}${prev ? ` <button data-to="${prev[0]}">Volver a ${prev[1]}</button>` : ""} <button id="ad-drop">Desistió</button>`;
  }
  async function ficha(a) {
    if (!a) { A.open = null; return render(); }
    const [evals, log, priv, student] = await Promise.all([
      fetchAll(() => fa().from("admission_evaluations").select("*").eq("applicant_id", a.id).order("date")),
      fetchAll(() => fa().from("admission_log").select("*").eq("applicant_id", a.id).order("id", { ascending: false })),
      isDir() ? fa().from("admission_private").select("*").eq("applicant_id", a.id).maybeSingle().then(check) : null,
      a.student_id ? sb.from("students").select("id, active, course_id").eq("id", a.student_id).maybeSingle().then(check) : null,
    ]);
    const guards = guardsOf(a.id), at = STEPS.findIndex(([k]) => k === a.step);
    const showRes = isDir() && ["evaluation", "resolution"].includes(a.step);
    box().innerHTML = `
      <p><button id="ad-back">← ${A.mode === "vac" ? "Vacantes" : "Tablero"}</button></p>
      <div class="panel"><div class="leg-head"><div><h2>${esc(name(a))}</h2><span class="hint">${grade(a.stage, a.level)} · ciclo ${a.cycle} · consulta del ${fmtDate(a.created_at.slice(0, 10))}${a.source ? " · " + esc(a.source) : ""}</span></div>
          <span class="spacer"></span>${a.priority !== "none" ? `<span class="chip info">${PRI[a.priority]}</span>` : ""} ${a.resolution ? `<span class="chip ${RES[a.resolution][1]}">${RES[a.resolution][0]}</span>` : ""} ${a.consent ? "" : '<span class="chip warn">Falta consentimiento</span>'}</div>
        <div class="adm-steps">${a.step === "withdrawn" ? '<span class="now">Desistió</span>' : STEPS.map(([k, l], i) => `<span class="${i < at ? "done" : i === at ? "now" : ""}">${l}</span>`).join("")}</div>
        ${a.reason ? `<p class="banner">${a.step === "withdrawn" ? "Desistió" : "Motivo"}: ${esc(a.reason)}</p>` : ""}
        <div class="toolbar" style="margin:0">${nextButtons(a)}</div>
        ${student && !student.active ? `<p class="banner">Alumno creado en ${esc(student.course_id)} como ingresante: su legajo aparece al activarlo, cuando empiece el ciclo ${a.cycle}.
          ${isDir() ? '<button id="ad-activate">Activar alumno</button>' : ""}</p>` : student ? '<p class="banner">Matriculado: el legajo ya está en Families & Attendance → Legajos.</p>' : ""}
        ${showRes ? `<div class="adm-res"><b>Resolución de Dirección</b> <button data-res="admitted">Admitir</button> <button data-res="waitlist">Lista de espera</button> <button class="danger" data-res="rejected">No admitir</button></div>` : ""}</div>
      <div class="adm-two"><div>
        <div class="panel" id="ad-data"><h2>Aspirante</h2><div class="leg-fields">
          ${input("first_name", "Nombre", a.first_name, { max: 80 })}${input("last_name", "Apellido", a.last_name, { max: 80 })}
          ${select("grade", "Sala / grado", gradeOptions(), `${a.stage}-${a.level}`)}${input("dni", "DNI", a.dni, { max: 12 })}
          ${input("birth_date", "Fecha de nacimiento", a.birth_date, { type: "date" })}${input("nationality", "Nacionalidad", a.nationality, { max: 60 })}
          ${input("address", "Domicilio familiar", a.address)}${input("city", "Localidad", a.city, { max: 80 })}
          ${input("prev_school", "Colegio del que viene", a.prev_school, { max: 120 })}${input("english_level", "Nivel de inglés que trae", a.english_level, { max: 60 })}
          ${select("priority", "Prioridad", Object.entries(PRI), a.priority)}${input("notes", "Comentario", a.notes, { max: 2000 })}</div>
          <label class="check"><input type="checkbox" data-f="consent" ${a.consent ? "checked" : ""}> Consentimiento de la familia para usar los datos</label>
          <button class="primary" id="ad-savedata">Guardar</button></div>
        <div class="panel"><h2>Hermanos</h2>${siblingsOf(a).map((h) => `<p><button class="link" data-sib="${h.id}">${esc(name(h))}</button> <span class="hint">${grade(h.stage, h.level)}${h.dni ? " · DNI " + esc(h.dni) : ""}</span></p>`).join("") || '<p class="muted">No hay otros hijos cargados en esta consulta.</p>'}
          <button id="ad-sib">+ Agregar hijo o hija</button></div>
        <div class="panel"><h2>Responsables</h2><div class="table-wrap"><table><tbody>
          ${guards.map((g) => `<tr><td><b>${esc(g.first_name)} ${esc(g.last_name)}</b><br><span class="hint">${esc(g.relation)}${g.dni ? " · DNI " + esc(g.dni) : ""}</span>
              ${g.occupation || g.company ? `<br><span class="hint">${esc([g.occupation, g.company && "trabaja en " + g.company].filter(Boolean).join(" · "))}</span>` : ""}
              ${g.address ? `<br><span class="hint">Domicilio: ${esc(g.address)}</span>` : ""}</td>
            <td>${g.email ? `<a href="mailto:${esc(g.email)}">${esc(g.email)}</a><br>` : ""}${g.phone ? `${esc(g.phone)}${waText(g.phone) ? ` · <a href="${waText(g.phone)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}` : ""}${g.phone2 ? `<br>${esc(g.phone2)}` : ""}</td>
            <td class="num"><button data-gedit="${g.id}">Editar</button></td></tr>`).join("") || '<tr><td class="muted">Sin responsables cargados.</td></tr>'}</tbody></table></div>
          <button id="ad-gadd">+ Agregar responsable</button></div>
        <div class="panel"><h2>Evaluaciones y entrevistas</h2><div class="table-wrap"><table><thead><tr><th>Instancia</th><th>Quién</th><th>Fecha</th><th>Estado</th><th></th></tr></thead><tbody>
          ${evals.map((e) => `<tr><td>${esc(e.kind)}${e.result ? `<br><span class="hint">${esc(e.result)}</span>` : ""}</td><td>${esc(e.who ?? "")}</td><td>${fmtDate(e.date)}</td><td><span class="chip ${EV[e.status][1]}">${EV[e.status][0]}</span></td><td class="num"><button data-eedit="${e.id}">Editar</button></td></tr>`).join("") || '<tr><td colspan="5" class="muted">Sin instancias todavía.</td></tr>'}</tbody></table></div>
          <button id="ad-eadd">+ Agregar instancia</button></div>
        ${isDir() ? `<div class="panel" id="ad-priv"><h2>Confidencial (solo Dirección)</h2>
          <label>Apoyos que necesita / inclusión<textarea data-f="support_needs" rows="2" maxlength="2000">${esc(priv?.support_needs ?? "")}</textarea></label>
          <label>Notas de entrevistas y del equipo de orientación<textarea data-f="interview_notes" rows="3" maxlength="4000">${esc(priv?.interview_notes ?? "")}</textarea></label>
          <p class="hint">Sirve para preparar los apoyos; la discapacidad no puede ser motivo de rechazo.</p><button class="primary" id="ad-savepriv">Guardar</button></div>` : ""}
      </div><aside>
        <div class="panel"><h2>Próximo paso</h2><div id="ad-next">${input("next_action", "Qué hay que hacer", a.next_action)}${input("next_date", "Para cuándo", a.next_date, { type: "date" })}</div><button id="ad-savenext">Guardar</button></div>
        <div class="panel"><h2>Documentación</h2>${[...new Set([...A.cfg.documents, ...a.documents])].map((d) => `<label class="check"><input type="checkbox" data-doc="${esc(d)}" ${a.documents.includes(d) ? "checked" : ""}> ${esc(d)}</label>`).join("")}
          <p class="hint">Marcá lo recibido. Los archivos se suben en el legajo.</p></div>
        ${a.offered_until || a.reserved_on ? `<div class="panel"><h2>Reserva</h2><p>${a.reserved_on ? `Reservada el ${fmtDate(a.reserved_on)}${a.receipt ? " · comprobante " + esc(a.receipt) : ""}` : `Vacante ofrecida hasta el ${fmtDate(a.offered_until)}`}</p></div>` : ""}
        <div class="panel"><h2>Historial</h2><ul class="adm-log">${log.map((l) => `<li><span class="hint">${new Date(l.at).toLocaleDateString("es-AR")}</span> ${esc(l.text)}</li>`).join("")}</ul></div>
        ${isDir() && a.step !== "enrolled" ? '<button class="danger" id="ad-del">Borrar consulta</button>' : ""}
      </aside></div>`;

    $("#ad-back").onclick = () => { A.open = null; run(render); };
    $$("[data-to]").forEach((b) => (b.onclick = () => run(() => patch(a, { step: b.dataset.to, ...(a.step === "withdrawn" ? { reason: null } : {}) }, "Listo"))));
    $$("[data-res]").forEach((b) => (b.onclick = () => run(async () => {
      const r = b.dataset.res, values = { resolution: r, step: "resolution" };
      if (r === "rejected") { const why = prompt("Motivo de la no admisión (queda registrado):"); if (!why?.trim()) return; values.reason = why.trim(); }
      else values.reason = null;
      if (r === "admitted") {
        const s = check(await fa().rpc("admission_summary", { p_cycle: a.cycle })).find((x) => x.stage === a.stage && x.level === a.level);
        if (s && s.free <= 0 && !confirm(`No quedan vacantes en ${grade(a.stage, a.level)} (libres: ${s.free}). ¿Admitir igual?`)) return;
        values.offered_until = new Date(Date.now() + A.cfg.reserve_days * 86400000).toLocaleDateString("sv-SE");
      } else values.offered_until = null;
      await patch(a, values, RES[r][0]);
    })));
    $("#ad-reserve")?.addEventListener("click", () => run(async () => {
      const receipt = prompt("Número de comprobante de la reserva (podés dejarlo vacío). El cobro se hace por fuera del sistema.");
      if (receipt === null) return;
      await patch(a, { step: "reserved", receipt: receipt.trim() || null }, "Vacante reservada");
    }));
    $("#ad-drop")?.addEventListener("click", () => run(async () => {
      const why = prompt("¿Por qué desistió?"); if (!why?.trim()) return;
      await patch(a, { step: "withdrawn", reason: why.trim() });
    }));
    $("#ad-enroll")?.addEventListener("click", () => enroll(a));
    $("#ad-activate")?.addEventListener("click", () => run(async () => {
      if (!confirm(`${name(a)} pasa a ser alumno activo y aparece en cursos, asistencia y legajos. ¿Activar?`)) return;
      check(await fa().rpc("admission_activate", { p_id: a.id })); toast("Alumno activado"); await reload();
    }));
    $("#ad-savedata").onclick = () => run(async () => {
      const v = read($("#ad-data")); const [stage, level] = v.grade.split("-"); delete v.grade;
      v.dni = digits(v.dni);
      if (v.dni && !/^\d{6,9}$/.test(v.dni)) return toast("El DNI tiene que tener entre 6 y 9 números.", true);
      if (!v.first_name || !v.last_name) return toast("Nombre y apellido no pueden quedar vacíos.", true);
      // El domicilio familiar es el mismo para los hermanos.
      for (const h of siblingsOf(a)) if (v.address !== a.address || v.city !== a.city) check(await fa().from("admission_applicants").update({ address: v.address, city: v.city }).eq("id", h.id).select("id"));
      await patch(a, { ...v, stage, level: Number(level) });
    });
    $("#ad-savenext").onclick = () => run(() => patch(a, read($("#ad-next").parentElement)));
    $("#ad-savepriv")?.addEventListener("click", () => run(async () => {
      check(await fa().from("admission_private").upsert({ applicant_id: a.id, ...read($("#ad-priv")) }, { onConflict: "applicant_id" })); toast("Guardado");
    }));
    $$("[data-doc]").forEach((c) => (c.onchange = () => run(() => patch(a, { documents: $$("[data-doc]").filter((x) => x.checked).map((x) => x.dataset.doc) }))));
    $("#ad-sib").onclick = () => siblingForm(a);
    $$("[data-sib]").forEach((b) => (b.onclick = () => { A.open = b.dataset.sib; run(render); window.scrollTo(0, 0); }));
    $("#ad-gadd").onclick = () => guardianForm(a);
    $$("[data-gedit]").forEach((b) => (b.onclick = () => guardianForm(a, guards.find((g) => g.id === b.dataset.gedit))));
    $("#ad-eadd").onclick = () => evalForm(a);
    $$("[data-eedit]").forEach((b) => (b.onclick = () => evalForm(a, evals.find((e) => e.id === b.dataset.eedit))));
    $("#ad-del")?.addEventListener("click", () => run(async () => {
      if (!confirm(`¿Borrar la consulta de ${name(a)} y todo lo cargado? No se puede deshacer.`)) return;
      check(await fa().from("admission_applicants").delete().eq("id", a.id)); A.open = null; toast("Borrada"); await reload();
    }));
  }

  function itemForm(title, fields, table, a, row, check2, also) {
    const m = modal(`<h3>${title}</h3><div class="leg-fields">${fields}</div>
      <div class="toolbar">${row ? '<button class="danger" id="ad-idel">Borrar</button>' : ""}<span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="ad-isave">Guardar</button></div>`);
    $("#ad-isave", m).onclick = () => run(async () => {
      const v = read(m), bad = check2(v);
      if (bad) return toast(bad, true);
      check(row ? await fa().from(table).update(v).eq("id", row.id) : await fa().from(table).insert({ applicant_id: a.id, ...v }));
      await also?.(v);
      m.remove(); toast("Guardado"); await reload();
    });
    $("#ad-idel", m)?.addEventListener("click", () => run(async () => {
      if (!confirm("¿Borrar?")) return;
      check(await fa().from(table).delete().eq("id", row.id)); await also?.(null); m.remove(); await reload();
    }));
  }
  const guardianForm = (a, g) => itemForm(g ? "Responsable" : "Agregar responsable",
    input("first_name", "Nombre *", g?.first_name, { max: 80 }) + input("last_name", "Apellido *", g?.last_name, { max: 80 })
    + select("relation", "Vínculo", ["Madre", "Padre", "Tutor/a", "Abuelo/a", "Otro"].map((x) => [x, x]), g?.relation ?? "Padre")
    + input("dni", "DNI", g?.dni, { max: 12 }) + input("email", "Email", g?.email, { type: "email" }) + input("phone", "Teléfono", g?.phone, { max: 40 })
    + input("phone2", "Otro teléfono", g?.phone2, { max: 40 }) + input("occupation", "¿A qué se dedica?", g?.occupation, { max: 80 })
    + input("company", "¿Dónde trabaja?", g?.company, { max: 80 }) + input("address", "Domicilio (si no vive con los hijos)", g?.address),
    "admission_guardians", a, g, (v) => { v.dni = digits(v.dni); return !v.first_name || !v.last_name ? "Completá nombre y apellido." : v.dni && !/^\d{6,9}$/.test(v.dni) ? "El DNI tiene que tener entre 6 y 9 números."
      : v.email && !EMAIL_OK(v.email) ? "Revisá el email: tiene que ser como nombre@dominio.com." : null; },
    async (v) => {
      for (const h of siblingsOf(a)) {
        const same = g && guardsOf(h.id).find((x) => x.first_name === g.first_name && x.last_name === g.last_name && x.relation === g.relation);
        if (!v) { if (same) check(await fa().from("admission_guardians").delete().eq("id", same.id)); }
        else if (same) check(await fa().from("admission_guardians").update(v).eq("id", same.id));
        else if (!g) check(await fa().from("admission_guardians").insert({ applicant_id: h.id, ...v }));
      }
    });
  const evalForm = (a, e) => itemForm("Evaluación o entrevista",
    `<label>Instancia *<input data-f="kind" maxlength="80" list="ad-kinds" value="${esc(e?.kind ?? "")}"></label><datalist id="ad-kinds">${A.cfg.evaluations.map((x) => `<option>${esc(x)}</option>`).join("")}</datalist>`
    + input("who", "Quién la toma", e?.who, { max: 120 }) + input("date", "Fecha", e?.date, { type: "date" })
    + select("status", "Estado", Object.entries(EV).map(([k, v]) => [k, v[0]]), e?.status ?? "planned") + input("result", "Resultado", e?.result),
    "admission_evaluations", a, e, (v) => (!v.kind ? "Elegí la instancia." : null));

  async function enroll(a) {
    await run(async () => {
      const all = check(await sb.from("courses").select("id, name, stage, level, division")) ?? [];
      // Hermanos de la misma consulta que también tienen la vacante reservada: se matriculan juntos.
      const sibs = siblingsOf(a).filter((x) => x.step === "reserved");
      const pending = siblingsOf(a).filter((x) => !["reserved", "enrolled", "withdrawn"].includes(x.step));
      const divs = (x) => all.filter((c) => c.stage === x.stage && c.level === x.level).sort((p, q) => p.division.localeCompare(q.division));
      const row = (x, on) => `<div class="ad-enr-row">${sibs.length ? `<label class="check"><input type="checkbox" data-enr="${x.id}" ${on ? "checked" : ""} ${x.id === a.id ? "disabled" : ""}></label>` : ""}
        <span class="ad-enr-name"><b>${esc(name(x))}</b><small>${esc(grade(x.stage, x.level))}</small></span>
        <select data-div="${x.id}">${opts(divs(x).map((c) => [c.division, courseLabel(c, "es")]), "A")}</select></div>`;
      const m = modal(`<h3>Matricular${sibs.length ? " a los hermanos" : ` a ${esc(name(a))}`}</h3>
        <p>Se crean ${sibs.length ? "los alumnos" : "el alumno"} en su curso, la familia, los responsables (con emergencia y retiro) y el legajo con lo ya cargado.${sibs.length ? " Quedan como hermanos en la misma familia." : ""}</p>
        <div class="ad-enr">${row(a, true)}${sibs.map((x) => row(x, true)).join("")}</div>
        ${pending.length ? `<p class="hint">${pending.map((x) => esc(name(x))).join(", ")} todavía no ${pending.length === 1 ? "tiene" : "tienen"} la vacante reservada: cuando se matricule${pending.length === 1 ? "" : "n"}, se suma${pending.length === 1 ? "" : "n"} a esta familia.</p>` : ""}
        <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="ad-ok">Matricular</button></div>`);
      $("#ad-ok", m).onclick = () => run(async () => {
        const who = [a, ...sibs.filter((x) => $(`[data-enr="${x.id}"]`, m).checked)];
        for (const x of who) {
          if (!divs(x).length) throw new Error(`No hay curso armado para ${name(x)}.`);
          check(await fa().rpc("admission_enroll", { p_id: x.id, p_division: $(`[data-div="${x.id}"]`, m).value }));
        }
        m.remove(); toast(who.length === 1 ? "Matriculado" : `${who.length} hermanos matriculados`); await reload();
      });
    });
  }

  // ---------- vacantes ----------
  async function vacancies() {
    const rows = check(await fa().rpc("admission_summary", { p_cycle: A.cycle })) ?? [];
    const waiting = A.apps.filter((a) => a.resolution === "waitlist" && a.step !== "withdrawn")
      .sort((x, y) => GRADES.findIndex(([s, l]) => s === x.stage && l === x.level) - GRADES.findIndex(([s, l]) => s === y.stage && l === y.level)
        || PRI_ORDER[x.priority] - PRI_ORDER[y.priority] || x.created_at.localeCompare(y.created_at));
    const num = (r, k) => isDir() ? `<input class="adm-num" type="number" min="0" max="500" data-k="${k}" value="${r[k]}">` : r[k];
    box().innerHTML = `
      <div class="panel toolbar"><label>Ciclo <select id="ad-cycle">${opts(cycles().map((y) => [y, y]), A.cycle)}</select></label></div>
      <div class="panel"><h2>Vacantes ${A.cycle}</h2><div class="table-wrap"><table><thead><tr><th>Sala / grado</th><th class="num">Cupo</th><th class="num">No siguen</th><th class="num">Alumnos que siguen</th><th class="num">Reservadas</th><th class="num">Admitidos sin reservar</th><th class="num">Libres</th><th class="num">En espera</th></tr></thead><tbody>
        ${rows.map((r) => `<tr data-s="${r.stage}" data-l="${r.level}"><td>${grade(r.stage, r.level)}</td><td class="num">${num(r, "capacity")}</td><td class="num">${num(r, "leaving")}</td><td class="num">${r.continuing}</td><td class="num">${r.reserved}</td><td class="num">${r.admitted}</td>
          <td class="num">${r.capacity ? `<span class="chip ${r.free > 0 ? "ok" : r.free === 0 ? "warn" : "alert"}">${r.free}</span>` : '<span class="hint">sin cupo</span>'}</td><td class="num">${r.waitlist}</td></tr>`).join("")}</tbody></table></div>
        <p class="hint">"Alumnos que siguen": los de hoy que ese año pasarían a esa sala o grado, menos los que avisaron que no siguen.${isDir() ? " El cupo y los que no siguen se guardan al cambiar." : ""}</p></div>
      <div class="panel"><h2>Lista de espera</h2><div class="table-wrap"><table><thead><tr><th>Sala / grado</th><th>Aspirante</th><th>Prioridad</th><th>Consulta</th></tr></thead><tbody>
        ${waiting.map((a) => `<tr><td>${grade(a.stage, a.level)}</td><td>${sectionOn("admisiones") ? `<button class="link" data-app="${a.id}">${esc(name(a))}</button>` : esc(name(a))}</td><td>${PRI[a.priority]}</td><td>${fmtDate(a.created_at.slice(0, 10))}</td></tr>`).join("") || '<tr><td colspan="4" class="muted">Nadie en lista de espera.</td></tr>'}</tbody></table></div></div>`;
    $("#ad-cycle").onchange = (e) => { A.cycle = Number(e.target.value); run(reload); };
    $$("[data-app]").forEach((b) => (b.onclick = () => { A.open = b.dataset.app; run(render); }));
    $$(".adm-num").forEach((i) => (i.onchange = () => run(async () => {
      const tr = i.closest("tr"), val = (k) => Math.max(0, Math.min(500, Math.round(Number($(`[data-k="${k}"]`, tr).value) || 0)));
      check(await fa().from("admission_vacancies").upsert({ cycle: A.cycle, stage: tr.dataset.s, level: Number(tr.dataset.l), capacity: val("capacity"), leaving: val("leaving") }, { onConflict: "cycle,stage,level" }));
      toast("Guardado"); await vacancies();
    })));
  }

  // ---------- ajustes ----------
  function settings() {
    const c = A.cfg, lines = (k, label) => `<label>${label} (una por línea)<textarea data-f="${k}" rows="7">${esc(c[k].join("\n"))}</textarea></label>`;
    box().innerHTML = `<div class="panel" id="ad-cfg"><h2>Ajustes de admisión</h2><div class="leg-fields">
      ${input("cycle", "Ciclo lectivo que se está inscribiendo", c.cycle, { type: "number" })}${input("reserve_days", "Días para reservar la vacante", c.reserve_days, { type: "number" })}</div>
      ${lines("documents", "Documentos que se piden")}${lines("evaluations", "Instancias de evaluación")}<button class="primary" id="ad-savecfg">Guardar</button></div>`;
    $("#ad-savecfg").onclick = () => run(async () => {
      const v = read($("#ad-cfg")), list = (t) => [...new Set(String(t ?? "").split("\n").map((x) => x.trim()).filter(Boolean))];
      const cycle = Number(v.cycle), reserve_days = Number(v.reserve_days);
      if (!(cycle >= 2027 && cycle <= 2100) || !(reserve_days >= 1 && reserve_days <= 90)) return toast("Revisá el año y los días.", true);
      check(await fa().from("admission_settings").update({ cycle, reserve_days, documents: list(v.documents), evaluations: list(v.evaluations) }).eq("id", 1));
      A.cycle = cycle; toast("Guardado"); await reload();
    });
  }
})();
