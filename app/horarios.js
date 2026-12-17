/* Nexo – Horarios del colegio (migración 074). Tarjeta propia del inicio.
 * Dirección: arma el horario en un borrador (a mano o con "Armar automáticamente"), lo publica y
 * mantiene el plan de estudios, los docentes y su disponibilidad, la campana y las aulas.
 * Resto del personal: ve el horario publicado (por curso, por docente o por aula).
 * Cada docente con usuario vinculado carga su disponibilidad (bloqueos y preferencias).
 * Los permisos y los choques (curso, docente por hora, capacidad del aula) los controla la base. */
"use strict";
(function () {
  const DIAS = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const STG = { jardin: "Jardín", primaria: "Primaria", secundaria: "Secundaria" };
  const TIPO_AULA = { curso: "Aula del curso", laboratorio: "Laboratorio", informatica: "Informática", gimnasio: "Gimnasio / Patio", taller: "Taller", arte: "Arte", musica: "Música", externa: "Externa", otra: "Otra" };
  const PALETTE = ["#dbe8f7", "#e3f1e0", "#fbe9d7", "#f1e0f5", "#fff3c4", "#dff3f1", "#f9dfe3", "#e8e4f7", "#e9eedb", "#f5e6da"];
  const H = { tab: "grilla", mode: "curso", sel: null, ver: "borrador", pick: null, stage: "primaria", plancourse: null, d: null };
  const dir = () => S.profile?.role === "direccion";
  const box = () => $("#hor-main");
  const anio = () => window.CAL?.year ?? new Date().getFullYear();
  const hm = (t) => String(t ?? "").slice(0, 5);
  const mins = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
  const by = (list, k = "id") => Object.fromEntries((list ?? []).map((x) => [x[k], x]));
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${String(v) === String(cur ?? "") ? "selected" : ""}>${esc(l)}</option>`;

  function modal(html, wide) {
    const m = document.createElement("div");
    m.className = "msg-modal";
    m.innerHTML = `<div class="msg-modal-box ${wide ? "hor-wide" : ""}">${html}</div>`;
    document.body.appendChild(m);
    m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) m.remove(); });
    return m;
  }

  // ---------- datos ----------
  async function load() {
    const y = anio();
    const q = (t, f) => fetchAll(() => { let x = sb.from(t).select("*"); if (f) x = f(x); return x; });
    const [cursos, materias, aulas, cursoAula, docentes, campanas, asig, codoc, disp, versiones] = await Promise.all([
      sb.rpc("hor_cursos", { p_anio: y }).then(check),
      q("hor_materias", (x) => x.order("nombre")), q("hor_aulas", (x) => x.order("nombre")), q("hor_curso_aula"),
      q("hor_docentes", (x) => x.order("nombre")), q("hor_campanas", (x) => x.eq("anio", y)),
      q("hor_asignaciones", (x) => x.eq("anio", y)), q("hor_codocentes"),
      q("hor_disponibilidad", (x) => x.eq("anio", y)), q("hor_versiones", (x) => x.eq("anio", y).order("creado_at", { ascending: false })),
    ]);
    const campIds = campanas.map((c) => c.id);
    const bloques = campIds.length ? await fetchAll(() => sb.from("hor_bloques").select("*").in("campana_id", campIds).order("orden")) : [];
    const d = { cursos: sortCourses(cursos ?? []), materias, aulas, cursoAula: by(cursoAula, "course_id"), docentes, campanas, bloques, asig, codoc, disp, versiones };
    d.M = by(materias); d.A = by(aulas); d.D = by(docentes); d.C = by(d.cursos); d.AS = by(asig);
    d.color = (mid) => d.M[mid]?.color || PALETTE[(materias.findIndex((m) => m.id === mid) + PALETTE.length) % PALETTE.length];
    d.me = docentes.find((x) => x.user_id === S.profile?.id) ?? null;
    H.d = d;
    await loadClases();
    return d;
  }
  // Versión visible: Dirección elige borrador o publicado; el resto, solo publicado.
  function version() {
    const v = H.d.versiones;
    return (dir() && H.ver === "borrador" ? v.find((x) => x.estado === "borrador") : null) ?? v.find((x) => x.estado === "publicado") ?? null;
  }
  async function loadClases() {
    const v = version();
    H.d.clases = v ? await fetchAll(() => sb.from("hor_clases").select("*").eq("version_id", v.id)) : [];
  }
  const editable = () => dir() && version()?.estado === "borrador";

  // Campana de un nivel (o la general) y sus bloques.
  function camp(stage) {
    const c = H.d.campanas.find((x) => x.stage === stage) ?? H.d.campanas.find((x) => x.stage == null);
    if (!c) return null;
    const bl = H.d.bloques.filter((b) => b.campana_id === c.id).sort((a, b) => a.orden - b.orden);
    return { ...c, bl, mods: bl.filter((b) => b.tipo === "modulo"), dias: [...c.dias].sort() };
  }
  const stageOf = (courseId) => H.d.C[courseId]?.stage ?? "primaria";
  function horas(courseId, modulo) {
    const b = camp(stageOf(courseId))?.mods.find((x) => x.modulo === modulo);
    return b ? [mins(b.inicio), mins(b.fin)] : null;
  }
  const docsOf = (a) => [a.docente_id, ...H.d.codoc.filter((c) => c.asignacion_id === a.id).map((c) => c.docente_id)].filter(Boolean);
  const cname = (id) => H.d.C[id]?.name ?? id;
  const dname = (id) => H.d.D[id]?.nombre ?? "Sin docente";

  // ---------- motor de reglas (lo usan la carga manual y el armado automático) ----------
  class Ctx {
    constructor(clases) {
      this.cells = new Set(); this.doc = {}; this.aula = {}; this.asigDay = {}; this.asigBlocks = {}; this.docDay = {}; this.docWeek = {};
      this.dispo = {};
      H.d.disp.forEach((x) => (this.dispo[`${x.docente_id}|${x.stage}|${x.dia}|${x.modulo}`] = x));
      clases.forEach((c) => this.add(c));
    }
    add(c) {
      const a = H.d.AS[c.asignacion_id]; if (!a) return;
      const h = horas(c.course_id, c.modulo) ?? [0, 0];
      this.cells.add(`${c.course_id}|${c.dia}|${c.modulo}`);
      for (const d of docsOf(a)) {
        (this.doc[d] ??= {})[c.dia] ??= []; this.doc[d][c.dia].push(h);
        (this.docDay[d] ??= {})[c.dia] = (this.docDay[d][c.dia] ?? 0) + 1;
        this.docWeek[d] = (this.docWeek[d] ?? 0) + 1;
      }
      if (c.aula_id) { (this.aula[c.aula_id] ??= {})[c.dia] ??= []; this.aula[c.aula_id][c.dia].push(h); }
      const k = `${a.id}|${c.dia}`;
      (this.asigBlocks[k] ??= new Set()).add(c.bloque_id);
      this.asigDay[a.id] = (this.asigDay[a.id] ?? 0) + 1;
    }
    overlaps(list, h) { return (list ?? []).filter(([s, e]) => s < h[1] && h[0] < e).length; }
    // Aula para una asignación en un horario: la del curso o una libre del tipo pedido.
    aulaFor(a, dia, hs) {
      if (a.tipo_aula === "curso") return H.d.cursoAula[a.course_id]?.aula_id ?? null;
      const cand = H.d.aulas.filter((x) => x.activa && x.tipo === a.tipo_aula);
      if (!cand.length) return null;
      return cand.find((x) => hs.every((h) => this.overlaps(this.aula[x.id]?.[dia], h) < x.capacidad_simultanea))?.id ?? -1;
    }
    // Revisa ubicar la asignación "a" el día "dia" en los módulos "mods" (1 o 2 seguidos).
    // Devuelve { hard: [...], soft: [...], aula, pen } — hard impide; soft avisa (o suma penalidad).
    check(a, dia, mods, bloqueId = "nuevo") {
      const hard = [], soft = []; let pen = 0, pref = 0;
      const hs = mods.map((m) => horas(a.course_id, m));
      if (hs.some((h) => !h)) return { hard: ["Ese módulo no existe en la campana."], soft, pen };
      if (mods.some((m) => this.cells.has(`${a.course_id}|${dia}|${m}`))) hard.push("El curso ya tiene clase en ese módulo.");
      const stage = stageOf(a.course_id);
      for (const d of docsOf(a)) {
        const doc = H.d.D[d];
        if (hs.some((h) => this.overlaps(this.doc[d]?.[dia], h))) hard.push(`${doc?.nombre ?? "El docente"} ya tiene clase en ese horario.`);
        for (const m of mods) {
          const x = this.dispo[`${d}|${stage}|${dia}|${m}`];
          if (x?.tipo === "bloqueo") soft.push(`${doc?.nombre} marcó que no puede (${DIAS[dia]}, módulo ${m}).`), pen += 1000;
          else if (x?.tipo === "preferencia") pen += x.peso, pref++;
        }
        if (doc?.max_horas_dia && (this.docDay[d]?.[dia] ?? 0) + mods.length > doc.max_horas_dia) soft.push(`${doc.nombre} supera su máximo de ${doc.max_horas_dia} h por día.`), pen += 1000;
        if (doc?.max_horas_semana && (this.docWeek[d] ?? 0) + mods.length > doc.max_horas_semana) soft.push(`${doc.nombre} supera su máximo de ${doc.max_horas_semana} h por semana.`), pen += 1000;
        const days = Object.keys(this.docDay[d] ?? {}).filter((k) => this.docDay[d][k] > 0);
        if (doc?.max_dias_semana && !days.includes(String(dia)) && days.length + 1 > doc.max_dias_semana) soft.push(`${doc.nombre} supera su máximo de ${doc.max_dias_semana} días.`), pen += 1000;
        if (!days.includes(String(dia))) pen += 3;   // preferir concentrar días del docente
      }
      const blocks = this.asigBlocks[`${a.id}|${dia}`];
      if (blocks && !blocks.has(bloqueId) && blocks.size + 1 > a.max_bloques_dia) soft.push(`${H.d.M[a.materia_id]?.nombre} ya tiene ${blocks.size} bloque(s) ese día (máximo ${a.max_bloques_dia}).`), pen += 1000;
      if (blocks?.size) pen += 20;
      const aula = this.aulaFor(a, dia, hs);
      if (aula === -1) hard.push(`No hay ${TIPO_AULA[a.tipo_aula].toLowerCase()} libre en ese horario.`);
      return { hard, soft, aula: aula === -1 ? null : aula, pen, pref };
    }
  }
  // Módulos dobles: dos módulos seguidos sin recreo en el medio.
  function pairs(stage) {
    const c = camp(stage); if (!c) return [];
    const out = [];
    for (let i = 0; i < c.bl.length - 1; i++) if (c.bl[i].tipo === "modulo" && c.bl[i + 1].tipo === "modulo") out.push([c.bl[i].modulo, c.bl[i + 1].modulo]);
    return out;
  }
  function pending(a, clases = H.d.clases) {
    const mine = clases.filter((c) => c.asignacion_id === a.id);
    const groups = {}; mine.forEach((c) => (groups[c.bloque_id] = (groups[c.bloque_id] ?? 0) + 1));
    const dobles = Object.values(groups).filter((n) => n >= 2).length;
    const left = a.horas_semana - mine.length, dleft = Math.max(0, Math.min(a.modulos_dobles - dobles, Math.floor(left / 2)));
    return { placed: mine.length, left, dleft, sleft: left - dleft * 2 };
  }

  // ---------- entrada ----------
  async function enter() {
    show("hor");
    paintWho();
    await run(async () => {
      await load();
      if (!dir()) {
        H.tab = "grilla";
        if (H.d.me && !H.sel) { H.mode = "docente"; H.sel = H.d.me.id; }
      } else if (!H.d.versiones.some((v) => v.estado === "borrador")) {
        check(await sb.rpc("hor_borrador", { p_anio: anio() }));
        await load();
      }
      render();
    });
  }
  const reload = () => run(async () => { await load(); render(); });
  function tabs() {
    const t = dir() ? [["grilla", "Horario"], ["plan", "Plan de estudios"], ["docentes", "Docentes"], ["campana", "Campana horaria"], ["catalogos", "Aulas y materias"], ["versiones", "Publicar"], ["ayuda", "Ayuda"]]
      : [["grilla", "Horario"], ...(H.d.me ? [["midisp", "Mi disponibilidad"]] : []), ["ayuda", "Ayuda"]];
    $("#hor-tabs").innerHTML = t.map(([k, l]) => `<button data-htab="${k}" class="${H.tab === k ? "active" : ""}">${l}</button>`).join("");
    $$("[data-htab]").forEach((b) => (b.onclick = () => { H.tab = b.dataset.htab; H.pick = null; render(); }));
  }
  function render() {
    tabs();
    const f = { grilla, plan, docentes, campana, catalogos, versiones, midisp: () => dispEditor(H.d.me.id, true), ayuda }[H.tab] ?? grilla;
    f();
  }

  // ---------- ayuda: el manual de uso ilustrado ----------
  function ayuda() {
    $("#hor-main").innerHTML = `<div class="toolbar" style="margin:.8rem 0"><div><h2 style="margin:0">Manual de uso de Horarios</h2>
        <span class="hint">Paso a paso, con pantallas de ejemplo.</span></div><div class="spacer"></div>
        <a href="manual_horarios.pdf" download="Manual Horarios.pdf"><button>Descargar PDF</button></a>
        <a href="manual_horarios.html" target="_blank" rel="noopener"><button>Abrir en otra pestaña</button></a></div>
      <iframe src="manual_horarios.html" title="Manual de Horarios" style="width:100%;height:calc(100vh - 220px);min-height:560px;border:1px solid var(--line);border-radius:12px;background:#e9ecef"></iframe>`;
  }

  // ---------- grilla ----------
  function setupHint() {
    const miss = [];
    if (!H.d.campanas.length || !camp("primaria")?.mods.length) miss.push(`cargar la <a href="#" data-goto="campana">campana horaria</a>`);
    if (!H.d.asig.length) miss.push(`armar el <a href="#" data-goto="plan">plan de estudios</a> (materias, docentes y horas de cada curso)`);
    return miss.length && dir() ? `<div class="panel hor-empty"><b>Para empezar:</b> ${miss.join(" y ")}.</div>` : "";
  }
  function grilla() {
    const d = H.d, v = version();
    const opts = H.mode === "curso" ? d.cursos.map((c) => [c.id, c.name]) : H.mode === "docente" ? d.docentes.filter((x) => x.activo && (dir() || x.id === d.me?.id || d.asig.some((a) => docsOf(a).includes(x.id)))).map((x) => [x.id, x.nombre]) : d.aulas.filter((x) => x.activa).map((x) => [x.id, x.nombre]);
    if (!opts.some(([k]) => String(k) === String(H.sel))) H.sel = (H.mode === "curso" && d.cursos.find((c) => d.asig.some((a) => a.course_id === c.id))?.id) || (opts[0]?.[0] ?? null);
    const pub = d.versiones.find((x) => x.estado === "publicado");
    box().innerHTML = `${setupHint()}
      <div class="toolbar">
        <div class="seg">${[["curso", "Por curso"], ["docente", "Por docente"], ["aula", "Por aula"]].map(([k, l]) => `<button data-mode="${k}" class="${H.mode === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <label>${H.mode === "curso" ? "Curso" : H.mode === "docente" ? "Docente" : "Aula"}<select id="h-sel">${opts.map(([k, l]) => opt(k, l, H.sel)).join("")}</select></label>
        ${dir() ? `<div class="seg">${[["borrador", "Borrador"], ["publicado", "Publicado"]].map(([k, l]) => `<button data-ver="${k}" class="${H.ver === k ? "on" : ""}" ${k === "publicado" && !pub ? "disabled" : ""}>${l}</button>`).join("")}</div>` : ""}
        <div class="spacer"></div>
        ${editable() ? `<button id="h-auto" class="primary">Armar automáticamente</button><button id="h-clear">Vaciar…</button>` : ""}
        <button id="h-print">Imprimir</button>
      </div>
      ${v ? "" : `<p class="hint">Todavía no hay un horario publicado para ${anio()}.</p>`}
      <div class="hor-layout"><div id="h-grids"></div>${editable() && H.mode === "curso" ? `<aside class="hor-bank card" id="h-bank"></aside>` : ""}</div>`;
    $$("[data-goto]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); H.tab = a.dataset.goto; render(); }));
    $$("[data-mode]").forEach((b) => (b.onclick = () => { H.mode = b.dataset.mode; H.sel = H.mode === "docente" && d.me ? d.me.id : null; H.pick = null; grilla(); }));
    $$("[data-ver]").forEach((b) => (b.onclick = () => run(async () => { H.ver = b.dataset.ver; H.pick = null; await loadClases(); grilla(); })));
    $("#h-sel").onchange = (e) => { H.sel = e.target.value; H.pick = null; grilla(); };
    $("#h-print").onclick = printGrid;
    if ($("#h-auto")) $("#h-auto").onclick = autoDialog;
    if ($("#h-clear")) $("#h-clear").onclick = clearDialog;
    paintGrids();
  }
  // Qué clases y con qué campana(s) se dibuja la selección.
  function selection() {
    const d = H.d, all = d.clases;
    if (H.mode === "curso") return [{ stage: stageOf(H.sel), clases: all.filter((c) => c.course_id === H.sel) }];
    const mine = all.filter((c) => (H.mode === "docente" ? docsOf(d.AS[c.asignacion_id] ?? {}).includes(Number(H.sel)) : c.aula_id === Number(H.sel)));
    const stages = [...new Set(mine.map((c) => stageOf(c.course_id)))];
    if (!stages.length) stages.push(H.mode === "docente" ? (d.asig.find((a) => docsOf(a).includes(Number(H.sel))) ? stageOf(d.asig.find((a) => docsOf(a).includes(Number(H.sel))).course_id) : "primaria") : "primaria");
    return stages.sort((a, b) => STAGE_ORDER[a] - STAGE_ORDER[b]).map((s) => ({ stage: s, clases: mine.filter((c) => stageOf(c.course_id) === s) }));
  }
  function gridHTML(stage, clases, { forPrint = false } = {}) {
    const c = camp(stage), d = H.d;
    if (!c?.mods.length) return `<p class="hint">No hay campana horaria cargada${dir() ? "" : " todavía"}.</p>`;
    const ctx = editable() && H.mode === "curso" ? new Ctx(d.clases) : null;
    const pickA = H.pick ? d.AS[H.pick] : null;
    const dispo = H.mode === "docente" ? by(d.disp.filter((x) => x.docente_id === Number(H.sel) && x.stage === stage).map((x) => ({ ...x, k: `${x.dia}|${x.modulo}` })), "k") : {};
    const cell = (dia, m) => {
      const here = clases.filter((x) => x.dia === dia && x.modulo === m);
      if (here.length) return here.map((x) => {
        const a = d.AS[x.asignacion_id]; if (!a) return "";
        const blk = d.disp.find((q) => docsOf(a).includes(q.docente_id) && q.stage === stage && q.dia === dia && q.modulo === m && q.tipo === "bloqueo");
        const sub = H.mode === "curso" ? dname(a.docente_id) : cname(x.course_id) + (H.mode === "aula" ? " · " + dname(a.docente_id) : "");
        const aula = H.mode !== "aula" && x.aula_id && d.A[x.aula_id]?.tipo !== "curso" ? `<small>${esc(d.A[x.aula_id]?.nombre)}</small>` : "";
        return `<div class="hor-cls ${blk ? "warn" : ""} ${x.fijada ? "fix" : ""}" style="background:${d.color(a.materia_id)}" data-cls="${x.id}" title="${blk ? "El docente marcó que no puede en este horario" : ""}">
          <b>${esc(d.M[a.materia_id]?.nombre ?? "")}</b><small>${esc(sub)}</small>${aula}${x.fijada && !forPrint ? '<i title="Fijada: el armado automático no la mueve">📌</i>' : ""}</div>`;
      }).join("");
      if (H.mode === "docente" && dispo[`${dia}|${m}`] && !forPrint) return `<div class="hor-free ${dispo[`${dia}|${m}`].tipo}">${dispo[`${dia}|${m}`].tipo === "bloqueo" ? "No puede" : "Prefiere evitar"}</div>`;
      if (ctx && pickA) {
        const r = ctx.check(pickA, dia, [m]);
        return `<button class="hor-slot ${r.hard.length ? "no" : r.soft.length ? "soft" : "ok"}" data-slot="${dia}|${m}" title="${esc([...r.hard, ...r.soft].join("\n") || "Ubicar acá")}">${r.hard.length ? "✕" : "+"}</button>`;
      }
      return "";
    };
    return `<div class="table-wrap"><table class="hor-grid"><thead><tr><th>${STG[stage]}</th>${c.dias.map((x) => `<th>${DIAS[x]}</th>`).join("")}</tr></thead><tbody>
      ${c.bl.map((b) => b.tipo === "modulo"
        ? `<tr><th class="hor-time"><b>${b.modulo}°</b><small>${hm(b.inicio)}–${hm(b.fin)}</small></th>${c.dias.map((x) => `<td>${cell(x, b.modulo)}</td>`).join("")}</tr>`
        : `<tr class="hor-break"><th class="hor-time"><small>${hm(b.inicio)}–${hm(b.fin)}</small></th><td colspan="${c.dias.length}">${b.tipo === "recreo" ? "Recreo" : "Almuerzo"}</td></tr>`).join("")}
      </tbody></table></div>`;
  }
  function paintGrids() {
    const sel = selection();
    $("#h-grids").innerHTML = sel.map((s) => gridHTML(s.stage, s.clases)).join("") + (H.mode !== "curso" ? `<p class="hint">${loadLine()}</p>` : "");
    $$("[data-slot]").forEach((b) => (b.onclick = () => { const [dia, m] = b.dataset.slot.split("|").map(Number); placeManual(dia, m); }));
    $$("[data-cls]").forEach((el) => (el.onclick = () => classMenu(Number(el.dataset.cls))));
    if ($("#h-bank")) paintBank();
  }
  function loadLine() {
    if (H.mode !== "docente") return "";
    const id = Number(H.sel), plan = H.d.asig.filter((a) => docsOf(a).includes(id)).reduce((s, a) => s + a.horas_semana, 0);
    const placed = H.d.clases.filter((c) => docsOf(H.d.AS[c.asignacion_id] ?? {}).includes(id)).length;
    return `Carga: <b>${placed}</b> de ${plan} módulos del plan ubicados.`;
  }
  function paintBank() {
    const list = H.d.asig.filter((a) => a.course_id === H.sel).sort((a, b) => (H.d.M[a.materia_id]?.nombre ?? "").localeCompare(H.d.M[b.materia_id]?.nombre ?? ""));
    const tot = list.reduce((s, a) => s + a.horas_semana, 0), placed = list.reduce((s, a) => s + pending(a).placed, 0);
    $("#h-bank").innerHTML = `<h3>Para ubicar</h3><p class="hint">${placed} de ${tot} módulos ubicados${camp(stageOf(H.sel)) ? ` · la campana tiene ${camp(stageOf(H.sel)).mods.length * camp(stageOf(H.sel)).dias.length}` : ""}.</p>
      ${list.length ? list.map((a) => { const p = pending(a);
        return `<button class="hor-bank-item ${H.pick === a.id ? "on" : ""} ${p.left <= 0 ? "done" : ""}" data-pick="${a.id}" style="--c:${H.d.color(a.materia_id)}" ${p.left <= 0 ? "disabled" : ""}>
          <b>${esc(H.d.M[a.materia_id]?.nombre)}</b><small>${esc(dname(a.docente_id))}${a.tipo_aula !== "curso" ? " · " + TIPO_AULA[a.tipo_aula] : ""}</small>
          <span>${p.left <= 0 ? "✓ completa" : `faltan ${p.left}${p.dleft ? ` (${p.dleft} doble${p.dleft > 1 ? "s" : ""})` : ""}`}</span></button>`; }).join("")
        : `<p class="hint">Este curso no tiene materias en el plan. <a href="#" data-goto="plan">Cargarlas</a></p>`}
      ${H.pick ? `<p class="hint">Elegí un casillero <b>+</b> de la grilla. Verde: libre · Amarillo: con aviso · ✕: no se puede.</p><button class="link" id="h-unpick">Cancelar</button>` : `<p class="hint">Tocá una materia y después el casillero donde va.</p>`}`;
    $$("[data-pick]", $("#h-bank")).forEach((b) => (b.onclick = () => { H.pick = H.pick === Number(b.dataset.pick) ? null : Number(b.dataset.pick); paintGrids(); }));
    $$("[data-goto]", $("#h-bank")).forEach((a) => (a.onclick = (e) => { e.preventDefault(); H.tab = a.dataset.goto; H.plancourse = H.sel; render(); }));
    if ($("#h-unpick")) $("#h-unpick").onclick = () => { H.pick = null; paintGrids(); };
  }
  async function placeManual(dia, m) {
    const a = H.d.AS[H.pick], ctx = new Ctx(H.d.clases), p = pending(a);
    const nextFree = pairs(stageOf(a.course_id)).find(([x]) => x === m)?.[1];
    let mods = [m];
    if (p.dleft > 0 && nextFree && p.left >= 2 && !ctx.check(a, dia, [m, nextFree]).hard.length
      && confirm(`${H.d.M[a.materia_id]?.nombre} tiene módulos dobles pendientes. ¿Ubicarlo como doble (módulos ${m}° y ${nextFree}°)?\n\nAceptar: doble · Cancelar: un solo módulo`)) mods = [m, nextFree];
    const r = ctx.check(a, dia, mods);
    if (r.hard.length) return toast(r.hard[0], true);
    if (r.soft.length && !confirm("Atención:\n• " + r.soft.join("\n• ") + "\n\n¿Ubicarla igual?")) return;
    const bloque = crypto.randomUUID();
    await run(async () => {
      check(await sb.from("hor_clases").insert(mods.map((x) => ({ version_id: version().id, asignacion_id: a.id, course_id: a.course_id, docente_id: a.docente_id, aula_id: r.aula, dia, modulo: x, bloque_id: bloque, origen: "manual", fijada: true }))).select("id"));
      await loadClases();
      if (pending(a).left <= 0) H.pick = null;
      paintGrids();
    });
  }
  function classMenu(id) {
    const c = H.d.clases.find((x) => x.id === id), a = H.d.AS[c.asignacion_id];
    const grp = H.d.clases.filter((x) => x.bloque_id === c.bloque_id);
    const codocs = docsOf(a).slice(1).map(dname);
    const m = modal(`<h2>${esc(H.d.M[a.materia_id]?.nombre)}</h2>
      <p>${esc(cname(c.course_id))} · ${DIAS[c.dia]} · módulo${grp.length > 1 ? "s " + grp.map((x) => x.modulo + "°").join(" y ") : " " + c.modulo + "°"}<br>
      Docente: <b>${esc(dname(a.docente_id))}</b>${codocs.length ? ` (con ${esc(codocs.join(", "))})` : ""}<br>
      Aula: ${esc(c.aula_id ? H.d.A[c.aula_id]?.nombre : "—")} · ${c.origen === "auto" ? "ubicada automáticamente" : "ubicada a mano"}${c.fijada ? " · 📌 fijada" : ""}</p>
      ${editable() ? `<div class="toolbar"><button id="m-fix">${c.fijada ? "Soltar (el armado la puede mover)" : "Fijar (el armado no la mueve)"}</button><button id="m-del" class="danger">Quitar del horario</button><div class="spacer"></div><button data-close>Cerrar</button></div>` : `<div class="toolbar"><div class="spacer"></div><button data-close>Cerrar</button></div>`}`);
    if (!editable()) return;
    $("#m-fix", m).onclick = () => run(async () => { check(await sb.from("hor_clases").update({ fijada: !c.fijada }).eq("bloque_id", c.bloque_id).eq("version_id", c.version_id).select("id")); m.remove(); await loadClases(); paintGrids(); });
    $("#m-del", m).onclick = () => run(async () => { check(await sb.from("hor_clases").delete().eq("bloque_id", c.bloque_id).eq("version_id", c.version_id).select("id")); m.remove(); await loadClases(); paintGrids(); });
  }
  function clearDialog() {
    const m = modal(`<h2>Vaciar el borrador</h2><p>¿Qué querés quitar del borrador? El horario publicado no cambia.</p>
      <label class="check"><input type="radio" name="clr" value="auto" checked> Solo lo ubicado automáticamente y no fijado</label>
      <label class="check"><input type="radio" name="clr" value="nofix"> Todo lo que no está fijado</label>
      <label class="check"><input type="radio" name="clr" value="all"> Todo (también lo fijado)</label>
      <label class="check"><input type="checkbox" id="clr-cur" ${H.mode === "curso" ? "checked" : "disabled"}> Solo ${H.mode === "curso" ? esc(cname(H.sel)) : "el curso elegido"}</label>
      <div class="toolbar"><div class="spacer"></div><button data-close>Cancelar</button><button class="primary danger" id="clr-go">Vaciar</button></div>`);
    $("#clr-go", m).onclick = () => run(async () => {
      const k = $("[name=clr]:checked", m).value;
      let q = sb.from("hor_clases").delete().eq("version_id", version().id);
      if (k === "auto") q = q.eq("origen", "auto").eq("fijada", false);
      if (k === "nofix") q = q.eq("fijada", false);
      if ($("#clr-cur", m).checked) q = q.eq("course_id", H.sel);
      check(await q.select("id"));
      m.remove(); await loadClases(); paintGrids();
    });
  }

  // ---------- armado automático ----------
  // Reparte los módulos que faltan respetando lo ya ubicado. Prueba muchas veces en orden distinto
  // (primero lo más difícil: dobles, aulas especiales, docentes con menos lugar) y se queda con el
  // mejor resultado: más módulos ubicados y menos preferencias rotas. Nunca rompe bloqueos ni máximos.
  function autoBuild(courseIds, ms = 2500) {
    const d = H.d, base = d.clases;
    const units = [];
    for (const a of d.asig.filter((x) => courseIds.includes(x.course_id))) {
      const p = pending(a);
      for (let i = 0; i < p.dleft; i++) units.push({ a, n: 2 });
      for (let i = 0; i < p.sleft; i++) units.push({ a, n: 1 });
    }
    if (!units.length) return { placed: [], missing: [], total: 0 };
    const slack = {};   // cuánto lugar libre tiene cada docente (para ordenar por dificultad)
    for (const doc of d.docentes) slack[doc.id] = 1000 - d.disp.filter((x) => x.docente_id === doc.id && x.tipo === "bloqueo").length * 10 - d.asig.filter((a) => docsOf(a).includes(doc.id)).reduce((s, a) => s + a.horas_semana, 0);
    const diff = (u) => u.n * 1000 + (u.a.tipo_aula !== "curso" ? 500 : 0) + docsOf(u.a).length * 50 - Math.min(...docsOf(u.a).map((x) => slack[x] ?? 1000), 1000) / 2;
    const t0 = performance.now();
    let best = null, tries = 0;
    while (performance.now() - t0 < ms && tries < 400) {
      tries++;
      const ctx = new Ctx(base), placed = [], missing = [];
      let pen = 0, prefs = 0;
      const order = units.map((u) => ({ u, k: diff(u) + Math.random() * (tries === 1 ? 0 : 300) })).sort((x, y) => y.k - x.k).map((x) => x.u);
      for (const u of order) {
        const c = camp(stageOf(u.a.course_id));
        const opts = [];
        const slots = u.n === 2 ? pairs(stageOf(u.a.course_id)) : c.mods.map((b) => [b.modulo]);
        for (const dia of c.dias) for (const mods of slots) {
          const r = ctx.check(u.a, dia, mods);
          if (r.hard.length || r.soft.length) continue;
          opts.push({ dia, mods, r, k: r.pen + mods[0] * 0.1 + Math.random() * 4 });
        }
        if (!opts.length) { missing.push(u); continue; }
        opts.sort((x, y) => x.k - y.k);
        const o = opts[0], bloque = crypto.randomUUID();
        pen += o.r.pen; prefs += o.r.pref;
        for (const m of o.mods) {
          const row = { version_id: version().id, asignacion_id: u.a.id, course_id: u.a.course_id, docente_id: u.a.docente_id, aula_id: o.r.aula, dia: o.dia, modulo: m, bloque_id: bloque, origen: "auto", fijada: false };
          placed.push(row); ctx.add(row);
        }
      }
      const score = missing.reduce((s, u) => s + u.n, 0) * 100000 + pen;
      if (!best || score < best.score) best = { placed, missing, score, pen, prefs };
      if (!missing.length && prefs === 0 && tries > 30) break;
    }
    return { ...best, total: units.reduce((s, u) => s + u.n, 0), tries };
  }
  function autoDialog() {
    const m = modal(`<h2>Armar automáticamente</h2>
      <p>Ubica los módulos que faltan sin tocar lo ya ubicado. Respeta los bloqueos y máximos de cada docente, los módulos dobles,
      el máximo por día de cada materia y la capacidad de las aulas, y trata de evitar los horarios que los docentes prefieren no tener.</p>
      <label class="check"><input type="radio" name="sc" value="one" ${H.mode === "curso" ? "checked" : "disabled"}> Solo ${H.mode === "curso" ? esc(cname(H.sel)) : "el curso elegido"}</label>
      ${Object.keys(STG).filter((s) => H.d.cursos.some((c) => c.stage === s)).map((s) => `<label class="check"><input type="radio" name="sc" value="${s}"> Todos los cursos de ${STG[s]}</label>`).join("")}
      <label class="check"><input type="radio" name="sc" value="all" ${H.mode === "curso" ? "" : "checked"}> Todo el colegio</label>
      <label class="check"><input type="checkbox" id="sc-redo"> Antes, quitar lo ubicado automáticamente que no está fijado (rehacer)</label>
      <div id="sc-out"></div>
      <div class="toolbar"><div class="spacer"></div><button data-close>Cancelar</button><button class="primary" id="sc-go">Armar</button></div>`, true);
    $("#sc-go", m).onclick = () => run(async () => {
      const sc = $("[name=sc]:checked", m).value;
      const ids = sc === "one" ? [H.sel] : sc === "all" ? H.d.cursos.map((c) => c.id) : H.d.cursos.filter((c) => c.stage === sc).map((c) => c.id);
      if ($("#sc-redo", m).checked) {
        for (let i = 0; i < ids.length; i += 100) check(await sb.from("hor_clases").delete().eq("version_id", version().id).eq("origen", "auto").eq("fijada", false).in("course_id", ids.slice(i, i + 100)).select("id"));
        await loadClases();
      }
      $("#sc-out", m).innerHTML = `<p class="hint">Armando…</p>`;
      await pause(30);
      const r = autoBuild(ids);
      if (!r.total) { $("#sc-out", m).innerHTML = `<p>No hay módulos pendientes para ubicar.</p>`; return; }
      const got = r.placed.length;
      const miss = {}; r.missing.forEach((u) => (miss[u.a.id] = (miss[u.a.id] ?? 0) + u.n));
      $("#sc-out", m).innerHTML = `<div class="panel"><p><b>${got} de ${r.total}</b> módulos ubicados${r.prefs ? ` · ${r.prefs} en horarios que el docente prefería evitar` : " · respetando las preferencias de los docentes"}.</p>
        ${Object.keys(miss).length ? `<p class="hint">No entraron (revisá disponibilidad, máximos, aulas o la campana):</p><ul>${Object.entries(miss).map(([id, n]) => { const a = H.d.AS[id];
          return `<li>${esc(cname(a.course_id))} · ${esc(H.d.M[a.materia_id]?.nombre)} (${esc(dname(a.docente_id))}): ${n} módulo${n > 1 ? "s" : ""}</li>`; }).join("")}</ul>` : ""}</div>`;
      $("#sc-go", m).textContent = got ? "Guardar en el borrador" : "Armar de nuevo";
      $("#sc-go", m).onclick = !got ? $("#sc-go", m).onclick : () => run(async () => {
        for (let i = 0; i < r.placed.length; i += 200) check(await sb.from("hor_clases").insert(r.placed.slice(i, i + 200)).select("id"));
        m.remove(); toast(`Se ubicaron ${got} módulos en el borrador.`); await loadClases(); paintGrids();
      });
    });
  }

  function printGrid() {
    const title = H.mode === "curso" ? cname(H.sel) : H.mode === "docente" ? dname(Number(H.sel)) : H.d.A[H.sel]?.nombre;
    const html = selection().map((s) => gridHTML(s.stage, s.clases, { forPrint: true })).join("");
    const w = window.open("", "_blank");
    if (!w) return toast("El navegador bloqueó la ventana de impresión.", true);
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Horario ${esc(title)}</title><style>
      body{font-family:system-ui,sans-serif;margin:16px;color:#1b2a3a} h1{font-size:18px;margin:0 0 4px} p{margin:0 0 12px;color:#667}
      table{border-collapse:collapse;width:100%;margin-bottom:16px;table-layout:fixed} th,td{border:1px solid #bbc;padding:3px;font-size:11px;vertical-align:top}
      th{background:#eef1f5} .hor-time small{display:block;font-weight:normal} .hor-break td,.hor-break th{background:#f6f6f6;text-align:center;color:#778;padding:1px}
      .hor-cls{padding:3px 4px;border-radius:4px;margin-bottom:2px;-webkit-print-color-adjust:exact;print-color-adjust:exact} .hor-cls b,.hor-cls small{display:block}
      </style></head><body><h1>Horario · ${esc(title)}</h1><p>Farmingdale College · Ciclo ${anio()} · ${version()?.estado === "publicado" ? "Publicado" : "Borrador"}</p>${html}</body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  }

  // ---------- plan de estudios ----------
  function plan() {
    const d = H.d;
    H.plancourse = d.C[H.plancourse] ? H.plancourse : (H.mode === "curso" && d.C[H.sel] ? H.sel : d.cursos.find((c) => d.asig.some((a) => a.course_id === c.id))?.id ?? d.cursos[0]?.id);
    const list = d.asig.filter((a) => a.course_id === H.plancourse).sort((a, b) => (d.M[a.materia_id]?.nombre ?? "").localeCompare(d.M[b.materia_id]?.nombre ?? ""));
    const tot = list.reduce((s, a) => s + a.horas_semana, 0), c = camp(stageOf(H.plancourse)), cap = c ? c.mods.length * c.dias.length : 0;
    box().innerHTML = `<div class="toolbar">
        <label>Curso<select id="p-course">${d.cursos.map((x) => opt(x.id, x.name, H.plancourse)).join("")}</select></label>
        <div class="spacer"></div><button id="p-copy">Copiar plan de otro curso…</button><button class="primary" id="p-new">+ Materia</button></div>
      <p class="hint">Total del curso: <b>${tot}</b> módulos por semana${cap ? ` de ${cap} disponibles en la campana de ${STG[stageOf(H.plancourse)]}` : ""}${tot > cap && cap ? ' — <b class="bad-t">supera la campana</b>' : ""}.</p>
      <div class="table-wrap"><table><thead><tr><th>Materia</th><th>Docente</th><th class="num">Módulos</th><th class="num">Dobles</th><th>Aula</th><th class="num">Máx. por día</th><th class="num">Ubicados</th><th></th></tr></thead><tbody>
      ${list.map((a) => `<tr><td><span class="hor-dot" style="background:${d.color(a.materia_id)}"></span>${esc(d.M[a.materia_id]?.nombre)}</td>
        <td>${a.docente_id ? esc(dname(a.docente_id)) : '<span class="hint">Vacante</span>'}${docsOf(a).length > 1 ? `<br><small class="hint">con ${esc(docsOf(a).slice(1).map(dname).join(", "))}</small>` : ""}</td>
        <td class="num">${a.horas_semana}</td><td class="num">${a.modulos_dobles || ""}</td><td>${TIPO_AULA[a.tipo_aula]}</td><td class="num">${a.max_bloques_dia}</td>
        <td class="num">${pending(a).placed}</td><td><button class="link" data-ed="${a.id}">Editar</button></td></tr>`).join("") || `<tr><td colspan="8" class="muted">Sin materias. Tocá “+ Materia”.</td></tr>`}
      </tbody></table></div>
      ${!d.materias.length ? `<p class="hint">Primero cargá las materias en <a href="#" data-goto="catalogos">Aulas y materias</a>.</p>` : ""}`;
    $$("[data-goto]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); H.tab = a.dataset.goto; render(); }));
    $("#p-course").onchange = (e) => { H.plancourse = e.target.value; plan(); };
    $("#p-new").onclick = () => editAsig(null);
    $("#p-copy").onclick = copyPlan;
    $$("[data-ed]").forEach((b) => (b.onclick = () => editAsig(d.AS[b.dataset.ed])));
  }
  function editAsig(a) {
    const d = H.d, codocs = a ? docsOf(a).slice(1) : [];
    const used = new Set(d.asig.filter((x) => x.course_id === H.plancourse && x.id !== a?.id).map((x) => x.materia_id));
    const docOpts = (cur) => `<option value="">Vacante</option>` + d.docentes.filter((x) => x.activo || x.id === cur).map((x) => opt(x.id, x.nombre, cur)).join("");
    const m = modal(`<h2>${a ? "Editar materia" : "Agregar materia"} · ${esc(cname(H.plancourse))}</h2>
      <div class="row"><label>Materia<select id="a-mat">${d.materias.filter((x) => !used.has(x.id)).map((x) => opt(x.id, x.nombre, a?.materia_id)).join("")}</select></label>
        <label>Docente<select id="a-doc">${docOpts(a?.docente_id)}</select></label></div>
      <div class="row"><label>Módulos por semana<input id="a-h" type="number" min="1" max="20" value="${a?.horas_semana ?? 2}"></label>
        <label>De esos, módulos dobles<input id="a-dbl" type="number" min="0" max="10" value="${a?.modulos_dobles ?? 0}"></label>
        <label>Máx. bloques por día<input id="a-max" type="number" min="1" max="10" value="${a?.max_bloques_dia ?? 1}"></label></div>
      <label>Dónde se da<select id="a-aula">${Object.entries(TIPO_AULA).map(([k, l]) => opt(k, l, a?.tipo_aula ?? "curso")).join("")}</select></label>
      <label>Pareja pedagógica (opcional, en la misma hora)<select id="a-co" multiple size="4">${d.docentes.filter((x) => x.activo).map((x) => `<option value="${x.id}" ${codocs.includes(x.id) ? "selected" : ""}>${esc(x.nombre)}</option>`).join("")}</select></label>
      <p class="hint">Un doble = dos módulos seguidos sin recreo en el medio, el mismo día. Ej.: 5 módulos con 2 dobles = 2 bloques de 2 + 1 suelto.</p>
      <div class="toolbar">${a ? `<button class="danger" id="a-del">Quitar del plan</button>` : ""}<div class="spacer"></div><button data-close>Cancelar</button><button class="primary" id="a-ok">Guardar</button></div>`);
    $("#a-ok", m).onclick = () => run(async () => {
      const row = { anio: anio(), course_id: H.plancourse, materia_id: Number($("#a-mat", m).value), docente_id: Number($("#a-doc", m).value) || null,
        horas_semana: Number($("#a-h", m).value), modulos_dobles: Number($("#a-dbl", m).value) || 0, max_bloques_dia: Number($("#a-max", m).value) || 1, tipo_aula: $("#a-aula", m).value };
      if (!row.materia_id) throw new Error("Elegí la materia.");
      if (row.modulos_dobles * 2 > row.horas_semana) throw new Error("Los dobles no pueden sumar más módulos que el total.");
      const saved = a ? check(await sb.from("hor_asignaciones").update(row).eq("id", a.id).select("id").single())
        : check(await sb.from("hor_asignaciones").insert(row).select("id").single());
      const co = $$("option:checked", $("#a-co", m)).map((o) => Number(o.value)).filter((x) => x !== row.docente_id);
      check(await sb.from("hor_codocentes").delete().eq("asignacion_id", saved.id).select("asignacion_id"));
      if (co.length) check(await sb.from("hor_codocentes").insert(co.map((x) => ({ asignacion_id: saved.id, docente_id: x }))).select("asignacion_id"));
      // El docente se copia en las clases para que la grilla y los choques queden al día.
      if (a && a.docente_id !== row.docente_id && version()?.estado === "borrador") check(await sb.from("hor_clases").update({ docente_id: row.docente_id }).eq("asignacion_id", a.id).eq("version_id", version().id).select("id"));
      m.remove(); await reload();
    });
    if ($("#a-del", m)) $("#a-del", m).onclick = () => {
      if (!confirm("¿Quitar esta materia del plan? También se quitan sus clases de todas las versiones del horario (incluida la publicada).")) return;
      run(async () => { check(await sb.from("hor_asignaciones").delete().eq("id", a.id).select("id")); m.remove(); await reload(); });
    };
  }
  function copyPlan() {
    const d = H.d, src = d.cursos.filter((c) => c.id !== H.plancourse && d.asig.some((a) => a.course_id === c.id));
    if (!src.length) return toast("Ningún otro curso tiene plan cargado.", true);
    const m = modal(`<h2>Copiar plan a ${esc(cname(H.plancourse))}</h2>
      <label>Desde<select id="cp-src">${src.map((c) => opt(c.id, c.name)).join("")}</select></label>
      <label class="check"><input type="checkbox" id="cp-doc"> Copiar también los docentes</label>
      <p class="hint">Se agregan las materias que este curso todavía no tiene.</p>
      <div class="toolbar"><div class="spacer"></div><button data-close>Cancelar</button><button class="primary" id="cp-ok">Copiar</button></div>`);
    $("#cp-ok", m).onclick = () => run(async () => {
      const have = new Set(d.asig.filter((a) => a.course_id === H.plancourse).map((a) => a.materia_id)), withDoc = $("#cp-doc", m).checked;
      const rows = d.asig.filter((a) => a.course_id === $("#cp-src", m).value && !have.has(a.materia_id))
        .map((a) => ({ anio: anio(), course_id: H.plancourse, materia_id: a.materia_id, docente_id: withDoc ? a.docente_id : null, horas_semana: a.horas_semana, modulos_dobles: a.modulos_dobles, tipo_aula: a.tipo_aula, max_bloques_dia: a.max_bloques_dia }));
      if (rows.length) check(await sb.from("hor_asignaciones").insert(rows).select("id"));
      m.remove(); toast(`Se copiaron ${rows.length} materias.`); await reload();
    });
  }

  // ---------- docentes ----------
  async function docentes() {
    const d = H.d, ctx = new Ctx(d.clases);
    box().innerHTML = `<div class="toolbar"><p class="hint">Los límites son opcionales. La disponibilidad la puede cargar cada docente (si tiene usuario vinculado) o Dirección.</p>
        <div class="spacer"></div><button id="dc-imp">Traer del personal…</button><button class="primary" id="dc-new">+ Docente</button></div>
      <div class="table-wrap"><table><thead><tr><th>Docente</th><th>Usuario</th><th class="num">Máx. h/día</th><th class="num">Máx. h/semana</th><th class="num">Máx. días</th><th class="num">Plan</th><th class="num">Ubicados</th><th>Disponibilidad</th><th></th></tr></thead><tbody>
      ${d.docentes.map((x) => { const plan = d.asig.filter((a) => docsOf(a).includes(x.id)).reduce((s, a) => s + a.horas_semana, 0);
        const nb = d.disp.filter((q) => q.docente_id === x.id), b = nb.filter((q) => q.tipo === "bloqueo").length, p = nb.length - b;
        return `<tr class="${x.activo ? "" : "muted"}"><td><b>${esc(x.nombre)}</b>${x.activo ? "" : " · inactivo"}</td><td>${x.user_id ? "✓ vinculado" : '<span class="hint">—</span>'}</td>
          <td class="num">${x.max_horas_dia ?? ""}</td><td class="num">${x.max_horas_semana ?? ""}</td><td class="num">${x.max_dias_semana ?? ""}</td>
          <td class="num ${x.max_horas_semana && plan > x.max_horas_semana ? "bad-t" : ""}">${plan}</td><td class="num">${ctx.docWeek[x.id] ?? 0}</td>
          <td><button class="link" data-disp="${x.id}">${b || p ? `${b} bloqueos · ${p} preferencias` : "Puede siempre"}</button></td>
          <td><button class="link" data-ed="${x.id}">Editar</button></td></tr>`; }).join("") || `<tr><td colspan="9" class="muted">Sin docentes. Traelos del personal o agregalos a mano.</td></tr>`}
      </tbody></table></div>`;
    $("#dc-new").onclick = () => editDoc(null);
    $("#dc-imp").onclick = importDocs;
    $$("[data-ed]").forEach((b) => (b.onclick = () => editDoc(d.D[b.dataset.ed])));
    $$("[data-disp]").forEach((b) => (b.onclick = () => dispEditor(Number(b.dataset.disp))));
  }
  async function editDoc(x) {
    const people = check(await sb.rpc("hor_personal")) ?? [];
    const taken = new Set(H.d.docentes.filter((q) => q.user_id && q.id !== x?.id).map((q) => q.user_id));
    const m = modal(`<h2>${x ? "Editar docente" : "Nuevo docente"}</h2>
      <label>Nombre (como aparece en la grilla)<input id="d-n" value="${esc(x?.nombre ?? "")}" maxlength="120"></label>
      <label>Usuario del sistema (para que vea su horario y cargue su disponibilidad)<select id="d-u"><option value="">Sin usuario</option>
        ${people.filter((p) => !taken.has(p.id)).map((p) => opt(p.id, `${p.full_name || shownUser(p.email)} · ${ROLE_LABEL[p.role] ?? p.role}`, x?.user_id)).join("")}</select></label>
      <div class="row"><label>Máx. módulos por día<input id="d-hd" type="number" min="1" max="15" value="${x?.max_horas_dia ?? ""}"></label>
        <label>Máx. módulos por semana<input id="d-hs" type="number" min="1" max="60" value="${x?.max_horas_semana ?? ""}"></label>
        <label>Máx. días por semana<input id="d-dd" type="number" min="1" max="6" value="${x?.max_dias_semana ?? ""}"></label></div>
      ${x ? `<label class="check"><input type="checkbox" id="d-act" ${x.activo ? "checked" : ""}> Activo</label>` : ""}
      <div class="toolbar">${x ? `<button class="danger" id="d-del">Eliminar</button>` : ""}<div class="spacer"></div><button data-close>Cancelar</button><button class="primary" id="d-ok">Guardar</button></div>`);
    $("#d-u", m).onchange = (e) => { if (!$("#d-n", m).value.trim()) $("#d-n", m).value = e.target.selectedOptions[0].textContent.split(" · ")[0]; };
    const num = (id) => Number($(id, m).value) || null;
    $("#d-ok", m).onclick = () => run(async () => {
      const row = { nombre: $("#d-n", m).value.trim(), user_id: $("#d-u", m).value || null, max_horas_dia: num("#d-hd"), max_horas_semana: num("#d-hs"), max_dias_semana: num("#d-dd") };
      if (!row.nombre) throw new Error("Falta el nombre.");
      if (x) row.activo = $("#d-act", m).checked;
      check(await (x ? sb.from("hor_docentes").update(row).eq("id", x.id) : sb.from("hor_docentes").insert(row)).select("id"));
      m.remove(); await reload();
    });
    if ($("#d-del", m)) $("#d-del", m).onclick = () => {
      if (!confirm(`¿Eliminar a ${x.nombre}? Sus materias quedan vacantes y se borra su disponibilidad.`)) return;
      run(async () => { check(await sb.from("hor_docentes").delete().eq("id", x.id).select("id")); m.remove(); await reload(); });
    };
  }
  async function importDocs() {
    const people = (check(await sb.rpc("hor_personal")) ?? []).filter((p) => p.role === "docente" && !H.d.docentes.some((q) => q.user_id === p.id));
    if (!people.length) return toast("Todo el personal docente ya está en la lista.");
    const m = modal(`<h2>Traer docentes del personal</h2><p class="hint">Se crean vinculados a su usuario.</p>
      <div class="hor-checks">${people.map((p) => `<label class="check"><input type="checkbox" value="${p.id}" checked> ${esc(p.full_name || shownUser(p.email))}</label>`).join("")}</div>
      <div class="toolbar"><div class="spacer"></div><button data-close>Cancelar</button><button class="primary" id="im-ok">Agregar</button></div>`);
    $("#im-ok", m).onclick = () => run(async () => {
      const rows = $$("input:checked", m).map((i) => { const p = people.find((q) => q.id === i.value); return { user_id: p.id, nombre: p.full_name || shownUser(p.email) }; });
      if (rows.length) check(await sb.from("hor_docentes").insert(rows).select("id"));
      m.remove(); toast(`Se agregaron ${rows.length} docentes.`); await reload();
    });
  }

  // ---------- disponibilidad ----------
  // Por defecto "puede siempre": se guardan solo las excepciones. Cada toque cambia: libre → prefiere evitar → no puede.
  function dispEditor(docId, self = false) {
    const d = H.d, doc = d.D[docId];
    const stages = [...new Set([...d.asig.filter((a) => docsOf(a).includes(docId)).map((a) => stageOf(a.course_id)), ...d.disp.filter((x) => x.docente_id === docId).map((x) => x.stage)])];
    if (!stages.length) stages.push(...Object.keys(STG).filter((s) => d.cursos.some((c) => c.stage === s)));
    if (!stages.includes(H.stage)) H.stage = stages[0] ?? "primaria";
    const c = camp(H.stage);
    const cur = {}; d.disp.filter((x) => x.docente_id === docId && x.stage === H.stage).forEach((x) => (cur[`${x.dia}|${x.modulo}`] = x.tipo));
    const html = `<h2>Disponibilidad · ${esc(doc?.nombre)}</h2>
      <p class="hint">Tocá cada casillero: <span class="hor-free">libre</span> → <span class="hor-free preferencia">prefiere evitar</span> → <span class="hor-free bloqueo">no puede</span>.
      “No puede” el armado automático lo respeta siempre; “prefiere evitar”, cuando hay alternativa.</p>
      ${stages.length > 1 ? `<div class="seg">${stages.map((s) => `<button data-stg="${s}" class="${H.stage === s ? "on" : ""}">${STG[s]}</button>`).join("")}</div>` : ""}
      ${!c?.mods.length ? `<p class="hint">No hay campana horaria cargada para ${STG[H.stage]}.</p>` : `<div class="table-wrap"><table class="hor-grid hor-disp"><thead><tr><th></th>${c.dias.map((x) => `<th>${DIAS[x]}</th>`).join("")}</tr></thead><tbody>
        ${c.mods.map((b) => `<tr><th class="hor-time"><b>${b.modulo}°</b><small>${hm(b.inicio)}–${hm(b.fin)}</small></th>${c.dias.map((x) => { const t = cur[`${x}|${b.modulo}`];
          return `<td><button class="hor-free ${t ?? ""}" data-cell="${x}|${b.modulo}">${t === "bloqueo" ? "No puede" : t === "preferencia" ? "Evitar" : "Libre"}</button></td>`; }).join("")}</tr>`).join("")}
      </tbody></table></div>`}
      <div class="toolbar"><div class="spacer"></div>${self ? "" : "<button data-close>Listo</button>"}</div>`;
    let host;
    if (self) { box().innerHTML = `<div class="panel">${html}</div>`; host = box(); }
    else { $(".msg-modal.hor-disp-m")?.remove(); host = modal(html, true); host.classList.add("hor-disp-m"); host.addEventListener("click", (e) => { if (e.target.closest("[data-close]") || e.target === host) H.tab === "docentes" && docentes(); }); }
    $$("[data-stg]", host).forEach((b) => (b.onclick = () => { H.stage = b.dataset.stg; dispEditor(docId, self); }));
    $$("[data-cell]", host).forEach((b) => (b.onclick = () => run(async () => {
      const [dia, modulo] = b.dataset.cell.split("|").map(Number), t = cur[b.dataset.cell];
      const next = !t ? "preferencia" : t === "preferencia" ? "bloqueo" : null;
      const key = { docente_id: docId, anio: anio(), stage: H.stage, dia, modulo };
      if (next) check(await sb.from("hor_disponibilidad").upsert({ ...key, tipo: next, cargado_por: self || !dir() ? "docente" : "direccion" }).select("docente_id"));
      else check(await sb.from("hor_disponibilidad").delete().eq("docente_id", docId).eq("anio", key.anio).eq("stage", H.stage).eq("dia", dia).eq("modulo", modulo).select("docente_id"));
      H.d.disp = H.d.disp.filter((x) => !(x.docente_id === docId && x.stage === H.stage && x.dia === dia && x.modulo === modulo));
      if (next) H.d.disp.push({ ...key, tipo: next, peso: 10 });
      cur[b.dataset.cell] = next ?? undefined;
      b.className = "hor-free " + (next ?? ""); b.textContent = next === "bloqueo" ? "No puede" : next === "preferencia" ? "Evitar" : "Libre";
    })));
  }

  // ---------- campana ----------
  function campana() {
    const d = H.d, stages = [["", "General (todos los niveles)"], ...Object.entries(STG).filter(([s]) => d.cursos.some((c) => c.stage === s))];
    H.cstage ??= "";
    const own = d.campanas.find((x) => (x.stage ?? "") === H.cstage);
    const c = own ? camp(own.stage) : null;
    const rows = c?.bl ?? [];
    box().innerHTML = `<div class="toolbar"><div class="seg">${stages.map(([k, l]) => `<button data-cs="${k}" class="${H.cstage === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
      ${!own ? `<div class="panel">${H.cstage ? `<p>${STG[H.cstage]} usa la campana general.</p><button class="primary" id="c-own">Usar una campana propia para ${STG[H.cstage]}</button>`
        : `<p>Todavía no hay campana horaria para ${anio()}.</p><button class="primary" id="c-own">Crear campana</button>`}</div>` : `
      <div class="panel"><h3>Días de clase</h3><div class="row">${[1, 2, 3, 4, 5, 6].map((x) => `<label class="check"><input type="checkbox" data-dia="${x}" ${own.dias.includes(x) ? "checked" : ""}> ${DIAS[x]}</label>`).join("")}</div></div>
      <div class="panel"><div class="toolbar"><h3>Módulos y recreos</h3><div class="spacer"></div><button id="c-gen">Generar…</button></div>
        <div class="table-wrap"><table class="hor-camp"><thead><tr><th>#</th><th>Tipo</th><th>Inicio</th><th>Fin</th><th></th></tr></thead><tbody id="c-rows">
        ${rows.map((b) => rowHTML(b)).join("")}</tbody></table></div>
        <div class="toolbar"><button id="c-add">+ Módulo</button><button id="c-addr">+ Recreo</button><div class="spacer"></div>
          ${H.cstage ? `<button class="danger" id="c-rm">Volver a la general</button>` : ""}<button class="primary" id="c-save">Guardar campana</button></div>
        <p class="hint">Los módulos se numeran solos en orden. Si cambiás la cantidad de módulos con un horario ya armado, revisá la grilla: las clases quedan en el mismo número de módulo.</p></div>`}`;
    $$("[data-cs]").forEach((b) => (b.onclick = () => { H.cstage = b.dataset.cs; campana(); }));
    if ($("#c-own")) $("#c-own").onclick = () => run(async () => {
      const gen = d.campanas.find((x) => x.stage == null);
      const nc = check(await sb.from("hor_campanas").insert({ anio: anio(), stage: H.cstage || null, dias: gen?.dias ?? [1, 2, 3, 4, 5] }).select("id").single());
      const src = gen ? d.bloques.filter((b) => b.campana_id === gen.id) : [];
      if (src.length) check(await sb.from("hor_bloques").insert(src.map(({ orden, tipo, modulo, inicio, fin }) => ({ campana_id: nc.id, orden, tipo, modulo, inicio, fin }))).select("id"));
      await reload();
    });
    if (!own) return;
    const renum = () => { let n = 0; $$("#c-rows tr").forEach((tr) => { const t = $("[data-f=tipo]", tr).value; $(".c-num", tr).textContent = t === "modulo" ? ++n + "°" : ""; }); };
    const bindRows = () => { $$("#c-rows [data-rm]").forEach((b) => (b.onclick = () => { b.closest("tr").remove(); renum(); })); $$("#c-rows [data-f=tipo]").forEach((s) => (s.onchange = renum)); renum(); };
    const addRow = (tipo, dur) => {
      const last = $$("#c-rows [data-f=fin]").pop()?.value || "08:00";
      const [h, mi] = last.split(":").map(Number), end = h * 60 + mi + dur;
      $("#c-rows").insertAdjacentHTML("beforeend", rowHTML({ tipo, inicio: last, fin: `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}` }));
      bindRows();
    };
    bindRows();
    $("#c-add").onclick = () => addRow("modulo", 40);
    $("#c-addr").onclick = () => addRow("recreo", 15);
    $("#c-gen").onclick = () => genDialog((list) => { $("#c-rows").innerHTML = list.map(rowHTML).join(""); bindRows(); });
    if ($("#c-rm")) $("#c-rm").onclick = () => confirm(`¿Borrar la campana propia de ${STG[H.cstage]}? Pasa a usar la general.`) && run(async () => { check(await sb.from("hor_campanas").delete().eq("id", own.id).select("id")); await reload(); });
    $("#c-save").onclick = () => run(async () => {
      const dias = $$("[data-dia]:checked").map((i) => Number(i.dataset.dia));
      if (!dias.length) throw new Error("Elegí al menos un día.");
      let n = 0;
      const list = $$("#c-rows tr").map((tr, i) => { const tipo = $("[data-f=tipo]", tr).value; return { campana_id: own.id, orden: i + 1, tipo, modulo: tipo === "modulo" ? ++n : null, inicio: $("[data-f=inicio]", tr).value, fin: $("[data-f=fin]", tr).value }; });
      for (const [i, b] of list.entries()) {
        if (!b.inicio || !b.fin || b.fin <= b.inicio) throw new Error(`Fila ${i + 1}: el fin tiene que ser después del inicio.`);
        if (i && b.inicio < list[i - 1].fin) throw new Error(`Fila ${i + 1}: empieza antes de que termine la anterior.`);
      }
      check(await sb.from("hor_campanas").update({ dias }).eq("id", own.id).select("id"));
      check(await sb.from("hor_bloques").delete().eq("campana_id", own.id).select("id"));
      if (list.length) check(await sb.from("hor_bloques").insert(list).select("id"));
      toast("Campana guardada."); await reload();
    });
  }
  const rowHTML = (b) => `<tr><td class="c-num"></td><td><select data-f="tipo">${[["modulo", "Módulo"], ["recreo", "Recreo"], ["almuerzo", "Almuerzo"]].map(([k, l]) => opt(k, l, b.tipo)).join("")}</select></td>
    <td><input type="time" data-f="inicio" value="${hm(b.inicio)}"></td><td><input type="time" data-f="fin" value="${hm(b.fin)}"></td><td><button class="link danger" data-rm>Quitar</button></td></tr>`;
  function genDialog(done) {
    const m = modal(`<h2>Generar campana</h2>
      <div class="row"><label>Entrada<input type="time" id="g-ini" value="07:45"></label><label>Módulos<input type="number" id="g-n" value="8" min="1" max="15"></label><label>Duración (min)<input type="number" id="g-dur" value="40" min="10" max="120"></label></div>
      <div class="row"><label>Recreos después del módulo (separados por coma)<input id="g-rec" value="2, 4, 6"></label><label>Duración recreo (min)<input type="number" id="g-rdur" value="15" min="5" max="90"></label></div>
      <div class="row"><label>Almuerzo después del módulo (opcional)<input type="number" id="g-alm" min="1" max="15"></label><label>Duración almuerzo (min)<input type="number" id="g-adur" value="45"></label></div>
      <div class="toolbar"><div class="spacer"></div><button data-close>Cancelar</button><button class="primary" id="g-ok">Generar</button></div>`);
    $("#g-ok", m).onclick = () => {
      const t = (x) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
      let cur = mins($("#g-ini", m).value || "07:45");
      const n = Number($("#g-n", m).value), dur = Number($("#g-dur", m).value), recs = $("#g-rec", m).value.split(/[ ,;]+/).map(Number).filter(Boolean);
      const rd = Number($("#g-rdur", m).value), alm = Number($("#g-alm", m).value), ad = Number($("#g-adur", m).value), out = [];
      for (let i = 1; i <= n; i++) {
        out.push({ tipo: "modulo", inicio: t(cur), fin: t(cur + dur) }); cur += dur;
        if (i < n && alm === i) { out.push({ tipo: "almuerzo", inicio: t(cur), fin: t(cur + ad) }); cur += ad; }
        else if (i < n && recs.includes(i)) { out.push({ tipo: "recreo", inicio: t(cur), fin: t(cur + rd) }); cur += rd; }
      }
      m.remove(); done(out);
    };
  }

  // ---------- aulas y materias ----------
  function catalogos() {
    const d = H.d;
    box().innerHTML = `<div class="hor-cols">
      <div class="panel"><div class="toolbar"><h3>Materias</h3><div class="spacer"></div><button class="primary" id="mt-new">+ Materia</button></div>
        <div class="table-wrap"><table><tbody>${d.materias.map((x) => `<tr><td><span class="hor-dot" style="background:${d.color(x.id)}"></span>${esc(x.nombre)}</td><td><button class="link" data-mt="${x.id}">Editar</button></td></tr>`).join("") || '<tr><td class="muted">Sin materias.</td></tr>'}</tbody></table></div></div>
      <div class="panel"><div class="toolbar"><h3>Aulas especiales</h3><div class="spacer"></div><button class="primary" id="au-new">+ Aula</button></div>
        <div class="table-wrap"><table><thead><tr><th>Aula</th><th>Tipo</th><th class="num">Cursos a la vez</th><th></th></tr></thead><tbody>
        ${d.aulas.filter((x) => x.tipo !== "curso").map((x) => `<tr class="${x.activa ? "" : "muted"}"><td>${esc(x.nombre)}</td><td>${TIPO_AULA[x.tipo]}</td><td class="num">${x.capacidad_simultanea}</td><td><button class="link" data-au="${x.id}">Editar</button></td></tr>`).join("") || '<tr><td colspan="4" class="muted">Sin aulas especiales.</td></tr>'}</tbody></table></div></div>
      </div>
      <div class="panel"><div class="toolbar"><h3>Aula propia de cada curso</h3><div class="spacer"></div><button id="au-auto">Crear una por curso</button></div>
        <p class="hint">Las materias que se dan “en el aula del curso” usan esta. Opcional: si no la cargás, no se controla.</p>
        <div class="hor-checks">${d.cursos.map((c) => `<label>${esc(c.name)}<select data-ca="${c.id}"><option value="">—</option>${d.aulas.filter((x) => x.tipo === "curso").map((x) => opt(x.id, x.nombre, d.cursoAula[c.id]?.aula_id)).join("")}</select></label>`).join("")}</div></div>`;
    $("#mt-new").onclick = () => editMat(null);
    $$("[data-mt]").forEach((b) => (b.onclick = () => editMat(d.M[b.dataset.mt])));
    $("#au-new").onclick = () => editAula(null);
    $$("[data-au]").forEach((b) => (b.onclick = () => editAula(d.A[b.dataset.au])));
    $$("[data-ca]").forEach((s) => (s.onchange = () => run(async () => {
      if (s.value) check(await sb.from("hor_curso_aula").upsert({ course_id: s.dataset.ca, aula_id: Number(s.value) }).select("course_id"));
      else check(await sb.from("hor_curso_aula").delete().eq("course_id", s.dataset.ca).select("course_id"));
      await load();
    })));
    $("#au-auto").onclick = () => run(async () => {
      const miss = d.cursos.filter((c) => !d.cursoAula[c.id]);
      for (const c of miss) {
        const name = "Aula " + c.name;
        const a = d.aulas.find((x) => x.nombre === name) ?? check(await sb.from("hor_aulas").insert({ nombre: name, tipo: "curso" }).select("*").single());
        check(await sb.from("hor_curso_aula").upsert({ course_id: c.id, aula_id: a.id }).select("course_id"));
      }
      toast(`Listo: ${miss.length} cursos con aula propia.`); await reload();
    });
  }
  function editMat(x) {
    const m = modal(`<h2>${x ? "Editar materia" : "Nueva materia"}</h2>
      <label>Nombre<input id="mt-n" value="${esc(x?.nombre ?? "")}" maxlength="80"></label>
      <label>Color en la grilla<input id="mt-c" type="color" value="${x?.color ?? PALETTE[H.d.materias.length % PALETTE.length]}"></label>
      <div class="toolbar">${x ? `<button class="danger" id="mt-del">Eliminar</button>` : ""}<div class="spacer"></div><button data-close>Cancelar</button><button class="primary" id="mt-ok">Guardar</button></div>`);
    $("#mt-ok", m).onclick = () => run(async () => {
      const row = { nombre: $("#mt-n", m).value.trim(), color: $("#mt-c", m).value };
      if (!row.nombre) throw new Error("Falta el nombre.");
      check(await (x ? sb.from("hor_materias").update(row).eq("id", x.id) : sb.from("hor_materias").insert(row)).select("id"));
      m.remove(); await reload();
    });
    if ($("#mt-del", m)) $("#mt-del", m).onclick = () => run(async () => {
      if (H.d.asig.some((a) => a.materia_id === x.id)) throw new Error("La materia está en el plan de algún curso: quitala de ahí primero.");
      check(await sb.from("hor_materias").delete().eq("id", x.id).select("id")); m.remove(); await reload();
    });
  }
  function editAula(x) {
    const m = modal(`<h2>${x ? "Editar aula" : "Nueva aula"}</h2>
      <label>Nombre<input id="au-n" value="${esc(x?.nombre ?? "")}" maxlength="80"></label>
      <div class="row"><label>Tipo<select id="au-t">${Object.entries(TIPO_AULA).filter(([k]) => k !== "curso").map(([k, l]) => opt(k, l, x?.tipo)).join("")}</select></label>
        <label>Cursos a la vez<input id="au-c" type="number" min="1" max="10" value="${x?.capacidad_simultanea ?? 1}"></label></div>
      ${x ? `<label class="check"><input type="checkbox" id="au-a" ${x.activa ? "checked" : ""}> Activa</label>` : ""}
      <div class="toolbar">${x ? `<button class="danger" id="au-del">Eliminar</button>` : ""}<div class="spacer"></div><button data-close>Cancelar</button><button class="primary" id="au-ok">Guardar</button></div>`);
    $("#au-ok", m).onclick = () => run(async () => {
      const row = { nombre: $("#au-n", m).value.trim(), tipo: $("#au-t", m).value, capacidad_simultanea: Number($("#au-c", m).value) || 1 };
      if (x) row.activa = $("#au-a", m).checked;
      if (!row.nombre) throw new Error("Falta el nombre.");
      check(await (x ? sb.from("hor_aulas").update(row).eq("id", x.id) : sb.from("hor_aulas").insert(row)).select("id"));
      m.remove(); await reload();
    });
    if ($("#au-del", m)) $("#au-del", m).onclick = () => confirm("¿Eliminar el aula? Las clases que la usaban quedan sin aula.") && run(async () => { check(await sb.from("hor_aulas").delete().eq("id", x.id).select("id")); m.remove(); await reload(); });
  }

  // ---------- publicar ----------
  async function versiones() {
    const d = H.d, b = d.versiones.find((v) => v.estado === "borrador"), pub = d.versiones.find((v) => v.estado === "publicado");
    const bcl = b ? await fetchAll(() => sb.from("hor_clases").select("*").eq("version_id", b.id)) : [];
    const tot = d.asig.reduce((s, a) => s + a.horas_semana, 0), placed = bcl.length;
    const ctx = new Ctx([]);
    const blk = bcl.filter((c) => { const a = d.AS[c.asignacion_id]; return a && docsOf(a).some((x) => ctx.dispo[`${x}|${stageOf(c.course_id)}|${c.dia}|${c.modulo}`]?.tipo === "bloqueo"); }).length;
    const incompletos = d.cursos.filter((c) => d.asig.some((a) => a.course_id === c.id && pending(a, bcl).left > 0));
    box().innerHTML = `<div class="panel"><h2>Borrador ${anio()}</h2>
        <p><b>${placed}</b> de ${tot} módulos del plan ubicados.${blk ? ` <span class="bad-t">${blk} en horarios que el docente marcó “no puede”.</span>` : ""}</p>
        ${incompletos.length ? `<p class="hint">Cursos con módulos sin ubicar: ${incompletos.map((c) => esc(c.name)).join(", ")}.</p>` : tot ? "<p>✓ Todos los cursos completos.</p>" : ""}
        <label>Nota de la versión (opcional)<input id="v-nota" maxlength="500" placeholder="Ej.: cambio de horario de Educación Física"></label>
        <div class="toolbar"><button class="primary" id="v-pub">Publicar</button>${pub ? `<button id="v-undo">Descartar cambios (volver al publicado)</button>` : ""}</div>
        <p class="hint">Al publicar, el personal ve este horario. El borrador sigue para seguir haciendo cambios; el publicado anterior queda archivado.</p></div>
      <div class="table-wrap"><table><thead><tr><th>Versión</th><th>Estado</th><th>Publicado</th><th>Nota</th></tr></thead><tbody>
        ${d.versiones.map((v) => `<tr><td>#${v.id}</td><td>${v.estado === "publicado" ? '<span class="chip ok">Publicado</span>' : v.estado === "borrador" ? '<span class="chip warn">Borrador</span>' : '<span class="chip">Archivado</span>'}</td>
          <td>${v.publicado_at ? fmtTs(v.publicado_at) : "—"}</td><td>${esc(v.nota ?? "")}</td></tr>`).join("")}</tbody></table></div>`;
    $("#v-pub").onclick = () => {
      if (!confirm(incompletos.length ? `Hay ${incompletos.length} curso(s) con módulos sin ubicar. ¿Publicar igual?` : "¿Publicar el horario? Lo va a ver todo el personal.")) return;
      run(async () => { check(await sb.rpc("hor_publicar", { p_anio: anio(), p_nota: $("#v-nota").value.trim() || null })); toast("Horario publicado."); await load(); versiones(); });
    };
    if ($("#v-undo")) $("#v-undo").onclick = () => confirm("¿Descartar todos los cambios del borrador y volver a lo publicado?") && run(async () => { check(await sb.rpc("hor_descartar_borrador", { p_anio: anio() })); await load(); versiones(); });
  }

  window.HOR = { enter, autoBuild };
})();
