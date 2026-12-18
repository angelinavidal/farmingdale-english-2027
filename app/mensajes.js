/* Farmingdale – Mensajes, comunicados y calendario (migraciones 019 y 022).
 * Lo usan el colegio (Families & Attendance → Mensajes / Calendario) y las familias (portal).
 * Se carga ANTES que app.js y usa sus utilidades (sb, S, $, esc, check, run, toast…) solo al ejecutarse.
 * Quién ve y escribe qué lo decide la base: cada conversación la ven solo los destinatarios que eligió
 * quien la escribió (y Dirección, que ve todo). Acá solo se arma la pantalla. */
"use strict";
(function () {
  const M = { box: "inbox", unreadOnly: false, lateOnly: false, wait: {}, flagsOnly: false, followOnly: false, flagsAll: false, flags: [], conv: null, q: "", onlyMine: false, calMonth: null, calCourse: "" };
  const fa = () => sb.schema("familias");
  // Envíos con límite de tiempo: si la conexión o la sesión quedan colgadas, la pantalla no se queda tildada.
  // Al vencer se cancela el pedido, para que no salga más tarde por su cuenta.
  const inTime = (ms, work, cancel) => { let t; return Promise.race([work, new Promise((_, no) => (t = setTimeout(() => { cancel?.();
    no(new Error("No se pudo confirmar el envío. Fijate en la bandeja si salió; si no está, recargá la página y probá de nuevo.")); }, ms)))]).finally(() => clearTimeout(t)); };
  const sendRpc = (fn, args) => { const c = new AbortController(), q = fa().rpc(fn, args); q.abortSignal?.(c.signal); return inTime(20000, q, () => c.abort()); };
  // La base arma los textos de los comunicados con "Junior / Senior": en la vista Castellano son "Primaria / Secundaria".
  const deptNames = (t) => (S.dept === "es" ? String(t ?? "").replace(/\bJunior (?=\d[AB])/g, "Primaria ").replace(/\bSenior (?=\d[AB])/g, "Secundaria ") : t);
  const deptRows = (rows) => rows.map((c) => (c.kind === "announcement" ? { ...c, title: deptNames(c.title) } : c));
  const BUCKET = "familias-adjuntos";
  const role = () => S.profile?.role;
  const isFamily = () => role() === "familia";
  const isDirRole = () => role() === "direccion";
  const isStaffRole = () => ["direccion", "preceptoria"].includes(role());
  // Para un directivo de nivel (047), "todo" es su nivel: lo hace cumplir la base.
  const allLabel = () => {
    if (!S.dirScoped) return "Todo el colegio";
    const names = [["jardin", "Jardín"], ["primaria", "Primaria"], ["secundaria", "Secundaria"]].filter(([k]) => (S.dirLevels ?? []).some((l) => l.startsWith(k))).map(([, n]) => n);
    return names.length ? "Todo " + names.join(" y ") : "Todos tus cursos";
  };
  const canWrite = () => ["direccion", "preceptoria", "docente", "familia"].includes(role());
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const parse = (s) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
  const monthName = (s) => { const t = parse(s.slice(0, 7) + "-01").toLocaleDateString("es-AR", { month: "long", year: "numeric" }); return t[0].toUpperCase() + t.slice(1); };
  const when = (t) => {
    const d = new Date(t), now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
    return d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", ...(d.getFullYear() !== now.getFullYear() ? { year: "2-digit" } : {}) });
  };
  const full = (t) => new Date(t).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
  const initials = (n) => String(n ?? "?").split(/[\s,–-]+/).filter((x) => /\p{L}/u.test(x)).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const COLORS = ["#E9EDEB"];   // un solo color para todas las iniciales (gris neutro; letras en tinta, ver styles.css)
  const color = (s) => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  const lastMonth = () => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth() - 1, 1)); };
  const ROLE_ES = { direccion: "Dirección", preceptoria: "Preceptoría", docente: "Docente", consulta: "Consulta" };
  const norm = (t) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const size = (n) => (n >= 1048576 ? (n / 1048576).toLocaleString("es-AR", { maximumFractionDigits: 1 }) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

  function modal(html) {
    const m = document.createElement("div");
    m.className = "msg-modal";
    m.innerHTML = `<div class="msg-modal-box">${html}</div>`;
    m.addEventListener("click", (e) => { if (e.target === m) m.remove(); });
    document.body.appendChild(m);
    return m;
  }

  // ============================================================
  // Adjuntos
  // ============================================================
  const OK_TYPES = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
  async function uploadFiles(files) {
    const out = [];
    for (const f of files) {
      const safe = f.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.\-]+/g, "_").slice(-80);
      const path = `u/${S.user.id}/${crypto.randomUUID()}-${safe.replace(/\.[^.]*$/, "")}.${OK_TYPES[f.type]}`;
      const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type });
      if (error) throw new Error(`${f.name}: ${error.message}`);
      out.push({ path, name: f.name, type: f.type, size: f.size });
    }
    return out;
  }
  // Adjuntos que se van armando antes de enviar: se ven con ícono y descripción, y se pueden quitar.
  function attachTray(el) {
    const items = [];   // { file } o { kind: 'report' | 'attendance', student_id, student_name, month }
    const paint = () => {
      el.innerHTML = items.map((it, i) => {
        if (it.file) {
          const img = it.file.type.startsWith("image/");
          return `<div class="att-chip"><span class="att-ico ${img ? "img" : "pdf"}">${img ? `<img src="${it.url}" alt="">` : "PDF"}</span>
            <span class="att-txt"><b>${esc(it.file.name)}</b><small>${img ? "Imagen" : "Documento PDF"} · ${size(it.file.size)}</small></span>
            <button type="button" class="att-x" data-rm="${i}" title="Quitar">×</button></div>`;
        }
        const rep = it.kind === "report";
        return `<div class="att-chip"><span class="att-ico ${rep ? "rep" : "asis"}">${rep ? "INF" : "AS"}</span>
          <span class="att-txt"><b>${rep ? "Informe mensual" + (it.department === "es" ? " de Castellano" : "") : "Resumen de asistencia"} · ${esc(monthName(it.month))}</b><small>${esc(it.student_name ?? "")}${rep ? " · el informe aprobado se abre en la app" : " · faltas, llegadas tarde y retiros del mes"}</small></span>
          <button type="button" class="att-x" data-rm="${i}" title="Quitar">×</button></div>`;
      }).join("");
      el.hidden = !items.length;
      $$("[data-rm]", el).forEach((b) => (b.onclick = () => { const [x] = items.splice(Number(b.dataset.rm), 1); if (x?.url) URL.revokeObjectURL(x.url); paint(); }));
    };
    return {
      addFiles(list) {
        for (const f of list) {
          if (!OK_TYPES[f.type]) { toast(`${f.name}: solo se pueden adjuntar PDF, JPG o PNG.`, true); continue; }
          if (f.size > 10 * 1024 * 1024) { toast(`${f.name}: el máximo es 10 MB.`, true); continue; }
          if (items.length >= 10) { toast("Máximo 10 adjuntos por mensaje.", true); break; }
          items.push({ file: f, url: f.type.startsWith("image/") ? URL.createObjectURL(f) : null });
        }
        paint();
      },
      addRef(ref) {
        if (items.some((x) => x.kind === ref.kind && x.student_id === ref.student_id && x.month === ref.month)) return toast("Ya está adjunto.");
        items.push(ref); paint();
      },
      count: () => items.length,
      async upload() {
        const up = await uploadFiles(items.filter((x) => x.file).map((x) => x.file));
        return [...items.filter((x) => !x.file).map(({ kind, student_id, student_name, month, department }) => ({ kind, student_id, student_name, month, ...(kind === "report" ? { department: department ?? "en" } : {}) })), ...up];
      },
    };
  }
  function attHTML(a) {
    if (a.path) {
      const img = (a.type ?? "").startsWith("image/");
      return `<button class="msg-att" data-file="${esc(a.path)}"><span class="att-ico ${img ? "img" : "pdf"}">${img ? "IMG" : "PDF"}</span><span class="att-txt"><b>${esc(a.name)}</b>${a.size ? `<small>${size(a.size)}</small>` : ""}</span></button>`;
    }
    if (a.kind === "report") return `<button class="msg-att" data-report="${esc(a.student_id)}|${esc(a.month)}|${esc(a.department ?? "en")}"><span class="att-ico rep">INF</span><span class="att-txt"><b>Informe mensual${a.department === "es" ? " de Castellano" : ""} · ${esc(monthName(a.month))}</b><small>${esc(a.student_name ?? "")}</small></span></button>`;
    if (a.kind === "attendance") return `<button class="msg-att" data-attendance="${esc(a.student_id)}|${esc(a.month)}"><span class="att-ico asis">AS</span><span class="att-txt"><b>Asistencia · ${esc(monthName(a.month))}</b><small>${esc(a.student_name ?? "")}</small></span></button>`;
    return "";
  }
  function bindAtts(root) {
    $$("[data-file]", root).forEach((b) => (b.onclick = () => run(async () => {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(b.dataset.file, 300);
      if (error) throw new Error("No se pudo abrir el archivo.");
      window.open(data.signedUrl, "_blank");
    })));
    $$("[data-report]", root).forEach((b) => (b.onclick = () => run(() => openReport(...b.dataset.report.split("|")))));
    $$("[data-attendance]", root).forEach((b) => (b.onclick = () => run(() => openAttendance(...b.dataset.attendance.split("|")))));
  }
  async function openReport(student, month, dept = "en") {
    let data, rep;
    if (isFamily()) {
      const all = check(await fa().rpc("my_reports", { p_student: student })) ?? [];
      const r = all.find((x) => x.month === month && (x.department ?? "en") === dept) ?? all.find((x) => x.month === month);
      if (!r) throw new Error("Ese informe todavía no está publicado.");
      data = r.snapshot; rep = { comment: r.comment, status: "Approved", reviewed_at: r.reviewed_at };
    } else {
      // Jardín es solo de Castellano: si piden el de Inglés de un alumno de Jardín, se abre el de Castellano.
      if (dept !== "es") {
        const sc = check(await sb.from("students").select("course_id").eq("id", student).maybeSingle());
        if (S.courses?.find((c) => c.id === sc?.course_id)?.stage === "jardin") dept = "es";
      }
      rep = check(await fa().from("monthly_reports").select("*").eq("student_id", student).eq("month", month).eq("department", dept).maybeSingle());
      data = rep?.status === "Approved" ? rep.snapshot : check(await fa().rpc("report_data", { p_student: student, p_month: month, p_dept: dept }));
    }
    const m = modal(`<div class="toolbar no-print"><span class="spacer"></span><button data-print>Imprimir</button><button data-close>Cerrar</button></div>${window.famReportHTML(data, rep)}`);
    $("[data-close]", m).onclick = () => m.remove();
    $("[data-print]", m).onclick = () => { m.remove(); window.famPrintReports([{ data, rep }]); };
  }
  async function openAttendance(student, month) {
    const d0 = parse(month), m1 = iso(new Date(d0.getFullYear(), d0.getMonth() + 1, 0));
    const rows = await fetchAll(() => fa().from("attendance").select("date, status, justified, reason").eq("student_id", student).gte("date", month).lte("date", m1));
    const st = check(await sb.from("students").select("full_name").eq("id", student).maybeSingle());
    const L = { absent: "Ausente", late: "Llegó tarde", early_leave: "Se retiró antes" };
    const m = modal(`<h3>Asistencia de ${esc(monthName(month).toLowerCase())}</h3><p class="hint">${esc(st?.full_name ?? "")}</p>
      <div class="stats"><span><b>${rows.filter((r) => r.status === "absent").length}</b> ausencias</span><span><b>${rows.filter((r) => r.status === "late").length}</b> llegadas tarde</span><span><b>${rows.filter((r) => r.status === "early_leave").length}</b> retiros</span></div>
      ${rows.length ? `<ul>${rows.sort((a, b) => (a.date < b.date ? -1 : 1)).map((r) => `<li>${fmtDate(r.date)} · ${L[r.status]}${r.justified ? " (justificada)" : ""}${r.reason ? " — " + esc(r.reason) : ""}</li>`).join("")}</ul>` : "<p>Asistencia perfecta en el mes.</p>"}
      <div class="toolbar"><span class="spacer"></span><button data-close>Cerrar</button></div>`);
    $("[data-close]", m).onclick = () => m.remove();
  }

  // ============================================================
  // Exportar (Dirección): CSV para Excel e impresión
  // ============================================================
  // Exportar todo: un ZIP con la planilla (CSV para Excel) y una carpeta por conversación con sus adjuntos.
  // Los archivos subidos van tal cual; los informes y la asistencia, como página (.html) que se abre con el navegador.
  async function exportAll() {
    const rows = check(await fa().rpc("export_messages", { p_conv: null })) ?? [];
    if (!rows.length) return toast("No hay mensajes para exportar.", true);
    const clean = (t, n = 60) => String(t ?? "").replace(/[\\/:*?"<>|\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n) || "sin nombre";
    // Una carpeta por conversación (asunto + familia), sin nombres repetidos.
    const folders = {}, used = new Set();
    for (const r of rows) if (!folders[r.conversation_id]) {
      let f = clean(r.asunto + (r.familia ? ` (${r.familia})` : r.tipo === "Comunicado" ? " (comunicado)" : ""), 80), k = 2;
      while (used.has(f)) f = `${f.replace(/ \d+$/, "")} ${k++}`;
      used.add(f); folders[r.conversation_id] = f;
    }
    const jobs = [], names = new Set();
    for (const r of rows) {
      r.paths = [];
      for (const a of r.archivos ?? []) {
        const label = a.path ? a.name : a.kind === "report" ? `Informe ${monthName(a.month)}${a.department === "es" ? " Castellano" : ""} - ${a.student_name ?? ""}` : `Asistencia ${monthName(a.month)} - ${a.student_name ?? ""}`;
        const ext = a.path ? "" : ".html";
        let n = `adjuntos/${folders[r.conversation_id]}/${iso(new Date(r.fecha ?? Date.now()))} ${clean(label, 90)}${ext}`, k = 2;
        while (names.has(n)) n = n.replace(/(\.[^./]+)?$/, (e) => ` (${k++})${e}`);
        names.add(n); r.paths.push(n); jobs.push({ name: n, a });
      }
    }
    const css = await fetch($('link[rel="stylesheet"]')?.href ?? "styles.css").then((x) => x.text()).catch(() => "");
    const page = (title, body) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body style="padding:2rem;max-width:900px;margin:auto">${body}</body></html>`;
    const L = { absent: "Ausente", late: "Llegó tarde", early_leave: "Se retiró antes" };
    async function fileFor({ a }) {
      if (a.path) {
        const { data, error } = await sb.storage.from(BUCKET).download(a.path);
        if (error) throw error;
        return new Uint8Array(await data.arrayBuffer());
      }
      if (a.kind === "report") {
        const dept = a.department ?? "en";
        const rep = check(await fa().from("monthly_reports").select("*").eq("student_id", a.student_id).eq("month", a.month).eq("department", dept).maybeSingle());
        const data = rep?.status === "Approved" ? rep.snapshot : check(await fa().rpc("report_data", { p_student: a.student_id, p_month: a.month, p_dept: dept }));
        return page(`Informe ${monthName(a.month)}`, window.famReportHTML(data, rep));
      }
      const d0 = parse(a.month), m1 = iso(new Date(d0.getFullYear(), d0.getMonth() + 1, 0));
      const att = await fetchAll(() => fa().from("attendance").select("date, status, justified, reason").eq("student_id", a.student_id).gte("date", a.month).lte("date", m1));
      return page(`Asistencia ${monthName(a.month)}`, `<h2>Asistencia de ${esc(monthName(a.month).toLowerCase())}</h2><p>${esc(a.student_name ?? "")}</p>
        ${att.length ? `<ul>${att.sort((x, y) => (x.date < y.date ? -1 : 1)).map((x) => `<li>${fmtDate(x.date)} · ${L[x.status] ?? x.status}${x.justified ? " (justificada)" : ""}${x.reason ? " — " + esc(x.reason) : ""}</li>`).join("")}</ul>` : "<p>Asistencia perfecta en el mes.</p>"}`);
    }
    // Descarga de a 4 a la vez, mostrando el avance.
    const box = modal(`<h3>Exportar todo</h3><p id="ex-st">Preparando ${jobs.length} adjuntos…</p><progress id="ex-bar" max="${jobs.length || 1}" value="0" style="width:100%"></progress>
      <div class="toolbar"><span class="spacer"></span><button data-cancel>Cancelar</button></div>`);
    let stop = false, done = 0;
    $("[data-cancel]", box).onclick = () => { stop = true; box.remove(); };
    const out = [], failed = [];
    for (let i = 0; i < jobs.length && !stop; i += 4) {
      await Promise.all(jobs.slice(i, i + 4).map(async (j) => {
        try { out.push({ name: j.name, data: await fileFor(j) }); }
        catch { failed.push(j.name); }
        done++; const b = $("#ex-bar", box); if (b) { b.value = done; $("#ex-st", box).textContent = `Descargando adjuntos: ${done} de ${jobs.length}`; }
      }));
    }
    if (stop) return toast("Exportación cancelada");
    const head = ["Tipo", "Asunto", "Familia", "Alumno", "Destinatarios", "Fecha", "Autor", "Mensaje", "Adjuntos", "Archivo en el ZIP", "Estado"];
    const line = (r) => [r.tipo, r.asunto, r.familia, r.alumno, r.tipo === "Comunicado" ? deptNames(r.destinatarios) : r.destinatarios, full(r.fecha), r.autor, r.mensaje, r.adjuntos,
      r.paths.filter((p) => !failed.includes(p)).join(" | "), r.estado]
      .map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";");
    const csv = "﻿" + [head.join(";"), ...rows.map(line)].join("\r\n");
    const day = iso(new Date());
    const files = [{ name: "mensajes.csv", data: csv }, ...out.sort((x, y) => x.name.localeCompare(y.name))];
    if (failed.length) files.push({ name: "NO SE PUDIERON DESCARGAR.txt", data: failed.join("\r\n") });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(window.makeZip(files)), download: `mensajes_${day}.zip` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    box.remove();
    toast(`Exportados ${rows.length} mensajes y ${out.length} adjuntos${failed.length ? ` (${failed.length} no se pudieron descargar)` : ""}`, failed.length > 0);
  }
  function printThread(th, head) {
    let pb = $("#print-all");
    if (!pb) { pb = document.createElement("div"); pb.id = "print-all"; document.body.appendChild(pb); }
    pb.innerHTML = `<div class="print-page msg-print"><h2>${esc(th.subject)}</h2><p>${head}</p>
      ${th.messages.map((m) => `<div class="msg-print-item"><b>${esc(m.author ?? "")}</b> · ${full(m.send_at)}${m.status !== "sent" ? " (" + (m.status === "draft" ? "borrador" : "programado") + ")" : ""}
        <div>${esc(m.body).replace(/\n/g, "<br>")}</div>
        ${(m.attachments ?? []).length ? `<small>Adjuntos: ${m.attachments.map((a) => esc(a.name ?? (a.kind === "report" ? "Informe " + monthName(a.month) : "Asistencia " + monthName(a.month)))).join(", ")}</small>` : ""}</div>`).join("")}</div>`;
    document.body.classList.add("printing-all");
    const done = () => { document.body.classList.remove("printing-all"); pb.innerHTML = ""; window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    window.print();
  }

  // ============================================================
  // Bandeja y conversación
  // ============================================================
  // "Bandeja de entrada" muestra todo (mensajes y comunicados); "Comunicados" filtra solo los comunicados.
  const BOXES = () => isFamily() ? [["inbox", "Bandeja de entrada"], ["announcements", "Comunicados"]]
    : [["inbox", "Bandeja de entrada"], ["announcements", "Comunicados"], ["scheduled", "Programados"], ["drafts", "Borradores"]];
  // Filtros: "Todos", "Sin leer" y "Sin responder" a la vista (Dirección: Todos, Marcados y Sin responder); el resto dentro de "Más".
  function chipsHtml(unreadN, lateN, flagN, followN) {
    const filt = M.unreadOnly || M.lateOnly || M.flagsOnly;
    const b = (k, label, n, cls = "", title = "", on = false) => ({ k, on, label, html: `<button data-box="${k}" class="${cls} ${on ? "on" : ""}"${title ? ` title="${title}"` : ""}>${label}${n ? `<b>${n}</b>` : ""}</button>` });
    const all = [b("inbox", "Todos", 0, "", "", M.box === "inbox" && !filt),
      b("unread", "Sin leer", unreadN, "", "", M.box === "inbox" && M.unreadOnly)];
    if (!isFamily()) all.push(b("late", "Sin responder", lateN, "late", "Mensajes de familias que esperan respuesta del colegio", M.box === "inbox" && M.lateOnly));
    const more = [];
    if (isDirRole()) more.push(b("flags", "⚑ Marcados", flagN, "flagchip", "Mensajes marcados para revisar (por la IA o por el personal)", M.flagsOnly && !M.followOnly),
      b("follow", "Seguimiento", followN, "flagchip", "Mensajes marcados que están en seguimiento", M.followOnly));
    BOXES().slice(1).forEach(([k, l]) => more.push(b(k, l, 0, "", "", M.box === k)));
    if (isFamily()) { all.push(...more); more.length = 0; }
    // Dirección: a la vista Todos, Marcados y Sin responder; Sin leer y Seguimiento pasan a "Más".
    // Dirección: a la vista Todos, Sin leer, Marcados y Sin responder (con su número); Seguimiento y las carpetas en "Más filtros".
    if (isDirRole()) { const [unread, late] = all.splice(1), [flags, follow] = more.splice(0, 2); all.push(unread, flags, late); more.unshift(follow); }
    const act = more.find((x) => x.on), pend = isDirRole() ? (unreadN || 0) + (followN || 0) : (flagN || 0) + (followN || 0);
    const extra = isDirRole() ? `<div class="msg-more-opts"><label class="msg-switch"><input type="checkbox" id="msg-mine" ${M.onlyMine ? "checked" : ""}><span></span>Solo donde me copiaron</label>
      <button class="link" id="msg-export-all" title="Descarga un ZIP con todos los mensajes (planilla para Excel) y sus adjuntos">Exportar todo (ZIP)</button></div>` : "";
    return `<div class="msg-chips">${all.map((x) => x.html).join("")}${more.length || extra ? `<details class="msg-more">
      <summary class="${act || M.onlyMine ? "on" : ""}">${act ? act.label : "Más filtros"}${M.onlyMine ? " · copiado" : ""} ▾</summary>
      <div class="msg-more-pop">${more.map((x) => x.html).join("")}${extra}</div></details>` : ""}</div>`;
  }
  async function togglePin(el, id) {
    const was = M.pins.includes(id);
    if (was) check(await fa().from("conv_pins").delete().eq("user_id", S.user.id).eq("conversation_id", id));
    else if (M.pins.length >= 3) return toast("Podés fijar hasta 3 mensajes. Desfijá uno para fijar otro.", true);
    else check(await fa().from("conv_pins").insert({ user_id: S.user.id, conversation_id: id }));
    toast(was ? "Mensaje desfijado" : "Mensaje fijado arriba");
    await MSG.inbox(el);
  }
  const loadBox = async () => {
    const mine = isDirRole() && M.onlyMine;
    if (M.box !== "inbox") return deptRows(check(await fa().rpc("inbox", { p_box: M.box, p_only_mine: mine })) ?? []);
    const [msgs, anns] = await Promise.all([fa().rpc("inbox", { p_box: "inbox", p_only_mine: mine }), fa().rpc("inbox", { p_box: "announcements", p_only_mine: mine })]);
    return deptRows([...(check(msgs) ?? []), ...(check(anns) ?? [])]).sort((a, b) => String(b.last_at ?? "").localeCompare(String(a.last_at ?? "")));
  };

  // Grupos de la bandeja por fecha del último mensaje.
  const groupOf = (t) => {
    if (!t) return "Anteriores";
    const d = new Date(t), now = new Date();
    if (d.toDateString() === now.toDateString()) return "Hoy";
    return now - d < 7 * 864e5 && d < now ? "Esta semana" : d > now ? "Próximos" : "Anteriores";
  };
  const avatar = (c, cls = "") => c.kind === "announcement" ? `<span class="msg-av ann ${cls}"><svg class="av-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.3"/><path d="M3 19c.6-3.4 3-5.2 6-5.2s5.4 1.8 6 5.2"/><path d="M16 5a3.3 3.3 0 0 1 0 6.4M21 19c-.4-2.4-1.7-4-3.6-4.7"/></svg></span>`
    : c.internal ? `<span class="msg-av int ${cls}"><svg class="av-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V10l7-5 7 5v11"/><path d="M10 21v-5h4v5M10 11h4"/></svg></span>`
    : `<span class="msg-av ${cls}" style="background:${color(c.title)}">${esc(initials(String(c.title).replace(/^Familia /, "")))}</span>`;
  const ICON = {
    search: `<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/></svg>`,
    plus: `<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>`,
    down: `<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>`,
    print: `<svg viewBox="0 0 24 24"><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/></svg>`,
    panel: `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>`,
    clip: `<svg viewBox="0 0 24 24"><path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/></svg>`,
    doc: `<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6"/></svg>`,
    cal: `<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>`,
    send: `<svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-2.5-6.5z"/></svg>`,
    clock: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>`,
    users: `<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7"/></svg>`,
  };
  // Panel de detalles (PC, personal del colegio): abierto o cerrado según la última elección en esta computadora.
  // Sin elección guardada: abierto si la sección es ancha (tres columnas), cerrado si es más chica.
  const WIDE = 1250;
  const shellWide = () => ($(".msg-shell")?.clientWidth ?? 0) > WIDE;
  const infoOn = () => { try { const v = localStorage.getItem("fd_msg_info"); return v === null ? shellWide() : v === "1"; } catch { return shellWide(); } };
  const setInfo = (on) => { try { localStorage.setItem("fd_msg_info", on ? "1" : "0"); } catch { /* sin almacenamiento */ } };
  // Esc cierra el panel cuando está abierto encima de la conversación (sección angosta).
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || shellWide() || document.querySelector(".msg-modal")) return;
    if (document.querySelector(".msg-wrap.with-info")) $("#msg-info-x")?.click();
  });

  window.MSG = {
    // Para abrir una conversación desde afuera (campana de avisos, búsqueda): la muestra la próxima vez que se dibuje la bandeja.
    focus(id) { M.box = "inbox"; M.unreadOnly = false; M.conv = id ?? null; MSG.wantInbox(); },
    // La próxima vez que se entre a Mensajes, abrir la bandeja y no Publicaciones.
    wantInbox() { if (window.FAMX) window.FAMX.F.wantTab = "msg"; },
    // Mensaje nuevo sobre la pantalla actual (ficha del alumno, Crear…), sin ir a Mensajes.
    composeFor(pre = {}) { if (!isFamily()) run(() => composeStaff(null, pre)); },
    async inbox(el) {
      M.root = el;
      // Conversaciones con familias que esperan respuesta del colegio (vencen a las 24 h hábiles).
      const [list, waiting, pins, flags] = await Promise.all([loadBox(), isFamily() ? [] : fa().rpc("unanswered").then((r) => r.data ?? [], () => []),
        fa().from("conv_pins").select("conversation_id, pinned_at").eq("user_id", S.user.id).then((r) => r.data ?? [], () => []),
        isDirRole() ? fa().rpc("flagged_messages", { p_all: M.flagsAll }).then((r) => r.data ?? [], () => []) : []]);
      M.flags = flags; M.list = list;
      // Fijados (hasta 3): van primero en la bandeja, en el orden en que se fijaron.
      M.pins = pins.sort((a, b) => String(a.pinned_at).localeCompare(String(b.pinned_at))).map((p) => p.conversation_id);
      const flagN = flags.filter((f) => f.status === "pendiente").length;
      const followN = flags.filter((f) => f.status === "seguimiento").length;
      M.wait = Object.fromEntries(waiting.map((w) => [w.id, w]));
      const lateN = waiting.filter((w) => w.overdue).length;
      // La conversación abierta se marca como leída al mostrarla: que la lista no la muestre sin leer.
      if (M.conv) list.forEach((c) => { if (c.id === M.conv) c.unread = 0; });
      const q = norm(M.q.trim());
      let shown = q ? list.filter((c) => norm(`${c.subject} ${c.title} ${c.student_name} ${c.last_body}`).includes(q)) : list;
      if (M.unreadOnly) shown = shown.filter((c) => c.unread);
      const pinOn = M.box === "inbox" && !M.lateOnly;
      if (pinOn) { const pinned = M.pins.map((id) => shown.find((c) => c.id === id)).filter(Boolean); shown = [...pinned, ...shown.filter((c) => !pinned.includes(c))]; }
      if (M.lateOnly) shown = shown.filter((c) => M.wait[c.id]).sort((a, b) => String(M.wait[a.id].waiting_since).localeCompare(String(M.wait[b.id].waiting_since)));
      if (M.conv && !list.some((c) => c.id === M.conv) && !(M.flagsOnly && flags.some((f) => f.conversation_id === M.conv))) M.conv = null;
      // Familias: en computadora, lista y conversación lado a lado (sin el panel de detalles del personal).
      const narrow = window.innerWidth < (isFamily() ? 900 : 800);
      const unreadN = M.box === "inbox" ? list.filter((c) => c.unread).length : 0;
      const groups = !["scheduled", "drafts"].includes(M.box);
      let last = "";
      const items = M.flagsOnly ? flagItems(M.followOnly ? flags.filter((f) => f.status === "seguimiento") : flags) : shown.map((c) => {
        const pinned = pinOn && M.pins.includes(c.id);
        const g = pinned ? "📌 Fijados" : groups ? groupOf(c.last_at) : "";
        const head = g && g !== last ? `<div class="msg-group">${g}</div>` : "";
        last = g;
        const w = M.box === "inbox" ? M.wait[c.id] : null;
        const late = w ? (w.overdue ? `<span class="msg-tag late" title="La familia escribió ${esc(full(w.waiting_since))} y nadie respondió">Sin responder · ${esc(waitTxt(w.waiting_since))}</span>`
          : `<span class="msg-tag wait" title="Vence ${esc(full(w.due_at))}">Esperando respuesta</span>`) : "";
        const tag = late + (M.box === "scheduled" ? `<span class="msg-tag info">Programado${c.pending_at ? " " + when(c.pending_at) : ""}</span>` : M.box === "drafts" ? `<span class="msg-tag warn">Borrador</span>` : "");
        return `${head}<button class="msg-item ${c.id === M.conv ? "on" : ""} ${c.unread ? "unread" : ""} ${w?.overdue ? "late" : ""}" data-conv="${c.id}">
          ${avatar(c)}
          <span class="msg-item-main">
            <span class="msg-item-top"><span class="msg-who">${esc(c.title)}</span><span class="msg-when">${M.box === "inbox" ? `<span class="msg-pin ${M.pins.includes(c.id) ? "on" : ""}" role="button" tabindex="0" data-pin="${c.id}" title="${M.pins.includes(c.id) ? "Desfijar" : "Fijar arriba (hasta 3)"}" aria-label="${M.pins.includes(c.id) ? "Desfijar" : "Fijar"}">📌</span>` : ""}${when(c.pending_at ?? c.last_at)}</span></span>
            <span class="msg-subj">${esc(c.subject)}</span>
            <span class="msg-item-bot"><span class="msg-prev">${c.student_name ? esc(c.student_name) + " · " : ""}${esc(c.last_body ?? "")}</span>
              ${c.has_attachments ? `<span class="msg-tag" title="Tiene adjuntos">📎</span>` : ""}${tag}${c.unread ? `<span class="msg-unread">${c.unread}</span>` : ""}</span>
          </span></button>`;
      }).join("");
      if (!$(".msg-shell", el)) el.innerHTML = `<div class="msg-shell"></div>`;   // para medir el ancho disponible
      el.innerHTML = `<div class="msg-shell"><div class="msg-wrap ${narrow ? "narrow" : ""} ${M.conv ? "has-conv" : ""} ${!narrow && !isFamily() && infoOn() ? "with-info" : ""}">
        <aside class="msg-side">
          <div class="msg-side-head"><h2>Mensajes</h2>${canWrite() ? `<button class="primary msg-new" id="msg-new">${ICON.plus}Nuevo mensaje</button>` : ""}</div>
          <label class="msg-search">${ICON.search}<input id="msg-q" placeholder="Buscar por ${isFamily() ? "asunto o persona" : "familia, alumno o asunto"}" value="${esc(M.q)}"></label>
          ${chipsHtml(unreadN, lateN, flagN, followN)}
          ${M.flagsOnly && !M.followOnly ? `<label class="msg-switch msg-flagall"><input type="checkbox" id="msg-flagall" ${M.flagsAll ? "checked" : ""}><span></span>Ver también los revisados</label>` : ""}
          <div class="msg-list">${items || `<p class="msg-none">${M.followOnly ? "No hay mensajes en seguimiento." : M.flagsOnly ? "No hay mensajes marcados para revisar." : q ? "No hay resultados para esa búsqueda." : M.lateOnly ? "Ninguna familia está esperando respuesta." : M.unreadOnly ? "No tenés mensajes sin leer." : M.box === "inbox" ? "No hay mensajes ni comunicados." : M.box === "announcements" ? "No hay comunicados." : M.box === "scheduled" ? "No hay mensajes programados." : "No hay borradores."}</p>`}</div>
        </aside>
        <section class="msg-main" id="msg-main">${M.conv ? `<p class="hint" style="padding:1rem">Cargando…</p>` : `<div class="msg-empty">${ICON.send}<b>Elegí una conversación</b>${canWrite() ? `o escribí un mensaje nuevo.<button class="primary msg-empty-new" type="button">${ICON.plus}Nuevo mensaje</button>` : ""}</div>`}</section>
        ${narrow || isFamily() ? "" : `<aside class="msg-info" id="msg-info"></aside>`}
      </div></div>`;
      $$("[data-box]", el).forEach((b) => (b.onclick = () => {
        const k = b.dataset.box; M.unreadOnly = k === "unread"; M.lateOnly = k === "late"; M.followOnly = k === "follow"; M.flagsOnly = k === "flags" || M.followOnly; M.box = ["unread", "late", "flags", "follow"].includes(k) ? "inbox" : k; M.conv = null; MSG.inbox(el);
      }));
      $$("[data-pin]", el).forEach((p) => (p.onclick = (e) => { e.stopPropagation(); run(() => togglePin(el, p.dataset.pin)); }));
      $$("[data-pin]", el).forEach((p) => (p.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); p.click(); } }));
      $$("[data-conv]", el).forEach((b) => (b.onclick = () => openConv(el, b.dataset.conv)));
      let t; $("#msg-q", el).oninput = (e) => { clearTimeout(t); t = setTimeout(() => { M.q = e.target.value; MSG.inbox(el).then(() => { const i = $("#msg-q", el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
      $("#msg-new", el)?.addEventListener("click", () => (isFamily() ? composeFamily(el) : composeStaff(el)));
      $(".msg-empty-new", el)?.addEventListener("click", () => $("#msg-new", el)?.click());
      $("#msg-flagall", el)?.addEventListener("change", (e) => { M.flagsAll = e.target.checked; MSG.inbox(el); });
      const more = $(".msg-more", el);
      if (more) document.addEventListener("click", function off(e) { if (!more.isConnected) return document.removeEventListener("click", off); if (!more.contains(e.target)) more.open = false; });
      $("#msg-mine", el)?.addEventListener("change", (e) => { M.onlyMine = e.target.checked; M.conv = null; MSG.inbox(el); });
      $("#msg-export-all", el)?.addEventListener("click", () => run(exportAll));
      if (M.conv) await renderThread(el, $("#msg-main", el), list.find((c) => c.id === M.conv));
      else { const i = $("#msg-info", el); if (i) i.innerHTML = `<p class="msg-none">Elegí una conversación para ver sus detalles.</p>`; }
      window.dispatchEvent(new CustomEvent("msg-unread", { detail: { conv: M.conv } }));
    },
    // Abre la bandeja filtrada en "Sin responder" (desde la campanita o el inicio).
    showLate() { MSG.wantInbox(); M.box = "inbox"; M.unreadOnly = false; M.lateOnly = true; M.flagsOnly = false; M.followOnly = false; M.conv = null; },
    // Abre la bandeja en "Marcados" (Dirección), opcionalmente con una conversación abierta.
    showFlags(conv = null) { MSG.wantInbox(); M.box = "inbox"; M.unreadOnly = false; M.lateOnly = false; M.flagsOnly = true; M.followOnly = false; M.conv = conv; },
    async unread() {
      const list = check(await fa().rpc("inbox", { p_box: "inbox" })) ?? [], ann = check(await fa().rpc("inbox", { p_box: "announcements" })) ?? [];
      return [...list, ...ann].reduce((a, c) => a + (c.unread || 0), 0);
    },
    calendar: (el) => renderCalendar(el),
    // Elegir público por cursos/nivel: lo reusa Publicaciones (085).
    aud: { checks: (id) => courseChecks(id), read: (m, id) => readCourses(m, id), bind: (m, id) => bindCourses(m, id) },
  };

  // Llegó un mensaje nuevo (lo detecta el contador del menú): si Mensajes está a la vista y no estás
  // escribiendo ni buscando, se vuelve a dibujar la lista sin perder dónde estabas.
  window.addEventListener("msg-changed", () => {
    const r = M.root;
    if (!r?.isConnected || !r.offsetParent || !$(".msg-wrap", r)) return;
    if ($("#msg-txt", r)?.value.trim() || $("#msg-tray", r)?.hidden === false || document.activeElement?.id === "msg-q") return;
    const top = $(".msg-list", r)?.scrollTop ?? 0;
    MSG.inbox(r).then(() => { const l = $(".msg-list", r); if (l) l.scrollTop = top; }).catch(() => {});
  });

  // ---------- Mensajes marcados (054) ----------
  const FLAG_CAT = { falta_de_respeto: "Falta de respeto", agresion: "Agresión", amenaza: "Amenaza", discriminacion: "Discriminación", acoso: "Acoso", riesgo_legal: "Riesgo legal o institucional", otro: "Para revisar" };
  const FLAG_ST = { pendiente: "Sin revisar", sin_problema: "Revisado · sin problema", seguimiento: "En seguimiento", cerrado: "Seguimiento cerrado" };
  const flagSrc = (f) => f.source === "ia" ? "Detectado por la IA"
    : `Marcado por ${f.flagged_by_name ?? M.flags.find((x) => x.id === f.id)?.flagged_by_name ?? (f.flagged_by === S.user?.id ? "vos" : "el personal")}`;
  function flagItems(flags) {
    return flags.map((f) => `<button class="msg-item flag sev-${f.severity} ${f.conversation_id === M.conv ? "on" : ""}" data-conv="${f.conversation_id}">
        <span class="msg-flag-ic">⚑</span>
        <span class="msg-item-main">
          <span class="msg-item-top"><span class="msg-who">${esc(f.title)}</span><span class="msg-when">${when(f.created_at)}</span></span>
          <span class="msg-subj">${esc(FLAG_CAT[f.category] ?? f.category)}${f.severity === "alta" ? " · gravedad alta" : ""} · ${esc(flagSrc(f))}</span>
          <span class="msg-item-bot"><span class="msg-prev">${esc(f.author_name ?? "")}: ${esc(f.body ?? "")}</span>
            ${f.status === "pendiente" ? "" : `<span class="msg-tag">${esc(FLAG_ST[f.status])}</span>`}</span>
        </span></button>`).join("");
  }
  function flagBand(fl) {
    if (!fl.length) return "";
    if (!isDirRole()) return `<div class="msg-flag mine">⚑ Lo marcaste para que Dirección lo revise</div>`;
    return fl.map((f) => `<div class="msg-flag sev-${f.severity} ${f.status !== "pendiente" ? "done" : ""}">
        <div><b>⚑ ${esc(FLAG_CAT[f.category] ?? f.category)}</b>${f.source === "ia" ? ` · gravedad ${esc(f.severity)}` : ""} · ${esc(flagSrc(f))}</div>
        ${f.reason ? `<div class="msg-flag-why">${esc(f.reason)}</div>` : ""}
        ${f.status === "pendiente"
          ? `<div class="msg-flag-act"><button data-review="${f.id}" data-st="sin_problema">Sin problema</button><button data-review="${f.id}" data-st="seguimiento">Seguimiento…</button></div>`
          : `<div class="msg-flag-why"><b>${esc(FLAG_ST[f.status])}</b>${f.review_note ? ` · ${esc(f.review_note)}` : ""} <button class="link" data-review="${f.id}" data-st="pendiente">Volver a pendiente</button></div>`}
        ${(f.notes ?? []).map((n) => `<div class="msg-flag-note"><small>${esc(full(n.created_at))} · ${esc(n.author)}</small>${esc(n.note)}</div>`).join("")}
        ${f.status === "seguimiento" ? `<div class="msg-flag-act"><button data-note="${f.id}">Agregar nota</button><button data-review="${f.id}" data-st="cerrado">Cerrar seguimiento…</button></div>` : ""}
      </div>`).join("");
  }

  const dayLabel = (t) => {
    const d = new Date(t), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return "Hoy";
    if (d.toDateString() === y.toDateString()) return "Ayer";
    const s = d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
    return s[0].toUpperCase() + s.slice(1);
  };
  // Cuánto hace que la familia espera: "3 h", "2 días".
  const waitTxt = (t) => { const h = Math.max(1, Math.round((Date.now() - new Date(t)) / 3600000)); return h < 48 ? `${h} h` : `${Math.round(h / 24)} días`; };
  const hhmm = (t) => new Date(t).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });

  // Abrir una conversación: solo se carga esa conversación (la lista no se vuelve a pedir ni a dibujar).
  async function openConv(el, id) {
    const main = $("#msg-main", el);
    if (!main || el.querySelector(".msg-wrap.narrow")) { M.conv = id; return MSG.inbox(el); }   // en pantalla angosta la lista se oculta: se dibuja todo
    M.conv = id;
    $$("[data-conv]", el).forEach((x) => x.classList.toggle("on", x.dataset.conv === id));
    $(".msg-wrap", el)?.classList.add("has-conv");
    const c = (M.list ?? []).find((x) => x.id === id);
    if (c?.unread) {
      c.unread = 0;
      $$(`.msg-item[data-conv="${id}"]`, el).forEach((x) => { x.classList.remove("unread"); x.querySelector(".msg-unread")?.remove(); });
      const left = M.list.filter((x) => x.unread).length, chip = $('[data-box="unread"] b', el);
      if (chip) { if (left) chip.textContent = left; else chip.remove(); }
    }
    // "Cargando…" solo si tarda (así no parpadea cuando responde rápido).
    const t = setTimeout(() => { if (M.conv === id) main.innerHTML = `<p class="hint" style="padding:1rem">Cargando…</p>`; }, 250);
    try { await run(() => renderThread(el, main, c)); } finally { clearTimeout(t); }
    window.dispatchEvent(new CustomEvent("msg-unread", { detail: { conv: id } }));
  }

  async function renderThread(root, el, conv) {
    const convId = M.conv;
    const th = check(await fa().rpc("thread", { p_conv: convId }));
    if (M.conv !== convId) return;   // mientras cargaba, se eligió otra conversación
    th.audience_label = deptNames(th.audience_label);
    // Quién escribió cada mensaje y el id del personal: para abrir la ficha de la persona.
    const [, ids0] = await Promise.all([fa().rpc("mark_read", { p_conv: convId }), fa().rpc("msg_authors", { p_conv: convId })]);
    const ids = ids0?.data ?? { authors: {}, staff: {} };
    // Marcas de esta conversación: Dirección ve todas; el resto del personal, solo las que hizo.
    const flagsOf = {};
    if (!isFamily()) ((await fa().from("message_flags").select("*").eq("conversation_id", th.id)).data ?? [])
      .forEach((f) => (flagsOf[f.message_id] ??= []).push(f));
    const flagIds = Object.values(flagsOf).flat().map((f) => f.id);
    if (isDirRole() && flagIds.length) {
      const notes = (await fa().from("flag_notes").select("*").in("flag_id", flagIds).order("created_at")).data ?? [];
      Object.values(flagsOf).flat().forEach((f) => (f.notes = notes.filter((n) => n.flag_id === f.id)));
    }
    const fam = isFamily(), narrow = !!root.querySelector(".msg-wrap.narrow");
    const staffNames = th.staff.join(", ");
    // Texto plano para imprimir (el encabezado de la pantalla usa etiquetas).
    const head = th.kind === "announcement" ? `Comunicado · ${esc(th.audience_label)} · de ${esc(th.created_by_name)}${th.staff.length > 1 ? ` · copia: ${esc(th.staff.filter((n) => n !== th.created_by_name).join(", "))}` : ""}`
      : fam ? `Con ${esc(staffNames || "el colegio")}`
      : th.internal ? `Mensaje interno · ${esc(staffNames)}`
      : `Familia ${esc(th.family_name)}${th.guardians?.length ? ` (solo ${esc(th.guardians.join(", "))})` : ""}${staffNames ? " · " + esc(staffNames) : ""}`;
    const reads = fam ? (th.reads?.school_read_at ? `✓✓ Leído por el colegio · ${full(th.reads.school_read_at)}` : "")
      : th.internal ? (th.reads.staff_readers?.length ? `✓✓ Leído por ${th.reads.staff_readers.map((r) => esc(r.name)).join(", ")}` : "Todavía no lo leyeron")
      : th.kind === "announcement" ? `Leído por ${th.reads.read} de ${th.reads.total} cuentas de familias`
      : th.reads.total ? (th.reads.read ? `✓✓ Leído por ${th.reads.readers.map((r) => esc(r.name)).join(", ")}` : "Todavía no lo leyó la familia")
      : "La familia todavía no tiene cuenta en la app (no lo va a ver hasta que la invites)";
    // data-pid / data-pfam: al tocar el nombre se abre la ficha (ficha-persona.js).
    const pid = (id) => (id ? ` data-pid="${esc(id)}"` : "");
    const person = (n, cls = "", attr = pid(ids.staff?.[n])) => `<span class="msg-person ${cls}"${cls ? "" : attr}>${cls ? "" : `<i style="background:${color(n)}">${esc(initials(n))}</i>`}${esc(n)}</span>`;
    const chips = [
      ...(th.kind === "announcement" ? [`<span class="msg-person ann">Comunicado · ${esc(th.audience_label)}</span>`, person(th.created_by_name, "", pid(ids.created_by))]
        : fam ? th.staff.map((n) => person(n))
        : [...(th.internal ? [] : [person("Familia " + th.family_name, "", fam ? "" : ` data-pfam="${esc(th.family_id)}"`) + (th.guardians?.length ? `<span class="msg-person muted">solo ${esc(th.guardians.join(", "))}</span>` : "")]), ...th.staff.map((n) => person(n))]),
      !fam && th.kind !== "announcement" && ["direccion", "preceptoria", "docente"].includes(role()) ? `<button class="msg-person add" id="msg-addstaff" title="Sumar a alguien del colegio: va a ver toda la conversación">+ Agregar destinatario</button>` : "",
      th.student_name ? `<span class="msg-person stu">Alumno: ${esc(th.student_name)}</span>` : "",
    ].join("");
    let lastDay = "";
    const lastSent = th.messages.length - 1;
    const bubbles = th.messages.map((m, i) => {
      const day = new Date(m.send_at).toDateString(), sep = day !== lastDay ? `<div class="msg-day">${esc(dayLabel(m.send_at))}</div>` : "";
      lastDay = day;
      const who = m.author ?? "", flagged = flagsOf[m.id]?.some((f) => f.status === "pendiente");
      // Formato mail: los mensajes anteriores quedan cerrados en una línea; el último (y los marcados) abiertos.
      const closed = i < lastSent && !flagged && m.status === "sent";
      return `${sep}<div class="msg-row ${m.mine ? "mine" : m.from_family ? "fam" : ""} ${m.status !== "sent" ? "pend" : ""} ${closed ? "closed" : ""}">
        <span class="msg-av sm"${pid(ids.authors?.[m.id])} style="background:${color(who)}">${esc(initials(who))}</span>
        <div class="msg-bubble ${flagged ? "flagged" : ""}">
          <div class="msg-au"><span class="msg-au-name"${pid(ids.authors?.[m.id])}>${esc(who)}</span>${m.from_family ? "<small>Familia</small>" : ""}</div>
          <div class="msg-meta">${esc(dayLabel(m.send_at))} · ${esc(hhmm(m.send_at))}<span class="msg-chev" aria-hidden="true">⌄</span></div>
          ${m.body ? `<div class="msg-text">${esc(m.body).replace(/\n/g, "<br>")}</div>` : ""}
          ${(m.attachments ?? []).length ? `<div class="msg-atts">${m.attachments.map(attHTML).join("")}</div>` : ""}
          <div class="msg-time">${m.status === "scheduled" ? `<span class="msg-tag info">Programado · ${full(m.send_at)}</span>` : m.status === "draft" ? `<span class="msg-tag warn">Borrador</span>` : ""}
            ${!fam && m.status === "sent" && !(ids.automatic ?? []).includes(m.id) && !flagsOf[m.id]?.some((f) => f.source === "manual" && f.flagged_by === S.user?.id) ? `<button class="msg-flag-btn" data-flagmsg="${m.id}" title="Marcar para que Dirección lo revise">⚑ Marcar para Dirección</button>` : ""}</div>
          ${flagBand(flagsOf[m.id] ?? [])}
          ${m.mine && m.status !== "sent" ? `<div class="msg-pend-bar"><button data-pub="${m.id}">Enviar ahora</button><button class="danger" data-del="${m.id}">Borrar</button></div>` : ""}
        </div></div>`;
    }).join("");
    el.innerHTML = `
      <div class="msg-head">${narrow ? `<button class="link msg-back" id="msg-back">← Volver</button>` : ""}
        <div class="msg-head-row">${narrow ? "" : avatar(conv ?? { kind: th.kind, internal: th.internal, title: th.kind === "announcement" ? "" : fam ? staffNames : "Familia " + (th.family_name ?? "") })}
          <div class="msg-head-main"><h2>${esc(th.subject)}</h2><div class="msg-people">${chips}</div></div>
          <div class="msg-head-tools">
            ${th.can_post ? `<button class="msg-tool-btn msg-reply-top" id="msg-reply-top">↩ Responder</button>` : ""}
            ${isDirRole() ? `<button class="msg-tool-btn" id="msg-print">${ICON.print}Imprimir</button>` : ""}
            <button class="msg-tool-btn" id="msg-unread-btn" title="Vuelve a figurar en Sin leer, solo para vos">Marcar como no leído</button>
            ${narrow || fam ? "" : `<button class="msg-tool-btn ${infoOn() ? "on" : ""}" id="msg-info-btn" aria-pressed="${infoOn()}" title="Mostrar u ocultar los detalles">${ICON.panel}Detalles</button>`}
          </div></div></div>
      <div class="msg-body" id="msg-body">${bubbles}
        ${reads ? `<div class="msg-reads ${!fam && th.reads.readers?.length ? "click" : ""}" id="msg-reads">${reads}</div>` : ""}</div>
      ${!fam && M.wait[th.id] ? `<div class="msg-waitbar ${M.wait[th.id].overdue ? "late" : ""}">${M.wait[th.id].overdue
          ? `<b>Sin responder hace ${esc(waitTxt(M.wait[th.id].waiting_since))}.</b> La familia escribió ${esc(full(M.wait[th.id].waiting_since))} y venció el plazo de 24 h hábiles.`
          : `<b>La familia espera respuesta.</b> Escribió ${esc(full(M.wait[th.id].waiting_since))}; el plazo de 24 h hábiles vence ${esc(full(M.wait[th.id].due_at).replace(/\.$/, ""))}.`}</div>` : ""}
      ${th.can_post ? `<div class="msg-reply"><div class="msg-box">
          <textarea id="msg-txt" data-draft="reply:${th.id}" rows="2" placeholder="${th.kind === "announcement" ? "Agregar un mensaje al comunicado…" : "Escribí una respuesta…"}"></textarea>
          <div class="att-tray" id="msg-tray" hidden></div>
          <div class="msg-reply-tools">
            <label class="msg-file">${ICON.clip}Archivo<input type="file" id="msg-files" multiple accept=".pdf,.jpg,.jpeg,.png" hidden></label>
            ${!fam && th.student_id ? `<span class="msg-sep"></span><button class="msg-tool" id="msg-addrep" title="Informe mensual aprobado de ${esc(th.student_name)}">${ICON.doc}Informe</button><button class="msg-tool" id="msg-addatt">${ICON.cal}Asistencia</button>
              <input type="month" id="msg-month" value="${lastMonth().slice(0, 7)}" title="Mes del informe o la asistencia">` : ""}
            <span class="spacer"></span><span class="msg-kbd">Ctrl + Enter para enviar</span><button class="primary msg-send" id="msg-send">Enviar${ICON.send}</button></div></div></div>`
        : fam && th.kind === "announcement" ? `<div class="msg-reply msg-reply-note"><span class="hint">Los comunicados no se responden en grupo.</span><button id="msg-private">Responder en privado</button></div>`
        : `<div class="msg-reply msg-reply-note"><span class="hint">${th.block === "nobody" ? "Hay una restricción en el legajo: esta conversación ya no le llega a ningún responsable." : th.block === "shared" ? "Los padres se comunican por separado: esta conversación compartida quedó solo de lectura. Escribí un mensaje nuevo y se crea uno para cada uno." : fam ? "Esta conversación es solo de lectura. Si necesitás, escribí un mensaje nuevo." : "Solo lectura."}</span></div>`}`;
    const body = $("#msg-body", el); body.scrollTop = body.scrollHeight;
    bindAtts(el);
    renderInfo(root, th);
    $("#msg-unread-btn", el)?.addEventListener("click", () => run(async () => {
      check(await fa().rpc("mark_unread", { p_conv: th.id }));
      M.conv = null;   // se cierra: si quedara abierta volvería a marcarse como leída
      toast("Marcado como no leído"); MSG.inbox(root); window.dispatchEvent(new CustomEvent("msg-unread"));
    }));
    $("#msg-info-btn", el)?.addEventListener("click", () => {
      const on = !root.querySelector(".msg-wrap").classList.contains("with-info");
      setInfo(on);
      root.querySelector(".msg-wrap").classList.toggle("with-info", on);
      const b = $("#msg-info-btn", el); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
    });
    $("#msg-back", el)?.addEventListener("click", () => { M.conv = null; MSG.inbox(root); });
    $("#msg-reply-top", el)?.addEventListener("click", () => { const t = $("#msg-txt", el); t?.scrollIntoView({ block: "center" }); t?.focus(); });
    // Mensajes cerrados: un clic los abre o cierra (salvo que se toque un botón, un adjunto o el nombre).
    $$(".msg-row", el).forEach((r) => r.addEventListener("click", (e) => {
      if (e.target.closest("button, a, [data-pid], [data-pfam], input, textarea, .msg-atts, .msg-flag")) return;
      if (r.classList.contains("closed") || e.target.closest(".msg-meta")) r.classList.toggle("closed");
    }));
    // Ficha rápida de la persona, con botón al legajo y "Volver al mensaje".
    $$("[data-pid], [data-pfam]", el).forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      window.PCARD?.open({ user: b.dataset.pid, family: b.dataset.pfam }, { conv: th.id, subject: th.subject });
    }));
    $("#msg-print", el)?.addEventListener("click", () => printThread(th, head));
    $("#msg-reads", el)?.addEventListener("click", () => {
      if (fam || !th.reads.readers?.length) return;
      const m = modal(`<h3>Quién lo leyó</h3><ul>${th.reads.readers.map((r) => `<li>${esc(r.name)} · ${full(r.at)}</li>`).join("")}</ul>
        <p class="hint">${th.reads.read} de ${th.reads.total}.</p><div class="toolbar"><span class="spacer"></span><button data-close>Cerrar</button></div>`);
      $("[data-close]", m).onclick = () => m.remove();
    });
    $$("[data-pub]", el).forEach((b) => (b.onclick = () => run(async () => { check(await fa().rpc("publish_message", { p_msg: b.dataset.pub })); toast("Enviado"); MSG.inbox(root); })));
    $$("[data-flagmsg]", el).forEach((b) => (b.onclick = () => {
      const m = modal(`<h3>Marcar para revisar</h3><p class="hint">Dirección va a ver este mensaje en Mensajes › Marcados. La familia no se entera.</p>
        <label>¿Por qué lo marcás? <textarea id="fl-why" rows="3" maxlength="500" placeholder="Ej.: el tono es agresivo con la docente"></textarea></label>
        <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="fl-ok">Marcar</button></div>`);
      $("[data-close]", m).onclick = () => m.remove();
      $("#fl-why", m).focus();
      $("#fl-ok", m).onclick = () => run(async () => {
        const why = $("#fl-why", m).value.trim(); if (!why) return toast("Contá brevemente por qué lo marcás.", true);
        check(await fa().rpc("flag_message", { p_msg: b.dataset.flagmsg, p_reason: why }));
        m.remove(); toast("Marcado. Dirección lo va a revisar."); MSG.inbox(root);
      });
    }));
    $("#msg-addstaff", el)?.addEventListener("click", () => run(async () => {
      const list = (check(await fa().rpc("staff_directory")) ?? []).filter((p) => !th.staff_ids.includes(p.user_id) && p.role !== "consulta");
      if (!list.length) return toast("No queda nadie para agregar.");
      const m = modal(`<h3>Agregar destinatario</h3><p class="hint">Quien agregues va a ver toda la conversación, desde el primer mensaje.</p>
        <input type="search" id="as-q" placeholder="Buscar por nombre o curso">
        <div class="as-list">${list.map((p) => `<label class="check" data-q="${esc(`${p.name} ${p.role} ${p.courses ?? ""}`.toLowerCase())}"><input type="checkbox" value="${p.user_id}"> ${esc(p.name)} <small>${esc({ direccion: "Dirección", preceptoria: "Preceptoría", docente: "Docente" }[p.role] ?? p.role)}${p.courses ? " · " + esc(p.courses) : ""}</small></label>`).join("")}</div>
        <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="as-ok">Agregar</button></div>`);
      $("[data-close]", m).onclick = () => m.remove();
      $("#as-q", m).oninput = (e) => $$(".as-list label", m).forEach((l) => (l.hidden = !l.dataset.q.includes(e.target.value.trim().toLowerCase())));
      $("#as-ok", m).onclick = () => run(async () => {
        const ids = $$(".as-list input:checked", m).map((x) => x.value);
        if (!ids.length) return toast("Elegí al menos una persona.", true);
        check(await fa().rpc("add_staff", { p_conv: th.id, p_staff: ids }));
        m.remove(); toast("Agregado: ya puede ver toda la conversación."); MSG.inbox(root);
      });
    }));
    $$("[data-note]", el).forEach((b) => (b.onclick = () => {
      const m = modal(`<h3>Nota de seguimiento</h3><label>¿Qué pasó o qué se hizo? <textarea id="fl-note" rows="3" maxlength="1000" placeholder="Ej.: llamé a la madre; vienen el jueves"></textarea></label>
        <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="fl-ok">Guardar</button></div>`);
      $("[data-close]", m).onclick = () => m.remove();
      $("#fl-note", m).focus();
      $("#fl-ok", m).onclick = () => run(async () => {
        const n = $("#fl-note", m).value.trim(); if (!n) return toast("Escribí la nota.", true);
        check(await fa().rpc("add_flag_note", { p_id: b.dataset.note, p_note: n }));
        m.remove(); toast("Nota guardada"); MSG.inbox(root);
      });
    }));
    $$("[data-review]", el).forEach((b) => (b.onclick = () => {
      const save = (note) => run(async () => { check(await fa().rpc("review_flag", { p_id: b.dataset.review, p_status: b.dataset.st, p_note: note ?? null }));
        toast({ pendiente: "Volvió a pendiente", seguimiento: "Quedó en seguimiento", cerrado: "Seguimiento cerrado" }[b.dataset.st] ?? "Revisado"); MSG.inbox(root); window.dispatchEvent(new CustomEvent("msg-unread")); });
      if (!["seguimiento", "cerrado"].includes(b.dataset.st)) return save();
      const closing = b.dataset.st === "cerrado";
      const m = modal(`<h3>${closing ? "Cerrar seguimiento" : "Seguimiento"}</h3><label>${closing ? "¿Cómo se resolvió? (opcional)" : "Nota para el registro (qué se va a hacer)"} <textarea id="fl-note" rows="3" maxlength="1000" placeholder="${closing ? "Ej.: reunión hecha, quedó aclarado" : "Ej.: llamar a la familia el lunes"}"></textarea></label>
        <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="fl-ok">Guardar</button></div>`);
      $("[data-close]", m).onclick = () => m.remove();
      $("#fl-ok", m).onclick = () => { const n = $("#fl-note", m).value.trim(); m.remove(); save(n); };
    }));
    $$("[data-del]", el).forEach((b) => (b.onclick = () => run(async () => { if (!confirm("¿Borrar este mensaje?")) return; check(await fa().rpc("delete_message", { p_msg: b.dataset.del })); toast("Borrado"); M.conv = null; MSG.inbox(root); })));
    $("#msg-private", el)?.addEventListener("click", () => composeFamily(root, { subject: "Re: " + th.subject, to: th.created_by }));
    if (!th.can_post) return;
    const tray = attachTray($("#msg-tray", el));
    const ref = (kind) => tray.addRef({ kind, student_id: th.student_id, student_name: th.student_name, month: $("#msg-month", el).value + "-01", department: S.dept ?? "en" });
    $("#msg-addrep", el)?.addEventListener("click", () => ref("report"));
    $("#msg-addatt", el)?.addEventListener("click", () => ref("attendance"));
    $("#msg-files", el).onchange = (e) => { tray.addFiles([...e.target.files]); e.target.value = ""; };
    $("#msg-send", el).onclick = () => run(async () => {
      const text = $("#msg-txt", el).value.trim();
      if (!text && !tray.count()) return toast("Escribí un mensaje.", true);
      $("#msg-send", el).disabled = true;
      try {
        const atts = await inTime(120000, tray.upload());
        check(await sendRpc("post_message", { p_conv: th.id, p_body: text, p_attachments: atts }));
        window.NXNET?.clearDraft("reply:" + th.id);
        MSG.inbox(root);
      } finally { const b = $("#msg-send", el); if (b) b.disabled = false; }
    });
    // Ctrl + Enter (o ⌘ + Enter en Mac) envía.
    $("#msg-txt", el).addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("#msg-send", el).click(); } });
  }

  // Panel de detalles: alumno, participantes y quién leyó, y todos los adjuntos de la conversación.
  async function renderInfo(root, th) {
    const box = $("#msg-info", root); if (!box) return;
    const atts = th.messages.flatMap((m) => (m.attachments ?? []).map((a) => ({ a, at: m.send_at })));
    const readAt = (name) => th.reads?.readers?.find((r) => r.name === name)?.at ?? th.reads?.staff_readers?.find((r) => r.name === name)?.at;
    const row = (name, sub, read) => `<div class="msg-info-row"><span class="msg-av sm" style="background:${color(name)}">${esc(initials(name))}</span>
      <div>${esc(name)}<small>${esc(sub)}</small></div>${read === undefined ? "" : read ? `<span class="msg-read" title="${esc(full(read))}">✓✓ Leído</span>` : `<span class="msg-read no">Sin leer</span>`}</div>`;
    const famReaders = th.kind !== "announcement" && !th.internal ? (th.reads?.readers ?? []) : [];
    box.innerHTML = `<div class="msg-info-head"><b>Detalles</b><button class="msg-info-x" id="msg-info-x" title="Ocultar">×</button></div>
      ${th.student_id ? `<h3>Alumno</h3><div class="msg-stu"><b>${esc(th.student_name)}</b><small id="msg-stu-course">&nbsp;</small>
        <div class="msg-stu-row"><button data-attendance="${esc(th.student_id)}|${lastMonth()}">Asistencia</button><button data-report="${esc(th.student_id)}|${lastMonth()}|${S.dept ?? "en"}">Informe del mes</button></div></div>` : ""}
      ${th.kind === "announcement" ? `<h3>Comunicado</h3><div class="msg-info-row"><div>${esc(th.audience_label)}<small>Leído por ${th.reads.read} de ${th.reads.total} cuentas de familias</small></div></div>` : ""}
      ${!th.internal && th.kind !== "announcement" ? `<h3>Familia ${esc(th.family_name ?? "")}</h3>
        ${famReaders.map((r) => row(r.name, "Familia", r.at)).join("")}
        <p class="msg-info-note">${th.reads.total ? `${th.reads.read} de ${th.reads.total} cuentas de la familia lo leyeron${th.guardians?.length ? ` · enviado solo a ${esc(th.guardians.join(", "))}` : ""}.` : "La familia todavía no tiene cuenta en la app."}</p>` : ""}
      <h3>Personal del colegio</h3>${th.staff.map((n) => row(n, n === th.created_by_name ? "Escribió el mensaje" : "Colegio", th.internal ? readAt(n) ?? null : undefined)).join("") || `<p class="msg-info-note">—</p>`}
      <h3>Adjuntos de la conversación</h3>${atts.length ? `<div class="msg-info-files">${atts.map((x) => attHTML(x.a)).join("")}</div>` : `<p class="msg-info-note">No hay adjuntos.</p>`}`;
    bindAtts(box);
    $("#msg-info-x", box).onclick = () => { setInfo(false); root.querySelector(".msg-wrap").classList.remove("with-info"); const b = $("#msg-info-btn", root); if (b) { b.classList.remove("on"); b.setAttribute("aria-pressed", false); } };
    if (th.student_id) {
      const st = (await sb.from("students").select("course_id").eq("id", th.student_id).maybeSingle()).data;
      const c = st && S.courses.find((x) => x.id === st.course_id);
      const el = $("#msg-stu-course", box); if (el && c) el.textContent = c.name;
    }
  }

  // ============================================================
  // Mensaje nuevo: colegio (destinatarios: personal del colegio y/o familias, o comunicado a cursos)
  // ============================================================
  function courseChecks(id) {
    const mine = role() === "docente" ? S.courses.filter((c) => S.access.some((a) => a.course_id === c.id && a.can_edit)) : S.courses;
    return `<div id="${id}">${isStaffRole() ? `<div class="msg-aud-mode"><label class="check"><input type="radio" name="${id}-all" value="all" checked> ${esc(allLabel())}</label>
      <label class="check"><input type="radio" name="${id}-all" value="some"> Algunos cursos:</label></div>` : `<p class="hint">Tus cursos:</p>`}
      <div class="msg-courses aud-pick" ${isStaffRole() ? "hidden" : ""}>${[["jardin", "Jardín"], ["primaria", "Primaria · Junior"], ["secundaria", "Secundaria · Senior"]]
        .map(([k, l]) => [k, l, mine.filter((c) => (c.stage ?? "primaria") === k)]).filter(([, , cs]) => cs.length)
        .map(([k, l, cs]) => `<div class="aud-group"><div class="aud-gh"><b>${l}</b><button type="button" class="link" data-audlevel="${k}">Todo el nivel</button></div>
          <div class="aud-pills">${cs.map((c) => `<label class="aud-pill"><input type="checkbox" value="${c.id}" ${isStaffRole() ? "disabled" : ""}><span>${esc(c.name)}</span></label>`).join("")}</div></div>`).join("")}</div></div>`;
  }
  function readCourses(m, id) {
    const box = $("#" + id, m);
    const all = isStaffRole() && $(`input[name="${id}-all"]:checked`, box)?.value === "all";
    const list = $$(".msg-courses input:checked", box).map((x) => x.value);
    if (!all && !list.length) throw new Error("Elegí al menos un curso.");
    return all ? null : list;
  }
  function bindCourses(m, id) {
    $$(`input[name="${id}-all"]`, m).forEach((r) => (r.onchange = () => {
      const all = r.value === "all" && r.checked;
      $$(`#${id} .msg-courses input`, m).forEach((x) => (x.disabled = all));
      $(`#${id} .msg-courses`, m).hidden = all;   // con "Todo el colegio" la lista no hace falta
    }));
    $$(`#${id} [data-audlevel]`, m).forEach((b) => (b.onclick = () => {
      const g = $$("input", b.closest(".aud-group")), every = g.every((i) => i.checked);
      g.forEach((i) => (i.checked = !every));
    }));
  }

  // Tutores elegidos de una familia: null = todos (toda la familia).
  const guardIds = (f) => (!f.guard || f.guard.size >= (f.all?.length ?? 0) ? null : [...f.guard]);
  const guardText = (f) => { const ids = guardIds(f); return ids ? ` · solo ${esc(f.all.filter((g) => ids.includes(g.id)).map((g) => g.relation).join(" y "))}` : ""; };

  // Un responsable puede estar bloqueado por una restricción del legajo (el motivo solo lo ven Dirección y Preceptoría).
  const LEVEL_ES = { none: "sin comunicación", info_only: "solo informativo" };
  const lockText = (g) => `<span class="chip rcpt-lock">🔒 ${LEVEL_ES[g.level] ?? "no disponible"}</span>`;
  const famLocked = (f) => !!f.guardian_list?.length && f.guardian_list.every((g) => g.blocked);

  // root: la bandeja de Mensajes (se actualiza al enviar). Sin root se abre sobre la pantalla actual y no se sale de ahí.
  // pre: { course, student, kind: "ann" } para abrir con el curso y la familia del alumno ya elegidos.
  async function composeStaff(root, pre = {}) {
    const staff = (check(await fa().rpc("staff_directory")) ?? []).filter((p) => p.user_id !== S.user.id);
    const courses = role() === "docente" ? S.courses.filter((c) => S.access.some((a) => a.course_id === c.id)) : S.courses;
    const sel = { staff: new Map(), fams: new Map() };   // staff: id → nombre; fams: family_id → { student_id, student_name, label, all, guard }
    const noappMail = !!(await fa().from("settings").select("noapp_mail").maybeSingle()).data?.noapp_mail;   // 050
    // Diseño A: 1. ¿A quién? (Familias / Personal del colegio / Comunicado a cursos) · 2. Mensaje.
    const m = modal(`<div class="cm-head"><h3>Mensaje nuevo</h3><button class="cm-x" data-close title="Cerrar">×</button></div>
      <div class="cm-step"><span>1</span>¿A quién?</div>
      <div class="seg cm-seg" id="cm-kind"><button data-k="fam" class="on">Familias</button><button data-k="staff">Personal del colegio</button><button data-k="ann">Comunicado a cursos</button></div>
      <div class="rcpt-chips" id="cm-chips"></div>
      <div id="cm-fampick">
        <div class="cm-filter"><select id="cm-course">${courses.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select>
          <div class="cm-search">${ICON.search}<input id="cm-famq" placeholder="Buscar alumno o familia" autocomplete="off"></div></div>
        <div class="cm-list" id="cm-fams"></div>
      </div>
      <div id="cm-staffpick" hidden>
        <div class="cm-search">${ICON.search}<input id="cm-search" placeholder="Buscar por nombre, rol o curso" autocomplete="off"></div>
        <div class="cm-list" id="cm-results"></div>
      </div>
      <div id="cm-ann" hidden>${courseChecks("cm-aud")}
        <div class="cm-search cm-cc">${ICON.search}<input id="cm-ccq" placeholder="Copiar a personal del colegio (opcional)" autocomplete="off"></div><div class="cm-list cm-cclist" id="cm-ccres"></div></div>
      <p class="cm-reach" id="cm-note"></p>
      <div class="cm-step"><span>2</span>Mensaje</div>
      <input id="cm-subj" maxlength="150" placeholder="Asunto" aria-label="Asunto">
      <textarea id="cm-body" data-draft="compose:body" rows="5" placeholder="Escribí el mensaje…" aria-label="Mensaje"></textarea>
      <div class="att-tray" id="cm-tray" hidden></div>
      <div class="cm-sched" id="cm-schedrow" hidden>${ICON.clock}<span>Se envía el</span><input type="datetime-local" id="cm-when"></div>
      <div class="cm-month" id="cm-monthrow" hidden>Mes del informe / asistencia <input type="month" id="cm-month" value="${lastMonth().slice(0, 7)}"></div>
      <div class="toolbar cm-foot">
        <label class="cm-ib" title="Adjuntar archivo (PDF, JPG o PNG)">${ICON.clip}<input type="file" id="cm-files" multiple accept=".pdf,.jpg,.jpeg,.png" hidden></label>
        <span id="cm-studentatt" hidden><button class="cm-ib" id="cm-addrep" title="Adjuntar el informe mensual del alumno">${ICON.doc}</button><button class="cm-ib" id="cm-addatt" title="Adjuntar la asistencia del alumno">${ICON.cal}</button></span>
        <button class="cm-ib" id="cm-sched" title="Programar el envío" aria-pressed="false">${ICON.clock}</button>
        <span class="cm-kbd">Ctrl + Enter para enviar</span>
        <span class="spacer"></span><button id="cm-draft">Guardar borrador</button><button class="primary" id="cm-send">${ICON.send}<span>Enviar</span></button></div>`);
    m.querySelector(".msg-modal-box").classList.add("cm-a");
    bindCourses(m, "cm-aud");
    const tray = attachTray($("#cm-tray", m));
    let tab = "fam", fams = [], sched = false;
    const kind = () => (tab === "ann" ? "ann" : "msg");
    const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
    const paintChips = () => {
      const chips = [...[...sel.fams].map(([id, f]) => `<span class="rcpt-chip fam">${esc(f.label)}${guardText(f)}<button data-unfam="${id}" title="Sacar">×</button></span>`),
        ...[...sel.staff].map(([id, n]) => `<span class="rcpt-chip staff">${esc(n)}<button data-unstaff="${id}" title="Sacar">×</button></span>`)].join("");
      $("#cm-chips", m).innerHTML = chips; $("#cm-chips", m).hidden = !chips;
      $$("[data-unstaff]", m).forEach((b) => (b.onclick = () => { sel.staff.delete(b.dataset.unstaff); paintChips(); paintStaff(); paintCc(); }));
      $$("[data-unfam]", m).forEach((b) => (b.onclick = () => { sel.fams.delete(b.dataset.unfam); paintChips(); paintFams(); }));
      const nf = sel.fams.size, ns = sel.staff.size;
      if (kind() === "ann") $("#cm-note", m).innerHTML = `Lo ven las familias de los cursos elegidos${ns ? ` y ${plural(ns, "persona", "personas")} del colegio en copia` : ""}. Las familias no responden en grupo: pueden contestar en privado.`;
      else if (!nf && !ns) $("#cm-note", m).innerHTML = `<span class="hint">Todavía no elegiste destinatarios.</span>`;
      else {
        const people = [...sel.fams.values()].reduce((n, f) => n + (f.guard?.size || 0), 0);
        const noApp = [...sel.fams.values()].filter((f) => f.all.length && !f.all.some((g) => f.guard.has(g.id) && g.with_app)).length;
        $("#cm-note", m).innerHTML = `${ICON.users}<span>Le llega a ${[nf ? `<b>${plural(nf, "familia", "familias")}</b>${people ? ` (${plural(people, "persona", "personas")})` : ""}` : "", ns ? `<b>${ns}</b> del colegio` : ""].filter(Boolean).join(" y ")}.</span>`
          + (noApp ? (noappMail
            ? `<span class="cm-mail">· ${noApp === 1 ? "1 familia no tiene" : noApp + " familias no tienen"} la app: le${noApp === 1 ? "" : "s"} enviamos este mensaje por mail. Para responder tiene${noApp === 1 ? "" : "n"} que instalar la app; el mail explica cómo.</span>`
            : `<span class="cm-warn">· ${noApp === 1 ? "1 familia no tiene" : noApp + " familias no tienen"} la app: no lo va${noApp === 1 ? "" : "n"} a ver. Para que le${noApp === 1 ? "" : "s"} llegue por mail, prendé “Mail a quienes no usan la app” en Ajustes.</span>`) : "")
          + (nf > 1 ? `<span>· Se crea una conversación por familia${ns ? " (el personal está en todas)" : ""}</span>` : "");
      }
      // Informe / asistencia: solo con una única familia y su alumno.
      const one = kind() === "msg" && nf === 1;
      $("#cm-studentatt", m).hidden = !one; $("#cm-monthrow", m).hidden = !one;
    };
    // Al elegir una familia se eligen todos sus tutores; se puede dejar solo al padre o a la madre.
    const pickFam = (f) => sel.fams.set(f.family_id, { student_id: f.student_id, student_name: f.student_name, label: f.student_name,
      all: f.guardian_list ?? [], guard: new Set((f.guardian_list ?? []).filter((g) => !g.blocked).map((g) => g.id)) });
    const appTag = (f) => famLocked(f) ? '<span class="chip rcpt-lock">🔒 no disponible</span>'
      : f.with_app ? '<span class="cm-app on"><i></i>usa la app</span>' : '<span class="cm-app"><i></i>sin app</span>';
    const av = (n) => `<span class="msg-av sm" style="background:${color(n)}">${esc(initials(n.replace(",", "")))}</span>`;
    const paintFams = () => {
      const q = norm($("#cm-famq", m).value.trim()).split(/\s+/).filter(Boolean);
      const list = fams.filter((f) => q.every((w) => norm(`${f.student_name} ${f.family_name}`).replace(/[^a-z0-9ñ ]/g, " ").includes(w)));
      const cname = $("#cm-course", m).selectedOptions[0]?.textContent ?? "";
      $("#cm-fams", m).innerHTML = !fams.length ? `<p class="hint cm-empty">Sin familias cargadas en este curso.</p>`
        : `<div class="cm-listhead"><span>${plural(fams.length, "familia", "familias")} en ${esc(cname)}</span><span class="spacer"></span><button class="link" id="cm-allfams">Elegir todas</button>·<button class="link" id="cm-nofams">Ninguna</button></div>`
        + (list.map((f) => {
          const s = sel.fams.get(f.family_id), rel = (f.guardian_list ?? []).map((g) => g.relation).join(" y ");
          return `<label class="cm-row ${s ? "sel" : ""} ${famLocked(f) ? "off" : ""}"><input type="checkbox" data-fam="${f.family_id}" ${s ? "checked" : ""} ${famLocked(f) ? "disabled" : ""}>${av(f.student_name)}
              <span class="cm-who"><b>${esc(f.student_name)}</b><small>Familia ${esc(f.family_name)}${rel ? " · " + esc(rel) : ""}</small></span>${appTag(f)}</label>`
            + (s && (s.all.length > 1 || s.all.some((g) => g.blocked)) ? `<div class="rcpt-guard">${s.all.map((g) => `<label class="${g.blocked ? "lock" : ""}"><input type="checkbox" data-guard="${f.family_id}|${g.id}" ${s.guard.has(g.id) ? "checked" : ""} ${g.blocked ? "disabled" : ""}> ${esc(g.relation)} · ${esc(g.name)}${g.blocked ? " " + lockText(g) : g.with_app ? "" : " · sin app"}</label>`).join("")}${s.all[0]?.separate && s.guard.size > 1 ? '<span class="hint rcpt-sep">Van por separado: se crea un mensaje para cada uno.</span>' : ""}</div>` : "");
        }).join("") || `<p class="hint cm-empty">Ninguna familia coincide con la búsqueda.</p>`);
      $$("[data-fam]", m).forEach((c) => (c.onchange = () => {
        const f = fams.find((x) => x.family_id === c.dataset.fam);
        if (c.checked) pickFam(f); else sel.fams.delete(f.family_id);
        paintChips(); paintFams();
      }));
      $$("[data-guard]", m).forEach((c) => (c.onchange = () => {
        const [famId, gId] = c.dataset.guard.split("|"), s = sel.fams.get(famId);
        if (c.checked) s.guard.add(gId); else if (s.guard.size > 1) s.guard.delete(gId); else { c.checked = true; return toast("Tiene que llegarle al menos a un tutor.", true); }
        paintChips(); paintFams();
      }));
      $("#cm-allfams", m)?.addEventListener("click", () => { list.filter((f) => !famLocked(f) && !sel.fams.has(f.family_id)).forEach(pickFam); paintChips(); paintFams(); });
      $("#cm-nofams", m)?.addEventListener("click", () => { fams.forEach((f) => sel.fams.delete(f.family_id)); paintChips(); paintFams(); });
    };
    const staffHits = (q, max) => staff.filter((p) => norm(`${p.name} ${ROLE_ES[p.role]} ${p.courses ?? ""}`).includes(q)).slice(0, max);
    const staffRow = (p) => `<label class="cm-row ${sel.staff.has(p.user_id) ? "sel" : ""}"><input type="checkbox" data-pick="${p.user_id}" ${sel.staff.has(p.user_id) ? "checked" : ""}>${av(p.name)}
      <span class="cm-who"><b>${esc(p.name)}</b><small>${ROLE_ES[p.role] ?? ""}${p.courses ? " · " + esc(p.courses) : ""}</small></span></label>`;
    const bindStaff = (box) => $$("[data-pick]", box).forEach((c) => (c.onchange = () => {
      const p = staff.find((x) => x.user_id === c.dataset.pick);
      if (c.checked) sel.staff.set(p.user_id, p.name); else sel.staff.delete(p.user_id);
      paintChips(); paintStaff(); paintCc();
    }));
    const paintStaff = () => {
      const hits = staffHits(norm($("#cm-search", m).value.trim()), 60);
      $("#cm-results", m).innerHTML = hits.map(staffRow).join("") || `<p class="hint cm-empty">Nadie coincide con la búsqueda.</p>`;
      bindStaff($("#cm-results", m));
    };
    const paintCc = () => {
      const q = norm($("#cm-ccq", m).value.trim());
      $("#cm-ccres", m).innerHTML = q ? staffHits(q, 8).map(staffRow).join("") : "";
      bindStaff($("#cm-ccres", m));
    };
    const loadFams = () => run(async () => { fams = check(await fa().rpc("families_of_course", { p_course: $("#cm-course", m).value })) ?? []; paintFams(); });
    $("#cm-course", m).onchange = loadFams;
    if (pre.course && [...$("#cm-course", m).options].some((o) => o.value === pre.course)) $("#cm-course", m).value = pre.course;
    const famsReady = loadFams();
    $("#cm-famq", m).oninput = paintFams;
    $("#cm-search", m).oninput = paintStaff;
    $("#cm-ccq", m).oninput = paintCc;
    $$("#cm-kind button", m).forEach((b) => (b.onclick = () => {
      tab = b.dataset.k; $$("#cm-kind button", m).forEach((x) => x.classList.toggle("on", x === b));
      $("#cm-fampick", m).hidden = tab !== "fam"; $("#cm-staffpick", m).hidden = tab !== "staff"; $("#cm-ann", m).hidden = tab !== "ann";
      // Un comunicado va a cursos enteros: no lleva familias sueltas.
      if (tab === "ann" && sel.fams.size) { sel.fams.clear(); paintFams(); }
      if (tab === "staff") { paintStaff(); $("#cm-search", m).focus(); }
      paintChips();
    }));
    const famRef = (k) => { const [, f] = [...sel.fams][0]; tray.addRef({ kind: k, student_id: f.student_id, student_name: f.student_name, month: $("#cm-month", m).value + "-01", department: S.dept ?? "en" }); };
    $("#cm-addrep", m).onclick = () => famRef("report");
    $("#cm-addatt", m).onclick = () => famRef("attendance");
    $("#cm-files", m).onchange = (e) => { tray.addFiles([...e.target.files]); e.target.value = ""; };
    $("#cm-sched", m).onclick = () => {
      sched = !sched; $("#cm-schedrow", m).hidden = !sched;
      $("#cm-sched", m).classList.toggle("on", sched); $("#cm-sched", m).setAttribute("aria-pressed", sched);
      $("#cm-send span", m).textContent = sched ? "Programar" : "Enviar";
      if (sched) $("#cm-when", m).focus();
    };
    $("[data-close]", m).onclick = () => m.remove();
    if (pre.subject) $("#cm-subj", m).value = pre.subject;
    if (pre.body) $("#cm-body", m).value = pre.body;
    paintChips();
    ["#cm-subj", "#cm-body"].forEach((x) => $(x, m).addEventListener("input", (e) => e.target.classList.remove("bad")));
    $("#cm-body", m).addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("#cm-send", m).click(); } });
    const send = (draft) => run(async () => {
      const subject = $("#cm-subj", m).value.trim(), body = $("#cm-body", m).value.trim();
      if (!subject) { $("#cm-subj", m).classList.add("bad"); $("#cm-subj", m).focus(); return toast("Escribí el asunto.", true); }
      if (!body && !tray.count()) { $("#cm-body", m).classList.add("bad"); $("#cm-body", m).focus(); return toast("Escribí el mensaje.", true); }
      const staffIds = [...sel.staff.keys()];
      const aud = kind() === "ann" ? readCourses(m, "cm-aud") : null;
      if (kind() === "msg" && !staffIds.length && !sel.fams.size) return toast("Elegí al menos un destinatario.", true);
      if (sched && !$("#cm-when", m).value) { $("#cm-when", m).focus(); return toast("Elegí el día y la hora del envío.", true); }
      const sendAt = sched && $("#cm-when", m).value ? new Date($("#cm-when", m).value).toISOString() : null;
      if (kind() === "msg" && sel.fams.size > 1 && !confirm(`Se envía a ${sel.fams.size} familias (una conversación por familia). ¿Seguir?`)) return;
      const label = $("#cm-send span", m), was = label.textContent;
      $("#cm-send", m).disabled = true; label.textContent = "Enviando…";
      try {
        const atts = await inTime(120000, tray.upload());
        let id;
        if (kind() === "ann") id = check(await sendRpc("send_announcement", { p_subject: subject, p_body: body, p_courses: aud, p_attachments: atts, p_send_at: sendAt, p_draft: draft, p_staff: staffIds }));
        else if (!sel.fams.size) id = check(await sendRpc("start_conversation", { p_subject: subject, p_body: body, p_staff: staffIds, p_attachments: atts, p_send_at: sendAt, p_draft: draft }));
        else for (const [famId, f] of sel.fams)
          id = check(await sendRpc("start_conversation", { p_subject: subject, p_body: body, p_family: famId, p_student: f.student_id, p_staff: staffIds, p_attachments: atts, p_send_at: sendAt, p_draft: draft, p_guardians: guardIds(f) }));
        pre.onSent?.({ subject, body, state: draft ? "Borrador en Mensajes" : sendAt ? "Programado en Mensajes" : "Enviado por la app",
          audience: aud !== null || kind() === "ann" ? "Comunicado a cursos" : sel.fams.size ? "Familias" : "Equipo docente",
          to: kind() === "ann" ? (aud ? aud.join(", ") : "Todos los cursos") : [...[...sel.fams.values()].map((f) => f.label), ...sel.staff.values()].join("; ") });
        m.remove();
        toast(draft ? "Borrador guardado" : sendAt ? "Mensaje programado" : sel.fams.size > 1 ? `Enviado a ${sel.fams.size} familias` : "Enviado");
        if (root) { M.box = draft ? "drafts" : sendAt ? "scheduled" : "inbox"; M.conv = sel.fams.size > 1 ? null : id; MSG.inbox(root); }
      } finally { const b = $("#cm-send", m); if (b) { b.disabled = false; label.textContent = was; } }
    });
    $("#cm-send", m).onclick = () => send(false); $("#cm-draft", m).onclick = () => send(true);
    // Con un alumno: queda elegida su familia (todos los responsables que pueden recibir mensajes).
    if (pre.kind === "ann") $('#cm-kind [data-k="ann"]', m)?.click();
    if (pre.student) {
      await famsReady;
      fams.filter((f) => f.student_id === pre.student && !famLocked(f)).forEach(pickFam);
      paintChips(); paintFams();
      $("#cm-fams .cm-row.sel", m)?.scrollIntoView({ block: "nearest" });
      $("#cm-subj", m).focus();
    }
  }

  async function composeFamily(root, pre = {}) {
    const c = check(await fa().rpc("my_contacts"));
    const groups = [["direccion", "Dirección"], ["preceptoria", "Preceptoría"], ["docente", "Docentes de tus hijos"]];
    const m = modal(`<h3>Escribir al colegio</h3>
      <label>Para (podés elegir a más de una persona)</label>
      <div class="rcpt-contacts">${groups.map(([r, l]) => {
        const list = c.teachers.filter((t) => (t.role ?? "docente") === r);
        return list.length ? `<div><b class="hint">${l}</b>${list.map((t) => `<label class="check"><input type="checkbox" data-to="${t.user_id}" ${pre.to === t.user_id ? "checked" : ""}> ${esc(t.name)}${r === "docente" ? ` <span class="hint">${esc(t.courses ?? "")}</span>` : ""}</label>`).join("")}</div>` : "";
      }).join("")}</div>
      ${c.families.length > 1 ? `<label>Familia <select id="cf-fam">${c.families.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</select></label>` : ""}
      <label>Asunto <input id="cf-subj" maxlength="150" value="${esc(pre.subject ?? "")}"></label>
      <label>Mensaje <textarea id="cf-body" rows="4"></textarea></label>
      <div class="att-tray" id="cf-tray" hidden></div>
      <div class="msg-reply-tools msg-compose-tools"><label class="msg-file">📎 Archivo<input type="file" id="cf-files" multiple accept=".pdf,.jpg,.jpeg,.png" hidden></label>
        <span class="hint">Lo ven solo las personas que elegiste.</span></div>
      <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="cf-send">Enviar</button></div>`);
    const tray = attachTray($("#cf-tray", m));
    $("#cf-files", m).onchange = (e) => { tray.addFiles([...e.target.files]); e.target.value = ""; };
    $("[data-close]", m).onclick = () => m.remove();
    $("#cf-send", m).onclick = () => run(async () => {
      const to = $$("[data-to]:checked", m).map((x) => x.dataset.to);
      const subject = $("#cf-subj", m).value.trim(), body = $("#cf-body", m).value.trim();
      if (!to.length) return toast("Elegí a quién le escribís.", true);
      if (!subject || (!body && !tray.count())) return toast("Completá el asunto y el mensaje.", true);
      $("#cf-send", m).disabled = true;
      try {
        const atts = await inTime(120000, tray.upload());
        const id = check(await sendRpc("start_conversation", { p_subject: subject, p_body: body, p_family: $("#cf-fam", m)?.value ?? null, p_staff: to, p_attachments: atts }));
        m.remove(); toast("Mensaje enviado"); M.box = "inbox"; M.conv = id; MSG.inbox(root);
      } finally { const b = $("#cf-send", m); if (b) b.disabled = false; }
    });
  }

  // ============================================================
  // Calendario
  // ============================================================
  const canCreateEvent = () => ["direccion", "preceptoria"].includes(role()) || (role() === "docente" && S.access.some((a) => a.can_edit));
  const evDate = (e) => new Date(e.starts_at);
  const evTime = (e) => e.all_day ? "Todo el día" : evDate(e).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }) + (e.ends_at ? " a " + new Date(e.ends_at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }) : "");
  const audLabel = (a) => !a ? "Todo el colegio" : a.map((id) => S.courses.find((c) => c.id === id)?.name ?? id).join(", ");

  async function renderCalendar(el) {
    M.calMonth ??= iso(new Date()).slice(0, 8) + "01";
    const d0 = parse(M.calMonth), from = new Date(d0.getFullYear(), d0.getMonth(), 1), to = new Date(d0.getFullYear(), d0.getMonth() + 1, 1);
    const [events, off] = await Promise.all([
      fetchAll(() => fa().from("events").select("*").gte("starts_at", from.toISOString()).lt("starts_at", to.toISOString()).order("starts_at")),
      fetchAll(() => fa().from("days_off").select("date, reason").gte("date", iso(from)).lt("date", iso(to))),
    ]);
    const shown = M.calCourse ? events.filter((e) => !e.audience || e.audience.includes(M.calCourse)) : events;
    const byDay = {}; shown.forEach((e) => (byDay[iso(evDate(e))] ??= []).push(e));
    const O = Object.fromEntries(off.map((o) => [o.date, o.reason]));
    const fam = isFamily(), narrow = fam || window.innerWidth < 700;
    const lead = from.getDay(), days = new Date(d0.getFullYear(), d0.getMonth() + 1, 0).getDate(), today = iso(new Date());
    // Días del mes anterior y del siguiente, en gris claro, para completar las semanas.
    const prevDays = new Date(d0.getFullYear(), d0.getMonth(), 0).getDate();
    const cells = Array.from({ length: lead }, (_, i) => `<div class="cal-day empty"><b>${prevDays - lead + 1 + i}</b></div>`);
    for (let n = 1; n <= days; n++) {
      const ds = iso(new Date(d0.getFullYear(), d0.getMonth(), n));
      cells.push(`<div class="cal-day ${O[ds] ? "off" : ""} ${ds === today ? "today" : ""}"><b>${n}</b>${O[ds] ? `<small>${esc(O[ds])}</small>` : ""}
        ${(byDay[ds] ?? []).map((e) => `<span class="ev-pill ${e.audience ? "c" : "all"}" data-ev="${e.id}" title="${esc(e.title)}">${e.all_day ? "" : evDate(e).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }) + " "}${esc(e.title)}</span>`).join("")}</div>`);
    }
    for (let n = 1; cells.length % 7; n++) cells.push(`<div class="cal-day empty"><b>${n}</b></div>`);
    const list = [...shown, ...off.map((o) => ({ off: true, starts_at: o.date + "T12:00:00", title: o.reason }))].sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1));
    el.innerHTML = `
      ${!fam ? `<div class="cal-filters"><select id="cal-course" aria-label="Curso"><option value="">Todos los cursos</option>${S.courses.map((c) => `<option value="${c.id}" ${M.calCourse === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>` : ""}
      <div class="toolbar cal-bar"><h2 class="cal-title">${monthName(M.calMonth)}</h2>
        <button class="cal-today" id="cal-today">Hoy</button>
        <button class="cal-arrow" id="cal-prev" aria-label="Mes anterior">‹</button><button class="cal-arrow" id="cal-next" aria-label="Mes siguiente">›</button>
        <div class="spacer"></div>${canCreateEvent() ? `<button class="primary" id="cal-new">+ Nuevo evento</button>` : ""}</div>
      ${narrow ? `<div class="ev-list">${list.length ? list.map((e) => `<button class="ev-row ${e.off ? "off" : ""}" ${e.off ? "" : `data-ev="${e.id}"`}>
          <span class="ev-date"><b>${evDate(e).getDate()}</b><small>${evDate(e).toLocaleDateString("es-AR", { weekday: "short" })}</small></span>
          <span><b>${esc(e.title)}</b><br><span class="hint">${e.off ? "Sin clases" : `${evTime(e)}${e.location ? " · " + esc(e.location) : ""}${fam ? "" : " · " + esc(audLabel(e.audience))}`}</span></span>
          ${(e.attachments ?? []).length ? "<span>📎</span>" : ""}</button>`).join("") : `<p class="hint">No hay eventos este mes.</p>`}</div>`
        : `<div class="panel cal-panel"><div class="cal-grid">${["dom", "lun", "mar", "mié", "jue", "vie", "sáb"].map((x) => `<div class="cal-head">${x}</div>`).join("")}${cells.join("")}</div>
          <p class="hint" style="margin-top:.6rem"><span class="ev-pill all" style="display:inline-block">Todo el colegio</span> <span class="ev-pill c" style="display:inline-block">Cursos</span> · Gris: sin clases (se cargan en Ajustes). Tocá un evento para verlo.</p></div>`}`;
    $("#cal-prev", el).onclick = () => { M.calMonth = iso(new Date(d0.getFullYear(), d0.getMonth() - 1, 1)); renderCalendar(el); };
    $("#cal-today", el).onclick = () => { M.calMonth = iso(new Date()).slice(0, 8) + "01"; renderCalendar(el); };
    $("#cal-next", el).onclick = () => { M.calMonth = iso(new Date(d0.getFullYear(), d0.getMonth() + 1, 1)); renderCalendar(el); };
    $("#cal-course", el)?.addEventListener("change", (e) => { M.calCourse = e.target.value; renderCalendar(el); });
    $("#cal-new", el)?.addEventListener("click", () => eventForm(el, null));
    $$("[data-ev]", el).forEach((b) => (b.onclick = () => eventDetail(el, shown.find((e) => e.id === b.dataset.ev))));
  }

  function ics(e) {
    const f = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    const dd = (d) => iso(d).replace(/-/g, "");
    const s = evDate(e), en = e.ends_at ? new Date(e.ends_at) : new Date(s.getTime() + 3600e3);
    const txt = (t) => String(t ?? "").replace(/[\\,;]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
    const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Farmingdale//ES", "BEGIN:VEVENT", `UID:${e.id}@farmingdale`, `DTSTAMP:${f(new Date())}`,
      e.all_day ? `DTSTART;VALUE=DATE:${dd(s)}` : `DTSTART:${f(s)}`, e.all_day ? `DTEND;VALUE=DATE:${dd(new Date(s.getTime() + 864e5))}` : `DTEND:${f(en)}`,
      `SUMMARY:${txt(e.title)}`, e.location ? `LOCATION:${txt(e.location)}` : "", e.description ? `DESCRIPTION:${txt(e.description)}` : "", "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([body], { type: "text/calendar" })); a.download = "evento.ics"; a.click();
  }
  function eventDetail(root, e) {
    const inScope = !S.dirScoped || (!!e.audience && e.audience.every((id) => S.courses.some((c) => c.id === id)));
    const mineCanEdit = inScope && (["direccion", "preceptoria"].includes(role()) || (role() === "docente" && e.created_by === S.user.id));
    const m = modal(`<h3>${esc(e.title)}</h3>
      <p><b>${evDate(e).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })}</b> · ${evTime(e)}${e.location ? " · " + esc(e.location) : ""}</p>
      ${isFamily() ? "" : `<p class="hint">Para: ${esc(audLabel(e.audience))}</p>`}
      ${e.description ? `<p>${esc(e.description).replace(/\n/g, "<br>")}</p>` : ""}
      ${(e.attachments ?? []).length ? `<div class="msg-atts">${e.attachments.map(attHTML).join("")}</div>` : ""}
      <div class="toolbar"><button id="ev-ics">＋ Agregar a mi calendario</button><span class="spacer"></span>
        ${mineCanEdit ? `<button class="danger" id="ev-del">Borrar</button><button id="ev-edit">Editar</button>` : ""}<button data-close>Cerrar</button></div>`);
    bindAtts(m);
    $("[data-close]", m).onclick = () => m.remove();
    $("#ev-ics", m).onclick = () => ics(e);
    $("#ev-edit", m)?.addEventListener("click", () => { m.remove(); eventForm(root, e); });
    $("#ev-del", m)?.addEventListener("click", () => run(async () => { if (!confirm("¿Borrar el evento?")) return; check(await fa().from("events").delete().eq("id", e.id)); m.remove(); toast("Evento borrado"); renderCalendar(root); }));
  }
  function eventForm(root, e) {
    const s = e ? evDate(e) : null, en = e?.ends_at ? new Date(e.ends_at) : null;
    const hm = (d) => d ? d.toTimeString().slice(0, 5) : "";
    const m = modal(`<h3>${e ? "Editar evento" : "Nuevo evento"}</h3>
      <label>Título <input id="ev-title" maxlength="150" value="${esc(e?.title ?? "")}"></label>
      <div class="row"><label>Fecha <input type="date" id="ev-date" value="${s ? iso(s) : iso(new Date())}"></label>
        <label class="check"><input type="checkbox" id="ev-all" ${!e || e.all_day ? "checked" : ""}> Todo el día</label>
        <label>Desde <input type="time" id="ev-from" value="${hm(e && !e.all_day ? s : null) || "09:00"}"></label><label>Hasta <input type="time" id="ev-to" value="${hm(en)}"></label></div>
      <label>Lugar <input id="ev-loc" maxlength="150" value="${esc(e?.location ?? "")}"></label>
      <label>Descripción <textarea id="ev-desc" rows="4">${esc(e?.description ?? "")}</textarea></label>
      <label>Para</label>${courseChecks("ev-aud")}
      ${e?.attachments?.length ? `<div class="msg-atts" style="margin-bottom:.4rem">${e.attachments.map(attHTML).join("")}</div>` : ""}
      <div class="att-tray" id="ev-tray" hidden></div>
      <div class="msg-reply-tools" style="margin-bottom:.6rem"><label class="msg-file">📎 Adjuntar archivo<input type="file" id="ev-files" multiple accept=".pdf,.jpg,.jpeg,.png" hidden></label></div>
      ${e ? "" : `<label class="check"><input type="checkbox" id="ev-notify" checked> Avisar a las familias ahora (les llega como comunicado en Mensajes)</label>`}
      <label class="check"><input type="checkbox" id="ev-remind" ${!e || e.remind ? "checked" : ""}> Recordatorio el día anterior (también por Mensajes)</label>
      <div class="toolbar"><span class="spacer"></span><button data-close>Cancelar</button><button class="primary" id="ev-save">${e ? "Guardar" : "Publicar"}</button></div>`);
    bindCourses(m, "ev-aud");
    if (e?.audience) { const r = $$(`input[name="ev-aud-all"]`, m)[1]; if (r) { r.checked = true; r.onchange(); } $$("#ev-aud .msg-courses input", m).forEach((x) => (x.checked = e.audience.includes(x.value))); }
    const sync = () => { $("#ev-from", m).disabled = $("#ev-to", m).disabled = $("#ev-all", m).checked; };
    $("#ev-all", m).onchange = sync; sync();
    const evTray = attachTray($("#ev-tray", m));
    $("#ev-files", m).onchange = (ev) => { evTray.addFiles([...ev.target.files]); ev.target.value = ""; };
    $("[data-close]", m).onclick = () => m.remove();
    $("#ev-save", m).onclick = () => run(async () => {
      const title = $("#ev-title", m).value.trim(), date = $("#ev-date", m).value, all = $("#ev-all", m).checked;
      if (!title || !date) return toast("Completá el título y la fecha.", true);
      const start = new Date(`${date}T${all ? "12:00" : $("#ev-from", m).value || "09:00"}`), endT = $("#ev-to", m).value;
      const end = !all && endT ? new Date(`${date}T${endT}`) : null;
      if (end && end < start) return toast("La hora de fin es anterior a la de inicio.", true);
      const atts = [...(e?.attachments ?? []), ...(await evTray.upload())];
      const row = { title, starts_at: start.toISOString(), ends_at: end?.toISOString() ?? null, all_day: all, location: $("#ev-loc", m).value.trim() || null,
        description: $("#ev-desc", m).value.trim() || null, audience: readCourses(m, "ev-aud"), attachments: atts, remind: $("#ev-remind", m).checked,
        ...(e ? {} : { notify: $("#ev-notify", m).checked }) };
      check(e ? await fa().from("events").update(row).eq("id", e.id) : await fa().from("events").insert(row));
      m.remove(); toast(e ? "Evento actualizado" : "Evento publicado"); M.calMonth = date.slice(0, 8) + "01"; renderCalendar(root);
    });
  }
})();
