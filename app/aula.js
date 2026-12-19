/* Nexo – Aula virtual (migración 089). Tarjeta propia del inicio, pestaña "Aula" del portal de familias y
 * pantalla única de los alumnos de 6.º grado y de Secundaria (rol alumno).
 * Un aula = una materia de un curso. El docente publica Material, Tarea o Evaluación (texto, links, adjuntos,
 * destinatarios, fecha de publicación y de entrega, comentarios, calificable). El alumno (o su familia) entrega;
 * el docente corrige con nota y devolución o la devuelve para rehacer. La nota de lo calificable pasa a
 * Evaluación y Seguimiento. Dirección crea los usuarios de los alumnos de 6.º grado y de Secundaria.
 * Los permisos los controla la base (funciones aula_*). */
"use strict";
(function () {
  const BUCKET = "aula";
  const MAX_MB = 20, MAX_FILES = 10;
  const KIND = { material: "Material", tarea: "Tarea", evaluacion: "Evaluación" };
  const STAGE = { jardin: "Jardín", primaria: "Primaria", secundaria: "Secundaria" };
  const ST = { pendiente: "Sin entregar", entregada: "Entregada", devuelta: "Devuelta para rehacer", corregida: "Corregida" };
  const A = { mode: "staff", host: null, classes: [], key: null, student: null, filter: "todo", tab: "aula", items: [], me: null, accCourse: null };
  const role = () => S.profile?.role;
  const staff = () => A.mode === "staff";
  const keyOf = (c) => `${c.student_id ?? ""}|${c.course_id}|${c.subject_id}`;
  const cur = () => A.classes.find((c) => keyOf(c) === A.key) ?? null;
  const when = (t) => t ? new Date(t).toLocaleString("es-AR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const day = (t) => t ? new Date(t).toLocaleDateString("es-AR", { day: "numeric", month: "short" }) : "";
  const size = (b) => b > 1048576 ? (b / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
  // En Castellano los cursos se llaman "Primaria 1A" / "Secundaria 1A" (042); en Inglés, "Junior 1A" / "Senior 1A".
  const courseName = (c) => c.department === "es" && ["primaria", "secundaria"].includes(c.stage) ? `${STAGE[c.stage]} ${c.course_id.slice(1)}` : c.course_name;
  const localInput = (t) => { if (!t) return ""; const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const ICO = {
    material: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h5"/>',
    tarea: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1h11"/>',
    evaluacion: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    star: '<path d="M12 4l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.4 7.2 18.9l.9-5.4L4.2 9.7l5.4-.8z"/>',
    clip: '<path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    chat: '<path d="M4 5h16v11H8l-4 4z"/>',
    curso: '<path d="M3 9l9-5 9 5-9 5z"/><path d="M7 11v5c3 2 7 2 10 0v-5"/>',
  };
  const ic = (k, cls = "") => `<svg viewBox="0 0 24 24" class="au-ic ${cls}" aria-hidden="true">${ICO[k]}</svg>`;
  // Texto con links que se pueden tocar (YouTube, Drive…).
  const rich = (t) => {
    const links = [];
    let h = esc(t ?? "").replace(/(https?:\/\/[^\s<]+)/g, (u) => { links.push(`<a href="${u}" target="_blank" rel="noopener">${u}</a>`); return `\u0000${links.length - 1}\u0000`; });
    return h.replace(/\u0000(\d+)\u0000/g, (_, i) => links[i]).replace(/\n/g, "<br>");
  };

  function modal(html, wide) {
    const m = document.createElement("div");
    m.className = "msg-modal";
    m.innerHTML = `<div class="msg-modal-box au-modal ${wide ? "au-wide" : ""}">${html}</div>`;
    document.body.appendChild(m);
    m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) m.remove(); });
    return m;
  }

  // ---------- archivos ----------
  // Fotos: se achican antes de subir (lado mayor 2000 px, JPEG). Si el navegador no puede leerla, va la original.
  async function shrink(f) {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(f.type) || f.size < 1.2 * 1048576) return f;
    try {
      const bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
      const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
      if (!blob || blob.size >= f.size) return f;
      return new File([blob], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
    } catch { return f; }
  }
  // Botón "Tomar foto": solo en pantallas táctiles; abre la cámara trasera.
  const TOUCH = matchMedia("(pointer: coarse)").matches;
  const camBtn = (id) => TOUCH ? `<button type="button" class="au-cam" id="${id}">${ic("camera")} Tomar foto</button><input type="file" id="${id}-in" accept="image/*" capture="environment" hidden>` : "";
  let shot = 0;
  function wireCam(root, id, tr) {
    const b = $("#" + id, root); if (!b) return;
    const inp = $("#" + id + "-in", root);
    b.onclick = () => inp.click();
    inp.onchange = async (e) => {
      const d = new Date(), p2 = (n) => String(n).padStart(2, "0");
      const stamp = `${p2(d.getDate())}-${p2(d.getMonth() + 1)} ${p2(d.getHours())}.${p2(d.getMinutes())}`;
      const list = await Promise.all([...e.target.files].map(shrink));
      tr.add(list.map((f) => new File([f], `Foto ${++shot} - ${stamp}.${f.type === "image/jpeg" ? "jpg" : (f.name.split(".").pop() || "jpg").toLowerCase()}`, { type: f.type })));
      e.target.value = "";
    };
  }
  async function upload(files) {
    const out = [];
    for (const f0 of files) {
      const f = await shrink(f0);
      const safe = f.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.\-]+/g, "_").slice(-80);
      const path = `u/${S.user.id}/${crypto.randomUUID()}-${safe}`;
      const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type || "application/octet-stream" });
      if (error) throw new Error(`${f.name}: ${error.message}`);
      out.push({ path, name: f.name, type: f.type, size: f.size });
    }
    return out;
  }
  // Bandeja de adjuntos: los ya subidos (del contenido o la entrega) y los nuevos del equipo.
  function tray(el, existing = []) {
    const keep = [...existing], add = [];
    const paint = () => {
      el.innerHTML = [...keep.map((a, i) => ["k", i, a.name, a.size]), ...add.map((f, i) => ["n", i, f.name, f.size])]
        .map(([t, i, n, s]) => `<span class="au-chip">${ic("clip")}${esc(n)}${s ? ` <small>${size(s)}</small>` : ""}<button type="button" data-rm="${t}${i}" title="Quitar">×</button></span>`).join("");
      $$("[data-rm]", el).forEach((b) => (b.onclick = () => { const t = b.dataset.rm[0], i = Number(b.dataset.rm.slice(1)); (t === "k" ? keep : add).splice(i, 1); paint(); }));
    };
    paint();
    return {
      add(list) {
        for (const f of list) {
          if (f.size > MAX_MB * 1048576) { toast(`${f.name}: el máximo es ${MAX_MB} MB. Para archivos más grandes, compartilo desde Drive y pegá el link.`, true); continue; }
          if (keep.length + add.length >= MAX_FILES) { toast(`Máximo ${MAX_FILES} archivos.`, true); break; }
          add.push(f);
        }
        paint();
      },
      async done() { return [...keep, ...(await upload(add))]; },
      count: () => keep.length + add.length,
    };
  }
  async function openFile(path) {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 300);
    if (error) return toast("No se pudo abrir el archivo.", true);
    window.open(data.signedUrl, "_blank");
  }
  const files = (list) => (list ?? []).length ? `<div class="au-files">${list.map((a) => `<button type="button" class="au-file" data-file="${esc(a.path)}">${ic("clip")}<span>${esc(a.name)}</span>${a.size ? `<small>${size(a.size)}</small>` : ""}</button>`).join("")}</div>` : "";
  document.addEventListener("click", (e) => { const b = e.target.closest(".au-file[data-file]"); if (b) openFile(b.dataset.file); });

  // ---------- entrada ----------
  async function loadClasses() {
    A.classes = check(await sb.rpc("aula_classes")) ?? [];
    if (!A.classes.some((c) => keyOf(c) === A.key)) {
      const mine = A.student ? A.classes.filter((c) => c.student_id === A.student) : A.classes;
      const first = mine.find((c) => c.can_edit && Number(c.items)) ?? mine.find((c) => Number(c.pending)) ?? mine.find((c) => Number(c.items)) ?? mine.find((c) => c.can_edit) ?? mine[0];
      A.key = first ? keyOf(first) : null;
    }
    if (staff() && role() !== "direccion") A.codeCourses ??= check(await sb.rpc("aula_code_courses")) ?? [];
    if (!staff()) A.student = cur()?.student_id ?? A.classes[0]?.student_id ?? null;
  }
  // Personal del colegio: tarjeta del inicio.
  async function enter() {
    A.mode = "staff"; A.host = () => $("#aula-main");
    show("aula"); paintWho(); window.scrollTo(0, 0);
    $("#aula-back").hidden = false;
    await run(async () => { await loadClasses(); render(); });
  }
  // Alumno de 6.º grado o de Secundaria: su única pantalla.
  async function enterStudent() {
    A.mode = "student"; A.host = () => $("#aula-main");
    show("aula");
    $("#aula-back").hidden = true;
    $("#aula-who-name").textContent = S.profile?.full_name || shownUser(S.profile?.email);
    $("#aula-who-role").textContent = "Alumno";
    await run(async () => {
      A.me = check(await sb.rpc("aula_me"));
      if (!A.me.on) return ($("#aula-main").innerHTML = `<div class="au-empty"><h2>Aula virtual</h2><p>El aula virtual no está disponible por el momento.</p></div>`);
      if (!A.me.students.length) return ($("#aula-main").innerHTML = `<div class="au-empty"><h2>Hola</h2><p>Tu usuario todavía no está vinculado a un alumno. Avisale al colegio.</p></div>`);
      await loadClasses(); render();
    });
  }
  // Familia: pestaña "Aula" del portal.
  async function renderPortal(host) {
    A.mode = "family"; A.host = () => host;
    await loadClasses(); render();
    familyBox(host).catch(() => {});
  }

  function render() {
    const h = A.host();
    if (!h) return;
    const accTab = role() === "direccion" || A.codeCourses?.length;
    const tabs = staff() ? `<nav class="au-tabs"><button data-atab="aula" class="${A.tab === "aula" ? "on" : ""}">Aulas</button>${accTab ? `<button data-atab="cuentas" class="${A.tab === "cuentas" ? "on" : ""}">Usuarios de alumnos</button>` : ""}<button data-atab="ayuda" class="${A.tab === "ayuda" ? "on" : ""}">Ayuda</button></nav>` : "";
    if (staff() && A.tab === "ayuda") { h.innerHTML = tabs + ayuda(); bindTabs(h); return; }
    if (staff() && A.tab === "cuentas") { h.innerHTML = tabs + `<div id="au-acc"></div>`; bindTabs(h); return run(cuentas); }
    if (!A.classes.length) {
      h.innerHTML = tabs + `<div class="au-empty"><h2>Aula virtual</h2><p>${staff() ? "Todavía no tenés materias asignadas. Dirección te asigna los cursos en Usuarios y roles." : "Todavía no hay materias para mostrar."}</p></div>`;
      return bindTabs(h);
    }
    const c = cur();
    const kids = [...new Map(A.classes.filter((x) => x.student_id).map((x) => [x.student_id, x])).values()];
    const list = staff() ? A.classes : A.classes.filter((x) => x.student_id === A.student);
    // Idioma: Inglés o Castellano. Arranca en el del perfil; se cambia a mano.
    const langs = [...new Set(list.map((x) => (x.department === "es" ? "es" : "en")))];
    if (c) A.lang = c.department === "es" ? "es" : "en";
    if (!A.lang || !langs.includes(A.lang)) { const p = window.profileDept?.() === "es" ? "es" : "en"; A.lang = langs.includes(p) ? p : langs[0]; }
    const inLang = list.filter((x) => (x.department === "es" ? "es" : "en") === A.lang);
    const nm = (x) => courseName({ ...x, department: A.lang });
    const courses = [...new Map(inLang.map((x) => [x.course_id, x])).values()];
    const cid = c && inLang.some((x) => x.course_id === c.course_id) ? c.course_id : courses[0]?.course_id;
    const subj = inLang.filter((x) => x.course_id === cid);
    const n = (x) => Number(staff() ? x.to_grade : x.pending) || 0;
    const nCourse = (id) => inLang.filter((x) => x.course_id === id).reduce((a, x) => a + n(x), 0);
    const badge = (v, t) => v ? `<em class="au-badge" title="${t}">${v}</em>` : "";
    const bt = staff() ? "Entregas por corregir" : "Para entregar";
    const rec = staff() ? recents().map((k) => list.find((x) => keyOf(x) === k)).filter((x) => x && keyOf(x) !== A.key).slice(0, 3) : [];
    const mineC = courses.filter((x) => inLang.some((y) => y.course_id === x.course_id && y.can_edit));
    const others = courses.filter((x) => !mineC.includes(x));
    const byStage = {}; others.forEach((x) => (byStage[x.stage] ??= []).push(x));
    const opt = (x, short) => `<button class="au-copt ${x.course_id === cid ? "on" : ""} ${short ? "sh" : ""}" data-course="${esc(x.course_id)}" data-q="${esc(nm(x).toLowerCase())}">${esc(short ? nm(x).replace(/^\S+\s/, "") : nm(x))}${badge(nCourse(x.course_id), bt)}</button>`;
    const curC = courses.find((x) => x.course_id === cid);
    h.innerHTML = `${tabs}
      ${kids.length > 1 ? `<div class="au-kids">${kids.map((k) => `<button data-kid="${k.student_id}" class="${k.student_id === A.student ? "on" : ""}">${esc(k.student_name)}</button>`).join("")}</div>` : ""}
      <div class="au-bar">
        ${staff() && courses.length > 1 ? `<div class="au-csel"><button class="au-cbtn" id="au-cbtn" aria-haspopup="true">${ic("curso")}<span><small>Curso</small><b>${esc(curC ? nm(curC) : "")}</b></span>${badge(nCourse(cid), bt)}<i class="au-chev">▾</i></button>
          <div class="au-cpop" id="au-cpop" hidden><input type="search" id="au-cq" placeholder="Buscar curso" autocomplete="off">
            ${mineC.length ? `<div class="au-cgl">Mis cursos</div><div class="au-clist">${mineC.map((x) => opt(x)).join("")}</div>` : ""}
            ${Object.entries(byStage).map(([st, xs]) => `<div class="au-cgl">${esc(STAGE[st] ?? st)}</div><div class="au-cgrid">${xs.map((x) => opt(x, true)).join("")}</div>`).join("")}
          </div></div>` : curC ? `<div class="au-cname">${esc(nm(curC))}</div>` : ""}
        ${langs.length > 1 ? `<div class="au-lang">${["en", "es"].map((l) => `<button data-lang="${l}" class="${A.lang === l ? "on" : ""}">${l === "en" ? "Inglés" : "Castellano"}</button>`).join("")}</div>` : ""}
        ${rec.length ? `<div class="au-rec"><span>Recientes:</span>${rec.map((x) => `<button data-cls="${esc(keyOf(x))}">${esc(courseName(x))} · ${esc(x.subject_name)}</button>`).join("")}</div>` : ""}
        ${!staff() ? `<button class="au-pend-btn" id="au-pend">${ic("tarea")} Pendientes de entrega <em id="au-pend-n"></em></button>` : ""}
      </div>
      <nav class="au-subj">${subj.map((x) => `<button class="au-cls ${keyOf(x) === A.key ? "on" : ""}" data-cls="${esc(keyOf(x))}">${esc(x.subject_name)}${badge(n(x), bt)}</button>`).join("")}</nav>
      <section class="au-main" id="au-list"></section>`;
    bindTabs(h);
    const go = (k) => { A.key = k; A.filter = "todo"; if (staff()) remember(k); render(); };
    const pick = (x) => go(keyOf(x));
    $$("[data-kid]", h).forEach((b) => (b.onclick = () => { A.student = b.dataset.kid; const f = A.classes.find((x) => x.student_id === A.student); A.key = f ? keyOf(f) : null; A.lang = null; render(); }));
    $$("[data-cls]", h).forEach((b) => (b.onclick = () => go(b.dataset.cls)));
    $$("[data-lang]", h).forEach((b) => (b.onclick = () => {
      if (b.dataset.lang === A.lang) return;
      const same = list.filter((x) => (x.department === "es" ? "es" : "en") === b.dataset.lang);
      const t = same.find((x) => x.course_id === cid && x.can_edit) ?? same.find((x) => x.course_id === cid) ?? same.find((x) => x.can_edit) ?? same[0];
      if (t) pick(t);
    }));
    $$("[data-course]", h).forEach((b) => (b.onclick = () => { const xs = inLang.filter((x) => x.course_id === b.dataset.course); pick(xs.find((x) => x.can_edit && n(x)) ?? xs.find((x) => x.can_edit) ?? xs.find((x) => n(x)) ?? xs[0]); }));
    const cb = $("#au-cbtn", h);
    if (cb) {
      const pop = $("#au-cpop", h), q = $("#au-cq", h);
      cb.onclick = (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; if (!pop.hidden) { q.value = ""; q.oninput(); q.focus(); } };
      pop.onclick = (e) => e.stopPropagation();
      q.oninput = () => { const t = q.value.trim().toLowerCase(); $$("[data-course]", pop).forEach((b) => (b.hidden = t && !b.dataset.q.includes(t))); };
      q.onkeydown = (e) => { if (e.key === "Escape") pop.hidden = true; if (e.key === "Enter") $$("[data-course]", pop).find((b) => !b.hidden)?.click(); };
    }
    if (!staff()) {
      const t = list.reduce((s, x) => s + Number(x.pending || 0), 0);
      $("#au-pend-n").textContent = t || ""; $("#au-pend").onclick = () => run(pendientes);
    }
    if (c && !subj.includes(c) && subj[0]) { A.key = keyOf(subj[0]); return render(); }
    if (c) run(items);
  }
  const RK = () => "au-recent-" + (S.profile?.id ?? "");
  function recents() { try { return JSON.parse(localStorage.getItem(RK())) ?? []; } catch { return []; } }
  function remember(k) { try { localStorage.setItem(RK(), JSON.stringify([k, ...recents().filter((x) => x !== k)].slice(0, 5))); } catch {} }
  document.addEventListener("click", () => { const p = $("#au-cpop"); if (p) p.hidden = true; });
  // ---------- ayuda: el manual de uso ilustrado ----------
  function ayuda() {
    return `<div class="toolbar" style="margin:.8rem 0"><div><h2 style="margin:0">Manual de uso del Aula virtual</h2>
        <span class="hint">Paso a paso, con pantallas de ejemplo.</span></div><div class="spacer"></div>
        <a href="manual_aula.pdf" download="Manual Aula virtual.pdf"><button>Descargar PDF</button></a>
        <a href="manual_aula.html" target="_blank" rel="noopener"><button>Abrir en otra pestaña</button></a></div>
      <iframe src="manual_aula.html" title="Manual del Aula virtual" style="width:100%;height:calc(100vh - 260px);min-height:560px;border:1px solid var(--line);border-radius:12px;background:#e9ecef"></iframe>`;
  }
  function bindTabs(h) { $$("[data-atab]", h).forEach((b) => (b.onclick = () => { A.tab = b.dataset.atab; render(); })); }

  // ---------- contenidos de un aula ----------
  async function items() {
    const c = cur(), box = $("#au-list");
    A.items = check(await sb.rpc("aula_items_of", { p_course: c.course_id, p_subject: c.subject_id, p_student: staff() ? null : A.student })) ?? [];
    const F = { todo: "Todo", material: "Materiales", tarea: "Tareas", evaluacion: "Evaluaciones", fav: "Favoritos" };
    const shown = A.items.filter((i) => A.filter === "todo" || (A.filter === "fav" ? i.fav : i.kind === A.filter));
    box.innerHTML = `
      <div class="au-head">
        <div><h2>${esc(c.subject_name)}</h2><div class="au-muted">${esc(courseName(c))}${c.student_name && !staff() ? " · " + esc(c.student_name) : ""}</div></div>
        ${c.can_edit ? `<div class="au-new"><button class="primary" id="au-new">+ Contenido nuevo</button>
          <div class="au-menu" id="au-new-menu" hidden>${Object.entries(KIND).map(([k, l]) => `<button data-new="${k}">${ic(k)} ${l}</button>`).join("")}</div></div>` : ""}
      </div>
      <div class="au-filters">${Object.entries(F).map(([k, l]) => `<button data-f="${k}" class="${A.filter === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="au-items">${shown.map(card).join("") || `<p class="au-muted au-none">${A.items.length ? "No hay nada con este filtro." : c.can_edit ? "Todavía no publicaste nada en esta aula. Tocá “+ Contenido nuevo”." : "Todavía no hay nada publicado en esta materia."}</p>`}</div>`;
    $$("[data-f]", box).forEach((b) => (b.onclick = () => { A.filter = b.dataset.f; items(); }));
    const nb = $("#au-new"); if (nb) nb.onclick = (e) => { e.stopPropagation(); $("#au-new-menu").hidden = !$("#au-new-menu").hidden; };
    $$("[data-new]", box).forEach((b) => (b.onclick = () => { $("#au-new-menu").hidden = true; editor(null, b.dataset.new); }));
    $$("[data-open]", box).forEach((b) => (b.onclick = (e) => { if (e.target.closest("button[data-act]")) return; detail(A.items.find((i) => i.id === b.dataset.open)); }));
    $$("[data-act]", box).forEach((b) => (b.onclick = () => act(b.dataset.act, A.items.find((i) => i.id === b.dataset.id))));
  }
  document.addEventListener("click", (e) => { const m = $("#au-new-menu"); if (m && !m.hidden && !e.target.closest(".au-new")) m.hidden = true; });

  function card(i) {
    const m = i.mine;
    const late = i.due_at && new Date(i.due_at) < new Date();
    const tags = [];
    if (i.status === "borrador") tags.push(`<span class="au-tag gray">Borrador</span>`);
    else if (i.scheduled) tags.push(`<span class="au-tag gray">Se publica el ${esc(when(i.publish_at))}</span>`);
    if (i.recipients) tags.push(`<span class="au-tag">${i.recipients.length} alumno${i.recipients.length === 1 ? "" : "s"}</span>`);
    if (i.gradable) tags.push(`<span class="au-tag">Con nota · ${i.term}.º trim.</span>`);
    if (staff() && i.kind !== "material" && i.status === "publicado") tags.push(`<span class="au-tag ${i.to_grade ? "warn" : ""}">${i.submitted}/${i.targets} entregaron${i.to_grade ? ` · ${i.to_grade} por corregir` : ""}</span>`);
    if (!staff() && i.kind !== "material") {
      const s = m?.status ?? "pendiente";
      tags.push(`<span class="au-tag ${s === "corregida" ? "ok" : s === "pendiente" || s === "devuelta" ? (late ? "bad" : "warn") : ""}">${s === "corregida" && m.score != null ? "Nota " + fmt(m.score) : ST[s]}</span>`);
    }
    return `<article class="au-card k-${i.kind}" data-open="${i.id}" tabindex="0">
      <span class="au-kind">${ic(i.kind)}</span>
      <div class="au-body">
        <div class="au-title"><b>${esc(i.title)}</b><small>${KIND[i.kind]}</small></div>
        <div class="au-meta">${esc(i.author_name)} · ${esc(day(i.publish_at))}${i.due_at ? ` · <span class="${late ? "au-late" : ""}">Entrega: ${esc(when(i.due_at))}</span>` : ""}
          ${i.attachments.length ? ` · ${ic("clip")}${i.attachments.length}` : ""}${i.allow_comments ? ` · ${ic("chat")}${i.comments}` : ""}</div>
        ${tags.length ? `<div class="au-tags">${tags.join("")}</div>` : ""}
      </div>
      <div class="au-acts">
        <button data-act="fav" data-id="${i.id}" class="au-star ${i.fav ? "on" : ""}" title="${i.fav ? "Quitar de favoritos" : "Favorito"}">${ic("star")}</button>
        ${i.can_edit ? `<button data-act="edit" data-id="${i.id}" title="Editar">✎</button><button data-act="del" data-id="${i.id}" title="Borrar">🗑</button>` : ""}
      </div></article>`;
  }
  async function act(a, i) {
    if (a === "fav") return run(async () => { check(await sb.rpc("aula_toggle_fav", { p_id: i.id })); await items(); });
    if (a === "edit") return editor(i);
    if (a === "del") {
      if (!confirm(`¿Borrar “${i.title}”?${i.gradable ? "\nLas notas que ya pasaron a Evaluación y Seguimiento quedan ahí." : ""}`)) return;
      return run(async () => { check(await sb.rpc("aula_delete_item", { p_id: i.id })); toast("Borrado."); await refresh(); });
    }
  }
  async function refresh() { await loadClasses(); render(); }

  // ---------- crear / editar ----------
  async function editor(it, kind) {
    const c = cur();
    const students = check(await sb.from("students").select("id, full_name").eq("course_id", c.course_id).eq("active", true).order("full_name")) ?? [];
    const k0 = it?.kind ?? kind;
    const numeric = c.grading === "numeric";
    const live = it && it.status === "publicado" && !it.scheduled;
    const m = modal(`
      <h3>${it ? "Editar" : "Nuevo"} contenido · ${esc(c.subject_name)} ${esc(courseName(c))}</h3>
      <div class="au-seg">${Object.entries(KIND).map(([k, l]) => `<label ${it && k !== k0 ? 'class="au-off" title="El tipo no se cambia después de publicar"' : ""}><input type="radio" name="au-kind" value="${k}" ${k === k0 ? "checked" : ""} ${it && k !== k0 ? "disabled" : ""}><span>${ic(k)} ${l}</span></label>`).join("")}</div>
      <label class="au-f">Título<input id="ae-title" maxlength="200" value="${esc(it?.title ?? "")}"></label>
      <label class="au-f">Texto <small>Para videos o archivos grandes pegá el link (YouTube, Google Drive): se puede tocar.</small>
        <textarea id="ae-body" rows="7">${esc(it?.body ?? "")}</textarea></label>
      <div class="au-f">Adjuntos <small>Hasta ${MAX_FILES} archivos de ${MAX_MB} MB.</small>
        <div class="au-drop" id="ae-drop">${TOUCH ? "Adjuntá archivos:" : "Arrastrá archivos acá o"} <button type="button" class="link" id="ae-pick">elegilos</button><input type="file" id="ae-file" multiple hidden>${camBtn("ae-cam")}</div>
        <div class="au-tray" id="ae-tray"></div></div>
      <div class="au-f">Destinatarios
        <div class="au-row"><label><input type="radio" name="ae-to" value="all" ${!it?.recipients ? "checked" : ""}> Todo el curso</label>
        <label><input type="radio" name="ae-to" value="some" ${it?.recipients ? "checked" : ""}> Algunos alumnos</label></div>
        <div class="au-pick" id="ae-some" ${it?.recipients ? "" : "hidden"}>${students.map((s) => `<label><input type="checkbox" value="${s.id}" ${it?.recipients?.includes(s.id) ? "checked" : ""}> ${esc(s.full_name)}</label>`).join("")}</div></div>
      <div class="au-grid2">
        <label class="au-f">Publicación ${live ? `<small>Publicado el ${esc(when(it.publish_at))}</small><input type="datetime-local" disabled value="${localInput(it.publish_at)}">`
          : `<small>Vacío = ahora</small><input type="datetime-local" id="ae-pub" value="${it && it.scheduled ? localInput(it.publish_at) : ""}">`}</label>
        <label class="au-f" id="ae-due-l">Fecha de entrega <small>Opcional</small><input type="datetime-local" id="ae-due" value="${localInput(it?.due_at)}"></label>
      </div>
      <div class="au-row au-opts">
        <label id="ae-grade-l" ${numeric ? "" : 'title="Esta materia no lleva nota numérica"'}><input type="checkbox" id="ae-grade" ${it?.gradable ? "checked" : ""} ${numeric ? "" : "disabled"}> Calificable (nota 1 a 10, pasa a Evaluación y Seguimiento)</label>
        <label id="ae-term-l">Trimestre <select id="ae-term">${[1, 2, 3].map((t) => `<option value="${t}">${t}.º</option>`).join("")}</select></label>
        <label><input type="checkbox" id="ae-com" ${it?.allow_comments ? "checked" : ""}> Permitir comentarios</label>
      </div>
      <div class="au-foot"><button data-close>Cancelar</button>${!live ? `<button id="ae-draft">Guardar borrador</button>` : ""}<button class="primary" id="ae-save">${live ? "Guardar cambios" : "Publicar"}</button></div>`, true);
    $(".au-modal", m).classList.add("au-editor");
    const tr = tray($("#ae-tray", m), it?.attachments ?? []);
    $("#ae-pick", m).onclick = () => $("#ae-file", m).click();
    $("#ae-file", m).onchange = (e) => { tr.add([...e.target.files]); e.target.value = ""; };
    wireCam(m, "ae-cam", tr);
    const drop = $("#ae-drop", m);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); tr.add([...e.dataTransfer.files]); };
    $$("[name=ae-to]", m).forEach((r) => (r.onchange = () => ($("#ae-some", m).hidden = $("[name=ae-to]:checked", m).value !== "some")));
    const kindNow = () => $("[name=au-kind]:checked", m).value;
    const term = async () => { const d = $("#ae-due", m).value || $("#ae-pub", m)?.value; const t = check(await sb.rpc("aula_term_of", { d: (d ? new Date(d) : new Date()).toISOString().slice(0, 10) })); $("#ae-term", m).value = t; };
    const sync = () => {
      const mat = kindNow() === "material";
      $("#ae-grade-l", m).hidden = mat; if (mat) $("#ae-grade", m).checked = false;
      $("#ae-term-l", m).hidden = mat || !$("#ae-grade", m).checked;
    };
    $$("[name=au-kind]", m).forEach((r) => (r.onchange = sync));
    $("#ae-grade", m).onchange = sync;
    $("#ae-due", m).onchange = () => { if (!it?.term) run(term); };
    if (it?.term) $("#ae-term", m).value = it.term; else run(term);
    sync();
    const save = (status) => run(async () => {
      const title = $("#ae-title", m).value.trim();
      if (!title) return toast("Poné un título.", true);
      const some = $("[name=ae-to]:checked", m).value === "some";
      const rec = some ? $$("#ae-some input:checked", m).map((x) => x.value) : null;
      if (some && !rec.length) return toast("Elegí al menos un alumno.", true);
      const pub = $("#ae-pub", m)?.value, due = $("#ae-due", m).value;
      const btns = $$(".au-foot button", m); btns.forEach((b) => (b.disabled = true));
      try {
        const att = await tr.done();
        check(await sb.rpc("aula_save_item", {
          p_id: it?.id ?? null, p_course: c.course_id, p_subject: c.subject_id, p_kind: kindNow(), p_title: title,
          p_body: $("#ae-body", m).value, p_attachments: att, p_recipients: rec, p_status: status,
          p_publish_at: pub ? new Date(pub).toISOString() : null, p_due_at: due ? new Date(due).toISOString() : null,
          p_gradable: $("#ae-grade", m).checked, p_term: $("#ae-grade", m).checked ? Number($("#ae-term", m).value) : null,
          p_allow_comments: $("#ae-com", m).checked,
        }));
        m.remove();
        toast(status === "borrador" ? "Guardado como borrador." : pub && !live ? "Programado." : "Publicado.");
        await refresh();
      } finally { btns.forEach((b) => (b.disabled = false)); }
    });
    $("#ae-save", m).onclick = () => save("publicado");
    const d = $("#ae-draft", m); if (d) d.onclick = () => save("borrador");
    $("#ae-title", m).focus();
  }

  // ---------- detalle ----------
  async function detail(i) {
    const m = modal(`<div class="au-detail" id="ad"><p class="au-muted">Cargando…</p></div>`, staff() && i.kind !== "material");
    const box = $("#ad", m);
    const paint = async () => {
      const comments = i.allow_comments ? check(await sb.rpc("aula_comments_of", { p_item: i.id })) ?? [] : [];
      const subs = staff() && i.kind !== "material" && i.status === "publicado" ? check(await sb.rpc("aula_submissions_of", { p_item: i.id })) ?? [] : null;
      const mine = i.mine, late = i.due_at && new Date(i.due_at) < new Date();
      box.innerHTML = `
        <div class="au-dhead"><span class="au-kind k-${i.kind}">${ic(i.kind)}</span><div><h3>${esc(i.title)}</h3>
          <div class="au-muted">${KIND[i.kind]} · ${esc(i.author_name)} · ${esc(when(i.publish_at))}${i.edited_at ? " · editado" : ""}</div></div>
          <button class="au-x" data-close title="Cerrar">×</button></div>
        ${i.due_at || i.gradable ? `<div class="au-tags">${i.due_at ? `<span class="au-tag ${late ? "bad" : "warn"}">Entrega: ${esc(when(i.due_at))}</span>` : ""}${i.gradable ? `<span class="au-tag">Con nota · ${i.term}.º trimestre</span>` : ""}</div>` : ""}
        ${i.body ? `<div class="au-text">${rich(i.body)}</div>` : ""}
        ${files(i.attachments)}
        ${!staff() && i.kind !== "material" ? entregaBox(i, mine) : ""}
        ${subs ? entregasTable(i, subs) : ""}
        ${i.allow_comments ? `<div class="au-comments"><h4>Comentarios</h4>
          ${comments.map((c) => `<div class="au-com ${c.staff ? "staff" : ""}"><b>${esc(c.author_name)}</b> <small>${esc(when(c.created_at))}</small>${c.can_delete ? ` <button class="link" data-delc="${c.id}">Borrar</button>` : ""}<div>${rich(c.body)}</div></div>`).join("") || `<p class="au-muted">Todavía no hay comentarios.</p>`}
          ${role() !== "consulta" ? `<div class="au-row"><input id="ac-txt" maxlength="2000" placeholder="Escribí un comentario…"><button class="primary" id="ac-send">Enviar</button></div>` : ""}</div>` : ""}`;
      const send = $("#ac-send", box);
      if (send) send.onclick = () => run(async () => { const t = $("#ac-txt", box).value.trim(); if (!t) return; check(await sb.rpc("aula_add_comment", { p_item: i.id, p_body: t })); i.comments++; await paint(); });
      $$("[data-delc]", box).forEach((b) => (b.onclick = () => run(async () => { check(await sb.rpc("aula_delete_comment", { p_comment: b.dataset.delc })); await paint(); })));
      if (!staff()) bindEntrega(i, box, m);
      if (subs) bindEntregas(i, subs, box, paint);
    };
    await run(paint);
  }

  // Lo que ve el alumno / la familia de su entrega.
  function entregaBox(i, b) {
    const s = b?.status ?? "pendiente";
    const canSend = s !== "corregida" && role() !== "consulta";
    return `<div class="au-sub st-${s}"><h4>${A.mode === "family" ? "Entrega" : "Tu entrega"} <span class="au-tag ${s === "corregida" ? "ok" : s === "entregada" ? "" : "warn"}">${ST[s]}</span></h4>
      ${b?.submitted_at ? `<p class="au-muted">Entregada el ${esc(when(b.submitted_at))}${b.submitted_by ? " por " + esc(b.submitted_by) : ""}${i.due_at && new Date(b.submitted_at) > new Date(i.due_at) ? ' · <span class="au-late">fuera de término</span>' : ""}</p>` : ""}
      ${s === "corregida" || s === "devuelta" ? `<div class="au-grade">${b.score != null ? `<span class="au-score">${fmt(b.score)}</span>` : ""}<div>${b.feedback ? `<b>Devolución del docente</b><div>${rich(b.feedback)}</div>` : s === "corregida" ? "Corregida." : ""}</div></div>` : ""}
      ${s === "corregida" ? (b.body || b.attachments?.length ? `<details><summary>Ver lo que entregaste</summary><div class="au-text">${rich(b.body)}</div>${files(b.attachments)}</details>` : "")
        : canSend ? `<label class="au-f">Respuesta<textarea id="as-body" rows="5">${esc(b?.body ?? "")}</textarea></label>
          <div class="au-row"><button type="button" id="as-pick">${ic("clip")} Adjuntar archivo</button><input type="file" id="as-file" multiple hidden>${camBtn("as-cam")}<small class="au-muted">Hasta ${MAX_FILES} archivos de ${MAX_MB} MB.</small></div>
          <div class="au-tray" id="as-tray"></div>
          <div class="au-foot"><button class="primary" id="as-send">${s === "entregada" ? "Volver a entregar" : "Entregar"}</button></div>` : ""}</div>`;
  }
  function bindEntrega(i, box, m) {
    const send = $("#as-send", box); if (!send) return;
    const tr = tray($("#as-tray", box), i.mine?.attachments ?? []);
    $("#as-pick", box).onclick = () => $("#as-file", box).click();
    $("#as-file", box).onchange = (e) => { tr.add([...e.target.files]); e.target.value = ""; };
    wireCam(box, "as-cam", tr);
    send.onclick = () => run(async () => {
      const body = $("#as-body", box).value;
      if (!body.trim() && !tr.count()) return toast("Escribí una respuesta o adjuntá un archivo.", true);
      send.disabled = true;
      try {
        const att = await tr.done();
        check(await sb.rpc("aula_submit", { p_item: i.id, p_student: A.student, p_body: body, p_attachments: att }));
        m.remove(); toast("¡Entregada!"); await refresh();
      } finally { send.disabled = false; }
    });
  }

  // Entregas (personal): una fila por alumno; se despliega para ver la respuesta y corregir.
  function entregasTable(i, subs) {
    const can = i.can_edit;
    return `<div class="au-subs"><h4>Entregas <small class="au-muted">${subs.filter((s) => s.status !== "pendiente" && s.status !== "devuelta").length} de ${subs.length}</small></h4>
      <table class="au-table"><thead><tr><th>Alumno</th><th>Estado</th><th>Entregada</th>${i.gradable ? "<th>Nota</th>" : ""}<th></th></tr></thead><tbody>
      ${subs.map((s) => `<tr data-st="${s.student_id}" class="st-${s.status}"><td>${esc(s.student_name)}</td>
        <td><span class="au-tag ${s.status === "corregida" ? "ok" : s.status === "entregada" ? "warn" : s.status === "devuelta" ? "" : "gray"}">${ST[s.status]}</span></td>
        <td>${s.submitted_at ? esc(when(s.submitted_at)) + (s.late ? ' <span class="au-late">tarde</span>' : "") : "—"}</td>
        ${i.gradable ? `<td>${s.score != null ? `<b>${fmt(s.score)}</b>` : "—"}</td>` : ""}
        <td><button class="link" data-see="${s.student_id}">${can ? (s.status === "entregada" ? "Corregir" : "Ver") : "Ver"}</button></td></tr>
        <tr class="au-subrow" data-row="${s.student_id}" hidden><td colspan="${i.gradable ? 5 : 4}">
          ${s.submitted_by ? `<p class="au-muted">Entregó ${esc(s.submitted_by)}</p>` : ""}
          ${s.body ? `<div class="au-text">${rich(s.body)}</div>` : s.status === "pendiente" ? `<p class="au-muted">No entregó.</p>` : ""}
          ${files(s.attachments)}
          ${can ? `<div class="au-gradebox">${i.gradable ? `<label>Nota <input type="number" min="1" max="10" step="0.01" data-score value="${s.score ?? ""}"></label>` : ""}
            <label class="au-f">Devolución<textarea rows="2" data-fb>${esc(s.feedback ?? "")}</textarea></label>
            <div class="au-row"><button class="primary" data-grade="corregida">${i.gradable ? "Guardar nota" : "Marcar corregida"}</button>
            ${s.status !== "pendiente" ? `<button data-grade="devuelta" title="Vuelve a sus pendientes para que la rehaga">Devolver para rehacer</button>` : ""}</div></div>`
          : s.feedback ? `<p><b>Devolución:</b> ${rich(s.feedback)}</p>` : ""}
        </td></tr>`).join("")}</tbody></table></div>`;
  }
  function bindEntregas(i, subs, box, paint) {
    $$("[data-see]", box).forEach((b) => (b.onclick = () => { const r = $(`[data-row="${b.dataset.see}"]`, box); r.hidden = !r.hidden; }));
    $$("[data-grade]", box).forEach((b) => (b.onclick = () => run(async () => {
      const row = b.closest("[data-row]"), st = row.dataset.row;
      const sc = $("[data-score]", row)?.value;
      const score = sc === "" || sc === undefined ? null : Number(String(sc).replace(",", "."));
      if (score != null && !(score >= 1 && score <= 10)) return toast("La nota va de 1 a 10.", true);
      check(await sb.rpc("aula_grade", { p_item: i.id, p_student: st, p_score: score, p_feedback: $("[data-fb]", row).value, p_status: b.dataset.grade }));
      toast(b.dataset.grade === "devuelta" ? "Devuelta para rehacer." : score != null ? "Nota guardada (también en Evaluación y Seguimiento)." : "Corregida.");
      await paint(); loadClasses().then(() => { const l = $("#au-list"); if (l && cur()) items(); });
    })));
  }

  // ---------- pendientes de entrega (alumno / familia) ----------
  async function pendientes() {
    const list = check(await sb.rpc("aula_pending", { p_student: A.student })) ?? [];
    $$(".au-cls").forEach((b) => b.classList.remove("on"));
    $("#au-list").innerHTML = `<div class="au-head"><div><h2>Pendientes de entrega</h2><div class="au-muted">Tareas y evaluaciones que todavía no se entregaron (o que el docente devolvió para rehacer).</div></div></div>
      <div class="au-items">${list.map((i) => card({ ...i, title: i.title, author_name: i.subject_name + " · " + i.author_name })).join("") || `<p class="au-muted au-none">¡No hay nada pendiente!</p>`}</div>`;
    $$("[data-open]", $("#au-list")).forEach((b) => (b.onclick = (e) => { if (e.target.closest("button[data-act]")) return; detail(list.find((i) => i.id === b.dataset.open)); }));
    $$("[data-act=fav]", $("#au-list")).forEach((b) => (b.onclick = () => run(async () => { check(await sb.rpc("aula_toggle_fav", { p_id: b.dataset.id })); await pendientes(); })));
  }

  // ---------- usuarios de alumnos (Dirección) ----------
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const newPass = () => { const w = "abcdefghjkmnpqrstuvwxyz23456789"; let p = ""; const r = crypto.getRandomValues(new Uint32Array(10)); for (const n of r) p += w[n % w.length]; return p; };
  // ---------- usuarios de alumnos (092): sin listas de contraseñas ----------
  const fmtCode = (c) => `${c.slice(0, 3)}-${c.slice(3)}`;
  const VIA = { familia: "familia", clase: "en clase", codigo: "código", colegio: "colegio" };
  const actUrl = () => location.origin + location.pathname.replace(/[^/]*$/, "");
  async function fnCall(body) {
    const { data, error } = await sb.functions.invoke("aula-activar", { body });
    if (error) { const d = await error.context?.json?.().catch(() => null); throw new Error(d?.error || error.message); }
    if (data?.error) throw new Error(data.error);
    return data;
  }
  let codeTimer = null;
  async function cuentas() {
    const box = $("#au-acc");
    clearInterval(codeTimer);
    A.codeCourses ??= check(await sb.rpc("aula_code_courses")) ?? [];
    const courses = A.codeCourses;
    if (!courses.length) return (box.innerHTML = `<p class="au-muted">No tenés cursos de 6.º grado ni de Secundaria.</p>`);
    if (!courses.some((c) => c.id === A.accCourse)) A.accCourse = courses[0].id;
    const list = check(await sb.rpc("aula_student_accounts", { p_course: A.accCourse })) ?? [];
    const without = list.filter((s) => !s.user_id).length;
    box.innerHTML = `<div class="au-acc">
      <p class="au-muted">Tienen usuario propio los alumnos de 6.º grado y de Secundaria. Nadie reparte contraseñas: <b>la familia</b> lo activa desde su portal, o el alumno lo activa <b>en clase</b> con el código del curso y su DNI. Si alguien se olvida la contraseña, dale un <b>código personal</b>.</p>
      <div class="au-row"><label>Curso <select id="ac-course">${courses.map((c) => `<option value="${c.id}" ${c.id === A.accCourse ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
        <span class="au-muted">${list.length - without} de ${list.length} activados</span>
        ${without ? `<button class="primary" id="ac-class">Activar en clase</button>` : ""}</div>
      <table class="au-table"><thead><tr><th>Alumno</th><th>Usuario</th><th>Estado</th><th></th></tr></thead><tbody>
      ${list.map((s) => `<tr><td>${esc(s.student_name)}</td><td>${s.user_id ? esc(shownUser(s.email)) : "—"}</td>
        <td>${!s.user_id ? '<span class="au-tag warn">Pendiente</span>' : !s.active ? '<span class="au-tag bad">Desactivado</span>' : `<span class="au-tag ok">Activo${s.via ? " · " + VIA[s.via] : ""}</span>`}</td>
        <td><button class="link" data-code="${s.student_id}">${s.user_id ? "Nueva contraseña" : "Código personal"}</button></td></tr>`).join("")}
      </tbody></table></div>`;
    $("#ac-course").onchange = (e) => { A.accCourse = e.target.value; run(cuentas); };
    $$("[data-code]", box).forEach((b) => (b.onclick = () => run(async () => {
      const r = check(await sb.rpc("aula_student_code", { p_student: b.dataset.code }));
      personalCode(r);
    })));
    const cl = $("#ac-class");
    if (cl) cl.onclick = () => run(() => classCode());
  }
  function personalCode(r) {
    modal(`<h3>Código para ${esc(r.student_name)}</h3>
      <p class="au-muted">Decíselo en persona (no lo publiques ni lo mandes al grupo). Sirve una sola vez y vence en 7 días.</p>
      <div class="au-bigcode">${fmtCode(r.code)}</div>
      <p>Entra en <b>${esc(actUrl())}</b>, toca <b>“Soy alumno: activar mi usuario”</b>, pone el código y ${r.has_user ? "elige una contraseña nueva" : "elige su contraseña"}.</p>
      <div class="au-foot"><button class="primary" data-close>Listo</button></div>`);
  }
  async function classCode(fresh = false) {
    const r = check(await sb.rpc("aula_course_code", { p_course: A.accCourse, p_new: fresh }));
    const course = A.codeCourses.find((c) => c.id === A.accCourse)?.name ?? "";
    const m = modal(`<div class="au-classcode">
      <div class="au-muted">Activar alumnos · ${esc(course)}</div>
      <p>Entrá a <b>${esc(actUrl())}</b> → <b>“Soy alumno: activar mi usuario”</b></p>
      <div class="au-bigcode xl">${fmtCode(r.code)}</div>
      <div class="au-muted" id="cc-left"></div>
      <div class="au-cc-list" id="cc-list"></div>
      <p class="au-muted">Cada alumno elige su nombre, confirma con su DNI y elige su contraseña. Cuando alguien se activa, su nombre se pone verde.</p>
      <div class="au-foot"><button id="cc-new">Código nuevo</button><button class="primary" data-close>Terminar</button></div></div>`, true);
    const end = new Date(r.expires_at);
    const tick = async (load) => {
      if (!document.body.contains(m)) { clearInterval(codeTimer); run(cuentas); return; }
      const s = Math.max(0, Math.round((end - new Date()) / 1000));
      $("#cc-left", m).textContent = s ? `Vence en ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "Venció. Tocá “Código nuevo”.";
      if (load) {
        const list = check(await sb.rpc("aula_student_accounts", { p_course: A.accCourse })) ?? [];
        $("#cc-list", m).innerHTML = `<div class="au-muted">${list.filter((x) => x.user_id).length} de ${list.length} activados</div>` +
          list.map((x) => `<span class="${x.user_id ? "ok" : ""}">${esc(x.student_name)}</span>`).join("");
      }
    };
    let k = 0; tick(true);
    clearInterval(codeTimer); codeTimer = setInterval(() => tick(++k % 5 === 0), 1000);
    $("#cc-new", m).onclick = () => { m.remove(); run(() => classCode(true)); };
  }

  // ---------- familia: activar el aula del hijo desde el portal ----------
  async function familyBox(host) {
    const kids = check(await sb.rpc("aula_family_children")) ?? [];
    if (!kids.length) return;
    const el = document.createElement("div");
    el.className = "au-fam";
    el.innerHTML = kids.map((k) => k.has_user
      ? `<div class="au-famrow"><span>${ic("curso")} <b>${esc(k.first_name)}</b> entra al aula con el usuario <b>${esc(shownUser(k.email))}</b></span>
          <button class="link" data-fpw="${k.student_id}">Ponerle una contraseña nueva</button></div>`
      : `<div class="au-famrow todo"><span>${ic("curso")} <b>Activá el aula virtual de ${esc(k.first_name)}</b> · ${esc(k.course_name)}: todavía no tiene usuario.</span>
          <span><button class="primary" data-fact="${k.student_id}">Activar</button> <button data-fcode="${k.student_id}">Que la elija ${esc(k.first_name)}</button></span></div>`).join("");
    host.prepend(el);
    const name = (id) => kids.find((k) => k.student_id === id)?.first_name ?? "";
    const pw = (id, reset) => {
      const m = modal(`<h3>${reset ? "Contraseña nueva para" : "Activar el aula de"} ${esc(name(id))}</h3>
        <p class="au-muted">${reset ? "Elegí la contraseña nueva." : "El usuario se arma solo con su nombre y apellido. Elegí la contraseña con la que va a entrar."}</p>
        <label class="au-f">Contraseña <input type="password" id="fp1" autocomplete="new-password" minlength="8"></label>
        <label class="au-f">Repetila <input type="password" id="fp2" autocomplete="new-password"></label>
        <small class="au-muted">Al menos 8 caracteres.</small><p class="msg" id="fp-msg"></p>
        <div class="au-foot"><button data-close>Cancelar</button><button class="primary" id="fp-ok">${reset ? "Guardar" : "Activar"}</button></div>`);
      $("#fp-ok", m).onclick = () => run(async () => {
        const a = $("#fp1", m).value, b = $("#fp2", m).value;
        if (a.length < 8) return ($("#fp-msg", m).textContent = "Tiene que tener al menos 8 caracteres.");
        if (a !== b) return ($("#fp-msg", m).textContent = "Las dos contraseñas no coinciden.");
        const r = await fnCall({ action: "family", student_id: id, password: a });
        m.remove();
        modal(`<h3>¡Listo!</h3><p>${esc(name(id))} entra a <b>${esc(actUrl())}</b> con:</p>
          <div class="au-bigcode">${esc(r.user)}</div><p class="au-muted">y la contraseña que elegiste. Al entrar ve directamente su aula.</p>
          <div class="au-foot"><button class="primary" data-close>Listo</button></div>`);
        el.remove(); familyBox(host);
      });
    };
    $$("[data-fact]", el).forEach((b) => (b.onclick = () => pw(b.dataset.fact, false)));
    $$("[data-fpw]", el).forEach((b) => (b.onclick = () => pw(b.dataset.fpw, true)));
    $$("[data-fcode]", el).forEach((b) => (b.onclick = () => run(async () => personalCode(check(await sb.rpc("aula_student_code", { p_student: b.dataset.fcode })))))); 
  }

  // ---------- alumno: activar con código (pantalla de ingreso) ----------
  function activar(pre = "") {
    const m = modal(`<h3>Activar mi usuario del aula</h3>
      <div id="ac-step1"><label class="au-f">Código que te dio el docente o tu familia <input id="ac-code" value="${esc(pre)}" placeholder="K7P-42X" autocapitalize="characters" autocomplete="off" maxlength="8"></label>
        <p class="msg" id="ac-msg1"></p><div class="au-foot"><button data-close>Cancelar</button><button class="primary" id="ac-go">Seguir</button></div></div>
      <div id="ac-step2" hidden></div>`);
    const code = () => $("#ac-code", m).value;
    $("#ac-go", m).onclick = async () => {
      const msg = $("#ac-msg1", m); msg.textContent = "";
      try {
        const r = await fnCall({ action: "check", code: code() });
        $("#ac-step1", m).hidden = true;
        const s2 = $("#ac-step2", m); s2.hidden = false;
        s2.innerHTML = `<p class="au-muted">${esc(r.course ?? "")}</p>
          ${r.kind === "curso" ? `<label class="au-f">¿Quién sos? <select id="ac-st"><option value="">Elegí tu nombre</option>${r.students.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></label>
            <label class="au-f">Tu DNI <input id="ac-dni" inputmode="numeric" autocomplete="off"></label>` : `<p>Hola, <b>${esc(r.student.name)}</b>. ${r.has_user ? "Elegí tu contraseña nueva." : "Elegí tu contraseña."}</p>`}
          <label class="au-f">Contraseña <input type="password" id="ac-p1" autocomplete="new-password"></label>
          <label class="au-f">Repetila <input type="password" id="ac-p2" autocomplete="new-password"></label>
          <small class="au-muted">Al menos 8 caracteres. No se la digas a nadie.</small><p class="msg" id="ac-msg2"></p>
          <div class="au-foot"><button data-close>Cancelar</button><button class="primary" id="ac-ok">Activar</button></div>`;
        $("#ac-ok", m).onclick = async () => {
          const msg2 = $("#ac-msg2", m); msg2.textContent = "";
          const p1 = $("#ac-p1", m).value, p2 = $("#ac-p2", m).value;
          if (r.kind === "curso" && !$("#ac-st", m).value) return (msg2.textContent = "Elegí tu nombre.");
          if (p1.length < 8) return (msg2.textContent = "La contraseña tiene que tener al menos 8 caracteres.");
          if (p1 !== p2) return (msg2.textContent = "Las dos contraseñas no coinciden.");
          try {
            const d = await fnCall({ action: "activate", code: code(), student_id: $("#ac-st", m)?.value, dni: $("#ac-dni", m)?.value, password: p1 });
            m.querySelector(".au-modal").innerHTML = `<h3>¡Listo!</h3><p>Tu usuario es</p><div class="au-bigcode">${esc(d.user)}</div>
              <p class="au-muted">Anotalo. Entrás con ese usuario y la contraseña que elegiste.</p>
              <div class="au-foot"><button class="primary" id="ac-in">Entrar</button></div>`;
            $("#ac-in", m).onclick = () => { m.remove(); const f = $("#login-form"); if (f) { f.email.value = d.user; f.password.value = p1; f.requestSubmit(); } };
          } catch (e) { msg2.textContent = e.message; }
        };
      } catch (e) { msg.textContent = e.message; }
    };
  }
  document.addEventListener("click", (e) => { if (e.target.closest("#aula-activar")) activar(); });
  { const q = new URLSearchParams(location.search).get("activar"); if (q !== null) setTimeout(() => activar(q), 600); }

  // ---------- estilos ----------
  const css = document.createElement("style");
  css.textContent = `
    #aula-main{max-width:1240px;margin:0 auto;padding:16px}
    .au-tabs{display:flex;gap:6px;margin-bottom:12px}.au-tabs button,.au-kids button,.au-filters button{border:1px solid var(--line,#e3e6ea);background:#fff;border-radius:999px;padding:5px 14px;font-size:.88rem}
    .au-tabs button.on.on,.au-kids button.on.on,.au-filters button.on.on{background:#5E9F5C;border-color:#5E9F5C;color:#fff}.au-tabs button.on.on:hover,.au-kids button.on.on:hover,.au-filters button.on.on:hover{background:#4F8A4D;border-color:#4F8A4D}.au-tabs button:not(.on):hover,.au-kids button:not(.on):hover,.au-filters button:not(.on):hover{background:#f2f8f1;border-color:#5E9F5C;color:#3f7a3d}
    .au-kids{display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap}
    .au-wrap{display:grid;grid-template-columns:250px 1fr;gap:18px;align-items:start}
    .au-side{background:#fff;border:1px solid var(--line,#e3e6ea);border-radius:12px;padding:10px;position:sticky;top:10px;max-height:calc(100vh - 110px);overflow:auto}
    .au-group+.au-group{margin-top:8px}.au-gname{font-size:.78rem;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.03em;padding:6px 8px}.au-gname small{font-weight:400;text-transform:none}
    .au-cls{display:flex;justify-content:space-between;align-items:center;width:100%;border:0;background:none;text-align:left;padding:7px 10px;border-radius:8px;font-size:.92rem}
    .au-bigcode{font-size:2rem;font-weight:700;letter-spacing:.12em;text-align:center;color:#2f5f2e;background:#eef6ed;border-radius:12px;padding:14px;margin:12px 0}
    .au-bigcode.xl{font-size:4.5rem;padding:18px}
    .au-classcode{text-align:center}.au-cc-list{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:12px 0}
    .au-cc-list span{background:#f1f3f2;border-radius:999px;padding:3px 10px;font-size:.85rem}.au-cc-list span.ok{background:#dcefd9;color:#27500A}.au-cc-list div{width:100%}
    .au-fam{display:flex;flex-direction:column;gap:8px;margin-bottom:12px}
    .au-famrow{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;border:1px solid #e3e6ea;border-radius:12px;padding:10px 14px;background:#fff}
    .au-famrow.todo{border-color:#5E9F5C;background:#eef6ed}.au-famrow .au-ic{width:18px;height:18px;vertical-align:-3px;color:#3F7A3D}
    .au-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px 12px;margin:4px 0 10px}
    .au-csel{position:relative}
    .au-cbtn{display:flex;align-items:center;gap:10px;min-width:230px;border:1.5px solid #5E9F5C;background:#fff;border-radius:12px;padding:7px 12px;text-align:left}
    .au-cbtn .au-ic{width:20px;height:20px;color:#3F7A3D}.au-cbtn span{display:flex;flex-direction:column;line-height:1.2;flex:1}
    .au-cbtn small{font-size:.72rem;color:#6b7280}.au-cbtn b{font-size:1rem}.au-chev{font-style:normal;color:#6b7280}
    .au-cpop{position:absolute;z-index:30;top:calc(100% + 6px);left:0;width:340px;max-width:90vw;max-height:70vh;overflow:auto;background:#fff;border:1px solid #e3e6ea;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.12);padding:10px}
    .au-cpop input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #d6dbe0;border-radius:8px;margin-bottom:6px}
    .au-cgl{font-size:.72rem;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.03em;margin:10px 4px 4px}
    .au-copt{display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;border:0;background:none;text-align:left;padding:6px 8px;border-radius:8px}
    .au-copt:hover{background:#f2f8f1}.au-copt.on{background:#e7f1e6;color:#2f5f2e;font-weight:600}
    .au-cgrid{display:flex;flex-wrap:wrap;gap:6px}.au-cgrid .au-copt{width:auto;background:#f3f5f4;padding:4px 10px}
    .au-cgrid .au-copt.on{background:#5E9F5C;color:#fff}
    .au-cname{font-weight:700;font-size:1.05rem}
    .au-lang{display:flex;border:1px solid #d6dbe0;border-radius:999px;overflow:hidden}
    .au-lang button{border:0;background:#fff;padding:6px 14px;font-size:.88rem}.au-lang button.on.on{background:#5E9F5C;color:#fff}
    .au-lang button:not(.on):hover{background:#f2f8f1}
    .au-rec{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:.8rem;color:#6b7280}
    .au-rec button{border:0;background:#f1f3f2;border-radius:999px;padding:4px 10px;font-size:.8rem}.au-rec button:hover{background:#e7f1e6}
    .au-bar .au-pend-btn{width:auto;margin:0}
    .au-subj{display:flex;gap:2px;border-bottom:1px solid #e3e6ea;margin-bottom:14px;overflow-x:auto;scrollbar-width:thin}
    .au-subj .au-cls{width:auto;flex:none;white-space:nowrap;border-radius:0;padding:10px 12px;border-bottom:2.5px solid transparent;color:#4b5563;gap:6px}
    .au-subj .au-cls:hover{background:#f6f8f7}
    .au-subj .au-cls.on.on{background:none;color:#2f5f2e;font-weight:600;border-bottom-color:#5E9F5C}
    .au-copt .au-badge,.au-cbtn .au-badge,.au-cls .au-badge{flex:none}
    .au-badge{font-style:normal;background:#d9534f;color:#fff;border-radius:999px;font-size:.72rem;padding:1px 7px}
    .au-pend-btn{display:flex;align-items:center;gap:8px;width:100%;border:1px solid #f0c36d;background:#fff8e6;border-radius:10px;padding:9px 10px;margin-bottom:8px;font-weight:600}
    .au-pend-btn em{margin-left:auto;font-style:normal;background:#d9534f;color:#fff;border-radius:999px;font-size:.75rem;padding:0 7px}.au-pend-btn em:empty{display:none}
    .au-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:10px}.au-head h2{margin:0}
    .au-muted{color:#6b7280;font-size:.88rem}.au-none{padding:30px;text-align:center}
    .au-new{position:relative}.au-menu{position:absolute;right:0;top:110%;background:#fff;border:1px solid var(--line,#e3e6ea);border-radius:10px;box-shadow:0 8px 24px #0002;z-index:20;min-width:180px;padding:4px}
    .au-menu button{display:flex;gap:8px;align-items:center;width:100%;border:0;background:none;padding:8px 10px;border-radius:7px;text-align:left}.au-menu button:hover{background:#f3f5f4}
    .au-filters{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
    .au-items{display:flex;flex-direction:column;gap:8px}
    .au-card{display:flex;gap:12px;align-items:flex-start;background:#fff;border:1px solid var(--line,#e3e6ea);border-radius:12px;padding:12px 14px;cursor:pointer}
    .au-card:hover{border-color:#b9d3b8}
    .au-kind{flex:none;width:38px;height:38px;border-radius:10px;display:grid;place-items:center;background:#eef4fb;color:#3b6ea8}
    .k-tarea .au-kind,.au-kind.k-tarea{background:#e7f1e6;color:#3f7f3d}.k-evaluacion .au-kind,.au-kind.k-evaluacion{background:#fbeee2;color:#b0611d}
    .au-ic{width:20px;height:20px;stroke:currentColor;fill:none;stroke-width:1.8;vertical-align:-4px}.au-meta .au-ic{width:15px;height:15px;margin:0 2px 0 0}
    .au-body{flex:1;min-width:0}.au-title{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}.au-title small{color:#6b7280}
    .au-meta{font-size:.84rem;color:#6b7280;margin-top:2px}.au-late{color:#c0392b;font-weight:600}
    .au-tags{display:flex;gap:5px;flex-wrap:wrap;margin-top:6px}.au-tag{font-size:.76rem;border-radius:999px;padding:2px 9px;background:#eef1f5;color:#374151}
    .au-tag.ok{background:#e3f3e2;color:#2f6b2d}.au-tag.warn{background:#fff3d6;color:#8a5a00}.au-tag.bad{background:#fde4e1;color:#a5281b}.au-tag.gray{background:#f1f1f1;color:#6b7280}
    .au-acts{display:flex;gap:2px}.au-acts button{border:0;background:none;padding:4px 6px;border-radius:6px;color:#9aa0a8}.au-acts button:hover{background:#f3f5f4;color:#374151}
    .au-star.on{color:#e0a100}.au-star.on .au-ic{fill:#f5c518}
    .au-empty{background:#fff;border:1px solid var(--line,#e3e6ea);border-radius:12px;padding:30px;text-align:center}
    .au-modal{max-width:640px;width:calc(100% - 24px);max-height:92vh;overflow:auto}.au-wide{max-width:900px}
    .au-modal h3{margin:0 0 10px}.au-f{display:flex;flex-direction:column;gap:4px;margin:10px 0;font-weight:600;font-size:.9rem}.au-f small{font-weight:400;color:#6b7280}
    .au-f input,.au-f textarea,.au-f select{font:inherit;font-weight:400}
    .au-seg{display:flex;gap:6px;margin-bottom:4px}.au-seg input{display:none}.au-seg span{display:flex;gap:6px;align-items:center;border:1px solid var(--line,#e3e6ea);border-radius:10px;padding:7px 12px;cursor:pointer}
    .au-seg input:checked+span{border-color:#5E9F5C;background:#e7f1e6;color:#2f5f2e;font-weight:600}
    .au-drop{border:2px dashed #cfd6dc;border-radius:10px;padding:14px;text-align:center;color:#6b7280;font-weight:400}.au-cam{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;margin-top:10px;padding:12px;border:1px solid #5E9F5C;border-radius:10px;background:#f2f8f1;color:#3f7a3d;font-weight:600;font-size:15px}.au-row .au-cam{width:auto;margin-top:0}.au-drop.over{border-color:#5E9F5C;background:#f2f8f1}
    .au-tray{display:flex;flex-wrap:wrap;gap:6px}.au-chip{display:inline-flex;align-items:center;gap:5px;background:#f3f5f4;border-radius:8px;padding:4px 6px 4px 9px;font-size:.85rem;font-weight:400}
    .au-chip button{border:0;background:none;padding:0 4px;font-size:1rem}
    .au-row{display:flex;gap:12px;align-items:center;flex-wrap:wrap;font-weight:400}.au-row input:not([type]),.au-row input[type=text]{flex:1;min-width:200px}
    .au-pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:2px 10px;max-height:180px;overflow:auto;border:1px solid var(--line,#e3e6ea);border-radius:8px;padding:8px;font-weight:400}
    .au-grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}.au-opts{margin:8px 0}
    .au-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
    /* Ventanas del aula: letra de 12 pt, interlineado 1,5 y botones siempre a la vista (abajo, fijos al desplazar). */
    .au-modal{font-size:12pt;line-height:1.5;padding-bottom:0}
    .au-modal h3{font-size:1.25em;line-height:1.3}
    .au-modal .au-f{font-size:1em;margin:14px 0;gap:6px}.au-modal .au-f small{font-size:.85em;line-height:1.4}
    .au-modal input:not([type=radio]):not([type=checkbox]),.au-modal textarea,.au-modal select{font-size:12pt !important;line-height:1.5 !important;padding:8px 10px;border:1px solid #d6dbe0;border-radius:8px;width:100%;box-sizing:border-box}
    .au-modal textarea{min-height:9em;resize:vertical}
    .au-modal input[type=radio],.au-modal input[type=checkbox]{width:auto;height:auto;margin:0;flex:none;accent-color:#5E9F5C}
    .au-modal .au-row label,.au-modal .au-opts label,.au-modal .au-pick label{display:inline-flex;align-items:center;gap:8px;font-weight:400;cursor:pointer}
    .au-modal .au-row{display:flex;flex-wrap:wrap;gap:10px 22px;align-items:center}
    .au-modal .au-opts{margin:14px 0}
    .au-seg label.au-off{opacity:.45;cursor:not-allowed}
    .au-modal .au-row label,.au-modal .au-opts label,.au-modal .au-pick label,.au-modal .au-drop,.au-modal .au-drop .link,.au-modal .au-seg span{font-size:12pt !important;line-height:1.5 !important}
    .au-modal .au-foot{position:sticky;bottom:0;margin:16px -1.2rem 0;padding:12px 1.2rem;background:#fff;border-top:1px solid #eceff2;z-index:2}
    .au-modal .au-foot button{font-size:12pt;padding:8px 16px}
    .au-dhead{display:flex;gap:12px;align-items:flex-start}.au-dhead>div{flex:1}.au-dhead h3{margin:0}.au-x{border:0;background:none;font-size:1.5rem;line-height:1;padding:0 6px}
    .au-text{margin:12px 0;line-height:1.5;overflow-wrap:anywhere}
    .au-files{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.au-file{display:inline-flex;gap:6px;align-items:center;border:1px solid var(--line,#e3e6ea);background:#fff;border-radius:8px;padding:6px 10px}.au-file small{color:#6b7280}
    .au-sub{margin-top:16px;border:1px solid var(--line,#e3e6ea);border-radius:12px;padding:12px 14px;background:#fafbfa}.au-sub h4,.au-subs h4,.au-comments h4{margin:0 0 8px;display:flex;gap:8px;align-items:center}
    .au-grade{display:flex;gap:12px;align-items:flex-start;background:#fff;border-radius:10px;padding:10px;margin:8px 0}.au-score{font-size:1.6rem;font-weight:700;color:#2f6b2d;min-width:44px;text-align:center}
    .au-subs{margin-top:16px}.au-table{width:100%;border-collapse:collapse;font-size:.9rem}.au-table th,.au-table td{text-align:left;padding:7px 8px;border-bottom:1px solid #eef0f2;vertical-align:top}
    .au-subrow td{background:#fafbfa}.au-gradebox{border-top:1px dashed #dde2e6;margin-top:8px;padding-top:8px}.au-gradebox input[type=number]{width:90px !important;display:block}
    .au-comments{margin-top:16px}.au-com{border-left:3px solid #e3e6ea;padding:4px 10px;margin:6px 0}.au-com.staff{border-color:#5E9F5C}.au-com small{color:#6b7280}
    .au-acc{background:#fff;border:1px solid var(--line,#e3e6ea);border-radius:12px;padding:14px}
    @media (max-width:760px){#aula-main{padding:10px}.au-cbtn{min-width:0;width:100%}.au-csel{flex:1 1 100%}.au-cpop{width:100%}.au-rec{display:none}.au-grid2{grid-template-columns:1fr}
      #view-portal .au-wrap{gap:10px}.au-card{padding:10px}.au-acts button[data-act=edit],.au-acts button[data-act=del]{padding:4px}}
  `;
  document.head.appendChild(css);

  window.AULA = { enter, enterStudent, renderPortal, activar };
})();
