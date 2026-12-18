/* Farmingdale – Ficha 360° del alumno (Diseño A, etapa 3).
 * Todo lo de un alumno en un solo lugar: notas, asistencia, legajo, familia y mensajes.
 * La ven Dirección y Preceptoría. Solo lee datos que ya existen; cada consulta la filtra la base
 * (si a un rol no le corresponde algo, esa parte queda vacía con un aviso).
 * Se abre desde la búsqueda (Ctrl K) y desde el legajo. Se carga después de nav.js. */
"use strict";
(function () {
  if (window.FD_IS_PHONE) return;
  const fa = () => sb.schema("familias");
  const F = { s: null, tab: "res", data: null };
  const TABS = [["res", "Resumen"], ["notas", "Notas"], ["asis", "Asistencia"], ["fam", "Familia"], ["msg", "Mensajes"]];
  const ST = { absent: ["Ausente", "bad"], late: ["Llegada tarde", "warn"], early_leave: ["Retiro anticipado", "warn"] };
  const LEVELS = { separate: "Por separado", info_only: "Solo informativo", none: "Sin comunicación" };
  const FILE = { draft: "Borrador", review: "En revisión", observed: "Observado", approved: "Aprobado" };
  const ICO = {
    att: '<path d="M4 12l5 5L20 6"/>', eval: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', msg: '<path d="M4 5h16v11H8l-4 4z"/>',
    leg: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', right: '<path d="M9 6l6 6-6 6"/>',
  };
  const ic = (k) => `<svg viewBox="0 0 24 24">${ICO[k]}</svg>`;
  const num = (n) => (n == null || n === "" ? "—" : String(Math.round(Number(n) * 100) / 100).replace(".", ","));
  const gr = (n) => (n == null ? "—" : Number(n) <= 6 ? `<span class="low">${num(n)}</span>` : num(n));
  const ddmm = (d) => (d ? `${String(d).slice(8, 10)}/${String(d).slice(5, 7)}` : "");
  const ini = (n) => String(n ?? "").replace(",", "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  const ok = (r) => (r.status === "fulfilled" ? r.value : null);
  const ask = async (p) => { const r = await p; if (r?.error) throw r.error; return r?.data ?? null; };
  const nav = () => window.NXNAV;

  // ---------- datos ----------
  async function load(s) {
    const t = today(), y = t.slice(0, 4), month = t.slice(0, 8) + "01";
    const c = S.courses.find((x) => x.id === s.course_id);
    // Las notas (report_data) las ven Dirección y los docentes del curso; a Preceptoría no se le piden.
    const depts = S.profile?.role === "preceptoria" ? [] : ["en", "es"].filter((d) => !c || typeof courseInDept !== "function" || courseInDept(c, d));
    // La familia es una cadena de 3 pedidos (vínculos → familias y responsables → acceso a la app): va en paralelo con el resto.
    const famP = ask(fa().from("family_students").select("*").eq("student_id", s.id)).catch(() => []).then(async (links) => {
      const famIds = (links ?? []).map((l) => l.family_id);
      if (!famIds.length) return { fams: [], gs: [], acc: [] };
      const [fams, gs] = await Promise.all([ask(fa().from("families").select("*").in("id", famIds)).catch(() => []), ask(fa().from("guardians").select("*").in("family_id", famIds)).catch(() => [])]);
      const acc = (gs ?? []).length ? await ask(fa().rpc("guardian_access", { p_guardian_ids: gs.map((g) => g.id) })).catch(() => []) : [];
      return { fams, gs, acc };
    });
    const r = await Promise.allSettled([
      famP,
      ask(fa().from("student_guardians").select("*").eq("student_id", s.id)),
      ask(fa().from("guardian_restrictions").select("*").eq("student_id", s.id).is("ended_at", null)),
      ask(fa().from("student_records").select("*").eq("student_id", s.id).maybeSingle()),
      ask(fa().rpc("legajo_summary", { p_ids: [s.id] })),
      ask(fa().from("settings").select("*").maybeSingle()),
      ask(fa().from("attendance").select("*").eq("student_id", s.id).gte("date", `${y}-01-01`).lte("date", `${y}-12-31`).order("date", { ascending: false })),
      ask(fa().rpc("inbox", { p_box: "inbox", p_only_mine: false })),
      ...depts.map((d) => ask(fa().rpc("report_data", { p_student: s.id, p_month: month, p_dept: d }))),
    ]);
    const [fam, sg, restr, rec, sum, cfg, att, inbox, ...reps] = r.map(ok);
    const { fams, gs, acc } = fam ?? { fams: [], gs: [], acc: [] };
    const guardians = gs ?? [];
    return {
      c, fams: fams ?? [], guardians, sg: sg ?? [], restr: (restr ?? []).filter((x) => x.valid_from <= t && (!x.valid_to || x.valid_to >= t)),
      rec: rec ?? {}, sum: (sum ?? [])[0] ?? null, cfg: cfg ?? { late_weight: 0.5, early_weight: 0.5, yearly_limit: 20, warn_pct: 80 },
      att: att, conv: (inbox ?? []).filter((m) => m.student_name === s.full_name),
      reps: depts.map((d, i) => ({ dept: d, data: reps[i] })).filter((x) => x.data),
      noGrades: !depts.length || reps.every((x) => !x),
      withApp: new Set((acc ?? []).filter((a) => a.user_id).map((a) => a.guardian_id)),
    };
  }
  const weight = (cfg, st) => (st === "absent" ? 1 : st === "late" ? Number(cfg.late_weight) : st === "early_leave" ? Number(cfg.early_weight) : 0);

  // ---------- partes ----------
  function kpis(s, D) {
    const tot = (D.att ?? []).reduce((a, r) => a + weight(D.cfg, r.status), 0), lim = Number(D.cfg.yearly_limit) || 20;
    const warn = tot / lim * 100 >= Number(D.cfg.warn_pct ?? 80);
    const avg = D.reps.filter((x) => x.data.official_avg != null).map((x) => `${D.reps.length > 1 ? (x.dept === "es" ? "Cast. " : "Inglés ") : ""}${gr(x.data.official_avg)}`).join(" · ");
    const unread = D.conv.reduce((a, m) => a + (m.unread || 0), 0);
    return `<div class="fx-kp">
      <div><small>Faltas en el año</small><b class="${warn ? "w" : ""}">${D.att ? `${num(tot)}<em> / ${num(lim)}</em>` : "—"}</b></div>
      <div><small>Promedio del trimestre</small><b>${avg || (D.noGrades ? '<em class="fx-na">sin acceso</em>' : "—")}</b></div>
      <div><small>Legajo</small><b>${D.sum ? `${D.sum.pct}%<em> ${FILE[D.sum.file_status] ?? ""}</em>` : "—"}</b></div>
      <div><small>Conversaciones con la familia</small><b>${D.conv.length}${unread ? `<em class="fx-new"> ${unread} sin leer</em>` : ""}</b></div></div>`;
  }
  function moves(D) {
    const ev = D.reps.flatMap((x) => (x.data.evaluations ?? []).filter((e) => e.score != null).map((e) => ({ at: e.date, ic: "eval",
      t: `${e.recovery_score != null ? "Recuperatorio" : "Nota"} ${num(e.recovery_score ?? e.score)} en ${e.name ?? e.subject}`, d: `${e.subject ?? ""}${x.dept === "es" ? " · Castellano" : ""}`, low: Number(e.recovery_score ?? e.score) <= 6 })));
    const at = (D.att ?? []).slice(0, 8).map((r) => ({ at: r.date, ic: "att", t: `${ST[r.status]?.[0] ?? r.status}${r.justified ? " (justificada)" : ""}`, d: r.reason ?? "Asistencia", low: r.status === "absent" && !r.justified }));
    const ms = D.conv.slice(0, 6).map((m) => ({ at: String(m.last_at ?? "").slice(0, 10), ic: "msg", t: m.subject || "Mensaje", d: `${m.last_author ?? ""}: ${String(m.last_body ?? "").slice(0, 70)}`, conv: m.id, unread: m.unread }));
    const all = [...ev, ...at, ...ms].filter((x) => x.at).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10);
    return all.length ? `<div class="fx-rows">${all.map((x) => `<div class="fx-row ${x.conv ? "click" : ""}" ${x.conv ? `data-conv="${x.conv}"` : ""}>${ic(x.ic)}
        <div><b class="${x.low ? "low" : ""}">${esc(x.t)}</b>${x.unread ? ' <span class="fx-dot"></span>' : ""}<span>${esc(x.d)}</span></div><time>${ddmm(x.at)}</time></div>`).join("")}</div>`
      : `<p class="fx-empty">Sin movimientos este año.</p>`;
  }
  function family(D, full) {
    if (!D.guardians.length) return `<p class="fx-empty">Sin familia cargada.</p>`;
    const role = (g) => D.sg.find((l) => l.guardian_id === g.id) ?? g;
    return D.fams.map((f) => `${full ? `<div class="fx-sub">Familia ${esc(f.name)}</div>` : ""}<div class="fx-rows">${D.guardians.filter((g) => g.family_id === f.id).map((g) => {
      const r = role(g), lim = D.restr.find((x) => x.guardian_id === g.id), name = `${g.first_name ?? ""} ${g.last_name ?? ""}`.trim();
      return `<div class="fx-row"><span class="fx-av">${esc(ini(name))}</span><div><b>${esc(name)}</b>
          <span>${esc(r.relation ?? g.relation ?? "")}${D.withApp.has(g.id) ? " · usa la app" : " · sin app"}${full && g.phone ? ` · <a href="tel:${esc(String(g.phone).replace(/[^\d+]/g, ""))}">${esc(g.phone)}</a>` : ""}${full && g.email ? ` · ${esc(g.email)}` : ""}</span></div>
        <span class="fx-tags">${lim ? `<em class="bad">🔒 ${LEVELS[lim.level] ?? "Restricción"}</em>` : ""}${r.emergency ? '<em class="bad">Emergencia</em>' : ""}${r.can_pick_up ? '<em class="info">Puede retirar</em>' : ""}</span></div>`; }).join("")}</div>`).join("");
  }
  function grades(D) {
    if (!D.reps.length) return `<p class="fx-empty">${D.noGrades ? "Las notas las ven Dirección y los docentes del curso." : "Sin notas."}</p>`;
    return D.reps.map(({ dept, data }) => {
      const tg = (data.term_grades ?? []).filter((x) => x.score != null), ev = data.evaluations ?? [];
      const sc = (e) => (e.recovery_score != null ? `<s class="muted">${num(e.score)}</s> ${gr(e.recovery_score)} <span class="rec-tag">R</span>` : gr(e.score));
      return `<div class="fx-sub">${dept === "es" ? "Castellano" : "Inglés"} · ${data.term ?? ""}.º trimestre</div>
        <div class="fx-two"><div class="table-wrap"><table><thead><tr><th>Materia</th><th class="num">Nota del trimestre</th></tr></thead><tbody>
          ${tg.map((t) => `<tr><td>${esc(t.subject)}</td><td class="num">${gr(t.score)}</td></tr>`).join("") || '<tr><td colspan="2" class="muted">Todavía no hay notas del trimestre.</td></tr>'}
          ${data.official_avg != null ? `<tr><td><b>${dept === "es" ? "Promedio general" : "Nota oficial de Inglés"}</b></td><td class="num"><b>${gr(data.official_avg)}</b></td></tr>` : ""}</tbody></table></div>
        <div class="table-wrap"><table><thead><tr><th>Evaluación del mes</th><th>Fecha</th><th class="num">Nota</th></tr></thead><tbody>
          ${ev.map((e) => `<tr><td>${esc(e.name ?? "")}<br><small class="muted">${esc(e.subject ?? "")}</small></td><td>${ddmm(e.date)}</td><td class="num">${e.score != null ? sc(e) : "—"}</td></tr>`).join("") || '<tr><td colspan="3" class="muted">Sin evaluaciones este mes.</td></tr>'}</tbody></table></div></div>`;
    }).join("") + (nav()?.target("eval") ? `<p><button id="fx-allgrades">Ver todas las notas del alumno</button></p>` : "");
  }
  function attendance(D) {
    if (!D.att) return `<p class="fx-empty">Sin acceso a la asistencia.</p>`;
    const n = (k) => D.att.filter((r) => r.status === k).length, tot = D.att.reduce((a, r) => a + weight(D.cfg, r.status), 0), lim = Number(D.cfg.yearly_limit) || 20;
    const p = Math.min(100, tot / lim * 100);
    return `<div class="fx-stats"><div><b>${n("absent")}</b><span>ausencias</span></div><div><b>${n("late")}</b><span>llegadas tarde</span></div>
        <div><b>${n("early_leave")}</b><span>retiros</span></div><div><b>${D.att.filter((r) => r.justified).length}</b><span>justificadas</span></div>
        <div class="wide"><b>${num(tot)} / ${num(lim)}</b><span>faltas computadas en el año</span><i class="fx-meter"><i class="${p >= Number(D.cfg.warn_pct ?? 80) ? "bad" : p >= 50 ? "warn" : ""}" style="width:${p}%"></i></i></div></div>
      <div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Justificada</th><th>Motivo</th></tr></thead><tbody>
        ${D.att.map((r) => `<tr><td>${ddmm(r.date)}</td><td><span class="chip ${ST[r.status]?.[1] ?? ""}">${ST[r.status]?.[0] ?? esc(r.status)}</span></td><td>${r.justified ? "Sí" : "No"}</td><td>${esc(r.reason ?? "")}</td></tr>`).join("")
          || '<tr><td colspan="4" class="muted">Vino todos los días: sin ausencias, llegadas tarde ni retiros este año.</td></tr>'}</tbody></table></div>`;
  }
  function messages(D) {
    return D.conv.length ? `<div class="fx-rows">${D.conv.map((m) => `<div class="fx-row click" data-conv="${m.id}">${ic("msg")}<div><b>${esc(m.subject || "Mensaje")}</b>${m.unread ? ` <span class="chip warn">${m.unread} sin leer</span>` : ""}
        <span>${esc(m.last_author ?? "")}: ${esc(String(m.last_body ?? "").slice(0, 110))}</span></div><time>${ddmm(String(m.last_at ?? "").slice(0, 10))}</time></div>`).join("")}</div>`
      : `<p class="fx-empty">No hay conversaciones con la familia de este alumno.</p>`;
  }

  // ---------- pantalla ----------
  function frame() {
    let el = $("#nx-ficha");
    if (!el) { el = document.createElement("div"); el.id = "nx-ficha"; document.body.appendChild(el); }
    return el;
  }
  function paint() {
    const { s, D } = { s: F.s, D: F.data }, el = frame();
    const fam = D?.fams.map((f) => "Familia " + f.name).join(" / ");
    el.innerHTML = `<div class="fx-top"><span class="fx-crumb">Ficha del alumno</span><span class="spacer"></span>
        ${F.from === "legajo" ? `<button id="fx-leg">← Volver al legajo</button>` : nav()?.target("f:fam") ? `<button id="fx-leg">${ic("leg")}Abrir legajo</button>` : ""}
        ${nav()?.target("mensajes") && D?.fams.length ? `<button id="fx-write">${ic("msg")}Escribir a la familia</button>` : ""}
        <button class="fx-x" id="fx-close" title="Cerrar (Esc)">${ic("x")}</button></div>
      <div class="fx-body">
        <div class="fx-prof"><span class="fx-big">${esc(ini(s.full_name))}</span><div><h1>${esc(s.full_name)}</h1>
          <span>${esc(D?.c ? D.c.name : s.course_id ?? "")}${fam ? " · " + esc(fam) : ""}${D?.rec?.dni ? " · DNI " + esc(D.rec.dni) : ""}</span></div></div>
        ${D?.restr.length ? `<p class="fx-banner">🔒 Comunicación con restricciones: ${D.restr.map((r) => { const g = D.guardians.find((x) => x.id === r.guardian_id); return g ? `${esc(g.first_name)} ${esc(g.last_name)} (${LEVELS[r.level] ?? r.level})` : ""; }).filter(Boolean).join(" · ")}</p>` : ""}
        <div class="tabs fx-tabs">${TABS.map(([k, l]) => `<button data-fx="${k}" class="${F.tab === k ? "active" : ""}">${l}${k === "msg" && D?.conv.length ? ` <small>${D.conv.length}</small>` : ""}</button>`).join("")}</div>
        <div id="fx-main">${!D ? '<p class="fx-empty">Cargando…</p>'
          : F.tab === "res" ? `${kpis(s, D)}<div class="fx-two"><div><div class="fx-sect">Últimos movimientos</div>${moves(D)}</div><div><div class="fx-sect">Familia</div>${family(D, false)}</div></div>`
          : F.tab === "notas" ? grades(D) : F.tab === "asis" ? attendance(D) : F.tab === "fam" ? family(D, true) : messages(D)}</div>
      </div>`;
    $("#fx-close").onclick = close;
    $$("[data-fx]", el).forEach((b) => (b.onclick = () => { F.tab = b.dataset.fx; paint(); }));
    $$("[data-conv]", el).forEach((b) => (b.onclick = () => toMessages(s, b.dataset.conv)));
    $("#fx-leg")?.addEventListener("click", () => { close(); if (F.lastFrom !== "legajo") nav().navigate("f:fam", { student: s.id }); });
    $("#fx-write")?.addEventListener("click", () => writeFamily(s));
    $("#fx-allgrades")?.addEventListener("click", () => { close(); nav().navigate("eval", { then: { ready: () => !$("#view-app").hidden && S.students?.length && S.courses?.some((c) => c.id === s.course_id), run: () => openFicha(s.id, s.course_id, "general") } }); });
  }
  // "Escribir a la familia": abre Mensaje nuevo con el curso y la familia ya elegidos.
  function writeFamily(s) {
    if (window.MSG?.composeFor) return window.MSG.composeFor({ course: s.course_id, student: s.id });   // sin salir de la ficha
    const famIds = F.data.fams.map((f) => f.id);
    close();
    window.MSG?.wantInbox();
    nav().navigate("mensajes", { then: { ready: () => $("#msg-new"), run: (b) => {
      b.click();
      nav().whenReady(() => $("#cm-course"), (sel) => {
        if ([...sel.options].some((o) => o.value === s.course_id) && sel.value !== s.course_id) { sel.value = s.course_id; sel.dispatchEvent(new Event("change")); }
        nav().whenReady(() => famIds.map((id) => $(`#cm-fams [data-fam="${id}"]`)).find(Boolean), (c) => { if (!c.checked && !c.disabled) c.click(); $("#cm-subj")?.focus(); });
      });
    } } });
  }
  // Abre la conversación en Mensajes y deja un botón flotante para volver a esta ficha (sobre la pantalla donde estaba).
  function toMessages(s, conv) {
    const back = { tab: F.tab, from: F.from, view: [...document.querySelectorAll('[id^="view-"]')].find((v) => !v.hidden)?.id.slice(5) };
    close();
    nav().navigate("mensajes", { conv });
    $("#fx-return")?.remove();
    const b = document.createElement("div");
    b.id = "fx-return";
    b.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:60;display:flex;gap:.4rem;background:#fff;border:1px solid var(--line);border-radius:999px;padding:.35rem .5rem;box-shadow:0 6px 20px rgba(0,0,0,.18)";
    b.innerHTML = `<button class="primary" id="fx-return-go">← Volver a la ficha de ${esc(s.full_name)}</button><button id="fx-return-x" title="Quitar">✕</button>`;
    document.body.append(b);
    $("#fx-return-x").onclick = () => b.remove();
    $("#fx-return-go").onclick = async () => {
      b.remove();
      // La pantalla de abajo (legajo, curso, etc.) se vuelve a mostrar tal como quedó; si era el legajo, se reabre el del alumno.
      if (back.from === "legajo") await nav().navigate("f:fam", { student: s.id });
      else if (back.view && back.view !== "fam" && $("#view-" + back.view)) show(back.view);
      open(s, { from: back.from, tab: back.tab });
    };
  }
  function close() { F.lastFrom = F.from; const el = $("#nx-ficha"); if (el) el.hidden = true; document.body.classList.remove("fx-open"); F.s = null; }

  // La ficha de un alumno se guarda un minuto: volver a abrirla (p. ej., desde Mensajes) es instantáneo.
  const cache = new Map();
  async function open(s, opts = {}) {
    if (typeof s === "string") s = await ask(sb.from("students").select("id, full_name, course_id").eq("id", s).maybeSingle()).catch(() => null);
    if (!s) return toast("No se encontró el alumno.", true);
    const hit = cache.get(s.id), fresh = hit && Date.now() - hit.at < 60000;
    F.s = s; F.tab = opts.tab ?? "res"; F.from = opts.from ?? null; F.data = fresh ? hit.D : null;
    frame().hidden = false; document.body.classList.add("fx-open");
    paint();
    if (fresh) return;
    try { const D = await load(s); cache.set(s.id, { at: Date.now(), D }); if (F.s?.id === s.id) { F.data = D; paint(); } }
    catch (e) { if (F.s?.id === s.id) { $("#fx-main").innerHTML = `<p class="fx-empty">No se pudo cargar la ficha: ${esc(e.message ?? e)}</p>`; } }
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && F.s && !$(".msg-modal, .nx-find-bg:not([hidden])")) close(); });
  // Cualquier cambio de sección cierra la ficha.
  const prevShow = window.show;
  window.show = function (view) { if (F.s) close(); return prevShow.apply(this, arguments); };

  window.FICHA = { open, close, canOpen: () => ["direccion", "preceptoria"].includes(S.profile?.role) };
})();
