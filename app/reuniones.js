/* Nexo – Reuniones con Dirección (migración 081).
 * Familia (portal): elige hijo/a y directivo del área, escribe el motivo y recién ahí ve los horarios libres para reservar.
 * Dirección: define en qué días y horarios recibe a las familias y ve su agenda con el motivo de cada reunión.
 * Usa las utilidades de app.js (sb, $, $$, esc, run, check, toast, show, paintWho). */
"use strict";
(function () {
  const DAYS = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes"];
  const hm = (t) => String(t ?? "").slice(0, 5);
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const longDay = (s) => { const t = parse(s).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" }); return t[0].toUpperCase() + t.slice(1); };
  const shortDay = (s) => parse(s).toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "numeric" });

  function modal(title, html) {
    const el = document.createElement("div");
    el.className = "msg-modal reu";
    el.innerHTML = `<div class="msg-modal-box" role="dialog" aria-label="${esc(title)}"><div class="reu-head"><h2>${esc(title)}</h2><button class="link" data-x aria-label="Cerrar">✕</button></div><div class="reu-body">${html}</div></div>`;
    document.body.appendChild(el);
    const close = () => { el.remove(); document.removeEventListener("keydown", esc_); };
    const esc_ = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc_);
    el.addEventListener("click", (e) => { if (e.target === el || e.target.closest("[data-x]")) close(); });
    return { el, body: el.querySelector(".reu-body"), close };
  }

  // ---------- Familia ----------
  // Tarjeta del Inicio del portal: próximas reuniones y botón para pedir una.
  async function familyCard(box, kids) {
    if (!box) return;
    const list = (check(await sb.rpc("meeting_list")) ?? []).filter((m) => m.status === "reservada");
    box.innerHTML = `<section class="pt-card reu-card"><h2>Reuniones con Dirección</h2>
      ${list.length ? list.map((m) => `<div class="reu-item"><b>${esc(longDay(m.day))} · ${hm(m.start_time)} h</b>
          <span class="pt-muted">${esc(m.staff_name)} · por ${esc(m.student_name.split(",").reverse().join(" ").trim())}</span>
          <span class="reu-why">“${esc(m.reason)}”</span>
          <button class="link" data-reu-cancel="${m.id}">Cancelar</button></div>`).join("")
        : `<p class="pt-muted">Podés pedir una reunión con el directivo del área de tu hijo/a.</p>`}
      <button class="primary" data-reu-new>Pedir una reunión</button></section>`;
    box.querySelector("[data-reu-new]").onclick = () => request(kids, () => familyCard(box, kids));
    $$("[data-reu-cancel]", box).forEach((b) => (b.onclick = () => run(async () => {
      if (!confirm("¿Cancelar esta reunión? El horario vuelve a quedar libre.")) return;
      check(await sb.rpc("meeting_cancel", { p_id: b.dataset.reuCancel }));
      toast("Reunión cancelada"); familyCard(box, kids);
    })));
  }

  // Pasos: 1) hijo/a y directivo, 2) motivo, 3) horario.
  function request(kids, done, kidId) {
    const st = { kid: kidId ?? (kids.length === 1 ? kids[0].id : null), staff: null, reason: "", dirs: [] };
    const m = modal("Pedir una reunión", "");
    const paint = async () => {
      const kidSel = kids.length > 1 ? `<label>¿Por quién es la reunión?<select id="reu-kid"><option value="">Elegí…</option>${kids.map((k) => `<option value="${k.id}" ${k.id === st.kid ? "selected" : ""}>${esc(k.full_name)} · ${esc(k.course ?? "")}</option>`).join("")}</select></label>` : `<p><b>${esc(kids[0].full_name)}</b> · ${esc(kids[0].course ?? "")}</p>`;
      if (st.kid && !st.dirs.length) st.dirs = check(await sb.rpc("meeting_directors", { p_student: st.kid })) ?? [];
      const withSlots = st.dirs.filter((d) => d.has_slots);
      if (!st.staff && withSlots.length === 1) st.staff = withSlots[0].staff;
      m.body.innerHTML = `${kidSel}
        ${st.kid ? (withSlots.length ? `<label>¿Con quién?<select id="reu-staff"><option value="">Elegí…</option>${withSlots.map((d) => `<option value="${d.staff}" ${d.staff === st.staff ? "selected" : ""}>${esc(d.full_name)} · ${esc(d.areas)}</option>`).join("")}</select></label>`
          : `<p class="reu-empty">Los directivos del área todavía no cargaron horarios para recibir a las familias. Podés escribirles por Mensajes.</p>`) : ""}
        ${st.staff ? `<label>Motivo de la reunión <small class="pt-muted">(obligatorio: lo lee el directivo antes de recibirte)</small>
          <textarea id="reu-why" data-draft="reu:why:${st.kid}" rows="4" maxlength="600" placeholder="Contá brevemente de qué querés hablar">${esc(st.reason)}</textarea></label>
          <button class="primary" id="reu-next" disabled>Ver horarios disponibles</button>` : ""}`;
      $("#reu-kid", m.body)?.addEventListener("change", (e) => { st.kid = e.target.value || null; st.staff = null; st.dirs = []; run(paint); });
      $("#reu-staff", m.body)?.addEventListener("change", (e) => { st.staff = e.target.value || null; run(paint); });
      const why = $("#reu-why", m.body), next = $("#reu-next", m.body);
      if (why) {
        const ok = () => (next.disabled = why.value.trim().length < 10);
        why.addEventListener("input", () => { st.reason = why.value; ok(); }); ok();
        next.onclick = () => run(slots);
      }
    };
    const slots = async () => {
      const free = check(await sb.rpc("meeting_free_slots", { p_staff: st.staff, p_days: 28 })) ?? [];
      const dir = st.dirs.find((d) => d.staff === st.staff);
      const byDay = free.reduce((a, s) => ((a[s.day] ??= []).push(s), a), {});
      m.body.innerHTML = `<p class="pt-muted">Con <b>${esc(dir?.full_name ?? "")}</b> · motivo: “${esc(st.reason.trim())}”</p>
        ${free.length ? Object.entries(byDay).map(([d, ss]) => `<div class="reu-day"><b>${esc(longDay(d))}</b><div class="reu-slots">
          ${ss.map((s) => `<button data-slot="${d}|${s.start_time}">${hm(s.start_time)}</button>`).join("")}</div></div>`).join("")
          : `<p class="reu-empty">No hay horarios libres en las próximas cuatro semanas.</p>`}
        <button class="link" id="reu-back">← Cambiar el motivo o el directivo</button>`;
      $("#reu-back", m.body).onclick = () => run(paint);
      $$("[data-slot]", m.body).forEach((b) => (b.onclick = () => run(async () => {
        const [day, start] = b.dataset.slot.split("|");
        if (!confirm(`¿Reservar el ${longDay(day)} a las ${hm(start)} h con ${dir?.full_name ?? "Dirección"}?`)) return;
        check(await sb.rpc("meeting_book", { p_student: st.kid, p_staff: st.staff, p_day: day, p_start: start, p_reason: st.reason.trim() }));
        window.NXNET?.clearDraft("reu:why:");
        m.close(); toast("Reunión reservada"); done?.();
      })));
    };
    run(paint);
  }

  // ---------- Dirección ----------
  const R = { tab: "agenda" };
  async function enter() {
    show("reu"); paintWho();
    const tabs = $("#reu-tabs");
    tabs.innerHTML = [["agenda", "Agenda"], ["horarios", "Mis horarios"]].map(([k, l]) => `<button data-reu-tab="${k}" class="${R.tab === k ? "on" : ""}">${l}</button>`).join("");
    $$("[data-reu-tab]", tabs).forEach((b) => (b.onclick = () => { R.tab = b.dataset.reuTab; enter(); }));
    await run(R.tab === "agenda" ? agenda : horarios);
  }

  async function agenda() {
    const main = $("#reu-main");
    const all = check(await sb.rpc("meeting_list")) ?? [];
    const list = all.filter((m) => m.mine_as_staff);
    const on = list.filter((m) => m.status === "reservada");
    const byDay = on.reduce((a, s) => ((a[s.day] ??= []).push(s), a), {});
    main.innerHTML = `<div class="reu-wrap">
      <p class="reu-lead">${on.length ? `Tenés <b>${on.length}</b> ${on.length === 1 ? "reunión reservada" : "reuniones reservadas"}.` : "No tenés reuniones reservadas."}
        Las familias reservan en los horarios que cargás en <button class="link" data-reu-tab-go="horarios">Mis horarios</button>.</p>
      ${Object.entries(byDay).map(([d, ms]) => `<section class="reu-agday"><h3>${esc(longDay(d))}</h3>
        ${ms.map((m) => `<article class="reu-meet"><div class="reu-time">${hm(m.start_time)}<small>${hm(m.end_time)}</small></div>
          <div class="reu-info"><b>${esc(m.student_name)}</b> <span class="pill">${esc(m.course_name ?? "")}</span>
            <div class="pt-muted">Pidió: ${esc(m.requester_name)}${m.requester_email && !/\.invalid$/.test(m.requester_email) ? " · " + esc(m.requester_email) : ""}</div>
            <p class="reu-why"><b>Motivo:</b> ${esc(m.reason)}</p></div>
          <div class="reu-acts">${window.FICHA ? `<button data-reu-ficha="${m.student_id}">Ficha 360°</button>` : ""}<button class="danger" data-reu-cancel="${m.id}">Cancelar</button></div>
        </article>`).join("")}</section>`).join("")}
      ${list.some((m) => m.status === "cancelada") ? `<details class="reu-old"><summary>Canceladas (${list.filter((m) => m.status === "cancelada").length})</summary>
        ${list.filter((m) => m.status === "cancelada").map((m) => `<p>${esc(shortDay(m.day))} ${hm(m.start_time)} · ${esc(m.student_name)} · <span class="pt-muted">${esc(m.reason)}</span></p>`).join("")}</details>` : ""}
    </div>`;
    $$("[data-reu-tab-go]", main).forEach((b) => (b.onclick = () => { R.tab = b.dataset.reuTabGo; enter(); }));
    $$("[data-reu-cancel]", main).forEach((b) => (b.onclick = () => cancelWithNote(on.find((m) => m.id === b.dataset.reuCancel))));
    $$("[data-reu-ficha]", main).forEach((b) => (b.onclick = () => window.FICHA.open(b.dataset.reuFicha)));
  }

  // Cancelar desde la agenda: el directivo escribe un mensaje que va en el aviso de cancelación a la familia.
  function cancelWithNote(mt) {
    if (!mt) return;
    const m = modal("Cancelar la reunión", `<p><b>${esc(longDay(mt.day))} · ${hm(mt.start_time)} h</b> · ${esc(mt.student_name)}<br><span class="pt-muted">Pidió: ${esc(mt.requester_name)} · Motivo: ${esc(mt.reason)}</span></p>
      <label>Mensaje para la familia <small class="pt-muted">(va en el aviso de cancelación que les llega por Mensajes)</small>
        <textarea id="reu-note" data-draft="reu:cancel:${mt.id}" rows="5" maxlength="1000" placeholder="Por ejemplo: Tuve que cancelar por una reunión de equipo. Les propongo vernos el jueves a las 10; pueden reservar ese horario desde el portal."></textarea></label>
      <p class="pt-muted" style="font-size:.85rem">Al aviso se agrega que pueden reservar otro horario desde el Inicio del portal.</p>
      <div class="reu-bar"><button data-x>Volver</button><button class="danger" id="reu-cancel-ok">Cancelar la reunión y avisar</button></div>`);
    const ta = $("#reu-note", m.body); ta.focus();
    $("#reu-cancel-ok", m.body).onclick = () => run(async () => {
      check(await sb.rpc("meeting_cancel", { p_id: mt.id, p_note: ta.value.trim() || null }));
      window.NXNET?.clearDraft("reu:cancel:" + mt.id);
      m.close(); toast("Reunión cancelada: la familia recibió el aviso"); agenda();
    });
  }

  async function horarios() {
    const main = $("#reu-main");
    const rows = check(await sb.from("meeting_availability").select("weekday, start_time, end_time, slot_minutes").eq("staff", S.user.id).order("weekday").order("start_time")) ?? [];
    const st = rows.map((r) => ({ weekday: r.weekday, start: hm(r.start_time), end: hm(r.end_time), minutes: r.slot_minutes }));
    const paint = () => {
      main.innerHTML = `<div class="reu-wrap"><p class="reu-lead">Cargá los días y horarios en que recibís a las familias. Se ofrecen turnos desde mañana y hasta cuatro semanas adelante; los que ya están reservados no se ofrecen.</p>
        <table class="reu-av"><thead><tr><th>Día</th><th>Desde</th><th>Hasta</th><th>Cada reunión</th><th></th></tr></thead><tbody>
        ${st.map((r, i) => `<tr><td><select data-f="weekday" data-i="${i}">${DAYS.slice(1).map((d, k) => `<option value="${k + 1}" ${r.weekday === k + 1 ? "selected" : ""}>${d}</option>`).join("")}</select></td>
          <td><input type="time" data-f="start" data-i="${i}" value="${r.start}"></td><td><input type="time" data-f="end" data-i="${i}" value="${r.end}"></td>
          <td><select data-f="minutes" data-i="${i}">${[15, 20, 30, 45, 60].map((n) => `<option value="${n}" ${r.minutes === n ? "selected" : ""}>${n} min</option>`).join("")}</select></td>
          <td><button class="link danger" data-del="${i}">Quitar</button></td></tr>`).join("") || `<tr><td colspan="5" class="pt-muted">Todavía no cargaste horarios.</td></tr>`}
        </tbody></table>
        <div class="reu-bar"><button id="reu-add">+ Agregar horario</button><button class="primary" id="reu-save">Guardar</button></div></div>`;
      $$("[data-f]", main).forEach((x) => (x.onchange = () => { const r = st[x.dataset.i]; r[x.dataset.f] = ["weekday", "minutes"].includes(x.dataset.f) ? Number(x.value) : x.value; }));
      $$("[data-del]", main).forEach((b) => (b.onclick = () => { st.splice(Number(b.dataset.del), 1); paint(); }));
      $("#reu-add").onclick = () => { st.push({ weekday: 1, start: "09:00", end: "11:00", minutes: 30 }); paint(); };
      $("#reu-save").onclick = () => run(async () => {
        const bad = st.find((r) => !r.start || !r.end || r.end <= r.start);
        if (bad) return toast("Revisá los horarios: “hasta” tiene que ser después de “desde”.");
        check(await sb.rpc("meeting_set_availability", { p_rows: st }));
        toast("Horarios guardados");
      });
    };
    paint();
  }

  window.REU = { familyCard, request, enter };
})();
