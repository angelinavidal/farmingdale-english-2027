/* Farmingdale – Legajos de docentes (migración 063). Se ve dentro de Legajos (solo Dirección), con un selector
 * Alumnos / Docentes. Se carga después de legajos.js, que expone window.LEG y window.FAMX.
 * Desde un curso del legajo docente se abre el legajo de cada alumno, y desde el legajo del alumno
 * (panel "Docentes del curso") se vuelve al de cada docente asignado. Los permisos los aplica la base. */
"use strict";
(function () {
  const T = { who: "alu", id: null, sec: 0, q: "", stage: "all", backStudent: null, backTeacher: null, self: false };
  const X = () => window.FAMX;
  const SECS = ["Personal", "Cursos", "Actividad diaria", "Evaluaciones", "Planificaciones", "Actos", "Documentos Inst.", "Mensajes"];
  const REQ = ["dni", "birth_date", "phone", "address", "emergency_name", "emergency_phone", "degree", "hire_date"];
  const EMP = { active: "En funciones", leave: "Con licencia", inactive: "Baja" };
  const DEPT = { en: "Inglés", es: "Castellano" };
  const PLAN = { on_time: ["En término", "ok"], late: ["Fuera de término", "warn"], overdue: ["Vencida sin entregar", "alert"], pending: ["Por entregar", ""] };
  const ACT = { borrador: "Borrador", confirmado: "Confirmado", realizado: "Realizado", suspendido: "Suspendido" };
  const AREA = { assessments: "Evaluaciones", assessment_scores: "Notas de evaluaciones", item_scores: "Notas por ítem", term_grades: "Notas del trimestre",
    report_marks: "Report cards", report_comments: "Comentarios de report cards", concept_marks: "Conceptos", students: "Alumnos",
    units: "Unidades (planificación)", week_plans: "Planificación semanal", timetables: "Horarios", attendance: "Asistencia", attendance_days: "Asistencia (día tomado)",
    messages: "Mensajes", events: "Calendario", acts: "Actos", act_people: "Responsables de actos", act_tasks: "Tareas de actos", act_requests: "Pedidos de actos", act_notices: "Avisos de actos",
    student_records: "Legajo del alumno", student_health: "Salud del alumno", student_documents: "Documentos del alumno", guardians: "Responsables",
    monthly_reports: "Informes mensuales", profiles: "Usuarios", course_access: "Asignación de cursos", staff_records: "Legajo docente" };
  const dir = () => S.profile?.role === "direccion";
  // Dirección lo ve dentro de Legajos; cada docente, en su pantalla "Mi legajo".
  const box = () => (T.self ? $("#leg-main") : X().box());
  const rerender = () => (T.self ? window.LEGDOC.enterSelf(true) : X().renderFam());
  const fdate = (d) => (d ? new Date(d.length === 10 ? d + "T12:00" : d).toLocaleDateString("es-AR") : "—");
  const fdt = (d) => (d ? new Date(d).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "—");
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const initials = (n) => String(n || "?").split(/[ ,@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const pct = (r) => Math.round((REQ.filter((k) => r?.[k]).length / REQ.length) * 100);
  const bar = (p) => `<span class="leg-bar"><i class="${p < 70 ? "low" : ""}" style="width:${p}%"></i></span> ${p}%`;
  const name = (u, r) => (r?.last_name || r?.first_name ? `${r.last_name ?? ""}, ${r.first_name ?? ""}`.replace(/^, |, $/g, "") : u.full_name || shownUser(u.email));
  const card = (title, body) => `<div class="panel"><h2>${title}</h2>${body}</div>`;
  const table = (head, rows, empty) => `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th${h[0] === "#" ? ' class="num"' : ""}>${h.replace(/^#/, "")}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${head.length}" class="muted">${empty}</td></tr>`}</tbody></table></div>`;
  const kpis = (list) => `<div class="leg-kpis">${list.map(([n, l, cls]) => `<div class="${cls ?? ""}"><b>${n}</b><span>${l}</span></div>`).join("")}</div>`;

  // Selector Alumnos / Docentes (arriba de la lista de legajos). Solo Dirección.
  const switcher = () => (dir() ? `<div class="seg leg-who">${[["alu", "Alumnos"], ["doc", "Docentes"]].map(([k, l]) => `<button data-who="${k}" class="${T.who === k ? "on" : ""}">${l}</button>`).join("")}</div>` : "");
  function bindSwitch() {
    $$("[data-who]").forEach((b) => (b.onclick = () => { T.who = b.dataset.who; T.id = null; T.backStudent = null; X().F.famStudent = null; X().renderFam(); }));
  }

  let cache = null;
  async function load() {
    const [users, access, recs, hidden] = await Promise.all([
      fetchAll(() => sb.from("profiles").select("id, email, full_name, role, active, custom_role_id").order("full_name")),
      fetchAll(() => sb.from("course_access").select("user_id, course_id, department, can_edit")),
      fetchAll(() => sb.from("staff_records").select("*")),
      typeof hiddenUsers === "function" ? hiddenUsers() : new Set(),
    ]);
    cache = { users: users.filter((u) => u.role === "docente" && !hidden.has(u.id)), access, recs: Object.fromEntries(recs.map((r) => [r.user_id, r])) };
    return cache;
  }

  // ---------- lista ----------
  async function list() {
    const { users, access, recs } = await load();
    const q = norm(T.q.trim());
    const acc = (id) => access.filter((a) => a.user_id === id);
    const all = users.filter((u) => !q || norm(`${u.full_name} ${u.email} ${recs[u.id]?.dni ?? ""} ${acc(u.id).map((a) => a.course_id).join(" ")}`).includes(q))
      .sort((a, b) => b.active - a.active || (acc(b.id).length > 0) - (acc(a.id).length > 0) || name(a, recs[a.id]).localeCompare(name(b, recs[b.id])));
    // Nivel de cada docente según sus cursos (un docente puede estar en más de uno).
    const stageOfCourse = (id) => (S.courses ?? []).find((c) => c.id === id)?.stage ?? "primaria";
    const inStage = (u, st) => acc(u.id).some((a) => stageOfCourse(a.course_id) === st);
    const STAGES = [["jardin", "Jardín"], ["primaria", "Primaria"], ["secundaria", "Secundaria"]];
    const groups = T.stage === "all" ? [...STAGES.map(([k, l]) => [l, all.filter((u) => inStage(u, k))]), ["Sin cursos asignados", all.filter((u) => !acc(u.id).length)]].filter(([, l]) => l.length)
      : [[STAGES.find(([k]) => k === T.stage)[1], all.filter((u) => inStage(u, T.stage))]];
    box().innerHTML = `${switcher()}
      <div class="seg leg-who">${[["all", "Todos", all.length], ...STAGES.map(([k, l]) => [k, l, all.filter((u) => inStage(u, k)).length])].map(([k, l, n]) => `<button data-tstage="${k}" class="${T.stage === k ? "on" : ""}">${l} (${n})</button>`).join("")}</div>
      <div class="toolbar"><label>Buscar docente, email, DNI o curso <input id="td-q" value="${esc(T.q)}" placeholder="Ej.: J3A"></label></div>
      ${(groups.length ? groups : [["", []]]).map(([title, rows]) => (title ? `<h2>${esc(title)} · ${rows.length}</h2>` : "") + table(["Docente", "Rol", "Cursos", "Completo", "Situación"], rows.map((u) => { const r = recs[u.id];
        return `<tr class="${u.active ? "" : "inactive"}"><td class="name"><button class="link" data-teacher="${u.id}">${esc(name(u, r))}</button><br><span class="hint">${esc(shownUser(u.email))}</span></td>
          <td>${esc(roleLabelOf(u) ?? "")}</td><td>${acc(u.id).map((a) => `<span class="chip ${a.can_edit ? "edit" : ""}" title="${DEPT[a.department] ?? ""}">${a.department === "es" ? "Cast. " : ""}${esc(a.course_id)}</span>`).join("") || '<span class="hint">ninguno</span>'}</td>
          <td style="white-space:nowrap">${bar(pct(r))}</td><td>${EMP[r?.employment_status ?? "active"]}${u.active ? "" : " · sin acceso"}</td></tr>`; }), "Sin resultados.")).join("")}`;
    bindSwitch();
    $$("[data-tstage]").forEach((b) => (b.onclick = () => { T.stage = b.dataset.tstage; list(); }));
    let t; $("#td-q").oninput = (e) => { clearTimeout(t); t = setTimeout(async () => { T.q = e.target.value; await list(); const i = $("#td-q"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300); };
    $$("[data-teacher]").forEach((b) => (b.onclick = () => openTeacher(b.dataset.teacher)));
  }

  function openTeacher(id, fromStudent = null) {
    T.who = "doc"; T.id = id; T.sec = fromStudent ? 1 : 0; T.backStudent = fromStudent; X().F.famStudent = null; legCache = { id: null, at: 0, d: null };
    X().renderFam(); window.scrollTo(0, 0);
  }

  // ---------- secciones ----------
  const inp = (k, label, v, type = "text", max = 200) => `<label>${label}<input data-t="${k}" type="${type}" maxlength="${max}" value="${esc(v ?? "")}" ${dir() ? "" : "disabled"}></label>`;
  function personal(u, r) {
    return `<div class="panel" id="td-form"><h2>Datos personales</h2>
      <p class="hint">Usuario: <b>${esc(shownUser(u.email))}</b> · Rol: ${esc(roleLabelOf(u) ?? "")}. El acceso y los cursos se cambian en Administración → Usuarios.</p>
      <div class="leg-fields">
        ${inp("last_name", "Apellido", r.last_name, "text", 100)}${inp("first_name", "Nombre", r.first_name, "text", 100)}
        ${inp("dni", "DNI *", r.dni, "text", 20)}${inp("cuil", "CUIL", r.cuil, "text", 20)}
        ${inp("birth_date", "Fecha de nacimiento *", r.birth_date, "date")}${inp("nationality", "Nacionalidad", r.nationality, "text", 60)}
        ${inp("address", "Domicilio *", r.address)}${inp("phone", "Teléfono *", r.phone, "tel", 40)}
        ${inp("personal_email", "Email personal", r.personal_email, "email")}
        ${inp("emergency_name", "Contacto de emergencia *", r.emergency_name, "text", 120)}${inp("emergency_phone", "Teléfono de emergencia *", r.emergency_phone, "tel", 40)}
      </div></div>
      <div class="panel" id="td-form2"><h2>Datos laborales</h2><div class="leg-fields">
        ${inp("degree", "Título *", r.degree)}${inp("position", "Cargo", r.position, "text", 120)}${inp("hire_date", "Fecha de ingreso *", r.hire_date, "date")}
        <label>Situación<select data-t="employment_status" ${dir() ? "" : "disabled"}>${Object.entries(EMP).map(([k, l]) => `<option value="${k}" ${k === (r.employment_status ?? "active") ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="leg-wide">Notas internas<textarea data-t="notes" rows="3" maxlength="5000" ${dir() ? "" : "disabled"}>${esc(r.notes ?? "")}</textarea></label>
      </div>${dir() ? '<button class="primary" id="td-save">Guardar</button>' : ""}</div>`;
  }
  function bindPersonal(u) {
    const b = $("#td-save"); if (!b) return;
    b.onclick = () => run(async () => {
      const row = { user_id: u.id };
      $$("[data-t]").forEach((i) => (row[i.dataset.t] = i.value.trim() || null));
      row.employment_status ??= "active";
      if (row.dni) row.dni = row.dni.replace(/\D/g, "");
      if (row.dni && !/^\d{6,9}$/.test(row.dni)) return toast("El DNI tiene que tener entre 6 y 9 números.", true);
      check(await sb.from("staff_records").upsert(row, { onConflict: "user_id" }));
      toast("Guardado"); rerender();
    });
  }

  // Cursos asignados: cada uno abre la lista de alumnos en Evaluación y seguimiento, con botón para volver.
  function cursos(u, d) {
    return card("Cursos asignados", d.courses.length ? `<div class="leg-courses">${d.courses.map((c) => `<button class="leg-course" data-course="${esc(c.course_id)}" data-dept="${esc(c.department)}">
        <b>${esc(c.name ?? c.course_id)}</b><span class="hint">${DEPT[c.department] ?? ""} · ${c.can_edit ? "edición" : "solo lectura"} · desde ${fdate(c.since)}</span></button>`).join("")}</div>
        <p class="hint">Tocá un curso para ver sus alumnos en Evaluación y seguimiento.</p>` : '<p class="hint">No tiene cursos asignados.</p>');
  }
  async function openCourseFrom(u, courseId, dept) {
    const who = name(u, cache.recs[u.id]), self = T.self;
    await enterEvaluaciones(dept === "es" ? "es" : "en");
    if (!S.courses.some((c) => c.id === courseId)) return toast("No tenés acceso a ese curso.", true);
    await openCourse(courseId, "alumnos");
    const bar = $("#leg-return");
    bar.innerHTML = `<button>← Volver al legajo${self ? "" : " de " + esc(who)}</button>`;
    bar.hidden = false;
    $("button", bar).onclick = () => {
      bar.hidden = true;
      if (self) window.LEGDOC.enterSelf();
      else { T.who = "doc"; T.id = u.id; T.sec = 1; window.NXNAV?.navigate("f:fam"); }
    };
  }

  function actividad(d) {
    const days = [...new Set(d.activity.map((a) => a.day))];
    const tot = d.activity.reduce((n, a) => n + a.total, 0);
    return card("Actividad diaria <span class=\"hint\">· últimos 90 días, según el registro de cambios</span>",
      kpis([[days.length, "días con actividad"], [tot, "cambios"], [days[0] ? fdate(days[0]) : "—", "último día"]]) +
      table(["Día", "Sección", "#Altas", "#Cambios", "#Bajas"], d.activity.map((a) => `<tr${dir() ? ` class="clickable" data-act-day="${a.day}" data-act-tab="${esc(a.table_name)}" title="Ver el detalle"` : ""}><td>${fdate(a.day)}</td><td>${esc(AREA[a.table_name] ?? a.table_name)}</td><td class="num">${a.inserts}</td><td class="num">${a.updates}</td><td class="num">${a.deletes}</td></tr>`), "Sin actividad registrada."));
  }

  // Detalle de una fila de Actividad (solo Dirección): los cambios de ese día y sección, como en el Registro de cambios.
  async function detalleActividad(u, day, tab) {
    const PAGE = 100;
    const m = document.createElement("div");
    m.className = "msg-modal";
    m.innerHTML = `<div class="msg-modal-box" style="width:min(960px,100%)"><div class="toolbar" style="justify-content:space-between;align-items:center">
      <h3 style="margin:0">${esc(AREA[tab] ?? tab)} · ${fdate(day)}</h3><button type="button" data-close>Cerrar</button></div>
      <div data-body><p class="hint">Cargando…</p></div></div>`;
    document.body.appendChild(m);
    m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) m.remove(); });
    const rows = [];
    const load = async () => {
      const got = check(await sb.rpc("audit_feed", { p_limit: PAGE, p_offset: rows.length, p_user: u.id, p_people_only: true, p_day: day, p_table: tab })) ?? [];
      rows.push(...got);
      $("[data-body]", m).innerHTML = rows.length ? `<div class="table-wrap"><table class="log-table">
          <thead><tr><th>Hora</th><th>Qué hizo</th><th>Detalle del cambio</th></tr></thead>
          <tbody>${rows.map((r) => `<tr><td class="name">${new Date(r.at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}</td>
            <td>${LOG_ACTION[r.action] ?? esc(r.action)} ${LOG_TABLE[r.table_name] ?? esc(AREA[r.table_name] ?? r.table_name)}${r.item ? `<br><b>${esc(r.item)}</b>` : ""}${r.place ? `<br><span class="hint">${esc(r.place)}</span>` : ""}</td>
            <td class="log-changes">${logChanges(r) || '<span class="hint">—</span>'}</td></tr>`).join("")}</tbody></table></div>
          ${got.length === PAGE ? `<div class="toolbar"><button type="button" data-more>Ver ${PAGE} cambios más</button></div>` : ""}`
        : `<div class="empty">Sin cambios registrados.</div>`;
      $("[data-more]", m)?.addEventListener("click", () => run(load));
    };
    await load();
  }

  function evaluaciones(d) {
    const by = {}; d.exams.forEach((e) => ((by[e.subject] ??= []).push(e)));
    return card("Evaluaciones tomadas y cargadas", kpis([[d.exams.length, "evaluaciones"], [d.exams.filter((e) => e.scores > 0).length, "con notas cargadas"], [Object.keys(by).length, "materias"]]) +
        table(["Materia", "#Evaluaciones", "#Con notas", "Última"], Object.entries(by).sort().map(([s, l]) => `<tr><td>${esc(s)}</td><td class="num">${l.length}</td><td class="num">${l.filter((e) => e.scores > 0).length}</td><td>${fdate(l[0].date)}</td></tr>`), "No cargó evaluaciones.")) +
      card("Detalle por fecha", table(["Fecha", "Materia", "Curso", "Evaluación", "Trim.", "#Notas"], d.exams.map((e) => `<tr><td>${fdate(e.date)}</td><td>${esc(e.subject)}</td><td>${esc(e.course_id)}</td><td>${esc(e.name)}</td><td>${e.term}.º</td><td class="num">${e.scores}</td></tr>`), "Sin evaluaciones."));
  }

  function planificaciones(d) {
    const n = (k) => d.plans.filter((p) => p.state === k).length;
    return card("Planificaciones", `<p class="hint">Fecha límite de cada semana: miércoles de la semana anterior. Cuenta las semanas de los grados donde edita; la hora de entrega la pone el servidor.</p>` +
      kpis([[n("on_time"), "en término", "ok"], [n("late"), "fuera de término", "warn"], [n("overdue"), "vencidas sin entregar", "alert"], [n("pending"), "por entregar"]]) +
      table(["Semana del", "Grado", "Unidad", "Límite", "Entregada", "Estado", "Revisión"], d.plans.map((p) => `<tr><td>${fdate(p.week_start)}</td><td>${DEPT[p.department]} ${p.grade}</td><td>${esc(p.unit)} · sem. ${p.week}</td><td>${fdate(p.deadline)}</td><td>${fdt(p.submitted_at)}</td>
        <td><span class="chip ${PLAN[p.state][1]}">${PLAN[p.state][0]}</span></td><td>${esc((typeof LOG_VALUE !== "undefined" ? LOG_VALUE[p.review_status] : null) ?? p.review_status)}</td></tr>`), "Sin planificaciones."));
  }

  function actos(d) {
    return card("Actos donde es responsable", table(["Fecha", "Acto", "Responsabilidad", "Estado"], d.acts.map((a) => `<tr><td>${fdate(a.date)}${a.date !== a.act_date ? `<br><span class="hint">acto: ${fdate(a.act_date)}</span>` : ""}</td><td>${esc(a.act)}</td>
      <td>${a.kind === "task" ? `Tarea: ${esc(a.task)} ${a.done ? '<span class="chip ok">hecha</span>' : '<span class="chip">pendiente</span>'}` : "Responsable del acto"}</td><td>${ACT[a.status] ?? esc(a.status)}</td></tr>`), "No fue asignado a ningún acto."));
  }

  // Documentos institucionales: Dirección carga y borra; el docente ve los suyos. Se abren en otra pestaña.
  const DOCS = "legajos-docentes";
  let docs = [];
  const docsFor = (u) => sb.from("staff_documents").select("*").eq("user_id", u.id).order("created_at", { ascending: false });
  async function documentos(u, pre) {
    docs = check(await (pre ?? docsFor(u))) ?? [];
    return card("Documentos institucionales", (dir() ? `<div class="toolbar"><label>Nombre del documento <input id="td-dtitle" maxlength="200" placeholder="Opcional. Ej.: Contrato 2027"></label>
        <label>Archivos (PDF, JPG o PNG, hasta 10 MB cada uno) <input type="file" id="td-dfile" accept=".pdf,.jpg,.jpeg,.png" multiple></label><button class="primary" id="td-dup">Subir</button></div>` : "") +
      table(["Documento", "Archivo", "Cargado", ""], docs.map((d) => `<tr><td>${esc(d.title)}</td><td>${esc(d.file_name)}</td><td>${new Date(d.created_at).toLocaleDateString("es-AR")}</td>
        <td class="num" style="white-space:nowrap"><button data-dopen="${d.id}">Ver</button>${dir() ? ` <button class="danger" data-ddel="${d.id}">Borrar</button>` : ""}</td></tr>`), "Sin documentos cargados."));
  }
  function bindDocumentos(u) {
    $("#td-dup")?.addEventListener("click", () => run(async () => {
      const files = [...$("#td-dfile").files];
      if (!files.length) return toast("Elegí uno o más archivos.", true);
      const ext = (f) => f.name.split(".").pop().toLowerCase();
      const bad = files.filter((f) => !["pdf", "jpg", "jpeg", "png"].includes(ext(f)) || f.size > 10485760);
      if (bad.length) return toast(`Solo PDF, JPG o PNG de hasta 10 MB. Revisá: ${bad.map((f) => f.name).join(", ")}`, true);
      // Con un solo archivo se usa el nombre escrito; con varios, el nombre de cada archivo (antepuesto el escrito, si hay).
      const typed = $("#td-dtitle").value.trim();
      const base = (f) => f.name.replace(/\.[^.]+$/, "");
      $("#td-dup").disabled = true;
      let ok = 0;
      try {
        for (const f of files) {
          const title = files.length === 1 ? typed || base(f) : typed ? `${typed} · ${base(f)}` : base(f);
          const path = `d/${u.id}/${crypto.randomUUID()}.${ext(f)}`;
          check(await sb.storage.from(DOCS).upload(path, f));
          const res = await sb.from("staff_documents").insert({ user_id: u.id, title: title.slice(0, 200), path, file_name: f.name.slice(-200) });
          if (res.error) await sb.storage.from(DOCS).remove([path]);
          check(res); ok++;
        }
      } finally {
        if (ok) toast(ok === 1 ? "Documento cargado" : `${ok} documentos cargados`);
        rerender();
      }
    }));
    $$("[data-dopen]").forEach((b) => (b.onclick = () => {
      const d = docs.find((x) => x.id === b.dataset.dopen);
      const w = window.open("", "_blank"); // se abre ya, con el clic, para que el navegador no la bloquee
      run(async () => {
        const r = await sb.storage.from(DOCS).createSignedUrl(d.path, 60);
        if (r.error) w?.close();
        const { signedUrl } = check(r);
        if (w) w.location = signedUrl; else window.open(signedUrl, "_blank", "noopener");
      });
    }));
    $$("[data-ddel]").forEach((b) => (b.onclick = () => run(async () => {
      const d = docs.find((x) => x.id === b.dataset.ddel);
      if (!confirm(`¿Borrar "${d.title}"? No se puede deshacer.`)) return;
      check(await sb.from("staff_documents").delete().eq("id", d.id));
      check(await sb.storage.from(DOCS).remove([d.path])); rerender();
    })));
  }

  // ---------- un legajo ----------
  // El legajo se guarda un minuto por docente: cambiar de pestaña no lo vuelve a pedir.
  let legCache = { id: null, at: 0, d: null };
  async function detail() {
    // El legajo y los documentos se piden a la vez que la lista de docentes (si hace falta).
    const fresh = legCache.id === T.id && Date.now() - legCache.at < 60000;
    const legP = fresh ? Promise.resolve({ data: legCache.d, error: null }) : sb.rpc("staff_legajo", { p_user: T.id });
    const docsP = T.sec === 6 && T.id ? docsFor({ id: T.id }) : null;
    if (!cache || (!T.self && cache.self)) await load();
    const u = cache.users.find((x) => x.id === T.id);
    if (!u) { T.id = null; return list(); }
    const r = cache.recs[u.id] ?? {};
    const d = check(await legP);
    if (!fresh) legCache = { id: u.id, at: Date.now(), d };
    const back = !T.self && T.backStudent && X().famData.all.find((s) => s.id === T.backStudent);
    const n = (k) => d.plans.filter((p) => p.state === k).length;
    box().innerHTML = `
      <p>${T.self ? "" : '<button id="td-back">← Todos los docentes</button>'}${back ? ` <button id="td-back-st">← Volver al legajo de ${esc(back.full_name)}</button>` : ""}</p>
      <div class="panel"><div class="leg-head"><span class="leg-av">${esc(initials(name(u, r)))}</span>
        <div><h2>${esc(name(u, r))}</h2><span class="hint">DNI ${esc(r.dni ?? "sin cargar")} · ${esc(roleLabelOf(u) ?? "")}${r.position ? " · " + esc(r.position) : ""}${r.hire_date ? " · ingreso " + fdate(r.hire_date) : ""}</span></div>
        <span class="spacer"></span><span class="chip">${EMP[r.employment_status ?? "active"]}</span>${u.active ? "" : ' <span class="chip warn">sin acceso</span>'}</div>
        <div class="leg-head" style="margin-top:.8rem">${bar(pct(r))}</div></div>
      <div class="leg-secs">${[0, 1, 7, 2, 3, 4, 5, 6].map((i) => `<button data-tsec="${i}" class="${i === T.sec ? "on" : ""}">${SECS[i]}</button>`).join("")}</div>
      <div class="leg-layout"><div id="td-body"></div><aside>
        <div class="panel"><h2>Resumen</h2>
          <p><b>${d.courses.length}</b> cursos asignados</p><p><b>${d.exams.length}</b> evaluaciones cargadas</p>
          <p>Planificaciones: <b>${n("on_time")}</b> en término · <b>${n("late")}</b> fuera · <b>${n("overdue")}</b> vencidas</p>
          <p><b>${d.acts.length}</b> responsabilidades en actos</p>
          <p><b>${new Set(d.activity.map((a) => a.day)).size}</b> días con actividad (90 días)</p></div>
        <div class="panel"><h2>Cursos</h2>${d.courses.map((c) => `<span class="chip ${c.can_edit ? "edit" : ""}">${c.department === "es" ? "Cast. " : ""}${esc(c.course_id)}</span>`).join(" ") || '<p class="hint">Ninguno</p>'}
          <p><button class="link" data-tsec="1">Ver cursos</button></p></div>
      </aside></div>`;
    $("#td-back")?.addEventListener("click", () => { T.id = null; T.backStudent = null; X().renderFam(); });
    $("#td-back-st")?.addEventListener("click", () => { const sid = T.backStudent; T.who = "alu"; T.id = null; T.backStudent = null; X().F.famStudent = sid; X().renderFam(); });
    $$("[data-tsec]").forEach((b) => (b.onclick = () => { T.sec = Number(b.dataset.tsec); rerender(); }));
    const body = $("#td-body");
    body.innerHTML = await [() => personal(u, r), () => cursos(u, d), () => actividad(d), () => evaluaciones(d), () => planificaciones(d), () => actos(d), () => documentos(u, docsP), () => mensajesShell()][T.sec]();
    if (T.sec === 0) bindPersonal(u);
    if (T.sec === 6) bindDocumentos(u);
    if (T.sec === 7) bindMensajes(u);
    if (T.sec === 2 && dir()) $$("[data-act-day]", body).forEach((tr) => (tr.onclick = () => run(() => detalleActividad(u, tr.dataset.actDay, tr.dataset.actTab))));
    $$("[data-course]", body).forEach((b) => (b.onclick = () => run(() => openCourseFrom(u, b.dataset.course, b.dataset.dept))));
  }

  // ---------- Mensajes: conversaciones en las que participa el docente (migración 078) ----------
  const mensajesShell = () => card("Mensajes", `<p class="hint">Mensajes de las conversaciones en las que participa (como autor o integrante). Se buscan por asunto, familia, alumno, autor o texto.</p>
    <p><input id="tm-q" type="search" placeholder="Buscar un mensaje…" value="${esc(T.mq ?? "")}" style="width:100%;max-width:28rem"></p><div id="tm-list"><p class="hint">Cargando…</p></div>`);
  function bindMensajes(u) {
    let off = 0, rows = [], timer = null;
    const hi = (t) => { const q = (T.mq ?? "").trim(); const e = esc(t ?? ""); if (!q) return e;
      return e.replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `<mark>${m}</mark>`); };
    const draw = (total) => {
      $("#tm-list").innerHTML = `<p class="hint">${total} mensaje${total === 1 ? "" : "s"}${T.mq ? " encontrados" : ""}</p>` + table(["Fecha", "Tipo", "Asunto", "Familia / alumno", "Autor", "Mensaje"],
        rows.map((m) => `<tr class="clickable" data-open-conv="${m.conversation_id}" title="Abrir en Mensajes"><td>${fdt(m.fecha)}</td><td>${esc(m.tipo)}</td><td>${hi(m.asunto)}</td><td>${hi(m.familia ?? "")}${m.alumno ? "<br><span class=hint>" + hi(m.alumno) + "</span>" : ""}</td>
          <td>${m.propio ? "<b>" + hi(m.autor) + "</b>" : hi(m.autor)}</td><td style="white-space:pre-wrap;max-width:32rem">${hi(String(m.mensaje ?? "").slice(0, 600))}</td></tr>`),
        T.mq ? "Ningún mensaje coincide con la búsqueda." : "No participa en ninguna conversación.")
        + (rows.length < total ? '<p><button id="tm-more">Ver 50 más</button></p>' : "");
      $("#tm-more")?.addEventListener("click", () => run(() => load(true)));
      $$("[data-open-conv]").forEach((tr) => (tr.onclick = () => abrirEnMensajes(u, tr.dataset.openConv)));
    };
    const load = async (more) => {
      off = more ? off + 50 : 0;
      const r = check(await sb.schema("familias").rpc("staff_messages", { p_user: u.id, p_q: T.mq || null, p_limit: 50, p_offset: off })) ?? [];
      rows = more ? rows.concat(r) : r; draw(Number(r[0]?.total ?? (more ? rows.length : 0)));
    };
    $("#tm-q").oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { T.mq = e.target.value; run(() => load(false)); }, 350); };
    run(() => load(false));
  }

  // Abre la conversación en Mensajes y deja un botón flotante para volver a este legajo, en la misma pestaña.
  function abrirEnMensajes(u, conv) {
    const back = { id: u.id, self: T.self, name: name(u, cache?.recs?.[u.id]) };
    window.NXNAV.navigate("mensajes", { conv });
    $("#td-return")?.remove();
    const b = document.createElement("div");
    b.id = "td-return";
    b.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:60;display:flex;gap:.4rem;background:#fff;border:1px solid var(--line);border-radius:999px;padding:.35rem .5rem;box-shadow:0 6px 20px rgba(0,0,0,.18)";
    b.innerHTML = `<button class="primary" id="td-return-go">← Volver al legajo de ${esc(back.name)}</button><button id="td-return-x" title="Quitar">✕</button>`;
    document.body.append(b);
    $("#td-return-x").onclick = () => b.remove();
    $("#td-return-go").onclick = () => {
      b.remove(); T.sec = 7;
      if (back.self) return window.LEGDOC.enterSelf(true);
      T.who = "doc"; T.id = back.id; T.self = false; T.backStudent = null; legCache = { id: null, at: 0, d: null };
      window.NXNAV.navigate("f:fam");
    };
  }

  // Panel "Docentes del curso" en el legajo del alumno (lo llama legajos.js).
  async function studentPanel(s) {
    const rows = check(await sb.rpc("course_teachers", { p_course: s.course_id })) ?? [];
    const backT = T.backTeacher && cache?.users.find((u) => u.id === T.backTeacher);
    return `<div class="panel"><h2>Docentes del curso</h2>${rows.map((t) => `<p>${dir() ? `<button class="link" data-open-teacher="${t.user_id}">${esc(t.full_name || shownUser(t.email))}</button>` : esc(t.full_name || shownUser(t.email))}<br><span class="hint">${DEPT[t.department] ?? ""}${t.can_edit ? "" : " · solo lectura"}</span></p>`).join("") || '<p class="hint">Sin docentes asignados.</p>'}
      ${backT ? `<p><button data-open-teacher="${backT.id}">← Volver al legajo de ${esc(name(backT, cache.recs[backT.id]))}</button></p>` : ""}</div>`;
  }
  function bindStudentPanel(s) {
    $$("[data-open-teacher]").forEach((b) => (b.onclick = () => { T.backTeacher = null; openTeacher(b.dataset.openTeacher, s.id); }));
  }

  window.LEGDOC = {
    active: () => dir() && T.who === "doc",
    switcher, bindSwitch, studentPanel, bindStudentPanel,
    // Atajo "Docentes" del menú: abre la lista de legajos docentes.
    toTeachers() { T.who = "doc"; if (T.openNext) T.sec = 0; T.id = T.openNext ?? null; T.openNext = null; T.self = false; T.backStudent = null; if (window.FAMX) window.FAMX.F.famStudent = null; },
    async render() { T.self = false; await X().allStudents(); return T.id ? detail() : list(); },
    // Pantalla "Mi legajo": cada docente ve el suyo, sin editar.
    async enterSelf(keepSec = false) {
      if (!keepSec || !T.self) T.sec = 0;
      T.self = true; T.id = S.user.id;
      show("leg"); paintWho();
      const recs = check(await sb.from("staff_records").select("*").eq("user_id", S.user.id)) ?? [];
      cache = { self: true, users: [S.profile], access: [], recs: Object.fromEntries(recs.map((r) => [r.user_id, r])) };
      await run(detail);
    },
    reset() { T.who = "alu"; T.id = null; T.backStudent = null; T.backTeacher = null; },
    // Desde Mensajes (ficha de la persona): abre el legajo docente. Solo Dirección.
    async open(id) { if (!dir()) return; T.openNext = id; await window.NXNAV.navigate("docentes"); },
    canOpen: () => dir(),
  };
})();
