/* Farmingdale – Eventos Escolares (migración 031). Tarjeta propia del inicio.
 * Directivos: ven y manejan los eventos de sus niveles. Responsables: los eventos donde están.
 * Mantenimiento no usa la aplicación: los responsables le imprimen la hoja de pedidos.
 * El aviso a las familias sale solo cuando un directivo del evento lo aprueba (con vista previa).
 * Los permisos reales los aplica la base; acá solo se ocultan controles. */
"use strict";
(function () {
  const A = { tab: "agenda", view: "lista", level: "", status: "", period: "next", month: null, act: null, opts: null, onlySel: false };
  const LV = { jardin: "Jardín", primaria_es: "Primaria Castellano", primaria_en: "Primaria Inglés", secundaria_es: "Secundaria Castellano", secundaria_en: "Secundaria Inglés" };
  const ST = { borrador: ["Borrador", "warn"], confirmado: ["Confirmado", "ok"], realizado: ["Realizado", "info"], suspendido: ["Suspendido", ""] };
  const RQ = { pendiente: ["Pendiente", ""], en_curso: ["En curso", "info"], hecho: ["Hecho", "ok"], problema: ["Problema", "bad"] };
  const NT = { draft: ["Borrador", ""], review: ["En revisión", "info"], observed: ["Observado", "warn"], sent: ["Enviado", "ok"] };
  const box = () => $("#actos-main");
  const chip = (map, k) => `<span class="chip ${map[k]?.[1] ?? ""}">${esc(map[k]?.[0] ?? k)}</span>`;
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  const longDate = (s) => cap(parse(s).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }));
  const shortDate = (s) => cap(parse(s).toLocaleDateString("es-AR", { weekday: "short", day: "2-digit", month: "2-digit" }));
  const hm = (t) => (t ? String(t).slice(0, 5) : "");
  const hours = (a) => (a.start_time ? hm(a.start_time) + (a.end_time ? " a " + hm(a.end_time) : "") + " h" : "");
  const localInput = (ts) => { if (!ts) return ""; const d = new Date(ts); return iso(d) + "T" + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
  const fromInput = (v) => (v ? new Date(v).toISOString() : null);
  const tsText = (ts) => (ts ? cap(new Date(ts).toLocaleString("es-AR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })) : "");
  const staffName = (id) => A.opts?.staff.find((s) => s.id === id)?.name ?? "—";
  const courseName = (id) => A.opts?.courses.find((c) => c.id === id)?.name ?? id;
  const relabel = () => A.opts?.courses.forEach((c) => { const x = S.courses?.find((y) => y.id === c.id); if (x) c.name = window.courseLabel(x); });
  // Elegir familias por curso: agrupado por nivel, con pastillas y "Todo el nivel".
  const STAGES = [["jardin", "Jardín"], ["primaria", "Primaria · Junior"], ["secundaria", "Secundaria · Senior"]];
  const stageOf = (c) => c.stage ?? S.courses?.find((x) => x.id === c.id)?.stage ?? (/^S/i.test(c.id) ? "secundaria" : /^J/i.test(c.id) ? "primaria" : "jardin");
  function audPicker(attr, sel, title) {
    const groups = STAGES.map(([k, l]) => [k, l, A.opts.courses.filter((c) => stageOf(c) === k)]).filter(([, , cs]) => cs.length);
    return `<div class="aud-pick" data-audbox="${attr}"><div class="aud-head"><span class="hint">${title}</span><span class="aud-sum"></span>
        <button type="button" class="link aud-clear">Todo el colegio</button></div>
      ${groups.map(([k, l, cs]) => `<div class="aud-group"><div class="aud-gh"><b>${l}</b><button type="button" class="link" data-audall="${k}">Todo el nivel</button></div>
        <div class="aud-pills">${cs.map((c) => `<label class="aud-pill"><input type="checkbox" ${attr}="${c.id}" data-stage="${k}" ${sel.includes(c.id) ? "checked" : ""}><span>${esc(c.name)}</span></label>`).join("")}</div></div>`).join("")}</div>`;
  }
  function bindAudPicker(root, attr) {
    const box = $(`[data-audbox="${attr}"]`, root); if (!box) return;
    const boxes = () => $$(`[${attr}]`, box);
    const paint = () => {
      const on = boxes().filter((i) => i.checked);
      $(".aud-sum", box).textContent = on.length ? `· ${on.length} curso${on.length === 1 ? "" : "s"}` : "· todo el colegio";
      $(".aud-clear", box).hidden = !on.length;
      $$("[data-audall]", box).forEach((b) => { const g = boxes().filter((i) => i.dataset.stage === b.dataset.audall); b.textContent = g.every((i) => i.checked) ? "Quitar el nivel" : "Todo el nivel"; });
    };
    box.addEventListener("change", paint);
    $$("[data-audall]", box).forEach((b) => (b.onclick = () => { const g = boxes().filter((i) => i.dataset.stage === b.dataset.audall), all = g.every((i) => i.checked); g.forEach((i) => (i.checked = !all)); paint(); }));
    $(".aud-clear", box).onclick = () => { boxes().forEach((i) => (i.checked = false)); paint(); };
    paint();
  }
  const audienceText = (aud) => (aud?.length ? "Familias de " + aud.map(courseName).join(", ") : "Todas las familias del colegio");
  const myLevels = () => A.opts?.my_levels ?? [];
  const isHeadOf = (act) => S.profile?.role === "direccion" && (act.levels ?? []).some((l) => myLevels().includes(l));
  const canCreate = () => S.profile?.role === "direccion" && myLevels().length > 0;
  let places = [], items = [];

  // Día y hora en que se registró (hora de Argentina): "09/12/2026 a las 18:42 h".
  const regDate = (ts) => { if (!ts) return ""; const d = new Date(ts), o = { timeZone: "America/Argentina/Buenos_Aires" };
    return d.toLocaleDateString("es-AR", { ...o, day: "2-digit", month: "2-digit", year: "numeric" }) + " a las "
      + d.toLocaleTimeString("es-AR", { ...o, hour: "2-digit", minute: "2-digit", hour12: false }) + " h"; };
  const CONFLICT = '<span class="chip bad" title="Otro evento confirmado usa el mismo lugar a la misma hora">⚠ Conflicto</span>';
  // Aviso de lugar ocupado: qué evento, horario, quién lo reservó y cuándo lo registró.
  async function conflictsHTML(actId, placeId, date, start, end) {
    if (!placeId || !date) return "";
    const conf = check(await sb.rpc("act_conflicts", { p_act: actId, p_place: placeId, p_date: date, p_start: start || null, p_end: end || null })) ?? [];
    if (!conf.length) return "";
    const pname = places.find((x) => x.id === placeId)?.name ?? "El lugar";
    return `<div class="act-alert warn">⚠ <b>${esc(pname)}</b> ya está reservado ese día a esa hora:<ul>${conf.map((c) =>
      `<li><b>${esc(c.title)}</b>${c.start_time ? ` · ${esc(hours(c))}` : " · sin horario"} · reservado por ${esc(c.created_by_name ?? "—")}`
      + `${c.created_at ? ` el ${esc(regDate(c.created_at))}` : ""}${c.levels?.length ? ` · ${c.levels.map((l) => LV[l] ?? l).join(", ")}` : ""}`
      + ` · ${esc(ST[c.status]?.[0] ?? c.status)}</li>`).join("")}</ul>Podés guardarlo igual: coordiná con quien lo reservó. Si los dos quedan confirmados, se marcan con “Conflicto”.</div>`;
  }

  function modal(html) {
    const m = document.createElement("div");
    m.className = "msg-modal";
    m.innerHTML = `<div class="msg-modal-box">${html}</div>`;
    document.body.appendChild(m);
    m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) m.remove(); });
    return m;
  }

  // ---------- entrada ----------
  async function enter() {
    show("actos");
    paintWho();
    A.act = null;
    await run(async () => {
      A.opts = check(await sb.rpc("act_options"));
      A.opts?.courses?.sort((a, b) => ("KJS".indexOf(a.id[0]) - "KJS".indexOf(b.id[0])) || a.id.localeCompare(b.id));
      relabel();
      if (!A.opts) { toast("No tenés eventos asignados.", true); return enterHub(); }
      await render();
    });
  }
  function tabs() {
    const t = [["agenda", "Agenda"]];
    if (canCreate()) t.push(["lugares", "Lugares y elementos"]);
    if (A.opts?.general) t.push(["directivos", "Directivos y niveles"]);
    $("#actos-tabs").innerHTML = t.map(([k, l]) => `<button data-atab="${k}" class="${A.tab === k && !A.act ? "active" : ""}">${l}</button>`).join("");
    $$("[data-atab]").forEach((b) => (b.onclick = () => { A.tab = b.dataset.atab; A.act = null; run(render); }));
  }
  async function render() {
    tabs();
    [places, items] = await Promise.all([sb.from("act_places").select("*").order("name").then(check), sb.from("act_items").select("*").order("position").order("name").then(check)]);
    places ??= []; items ??= [];
    if (A.act) return ficha(A.act);
    if (A.tab === "lugares") return renderPlaces();
    if (A.tab === "directivos") return renderHeads();
    return agenda();
  }

  // ---------- agenda ----------
  async function agenda() {
    const [acts, reqs, people, notices] = await Promise.all([
      sb.from("acts").select("*").order("date").order("start_time").then(check),
      sb.from("act_requests").select("act_id, status").then(check),
      sb.from("act_people").select("*").then(check),
      sb.from("act_notices").select("act_id, status").then(check),
    ]);
    const clash = new Set(check(await sb.rpc("act_conflicted")) ?? []);
    const levels = A.opts.general || S.profile?.role !== "direccion" ? Object.keys(LV) : myLevels();
    const today = iso(new Date());
    A.month ??= today.slice(0, 7) + "-01";
    const list = (acts ?? []).filter((a) => (!A.level || a.levels.includes(A.level)) && (!A.status || a.status === A.status)
      && (A.view === "mes" || A.period === "all" || a.date >= today));
    const prog = (id) => { const r = (reqs ?? []).filter((x) => x.act_id === id); return [r.filter((x) => x.status === "hecho").length, r.length, r.some((x) => x.status === "problema")]; };
    const fam = (id) => { const n = (notices ?? []).filter((x) => x.act_id === id);
      return n.some((x) => x.status === "sent") ? chip(NT, "sent") : n.some((x) => x.status === "review") ? chip(NT, "review") : n.length ? chip(NT, n[0].status) : '<span class="hint">Sin aviso</span>'; };
    const placeName = (a) => [places.find((p) => p.id === a.place_id)?.name, a.place_note].filter(Boolean).join(" · ") || '<span class="hint">Sin lugar</span>';
    const resp = (id) => (people ?? []).filter((p) => p.act_id === id).map((p) => esc(staffName(p.user_id))).join(", ") || '<span class="hint">Sin responsables</span>';
    const bar = (id) => { const [h, t, bad] = prog(id); return t ? `<span class="act-bar"><i class="${bad ? "bad" : h / t < 0.6 ? "low" : ""}" style="width:${(h / t) * 100}%"></i></span> <span class="hint">${h}/${t}</span>` : '<span class="hint">Sin pedidos</span>'; };
    box().innerHTML = `<div class="act-wrap">
      <div class="toolbar">
        <h2 style="margin:0">Eventos Escolares</h2><span class="spacer"></span>
        <label>Nivel <select id="ac-level"><option value="">Todos</option>${levels.map((l) => `<option value="${l}" ${A.level === l ? "selected" : ""}>${LV[l]}</option>`).join("")}</select></label>
        <label>Estado <select id="ac-status"><option value="">Todos</option>${Object.entries(ST).map(([k, [l]]) => `<option value="${k}" ${A.status === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        ${A.view === "lista" ? `<label>Mostrar <select id="ac-period"><option value="next">Próximos</option><option value="all" ${A.period === "all" ? "selected" : ""}>Todo el año</option></select></label>` : ""}
        <button id="ac-view">${A.view === "lista" ? "Ver mes" : "Ver lista"}</button>
        ${canCreate() ? '<button class="primary" id="ac-new">+ Nuevo evento</button>' : ""}
      </div>
      ${A.view === "lista" ? `<div class="card table-wrap"><table class="act-table"><thead><tr><th>Fecha</th><th>Evento</th><th>Nivel</th><th>Lugar</th><th>Responsables</th><th>Pedidos hechos</th><th>Familias</th><th>Estado</th></tr></thead><tbody>
        ${list.map((a) => `<tr class="act-row" data-act="${a.id}"><td>${esc(shortDate(a.date))}<br><span class="hint">${esc(hours(a))}</span></td><td><b>${esc(a.title)}</b></td>
          <td>${a.levels.map((l) => `<span class="chip act-lv">${LV[l]}</span>`).join("")}</td><td>${placeName(a)}</td><td>${resp(a.id)}</td><td>${bar(a.id)}</td><td>${fam(a.id)}</td><td>${chip(ST, a.status)}${clash.has(a.id) ? " " + CONFLICT : ""}</td></tr>`).join("")
          || `<tr><td colspan="8" class="hint">${(acts ?? []).length ? "No hay eventos con esos filtros." : canCreate() ? "Todavía no hay eventos. Creá el primero con “+ Nuevo evento”." : "No hay eventos."}</td></tr>`}
      </tbody></table></div>` : monthView(list)}</div>`;
    $("#ac-level").onchange = (e) => { A.level = e.target.value; run(agenda); };
    $("#ac-status").onchange = (e) => { A.status = e.target.value; run(agenda); };
    $("#ac-period")?.addEventListener("change", (e) => { A.period = e.target.value; run(agenda); });
    $("#ac-view").onclick = () => { A.view = A.view === "lista" ? "mes" : "lista"; run(agenda); };
    $("#ac-new")?.addEventListener("click", newAct);
    $$("[data-act]", box()).forEach((r) => (r.onclick = () => openAct(r.dataset.act)));
    $$("[data-mon]", box()).forEach((b) => (b.onclick = () => { const d = parse(A.month); d.setMonth(d.getMonth() + Number(b.dataset.mon)); A.month = iso(d); run(agenda); }));
  }
  function monthView(list) {
    const first = parse(A.month), y = first.getFullYear(), m = first.getMonth();
    const lead = (first.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
    let cells = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => `<div class="act-cal-hd">${d}</div>`).join("");
    for (let i = 0; i < lead; i++) cells += "<div class=\"act-cal-off\"></div>";
    for (let d = 1; d <= days; d++) {
      const k = iso(new Date(y, m, d)), evs = list.filter((a) => a.date === k);
      cells += `<div class="act-cal-day ${k === iso(new Date()) ? "today" : ""}"><span>${d}</span>${evs.map((a) => `<button class="act-cal-ev st-${a.status}" data-act="${a.id}" title="${esc(a.title)}${clash.has(a.id) ? " · Conflicto de lugar" : ""}">${clash.has(a.id) ? "⚠ " : ""}${esc(hm(a.start_time))} ${esc(a.title)}</button>`).join("")}</div>`;
    }
    return `<div class="card"><div class="toolbar"><button data-mon="-1">←</button><h3 style="margin:0">${esc(cap(first.toLocaleDateString("es-AR", { month: "long", year: "numeric" })))}</h3><button data-mon="1">→</button></div>
      <div class="act-cal">${cells}</div></div>`;
  }
  function newAct() {
    const mine = myLevels();
    const m = modal(`<h3>Nuevo evento</h3>
      <label>Nombre <input id="na-title" maxlength="150" placeholder="Ej.: Acto del 25 de Mayo"></label>
      <div class="act-fields">
        <label>Fecha <input id="na-date" type="date"></label>
        <label>Empieza <input id="na-start" type="time"></label>
        <label>Termina <input id="na-end" type="time"></label>
        <label>Lugar <select id="na-place"><option value="">—</option>${places.filter((p) => p.active).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></label>
      </div>
      <div id="na-conf"></div>
      <div class="act-checks"><span class="hint">Nivel</span>${mine.map((l) => `<label class="check"><input type="checkbox" value="${l}" ${mine.length === 1 ? "checked" : ""}> ${LV[l]}</label>`).join("")}</div>
      <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="na-ok">Crear</button></div>`);
    $("#na-ok", m).onclick = () => run(async () => {
      const title = $("#na-title", m).value.trim(), date = $("#na-date", m).value, levels = $$(".act-checks input:checked", m).map((i) => i.value);
      if (!title || !date || !levels.length) throw new Error("Completá nombre, fecha y nivel.");
      const start_time = $("#na-start", m).value || null, end_time = $("#na-end", m).value || null;
      if (start_time && end_time && end_time < start_time) throw new Error("La hora de fin es anterior a la de inicio.");
      const r = check(await sb.from("acts").insert({ title, date, levels, start_time, end_time, place_id: $("#na-place", m).value || null }).select("id").single());
      m.remove(); toast("Evento creado"); openAct(r.id);
    });
    let seq = 0;
    const recheck = () => run(async () => {
      const my = ++seq, html = await conflictsHTML(null, $("#na-place", m).value, $("#na-date", m).value, $("#na-start", m).value, $("#na-end", m).value);
      if (my === seq) $("#na-conf", m).innerHTML = html;
    });
    ["#na-place", "#na-date", "#na-start", "#na-end"].forEach((s) => $(s, m).addEventListener("change", recheck));
  }
  function openAct(id) { A.act = id; run(render); }

  // ---------- ficha ----------
  async function ficha(id) {
    const act = check(await sb.from("acts").select("*").eq("id", id).maybeSingle());
    if (!act) { A.act = null; return render(); }
    const [people, reqs, tasks, notices] = await Promise.all([
      sb.from("act_people").select("*").eq("act_id", id).then(check),
      sb.from("act_requests").select("*").eq("act_id", id).order("position").order("due_at").then(check),
      sb.from("act_tasks").select("*").eq("act_id", id).order("position").order("due").then(check),
      sb.from("act_notices").select("*").eq("act_id", id).order("created_at").then(check),
    ]);
    const head = isHeadOf(act), mine = myLevels();
    const place = places.find((p) => p.id === act.place_id);
    const done = reqs.filter((r) => r.status === "hecho").length, bad = reqs.filter((r) => r.status === "problema").length;
    const openTasks = tasks.filter((t) => !t.done).length;
    const respIds = people.map((p) => p.user_id);
    // Planilla: elementos activos (y los inactivos que este evento ya usa), después los pedidos sueltos.
    const sheetRows = [...items.filter((it) => it.active || reqs.some((r) => r.item_id === it.id)).map((it) => ({ it, r: reqs.find((r) => r.item_id === it.id) })),
      ...reqs.filter((r) => !r.item_id || !items.some((it) => it.id === r.item_id)).map((r) => ({ it: null, r }))].filter((x) => !A.onlySel || x.r);
    const staffOpts = (sel, blank = "—") => `<option value="">${blank}</option>` + A.opts.staff.map((s) => `<option value="${s.id}" ${s.id === sel ? "selected" : ""}>${esc(s.name)}</option>`).join("");
    const actions = !head ? "" : act.status === "borrador" ? '<button class="primary" data-st="confirmado">Confirmar evento</button>'
      : act.status === "confirmado" ? '<button data-st="suspendido">Suspender</button><button class="primary" data-st="realizado">Marcar realizado</button>'
      : '<button data-st="borrador">Volver a borrador</button>';

    box().innerHTML = `<div class="act-wrap">
      <div class="toolbar act-head">
        <button id="af-back">← Agenda</button>
        <h2 style="margin:0">${esc(act.title)}</h2>${chip(ST, act.status)}${(check(await sb.rpc("act_conflicted")) ?? []).includes(act.id) ? CONFLICT : ""}
        ${act.created_at ? `<span class="hint">Registrado el ${esc(regDate(act.created_at))}${act.created_by && staffName(act.created_by) !== "—" ? ` por ${esc(staffName(act.created_by))}` : ""}</span>` : ""}
        <span class="spacer"></span>
        <button id="af-print" title="Hoja para imprimir y darle a Mantenimiento">🖨 Hoja para Mantenimiento</button>
        ${head ? '<button id="af-dup">Duplicar</button>' : ""}${actions}
      </div>
      <div class="act-layout"><div>
        <div class="card">
          <h3>Datos del evento</h3>
          <div class="act-fields">
            <label>Nombre <input id="f-title" maxlength="150" value="${esc(act.title)}"></label>
            <label>Fecha <input id="f-date" type="date" value="${act.date}"></label>
            <label>Empieza <input id="f-start" type="time" value="${hm(act.start_time)}"></label>
            <label>Termina <input id="f-end" type="time" value="${hm(act.end_time)}"></label>
            <label>Armado desde <input id="f-setup" type="datetime-local" value="${localInput(act.setup_at)}"></label>
            <label>Lugar <select id="f-place"><option value="">—</option>${places.filter((p) => p.active || p.id === act.place_id).map((p) => `<option value="${p.id}" ${p.id === act.place_id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
            <label>Detalle del lugar <input id="f-pnote" maxlength="150" value="${esc(act.place_note ?? "")}" placeholder="Ej.: sector escenario"></label>
          </div>
          <div id="f-placeinfo"></div>
          <div class="act-checks"><span class="hint">Nivel${head ? "" : " (lo cambia un directivo)"}</span>${Object.keys(LV).map((l) =>
            `<label class="check"><input type="checkbox" data-lv="${l}" ${act.levels.includes(l) ? "checked" : ""} ${head && mine.includes(l) ? "" : "disabled"}> ${LV[l]}</label>`).join("")}</div>
          <label>Cursos o grupos que participan <input id="f-part" maxlength="500" value="${esc(act.participants ?? "")}" placeholder="Ej.: 1° A y B, coro de 6°"></label>
          ${audPicker("data-aud", act.audience ?? [], "Familias que reciben el aviso")}
          <label>Notas <textarea id="f-notes" rows="3" maxlength="5000" placeholder="Programa, invitados, detalles…">${esc(act.notes ?? "")}</textarea></label>
          <div class="toolbar"><span class="spacer"></span>${head ? '<button class="danger" id="f-del">Borrar evento</button>' : ""}<button class="primary" id="f-save">Guardar datos</button></div>
        </div>

        <div class="card">
          <div class="toolbar" style="margin:0 0 .3rem"><h3 style="margin:0">Pedidos a Mantenimiento</h3><span class="spacer"></span>
            <label class="check" style="margin:0"><input type="checkbox" id="rq-only" ${A.onlySel ? "checked" : ""}> Ver solo lo tildado</label></div>
          <p class="hint">Planilla de elementos: tildá lo que vas a usar en este evento y poné la cantidad (si escribís una cantidad, se tilda solo). Mantenimiento no usa la aplicación: imprimí la hoja y marcá acá lo que se va haciendo.</p>
          <div class="table-wrap"><table class="act-edit act-sheet"><thead><tr><th></th><th>Elemento</th><th>Cant.</th><th>Para cuándo</th><th>Estado</th><th>Nota</th><th></th></tr></thead><tbody>
            ${sheetRows.map(({ it, r }) => `<tr data-it="${it?.id ?? ""}" data-rq="${r?.id ?? ""}" class="${r ? r.status : "off"}">
              <td><input type="checkbox" data-pick ${r ? "checked" : ""} title="Usar en este evento"></td>
              <td>${it ? `${esc(it.name)}${it.active ? "" : ' <span class="hint">(ya no está en la planilla)</span>'}` : `<input data-k="item" value="${esc(r.item)}" maxlength="150">`}</td>
              <td><input data-k="qty" value="${esc(r?.qty ?? "")}" maxlength="30" class="act-qty" placeholder="—"></td>
              <td><input data-k="due_at" type="datetime-local" value="${localInput(r?.due_at)}" ${r ? "" : "disabled"}></td>
              <td><select data-k="status" ${r ? "" : "disabled"}>${Object.entries(RQ).map(([k, [l]]) => `<option value="${k}" ${k === (r?.status ?? "pendiente") ? "selected" : ""}>${l}</option>`).join("")}</select></td>
              <td><input data-k="note" value="${esc(r?.note ?? "")}" maxlength="500" placeholder="—" ${r ? "" : "disabled"}></td>
              <td>${!it ? `<button class="icon" data-delrq="${r.id}" title="Quitar">✕</button>` : ""}</td></tr>`).join("")
              || '<tr><td colspan="7" class="hint">No hay nada tildado todavía.</td></tr>'}
            <tr class="act-add"><td></td><td><input id="rq-item" placeholder="Agregar otro elemento…" maxlength="80"></td><td><input id="rq-qty" class="act-qty" maxlength="30" placeholder="Cant."></td>
              <td colspan="3"><label class="check" style="margin:0"><input type="checkbox" id="rq-tosheet" checked> Sumarlo a la planilla del colegio (para próximos eventos)</label></td><td><button class="primary" id="rq-add">+</button></td></tr>
          </tbody></table></div>
        </div>

        <div class="card">
          <h3>Tareas del equipo</h3>
          <div class="table-wrap"><table class="act-edit"><thead><tr><th></th><th>Tarea</th><th>Quién</th><th>Fecha</th><th></th></tr></thead><tbody>
            ${tasks.map((t) => `<tr data-tk="${t.id}" class="${t.done ? "hecho" : ""}"><td><input type="checkbox" data-k="done" ${t.done ? "checked" : ""}></td>
              <td><input data-k="title" value="${esc(t.title)}" maxlength="200"></td><td><select data-k="user_id">${staffOpts(t.user_id)}</select></td>
              <td><input data-k="due" type="date" value="${t.due ?? ""}"></td><td><button class="icon" data-deltk="${t.id}" title="Quitar">✕</button></td></tr>`).join("")}
            <tr class="act-add"><td></td><td><input id="tk-title" placeholder="Agregar tarea… (ensayo, imágenes, programa)" maxlength="200"></td><td><select id="tk-user">${staffOpts(null)}</select></td>
              <td><input id="tk-due" type="date"></td><td><button class="primary" id="tk-add">+</button></td></tr>
          </tbody></table></div>
        </div>
        <div class="card"><div class="toolbar" style="margin:0"><h3 style="margin:0">Historial</h3><span class="spacer"></span><button id="af-hist">Ver cambios</button></div><div id="af-histbox"></div></div>
      </div>

      <aside>
        <div class="card act-side">
          <h3>Preparación</h3>
          <div><span class="act-bar wide"><i class="${bad ? "bad" : reqs.length && done / reqs.length < 0.6 ? "low" : ""}" style="width:${reqs.length ? (done / reqs.length) * 100 : 0}%"></i></span></div>
          <p><b>${done} de ${reqs.length}</b> pedidos hechos${bad ? ` · <span class="act-bad">${bad} con problema</span>` : ""}<br><span class="hint">${openTasks} ${openTasks === 1 ? "tarea pendiente" : "tareas pendientes"} del equipo</span></p>
          <h3>Responsables</h3>
          <div>${people.map((p) => `<span class="chip">${esc(staffName(p.user_id))}${head ? ` <button class="icon" data-delpp="${p.user_id}" title="Quitar">✕</button>` : ""}</span>`).join("") || '<span class="hint">Sin responsables</span>'}</div>
          ${head ? `<div class="toolbar" style="margin-top:.5rem"><select id="pp-user">${`<option value="">Agregar responsable…</option>` + A.opts.staff.filter((s) => !respIds.includes(s.id)).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></div>` : ""}
          <h3>Aviso a las familias</h3>
          ${notices.map((n) => `<div class="act-notice"><div class="toolbar" style="margin:0"><b>${esc(n.subject)}</b><span class="spacer"></span>${chip(NT, n.status)}</div>
            <span class="hint">${esc(audienceText(n.audience))}</span>
            ${n.status === "observed" && n.observation ? `<div class="act-alert warn">Observado por ${esc(staffName(n.reviewed_by))}: ${esc(n.observation)}</div>` : ""}
            ${n.status === "review" ? `<div class="hint">Enviado a revisión por ${esc(staffName(n.submitted_by))} · ${esc(tsText(n.submitted_at))}</div>` : ""}
            ${n.status === "sent" ? `<div class="hint">Aprobado por ${esc(staffName(n.reviewed_by))} · enviado ${esc(tsText(n.reviewed_at))}</div>` : ""}
            <div class="toolbar" style="margin:.4rem 0 0">${["draft", "observed"].includes(n.status) ? `<button data-nedit="${n.id}">Editar</button>` : ""}
              <button data-nprev="${n.id}" class="${head && n.status !== "sent" ? "primary" : ""}">${head && n.status !== "sent" ? "Vista previa y aprobar" : "Vista previa"}</button></div></div>`).join("")
            || '<p class="hint">Todavía no hay aviso. Lo escribe un responsable o un directivo; sale cuando un directivo lo revisa y aprueba.</p>'}
          <button id="nt-new" style="width:100%;margin-top:.4rem">+ Escribir aviso</button>
        </div>
      </aside></div></div>`;

    // Lugar: lo que ya tiene y si está ocupado. Se revisa al elegir lugar, fecha u horario (antes de guardar).
    let seq = 0;
    const placeCheck = async () => {
      const my = ++seq, pid = $("#f-place").value, p = places.find((x) => x.id === pid);
      const html = await conflictsHTML(act.id, pid, $("#f-date").value, $("#f-start").value, $("#f-end").value);
      if (my !== seq || !$("#f-placeinfo")) return;
      $("#f-placeinfo").innerHTML = (p?.fixed || p?.capacity ? `<p class="hint">${p.fixed ? `El lugar ya tiene: ${esc(p.fixed)}` : ""}${p.fixed && p.capacity ? " · " : ""}${p.capacity ? `capacidad ${p.capacity}` : ""}</p>` : "") + html;
    };
    ["#f-place", "#f-date", "#f-start", "#f-end"].forEach((s) => $(s).addEventListener("change", () => run(placeCheck)));
    run(placeCheck);
    $("#af-back").onclick = () => { A.act = null; run(render); };
    $("#af-print").onclick = () => printSheet(act, people, reqs, place);
    $("#af-dup")?.addEventListener("click", () => duplicate(act));
    $$("[data-st]").forEach((b) => (b.onclick = () => run(async () => {
      if (b.dataset.st === "suspendido" && !confirm("¿Suspender el evento? No se borra nada.")) return;
      check(await sb.from("acts").update({ status: b.dataset.st }).eq("id", act.id).select("id"));
      toast("Evento: " + ST[b.dataset.st][0].toLowerCase()); openAct(act.id);
    })));
    bindAudPicker(document, "data-aud");
    $("#f-save").onclick = () => run(async () => {
      const row = { title: $("#f-title").value.trim(), date: $("#f-date").value, start_time: $("#f-start").value || null, end_time: $("#f-end").value || null,
        setup_at: fromInput($("#f-setup").value), place_id: $("#f-place").value || null, place_note: $("#f-pnote").value.trim() || null,
        participants: $("#f-part").value.trim() || null, notes: $("#f-notes").value.trim() || null,
        audience: $$("[data-aud]:checked").map((i) => i.dataset.aud) };
      if (head) row.levels = $$("[data-lv]:checked").map((i) => i.dataset.lv);
      if (!row.title || !row.date) throw new Error("Falta el nombre o la fecha.");
      if (row.levels && !row.levels.length) throw new Error("Elegí al menos un nivel.");
      if (row.start_time && row.end_time && row.end_time < row.start_time) throw new Error("La hora de fin es anterior a la de inicio.");
      check(await sb.from("acts").update(row).eq("id", act.id).select("id"));
      toast("Datos guardados"); openAct(act.id);
    });
    $("#f-del")?.addEventListener("click", () => run(async () => {
      if (!confirm(`¿Borrar el evento "${act.title}" con sus pedidos, tareas y avisos? No se puede deshacer.`)) return;
      check(await sb.from("acts").delete().eq("id", act.id));
      toast("Evento borrado"); A.act = null; render();
    }));
    // pedidos (planilla)
    const rowOf = (el) => el.closest("tr[data-it]");
    const pick = async (tr, qty) => {
      const it = items.find((x) => x.id === tr.dataset.it);
      return check(await sb.from("act_requests").insert({ act_id: act.id, item: it.name, item_id: it.id, qty: qty || null, due_at: act.setup_at ?? null,
        position: items.indexOf(it) }).select("*"))?.[0];
    };
    // Tildar o destildar actualiza solo ese renglón (sin volver a dibujar la página), así el
    // cursor sigue donde estaba: al tildar pasa a la cantidad. Un renglón a la vez (sin dobles pedidos).
    const setRow = (tr, r) => {
      tr.dataset.rq = r?.id ?? ""; tr.className = r ? r.status : "off";
      $("[data-pick]", tr).checked = !!r;
      ["due_at", "status", "note"].forEach((k) => { const el = $(`[data-k=${k}]`, tr); if (el) el.disabled = !r; });
      const due = $("[data-k=due_at]", tr), st = $("[data-k=status]", tr);
      if (r) { if (due) due.value = localInput(r.due_at); if (st) st.value = r.status ?? "pendiente"; }
      else { $("[data-k=qty]", tr).value = ""; if (due) due.value = ""; const n = $("[data-k=note]", tr); if (n) n.value = ""; }
    };
    const busy = new WeakSet();
    const once = async (tr, fn) => { if (busy.has(tr)) return; busy.add(tr); try { await fn(); } finally { busy.delete(tr); $("[data-pick]", tr).checked = !!tr.dataset.rq; } };
    $("#rq-only").onchange = (e) => { A.onlySel = e.target.checked; openAct(act.id); };
    $$("[data-pick]").forEach((c) => (c.onchange = () => run(() => once(rowOf(c), async () => {
      const tr = rowOf(c), rid = tr.dataset.rq;
      if (c.checked) {
        if (rid) return;
        const r = await pick(tr, $("[data-k=qty]", tr).value.trim());
        if (r) { reqs.push(r); setRow(tr, r); const q = $("[data-k=qty]", tr); q.focus(); q.select(); }
      } else {
        const r = reqs.find((x) => x.id === rid);
        if (r && (r.status !== "pendiente" || r.note) && !confirm(`¿Destildar "${r.item}"? Tiene estado o nota cargados.`)) { c.checked = true; return; }
        if (rid) check(await sb.from("act_requests").delete().eq("id", rid));
        reqs.splice(reqs.indexOf(r), r ? 1 : 0); setRow(tr, null);
        if (A.onlySel) openAct(act.id);
      }
    }))));
    $$("tr[data-it] [data-k]").forEach((i) => (i.onchange = () => run(async () => {
      const tr = rowOf(i), rid = tr.dataset.rq, k = i.dataset.k; let v = i.value;
      // Cantidad en un elemento sin tildar: se tilda ese renglón (el cursor sigue al casillero siguiente).
      if (!rid) { if (k === "qty" && v.trim()) await once(tr, async () => { if (tr.dataset.rq) return; const r = await pick(tr, v.trim()); if (r) { reqs.push(r); setRow(tr, r); $("[data-k=qty]", tr).value = v.trim(); } }); return; }
      if (k === "due_at") v = fromInput(v); else if (k !== "status") v = v.trim() || null;
      if (k === "item" && !v) { toast("El pedido necesita un nombre.", true); return openAct(act.id); }
      check(await sb.from("act_requests").update({ [k]: v }).eq("id", rid).select("id"));
      if (k === "status") openAct(act.id); else toast("Guardado");
    })));
    $$("[data-delrq]").forEach((b) => (b.onclick = () => run(async () => { check(await sb.from("act_requests").delete().eq("id", b.dataset.delrq)); openAct(act.id); })));
    $("#rq-add").onclick = () => run(async () => {
      const name = $("#rq-item").value.trim(), qty = $("#rq-qty").value.trim() || null;
      if (!name) return $("#rq-item").focus();
      let it = null;
      if ($("#rq-tosheet").checked) {
        it = items.find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
        if (it && reqs.some((r) => r.item_id === it.id)) throw new Error(`"${it.name}" ya está tildado en este evento.`);
        if (it && !it.active) it = null;   // desactivado por Dirección: va como pedido suelto
        if (!it) try { it = check(await sb.from("act_items").insert({ name }).select("*").single()); }
          catch (e) { if (!/duplicate|act_items_name/i.test(e.message)) throw e; }
      }
      check(await sb.from("act_requests").insert({ act_id: act.id, item: it?.name ?? name, item_id: it?.id ?? null, qty, due_at: act.setup_at ?? null,
        position: items.length + reqs.length }).select("id"));
      toast(it ? "Agregado a la planilla y tildado" : "Pedido agregado");
      await render();
    });
    // tareas
    $$("[data-tk] [data-k]").forEach((i) => (i.onchange = () => run(async () => {
      const k = i.dataset.k, v = k === "done" ? i.checked : i.value.trim() || null;
      if (k === "title" && !v) { toast("La tarea necesita un texto.", true); return openAct(act.id); }
      check(await sb.from("act_tasks").update({ [k]: v }).eq("id", i.closest("[data-tk]").dataset.tk).select("id"));
      if (k === "done") openAct(act.id); else toast("Guardado");
    })));
    $$("[data-deltk]").forEach((b) => (b.onclick = () => run(async () => { check(await sb.from("act_tasks").delete().eq("id", b.dataset.deltk)); openAct(act.id); })));
    $("#tk-add").onclick = () => run(async () => {
      const title = $("#tk-title").value.trim();
      if (!title) return $("#tk-title").focus();
      check(await sb.from("act_tasks").insert({ act_id: act.id, title, user_id: $("#tk-user").value || null, due: $("#tk-due").value || null, position: tasks.length }).select("id"));
      await openAct(act.id);
    });
    $("#tk-title").onkeydown = (e) => { if (e.key === "Enter") $("#tk-add").click(); };
    // responsables
    $("#pp-user")?.addEventListener("change", (e) => run(async () => {
      if (!e.target.value) return;
      check(await sb.from("act_people").insert({ act_id: act.id, user_id: e.target.value }).select("act_id"));
      toast("Responsable agregado"); openAct(act.id);
    }));
    $$("[data-delpp]").forEach((b) => (b.onclick = () => run(async () => {
      check(await sb.from("act_people").delete().eq("act_id", act.id).eq("user_id", b.dataset.delpp)); openAct(act.id);
    })));
    // aviso a las familias
    $("#nt-new").onclick = () => editNotice(act, null, head);
    $$("[data-nedit]").forEach((b) => (b.onclick = () => editNotice(act, notices.find((n) => n.id === b.dataset.nedit), head)));
    $$("[data-nprev]").forEach((b) => (b.onclick = () => preview(act, notices.find((n) => n.id === b.dataset.nprev), head)));
    $("#af-hist").onclick = () => run(() => history(act.id));
  }

  // ---------- aviso a las familias ----------
  function draftBody(act) {
    const place = places.find((p) => p.id === act.place_id)?.name;
    return `Queridas familias:\n\nLos invitamos al evento "${act.title}" el ${longDate(act.date).toLowerCase()}`
      + (act.start_time ? ` a las ${hm(act.start_time)} h` : "") + (place ? `, en ${place}` : "") + ".\n"
      + (act.participants ? `\nParticipan: ${act.participants}.\n` : "") + "\n¡Los esperamos!\n\nDirección";
  }
  function editNotice(act, n, head) {
    const aud = n ? n.audience ?? [] : act.audience ?? [];
    const m = modal(`<h3>${n ? "Editar aviso" : "Aviso a las familias"}</h3>
      <label>Asunto <input id="nt-subj" maxlength="150" value="${esc(n?.subject ?? act.title)}"></label>
      <label>Texto <textarea id="nt-body" rows="10" maxlength="5000">${esc(n?.body ?? draftBody(act))}</textarea></label>
      ${audPicker("data-naud", aud, "Para")}
      <p class="hint">${head ? "Antes de enviarlo vas a ver la vista previa." : "Lo guardás como borrador y lo mandás a revisión: un directivo lo revisa y lo envía."}</p>
      <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button id="nt-save">Guardar borrador</button>
        <button class="primary" id="nt-go">${head ? "Vista previa" : "Guardar y enviar a revisión"}</button></div>`);
    bindAudPicker(m, "data-naud");
    const save = async () => {
      const row = { subject: $("#nt-subj", m).value.trim(), body: $("#nt-body", m).value.trim(), audience: $$("[data-naud]:checked", m).map((i) => i.dataset.naud) };
      if (!row.subject || !row.body) throw new Error("Falta el asunto o el texto.");
      return n ? check(await sb.from("act_notices").update(row).eq("id", n.id).select("*").single())
        : check(await sb.from("act_notices").insert({ act_id: act.id, ...row }).select("*").single());
    };
    $("#nt-save", m).onclick = () => run(async () => { await save(); m.remove(); toast("Borrador guardado"); openAct(act.id); });
    $("#nt-go", m).onclick = () => run(async () => {
      const saved = await save(); m.remove();
      if (head) return preview(act, saved, head);
      check(await sb.rpc("act_notice_submit", { p_notice: saved.id }));
      toast("Enviado a revisión"); openAct(act.id);
    });
  }
  // Vista previa: tal como lo ven los padres en la aplicación (comunicado en Mensajes).
  function preview(act, n, head) {
    const canApprove = head && n.status !== "sent";
    const m = modal(`<h3>Vista previa del aviso</h3>
      <p class="hint">Así lo reciben los padres en la aplicación, como comunicado en Mensajes.</p>
      <p><b>Para:</b> ${esc(audienceText(n.audience))}</p>
      <div class="act-phone"><div class="act-phone-top">Farmingdale College</div>
        <div class="act-phone-msg"><span class="act-phone-tag">Comunicado</span>
          <div class="act-phone-subj">${esc(n.subject)}</div>
          <div class="act-phone-from">${esc(staffName(S.user?.id))} · ${esc(cap(new Date().toLocaleDateString("es-AR", { day: "numeric", month: "long" })))}</div>
          <div class="act-phone-body">${esc(n.body)}</div></div></div>
      ${canApprove ? `<label>Si hay que corregir algo, escribilo acá y tocá “Observar” <textarea id="pv-obs" rows="2" maxlength="1000"></textarea></label>` : ""}
      <div class="toolbar"><span class="spacer"></span><button data-close>Cerrar</button>
        ${canApprove ? '<button id="pv-obs-btn">Observar</button><button class="primary" id="pv-ok">Aprobar y enviar</button>' : ""}</div>`);
    $("#pv-ok", m)?.addEventListener("click", () => run(async () => {
      if (!confirm(`¿Enviar el aviso a: ${audienceText(n.audience).toLowerCase()}? No se puede deshacer.`)) return;
      check(await sb.rpc("act_notice_review", { p_notice: n.id, p_approve: true, p_observation: null }));
      m.remove(); toast("Aviso enviado a las familias"); openAct(act.id);
    }));
    $("#pv-obs-btn", m)?.addEventListener("click", () => run(async () => {
      const obs = $("#pv-obs", m).value.trim();
      if (!obs) { $("#pv-obs", m).focus(); throw new Error("Escribí qué hay que corregir."); }
      check(await sb.rpc("act_notice_review", { p_notice: n.id, p_approve: false, p_observation: obs }));
      m.remove(); toast("Aviso observado"); openAct(act.id);
    }));
  }

  // ---------- hoja para Mantenimiento ----------
  function printSheet(act, people, reqs, place) {
    const w = window.open("", "_blank");
    if (!w) return toast("El navegador bloqueó la ventana. Permití las ventanas emergentes para imprimir.", true);
    const rows = [...reqs].sort((a, b) => String(a.due_at ?? "9").localeCompare(String(b.due_at ?? "9")));
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Mantenimiento · ${esc(act.title)}</title><style>
      body{font:13px/1.4 -apple-system,"Segoe UI",Arial,sans-serif;color:#111;margin:24px}h1{font-size:20px;margin:0 0 2px}h2{font-size:14px;margin:18px 0 6px}
      .sub{color:#444;margin:0 0 12px}.grid{display:grid;grid-template-columns:150px 1fr;gap:3px 10px;margin-bottom:8px}.grid b{color:#444;font-weight:600}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}
      td.box{width:22px;text-align:center;font-size:16px}.lines div{border-bottom:1px solid #999;height:26px}.foot{margin-top:18px;color:#666;font-size:11px}
      @media print{button{display:none}body{margin:10mm}}</style></head><body>
      <button onclick="print()" style="float:right;padding:6px 14px">Imprimir</button>
      <h1>Hoja para Mantenimiento</h1><p class="sub">Farmingdale College · Eventos Escolares</p>
      <div class="grid"><b>Evento</b><span>${esc(act.title)}</span><b>Día</b><span>${esc(longDate(act.date))}${act.start_time ? " · " + esc(hours(act)) : ""}</span>
        <b>Armado desde</b><span>${esc(act.setup_at ? tsText(act.setup_at) : "—")}</span>
        <b>Lugar</b><span>${esc([place?.name, act.place_note].filter(Boolean).join(" · ") || "—")}${place?.fixed ? `<br><small>Ya tiene: ${esc(place.fixed)}</small>` : ""}</span>
        <b>Responsables</b><span>${esc(people.map((p) => staffName(p.user_id)).join(", ") || "—")}</span></div>
      <h2>Qué hay que preparar</h2>
      <table><thead><tr><th></th><th>Qué</th><th>Cantidad</th><th>Para cuándo</th><th>Nota</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td class="box">${r.status === "hecho" ? "☑" : "☐"}</td><td>${esc(r.item)}</td><td>${esc(r.qty ?? "")}</td><td>${esc(tsText(r.due_at))}</td><td>${esc(r.note ?? "")}</td></tr>`).join("")
        || '<tr><td colspan="5">Sin pedidos cargados.</td></tr>'}</tbody></table>
      <h2>Observaciones de Mantenimiento</h2><div class="lines"><div></div><div></div><div></div><div></div></div>
      <p class="foot">Impreso el ${esc(new Date().toLocaleString("es-AR"))} por ${esc(staffName(S.user?.id))}.</p></body></html>`);
    w.document.close();
  }

  async function duplicate(act) {
    const m = modal(`<h3>Duplicar "${esc(act.title)}"</h3><p class="hint">Copia los datos, responsables, pedidos (como pendientes) y tareas. No copia los avisos. Queda en borrador.</p>
      <label>Nombre <input id="dp-title" value="${esc(act.title)}" maxlength="150"></label><label>Fecha <input id="dp-date" type="date"></label>
      <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="dp-ok">Duplicar</button></div>`);
    $("#dp-ok", m).onclick = () => run(async () => {
      if (!$("#dp-date", m).value) throw new Error("Elegí la fecha.");
      const id = check(await sb.rpc("act_duplicate", { p_act: act.id, p_date: $("#dp-date", m).value, p_title: $("#dp-title", m).value.trim() }));
      m.remove(); toast("Evento duplicado"); openAct(id);
    });
  }

  async function history(id) {
    const rows = check(await sb.rpc("act_history", { p_act: id })) ?? [];
    const T = { acts: "el evento", act_people: "responsable", act_requests: "pedido", act_tasks: "tarea", act_notices: "aviso" };
    const V = { INSERT: "agregó", UPDATE: "cambió", DELETE: "quitó" };
    const what = (r) => { const d = r.new_data ?? r.old_data ?? {};
      if (r.table_name === "acts") return r.action === "UPDATE" && r.old_data?.status !== r.new_data?.status ? `pasó el evento a ${ST[r.new_data.status]?.[0].toLowerCase()}` : `${V[r.action]} los datos del evento`;
      if (r.table_name === "act_people") return `${V[r.action]} responsable: ${staffName(d.user_id)}`;
      if (r.table_name === "act_requests") return r.action === "UPDATE" && r.old_data?.status !== d.status ? `${d.item} → ${RQ[d.status]?.[0]}` : `${V[r.action]} pedido: ${d.item}`;
      if (r.table_name === "act_tasks") return r.action === "UPDATE" && r.old_data?.done !== d.done ? `${d.done ? "completó" : "reabrió"} tarea: ${d.title}` : `${V[r.action]} tarea: ${d.title}`;
      if (r.table_name === "act_notices") return r.action === "UPDATE" && r.old_data?.status !== d.status ? `aviso "${d.subject}" → ${NT[d.status]?.[0].toLowerCase()}` : `${V[r.action]} aviso: ${d.subject}`;
      return `${V[r.action]} ${T[r.table_name] ?? r.table_name}`; };
    $("#af-histbox").innerHTML = rows.length ? `<ul class="act-hist">${rows.map((r) => `<li><span class="hint">${esc(tsText(r.at))}</span> <b>${esc(r.who)}</b> ${esc(what(r))}</li>`).join("")}</ul>` : '<p class="hint">Sin cambios registrados.</p>';
  }

  // ---------- lugares ----------
  function renderPlaces() {
    box().innerHTML = `<div class="act-wrap"><div class="card"><h3>Lugares</h3>
      <p class="hint">Los lugares donde se hacen los eventos. "Ya tiene" es lo que el lugar tiene fijo (telón, proyector…), así no se pide de más. Un lugar que ya no se usa se desmarca (no se borra).</p>
      <div class="table-wrap"><table class="act-edit"><thead><tr><th>Lugar</th><th>Capacidad</th><th>Ya tiene</th><th>En uso</th></tr></thead><tbody>
      ${places.map((p) => `<tr data-pl="${p.id}"><td><input data-k="name" value="${esc(p.name)}" maxlength="80"></td><td><input data-k="capacity" type="number" min="0" value="${p.capacity ?? ""}" class="act-qty"></td>
        <td><input data-k="fixed" value="${esc(p.fixed ?? "")}" maxlength="300"></td><td><input type="checkbox" data-k="active" ${p.active ? "checked" : ""}></td></tr>`).join("")}
      <tr class="act-add"><td><input id="pl-name" placeholder="Agregar lugar… (Patio, Salón de actos, Cancha)" maxlength="80"></td><td><input id="pl-cap" type="number" min="0" class="act-qty"></td>
        <td><input id="pl-fixed" maxlength="300"></td><td><button class="primary" id="pl-add">+</button></td></tr></tbody></table></div></div>
      <div class="card"><h3>Planilla de elementos</h3>
      <p class="hint">Los elementos que aparecen para tildar en cada evento (pedidos a Mantenimiento). Un elemento que ya no se usa se desmarca: deja de aparecer, pero queda en los eventos que lo usaron.</p>
      <div class="table-wrap"><table class="act-edit"><thead><tr><th>Orden</th><th>Elemento</th><th>En la planilla</th></tr></thead><tbody>
      ${items.map((it, n) => `<tr data-itm="${it.id}"><td class="nowrap"><button class="icon" data-mv="-1" ${n ? "" : "disabled"} title="Subir">↑</button><button class="icon" data-mv="1" ${n < items.length - 1 ? "" : "disabled"} title="Bajar">↓</button></td>
        <td><input data-k="name" value="${esc(it.name)}" maxlength="80"></td><td class="center"><input type="checkbox" data-k="active" ${it.active ? "checked" : ""}></td></tr>`).join("")}
      <tr class="act-add"><td></td><td><input id="it-name" placeholder="Agregar elemento… (Pizarrón, Escalera)" maxlength="80"></td><td><button class="primary" id="it-add">+</button></td></tr></tbody></table></div></div></div>`;
    $$("[data-itm] [data-k]").forEach((i) => (i.onchange = () => run(async () => {
      const k = i.dataset.k, v = k === "active" ? i.checked : i.value.trim();
      if (k === "name" && !v) { toast("El elemento necesita un nombre.", true); return render(); }
      try { check(await sb.from("act_items").update({ [k]: v }).eq("id", i.closest("[data-itm]").dataset.itm).select("id")); }
      catch (e) { throw /duplicate|act_items_name/i.test(e.message) ? new Error("Ya hay un elemento con ese nombre.") : e; }
      toast("Guardado");
    })));
    $$("[data-itm] [data-mv]").forEach((b) => (b.onclick = () => run(async () => {
      const n = items.findIndex((x) => x.id === b.closest("[data-itm]").dataset.itm), m = n + Number(b.dataset.mv);
      const order = [...items]; [order[n], order[m]] = [order[m], order[n]];
      for (const [pos, it] of order.entries()) if (it.position !== pos + 1) check(await sb.from("act_items").update({ position: pos + 1 }).eq("id", it.id).select("id"));
      render();
    })));
    $("#it-add").onclick = () => run(async () => {
      const name = $("#it-name").value.trim(); if (!name) return $("#it-name").focus();
      try { check(await sb.from("act_items").insert({ name }).select("id")); }
      catch (e) { throw /duplicate|act_items_name/i.test(e.message) ? new Error("Ya hay un elemento con ese nombre.") : e; }
      toast("Elemento agregado"); render();
    });
    $$("[data-pl] [data-k]").forEach((i) => (i.onchange = () => run(async () => {
      const k = i.dataset.k, v = k === "active" ? i.checked : k === "capacity" ? (i.value === "" ? null : Number(i.value)) : i.value.trim() || null;
      if (k === "name" && !v) { toast("El lugar necesita un nombre.", true); return render(); }
      check(await sb.from("act_places").update({ [k]: v }).eq("id", i.closest("[data-pl]").dataset.pl).select("id"));
      toast("Guardado");
    })));
    $("#pl-add").onclick = () => run(async () => {
      const name = $("#pl-name").value.trim(); if (!name) return $("#pl-name").focus();
      try { check(await sb.from("act_places").insert({ name, capacity: $("#pl-cap").value === "" ? null : Number($("#pl-cap").value), fixed: $("#pl-fixed").value.trim() || null }).select("id")); }
      catch (e) { throw /duplicate|act_places_name/i.test(e.message) ? new Error("Ya hay un lugar con ese nombre.") : e; }
      toast("Lugar agregado"); render();
    });
  }

  // ---------- directivos y niveles (dirección general) ----------
  async function renderHeads() {
    const heads = check(await sb.from("act_heads").select("*")) ?? [];
    const dirs = A.opts.staff.filter((s) => s.role === "direccion");
    box().innerHTML = `<div class="act-wrap"><div class="card"><h3>Directivos y niveles</h3>
      <p class="hint">Cada directivo ve y maneja solo los cursos, alumnos, notas, informes y eventos de sus niveles (Jardín es solo Castellano). Un directivo sin niveles marcados es dirección general: ve todo y asigna los niveles.</p>
      <div class="table-wrap"><table><thead><tr><th>Directivo</th>${Object.values(LV).map((l) => `<th>${l}</th>`).join("")}</tr></thead><tbody>
      ${dirs.map((d) => { const mine = heads.filter((h) => h.user_id === d.id).map((h) => h.level);
        return `<tr><td>${esc(d.name)}${mine.length ? "" : ' <span class="chip info">Dirección general</span>'}</td>${Object.keys(LV).map((l) =>
          `<td class="center"><input type="checkbox" data-hd="${d.id}" data-hl="${l}" ${mine.includes(l) ? "checked" : ""}></td>`).join("")}</tr>`; }).join("")}
      </tbody></table></div></div></div>`;
    $$("[data-hd]").forEach((i) => (i.onchange = () => run(async () => {
      const left = heads.filter((h) => h.user_id === i.dataset.hd && h.level !== i.dataset.hl).length;
      if (i.dataset.hd === S.user?.id && i.checked && !confirm("Si te asignás un nivel dejás de ser dirección general: vas a ver solo los eventos de ese nivel y no vas a poder cambiar niveles. ¿Seguir?")) { i.checked = false; return; }
      if (i.checked) check(await sb.from("act_heads").insert({ user_id: i.dataset.hd, level: i.dataset.hl }).select("user_id"));
      else check(await sb.from("act_heads").delete().eq("user_id", i.dataset.hd).eq("level", i.dataset.hl));
      toast(i.checked ? "Nivel asignado" : left ? "Nivel quitado" : "Sin niveles: queda como dirección general");
      A.opts = check(await sb.rpc("act_options"));
      if (!A.opts?.general) { A.tab = "agenda"; }
      render();
    })));
  }

  window.ACTOS = { enter };
})();
