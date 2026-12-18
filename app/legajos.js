/* Farmingdale – Legajos de alumnos (migración 026). Reemplaza la pestaña Familias (Dirección y Preceptoría).
 * Se carga después de familias.js, que expone window.FAMX. Los permisos reales los aplica la base. */
"use strict";
(function () {
  const L = { sec: 0, filter: "" };
  const fa = () => sb.schema("familias");
  const X = () => window.FAMX;
  const SECS = ["Personal", "Responsables", "Salud", "Documentos", "Académico", "Historial", "Disciplina"];
  const STATE = { draft: ["Borrador", ""], review: ["En revisión", "info"], observed: ["Observado", "warn"], approved: ["Aprobado", "ok"] };
  const ACAD = { active: "Activo", suspended: "Suspendido", transferred: "Transferido", graduated: "Egresado", archived: "Archivado" };
  const PICK_REL = ["Padre", "Madre", "Tutor/a Legal", "Abuelo/a", "Tío/a", "Hermano/a Mayor", "Padrino/Madrina", "Vecino/a", "Niñera", "Chofer de Transporte", "Otro Familiar", "Otro"];
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const code = (f) => "FAM-FARMINGDALE-" + String(f.code ?? 0).padStart(4, "0");
  const chip = (s) => `<span class="chip ${STATE[s][1]}">${STATE[s][0]}</span>`;
  const bar = (p) => `<span class="leg-bar"><i class="${p < 70 ? "low" : ""}" style="width:${p}%"></i></span> ${p}%`;
  const initials = (n) => n.split(/[ ,]+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();

  async function summaries(ids) {
    const out = {};
    for (let i = 0; i < ids.length; i += 500)
      (check(await fa().rpc("legajo_summary", { p_ids: ids.slice(i, i + 500) })) ?? []).forEach((r) => (out[r.student_id] = r));
    return out;
  }

  // ---------- lista ----------
  async function list() {
    const { F, famData, box, courseSelect } = X();
    F.famCourse ??= F.course;
    const q = norm(F.famQuery.trim());
    // Índices para no cruzar responsables × vínculos en cada fila (eran millones de comparaciones).
    const famsBy = new Map(), gBy = new Map();
    famData.links.forEach((l) => famsBy.set(l.student_id, [...(famsBy.get(l.student_id) ?? []), l.family_id]));
    famData.guardians.forEach((g) => gBy.set(g.family_id, [...(gBy.get(g.family_id) ?? []), g]));
    const famOf = (sid) => famsBy.get(sid) ?? [];
    const guardiansOf = (sid) => famOf(sid).flatMap((f) => gBy.get(f) ?? []);
    let rows;
    if (q) {
      const hit = new Set(famData.guardians.filter((g) => norm(`${g.last_name} ${g.first_name} ${g.dni ?? ""} ${g.email ?? ""}`).includes(q)).map((g) => g.family_id));
      rows = famData.all.filter((s) => norm(s.full_name).includes(q) || famOf(s.id).some((f) => hit.has(f))).slice(0, 200);
    } else rows = famData.all.filter((s) => s.course_id === F.famCourse);
    const ids = rows.map((s) => s.id);
    const gids = [...new Set(ids.flatMap((id) => guardiansOf(id).map((g) => g.id)))];
    // Al volver de un legajo sin haber guardado nada, se reusa lo último que se pidió para esta lista.
    const key = ids.join(","), c = L.listCache;
    const [sum, acc] = c && c.key === key ? [c.sum, c.acc]
      : await Promise.all([summaries(ids), gids.length ? fa().rpc("guardian_access", { p_guardian_ids: gids }).then(check) : []]);
    L.listCache = { key, sum, acc };
    const withUser = new Set((acc ?? []).filter((a) => a.user_id).map((a) => a.guardian_id));
    const keep = (s) => !L.filter || (L.filter === "incomplete" ? (sum[s.id]?.pct ?? 0) < 100 : sum[s.id]?.file_status === L.filter);
    box().innerHTML = `${window.LEGDOC?.switcher() ?? ""}
      <div class="toolbar">${courseSelect("ff-course", F.famCourse)}
        <label>Buscar alumno, responsable, DNI o email <input id="ff-q" value="${esc(F.famQuery)}" placeholder="Ej.: Pérez"></label>
        <label>Mostrar <select id="lg-filter">${[["", "Todos"], ["incomplete", "Incompletos"], ...Object.entries(STATE).map(([k, v]) => [k, v[0]])].map(([k, l]) => `<option value="${k}" ${k === L.filter ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
      <div class="table-wrap"><table><thead><tr><th>Alumno</th><th>Curso</th><th>Completo</th><th>Legajo</th><th class="num">Documentos</th><th class="num">Cuentas</th></tr></thead><tbody>
      ${rows.filter(keep).map((s) => { const m = sum[s.id], g = [...new Set(guardiansOf(s.id))];
        return `<tr><td class="name"><button class="link" data-leg="${s.id}">${esc(s.full_name)}</button></td><td>${esc(s.course_id)}</td>
          <td style="white-space:nowrap">${m ? bar(m.pct) : "—"}</td><td>${m ? chip(m.file_status) : "—"}</td><td class="num">${m ? `${m.docs_done}/${m.docs_total}` : "—"}</td>
          <td class="num">${g.length ? `${g.filter((x) => withUser.has(x.id)).length}/${g.length}` : '<span class="warn-t">sin familia</span>'}</td></tr>`; }).join("")
        || '<tr><td colspan="6" class="muted">Sin resultados.</td></tr>'}</tbody></table></div>`;
    window.LEGDOC?.bindSwitch();
    $("#ff-course").onchange = (e) => { F.famCourse = e.target.value; F.famQuery = ""; L.reuse = true; X().renderFam(); };
    $("#lg-filter").onchange = (e) => { L.filter = e.target.value; L.reuse = true; X().renderFam(); };
    let t; $("#ff-q").oninput = (e) => { clearTimeout(t); t = setTimeout(async () => { F.famQuery = e.target.value; await list(); const i = $("#ff-q"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 350); };
    $$("[data-leg]").forEach((b) => (b.onclick = () => { F.famStudent = b.dataset.leg; L.sec = 0; L.reuse = true; X().renderFam(); window.scrollTo(0, 0); }));
  }

  // ---------- campos ----------
  const input = (k, label, v, { type = "text", req, max = 200 } = {}) =>
    `<label>${label}${req ? " *" : ""}<input data-f="${k}" data-draft="leg:${L.sid}:${k}" type="${type}" maxlength="${max}" value="${esc(v ?? "")}"></label>`;
  const select = (k, label, options, v, { req, empty = true } = {}) =>
    `<label>${label}${req ? " *" : ""}<select data-f="${k}" data-draft="leg:${L.sid}:${k}">${empty ? '<option value="">—</option>' : ""}${options.map(([o, l]) => `<option value="${esc(o)}" ${o === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
  const area = (k, label, v) => `<label class="leg-wide">${label}<textarea data-f="${k}" data-draft="leg:${L.sid}:${k}" rows="2" maxlength="1000">${esc(v ?? "")}</textarea></label>`;
  const same = (list) => list.map((x) => [x, x]);
  const card = (title, body) => `<div class="panel"><h2>${title}</h2>${body}</div>`;
  const form = (table, title, fields) => `<div class="panel" data-form="${table}"><h2>${title}</h2><div class="leg-fields">${fields}</div><button class="primary" data-save>Guardar</button></div>`;
  function bindForms(sid) {
    $$("[data-form]").forEach((el) => ($("[data-save]", el).onclick = () => run(async () => {
      const row = { student_id: sid };
      $$("[data-f]", el).forEach((i) => (row[i.dataset.f] = i.value.trim() || null));
      if (row.dni) row.dni = row.dni.replace(/\D/g, "");
      if (row.dni && !/^\d{6,9}$/.test(row.dni)) return toast("El DNI tiene que tener entre 6 y 9 números.", true);
      check(await fa().from(el.dataset.form).upsert(row, { onConflict: "student_id" }));
      $$("[data-draft]", el).forEach((i) => window.NXNET?.clearDraft(i.dataset.draft));
      toast("Guardado"); X().renderFam();
    })));
  }
  const one = async (table, sid) => check(await fa().from(table).select("*").eq("student_id", sid).maybeSingle()) ?? {};

  // ---------- secciones ----------
  function personal(s, r) {
    return card("Datos del alumno", `<p class="hint">Nombre: <b>${esc(s.full_name)}</b>. El nombre y el curso se cambian en Student Assessment &amp; Progress → Alumnos.</p>`)
      + form("student_records", "Datos personales", input("dni", "DNI / Documento", r.dni, { req: true, max: 12 }) + input("birth_date", "Fecha de nacimiento", r.birth_date, { type: "date", req: true })
        + input("birth_place", "Lugar de nacimiento", r.birth_place, { max: 100 }) + input("nationality", "Nacionalidad", r.nationality, { max: 60 })
        + select("gender", "Género", [["F", "F"], ["M", "M"], ["X", "X"]], r.gender) + input("address", "Dirección", r.address) + input("city", "Ciudad / Localidad", r.city, { max: 80 })
        + input("postal_code", "Código postal", r.postal_code, { max: 12 }) + input("phone", "Teléfono", r.phone, { max: 40 }) + input("email", "Email", r.email, { type: "email", max: 120 }));
  }
  function salud(s, h) {
    return form("student_health", "Cobertura médica", select("coverage_type", "Tipo de cobertura", same(["Medicina Prepaga", "Obra Social", "Hospital Público"]), h.coverage_type, { req: true })
        + input("coverage_name", "Nombre de la cobertura", h.coverage_name, { max: 80 }) + input("member_number", "Número de afiliado", h.member_number, { max: 60 })
        + select("blood_type", "Grupo sanguíneo", same(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]), h.blood_type)
        + input("medical_center", "Centro médico / clínica", h.medical_center, { max: 120 }) + input("center_address", "Dirección del centro", h.center_address))
      + form("student_health", "Teléfonos médicos", input("family_doctor", "Médico de cabecera", h.family_doctor, { max: 120 })
        + input("insurer_phone", "Urgencias de la obra social", h.insurer_phone, { max: 40 }) + input("emergency_phone", "Emergencias / ambulancia", h.emergency_phone, { req: true, max: 40 }))
      + form("student_health", "Información médica importante", area("allergies", "Alergias (medicamentos, alimentos, etc.)", h.allergies)
        + area("medication", "Medicamentos que toma y dosis", h.medication) + area("special_needs", "Necesidades especiales", h.special_needs));
  }
  function academico(s, r) {
    return card("Ubicación académica", `<p>${esc(X().courseName(s.course_id))}</p>`)
      + form("student_records", "Estado del alumno", select("academic_status", "Estado", Object.entries(ACAD), r.academic_status ?? "active", { empty: false })
        + input("start_date", "Fecha de inicio de clases", r.start_date, { type: "date", req: true }))
      + form("student_records", "Escuela anterior", input("prev_school", "Nombre de la escuela", r.prev_school, { max: 120 })
        + input("prev_grade", "Último grado cursado", r.prev_grade, { max: 40 }) + input("prev_address", "Dirección", r.prev_address) + input("prev_phone", "Teléfono", r.prev_phone, { max: 40 }));
  }

  // ---------- restricciones de comunicación (045) ----------
  const LEVELS = { normal: "Normal", separate: "Por separado", info_only: "Solo informativo", none: "Sin comunicación" };
  const LEVEL_HINT = {
    normal: "Recibe y escribe como siempre.",
    separate: "Recibe todo en conversaciones aparte; no ve lo que contesta el otro.",
    info_only: "Comunicados, informes y portal. Sin mensajes individuales ni escribir.",
    none: "Nada de este alumno: mensajes (tampoco el historial), comunicados, informes, portal ni invitación.",
  };
  const todayAR = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  const inForce = (r) => r.valid_from <= todayAR() && (!r.valid_to || r.valid_to >= todayAR());
  const loadRestrictions = (sid) => fetchAll(() => fa().from("guardian_restrictions").select("*").eq("student_id", sid).is("ended_at", null));
  const validity = (r) => `desde el ${fmtDate(r.valid_from)}${r.valid_to ? ` hasta el ${fmtDate(r.valid_to)}` : ""}`;

  function restrictionsPanel(s, gs, rows, roleOf, shared) {
    const dir = S.profile?.role === "direccion";
    const el = $("#lg-restr");
    if (!gs.length) return (el.innerHTML = "");
    el.innerHTML = card("Comunicación con cada responsable", `
      ${shared ? '<p class="banner">Hay responsables que comparten la misma cuenta: no se los puede separar y vale la restricción más estricta. Conviene que cada uno tenga su email.</p>' : ""}
      ${gs.map((g) => { const r = rows.find((x) => x.guardian_id === g.id), level = r?.level ?? "normal";
        const status = r ? `<span class="chip ${level === "separate" ? "info" : "alert"}">${LEVELS[level]}</span> <span class="hint">${validity(r)}${inForce(r) ? "" : " · no está vigente"}</span>` : '<span class="chip ok">Normal</span>';
        return `<div class="restr" data-g="${g.id}"><div class="restr-head"><b>${esc(g.last_name)}, ${esc(g.first_name)}</b> <span class="hint">${esc(roleOf(g).relation)}</span><span class="spacer"></span>${status}${dir ? ' <button data-redit>Cambiar</button>' : ""}</div>
          ${r ? `<p class="restr-why">${esc(r.reason)}${r.doc_path ? ` · <button class="link" data-rdoc="${r.id}">Ver respaldo</button>` : ""}</p>` : ""}
          ${dir ? `<div class="restr-form" hidden><div class="leg-fields">
              ${select("level", "Comunicación", Object.entries(LEVELS), level, { empty: false })}
              ${input("from", "Desde", r?.valid_from ?? todayAR(), { type: "date" })}
              ${input("to", "Hasta (vacío: sin fecha de fin)", r?.valid_to ?? "", { type: "date" })}
              ${area("reason", "Motivo o resolución *", r?.reason ?? "")}
              <label class="leg-wide">Respaldo (oficio o resolución; PDF, JPG o PNG, hasta 10 MB)<input type="file" data-rfile accept=".pdf,.jpg,.jpeg,.png"></label>
            </div><p class="hint" data-rhint>${LEVEL_HINT[level]}</p><button class="primary" data-rsave>Guardar</button></div>` : ""}</div>`; }).join("")}
      <p class="hint">${dir ? "Se aplica a este alumno, en Mensajes, informes y portal." : "Solo Dirección puede cambiarlas."}</p>`);
    $$("[data-redit]", el).forEach((b) => (b.onclick = () => { const f = $(".restr-form", b.closest(".restr")); f.hidden = !f.hidden; }));
    $$("[data-rdoc]", el).forEach((b) => (b.onclick = () => run(async () => {
      const r = rows.find((x) => x.id === b.dataset.rdoc);
      const { signedUrl } = check(await sb.storage.from("legajos").createSignedUrl(r.doc_path, 60));
      Object.assign(document.createElement("a"), { href: signedUrl, target: "_blank", rel: "noopener" }).click();
    })));
    $$(".restr", el).forEach((box) => {
      const f = $(".restr-form", box); if (!f) return;
      const val = (k) => $(`[data-f="${k}"]`, f).value.trim();
      $('[data-f="level"]', f).onchange = (e) => ($("[data-rhint]", f).textContent = LEVEL_HINT[e.target.value]);
      $("[data-rsave]", f).onclick = () => run(async () => {
        const g = gs.find((x) => x.id === box.dataset.g), prev = rows.find((x) => x.guardian_id === g.id);
        const level = val("level"), file = $("[data-rfile]", f).files[0];
        if (level !== "normal" && !val("reason")) return toast("Escribí el motivo.", true);
        if (level !== "normal" && val("to") && val("to") < val("from")) return toast("La fecha 'hasta' es anterior a 'desde'.", true);
        let path = prev?.doc_path ?? null, name = prev?.doc_name ?? null, uploaded = null;
        if (file && level !== "normal") {
          const ext = file.name.split(".").pop().toLowerCase();
          if (!["pdf", "jpg", "jpeg", "png"].includes(ext)) return toast("Solo PDF, JPG o PNG.", true);
          if (file.size > 10485760) return toast("El archivo supera los 10 MB.", true);
          path = uploaded = `s/${s.id}/restr-${crypto.randomUUID()}.${ext}`; name = file.name.slice(-200);
        }
        if (!confirm(`${g.first_name} ${g.last_name}: ${LEVELS[level]}.\n${LEVEL_HINT[level]}\n¿Guardar?`)) return;
        if (uploaded) check(await sb.storage.from("legajos").upload(uploaded, file));
        const res = await fa().rpc("set_restriction", { p_student: s.id, p_guardian: g.id, p_level: level, p_reason: val("reason") || null,
          p_from: val("from") || null, p_to: val("to") || null, p_doc_path: path, p_doc_name: name });
        if (res.error && uploaded) await sb.storage.from("legajos").remove([uploaded]);
        check(res);
        const role = roleOf(g);
        if (level === "none" && role.can_pick_up && confirm(`${g.first_name} todavía figura como "Puede retirar" a ${s.first_name ?? "este alumno"}. ¿Quitarle también ese permiso?`)) {
          check(await fa().from("student_guardians").upsert({ student_id: s.id, guardian_id: g.id, relation: role.relation,
            financial: role.financial, emergency: role.emergency, can_pick_up: false }, { onConflict: "student_id,guardian_id" }));
        }
        toast("Guardado"); X().renderFam();
      });
    });
  }

  // Responsables: la ficha de familia de siempre + roles de cada alumno + personas autorizadas a retirar.
  async function responsables(s, el) {
    const { famData } = X();
    el.innerHTML = `<div id="lg-restr"></div><div id="ff-detail"></div><div id="lg-roles"></div><div id="lg-pick"></div>`;
    const fams = famData.links.filter((l) => l.student_id === s.id).map((l) => l.family_id);
    const gs = famData.guardians.filter((g) => fams.includes(g.family_id));
    const restrP = Promise.all([loadRestrictions(s.id), gs.length ? fa().rpc("guardian_access", { p_guardian_ids: gs.map((g) => g.id) }).then(check) : []]);
    const [, links, picks] = await Promise.all([
      X().renderFamilyDetail(s.id),
      fetchAll(() => fa().from("student_guardians").select("*").eq("student_id", s.id)),
      fetchAll(() => fa().from("authorized_pickups").select("*").eq("student_id", s.id).order("last_name")),
    ]);
    const roleOf = (g) => links.find((l) => l.guardian_id === g.id) ?? { relation: g.relation, financial: false, emergency: g.emergency, can_pick_up: g.can_pick_up };
    $("#lg-roles").innerHTML = gs.length ? card(`Roles para ${esc(s.full_name)}`, `<div class="table-wrap"><table><thead><tr><th>Responsable</th><th>Parentesco</th><th class="num">Económico</th><th class="num">Emergencia</th><th class="num">Puede retirar</th></tr></thead>
      <tbody>${gs.map((g) => { const r = roleOf(g); return `<tr data-g="${g.id}"><td>${esc(g.last_name)}, ${esc(g.first_name)}</td><td><input data-r="relation" value="${esc(r.relation)}" maxlength="40" list="lg-rels"></td>
        ${["financial", "emergency", "can_pick_up"].map((k) => `<td class="num"><input type="checkbox" data-r="${k}" ${r[k] ? "checked" : ""}></td>`).join("")}</tr>`; }).join("")}</tbody></table></div>
      <datalist id="lg-rels">${["Padre", "Madre", "Tutor/a Legal", "Abuelo/a", "Otro"].map((x) => `<option>${x}</option>`).join("")}</datalist><p class="hint">Se guarda al cambiar.</p>`) : "";
    $$("#lg-roles tr[data-g]").forEach((tr) => $$("[data-r]", tr).forEach((i) => (i.onchange = () => run(async () => {
      const val = (k) => $(`[data-r="${k}"]`, tr);
      check(await fa().from("student_guardians").upsert({ student_id: s.id, guardian_id: tr.dataset.g, relation: val("relation").value.trim() || "Otro",
        financial: val("financial").checked, emergency: val("emergency").checked, can_pick_up: val("can_pick_up").checked }, { onConflict: "student_id,guardian_id" }));
      toast("Guardado"); X().renderFam();
    }))));
    const [restr, access] = await restrP;
    const users = (access ?? []).map((a) => a.user_id).filter(Boolean);
    restrictionsPanel(s, gs, restr, roleOf, new Set(users).size < users.length);
    const today = new Date().toLocaleDateString("sv-SE");
    $("#lg-pick").innerHTML = card("Autorizados a retirar", `<div class="table-wrap"><table><tbody>
      ${gs.filter((g) => roleOf(g).can_pick_up).map((g) => `<tr><td>${esc(g.last_name)}, ${esc(g.first_name)}</td><td>${esc(roleOf(g).relation)}</td><td>${esc(g.dni ?? "")}</td><td>${esc(g.phone ?? "")}</td><td><span class="chip">Responsable</span></td><td></td></tr>`).join("")}
      ${picks.map((p) => `<tr><td>${esc(p.last_name)}, ${esc(p.first_name)}</td><td>${esc(p.relation)}</td><td>${esc(p.dni)}</td><td>${esc(p.phone ?? "")}</td>
        <td>${p.valid_to && p.valid_to < today ? '<span class="chip warn">Vencida</span>' : p.valid_from && p.valid_from > today ? '<span class="chip info">Desde ' + fmtDate(p.valid_from) + "</span>" : p.valid_to ? "Hasta " + fmtDate(p.valid_to) : "Sin vencimiento"}${p.notes ? `<br><span class="hint">${esc(p.notes)}</span>` : ""}</td>
        <td class="num"><button class="danger" data-delpick="${p.id}">Quitar</button></td></tr>`).join("")}</tbody></table></div>
      <h2 style="margin-top:1rem">Agregar otra persona</h2><div class="leg-fields" id="lg-newpick">${input("first_name", "Nombre", "", { req: true, max: 80 })}${input("last_name", "Apellido", "", { req: true, max: 80 })}
      ${input("dni", "DNI", "", { req: true, max: 12 })}${input("phone", "Teléfono", "", { max: 40 })}${select("relation", "Relación con el alumno", same(PICK_REL), "", { req: true })}
      ${input("valid_from", "Válido desde", "", { type: "date" })}${input("valid_to", "Válido hasta (vacío: no vence)", "", { type: "date" })}${input("notes", "Notas", "", { max: 500 })}</div><button id="lg-addpick">Agregar</button>`);
    $("#lg-addpick").onclick = () => run(async () => {
      const row = { student_id: s.id };
      $$("#lg-newpick [data-f]").forEach((i) => (row[i.dataset.f] = i.value.trim() || null));
      row.dni = row.dni?.replace(/\D/g, "") || null;
      if (!row.first_name || !row.last_name || !row.relation || !/^\d{6,9}$/.test(row.dni ?? "")) return toast("Completá nombre, apellido, DNI y relación.", true);
      if (row.valid_from && row.valid_to && row.valid_to < row.valid_from) return toast("La fecha 'hasta' es anterior a 'desde'.", true);
      check(await fa().from("authorized_pickups").insert(row)); toast("Agregado"); X().renderFam();
    });
    $$("[data-delpick]").forEach((b) => (b.onclick = () => run(async () => {
      if (!confirm("¿Quitar esta autorización?")) return;
      check(await fa().from("authorized_pickups").delete().eq("id", b.dataset.delpick)); X().renderFam();
    })));
  }

  const docsData = (s) => Promise.all([
    fetchAll(() => fa().from("document_types").select("*").order("sort")),
    fetchAll(() => fa().from("student_documents").select("*").eq("student_id", s.id).order("created_at")),
  ]);
  async function documentos(s, el, m, dataP = docsData(s)) {
    const [types, docs] = await dataP;
    const name = (k) => types.find((t) => t.key === k)?.name ?? k;
    const missing = types.filter((t) => t.required && !docs.some((d) => d.type_key === t.key));
    el.innerHTML = card("Documentos", `<p>${missing.length ? `<span class="chip warn">Faltan ${missing.length} de ${m.docs_total} requeridos</span> <span class="hint">${esc(missing.map((t) => t.name).join(" · "))}</span>` : '<span class="chip ok">Requeridos completos</span>'}</p>
      <div class="toolbar"><label>Tipo de documento <select id="lg-type">${types.map((t) => `<option value="${esc(t.key)}">${esc(t.name)}${t.required ? " *" : ""}</option>`).join("")}</select></label>
        <label>Archivo (PDF, JPG o PNG, hasta 10 MB) <input type="file" id="lg-file" accept=".pdf,.jpg,.jpeg,.png"></label><button class="primary" id="lg-up">Subir</button></div>
      <div class="table-wrap"><table><thead><tr><th>Documento</th><th>Archivo</th><th>Cargado</th><th></th></tr></thead><tbody>
      ${docs.map((d) => `<tr><td>${esc(name(d.type_key))}</td><td>${esc(d.file_name)}</td><td>${new Date(d.created_at).toLocaleDateString("es-AR")}</td>
        <td class="num" style="white-space:nowrap"><button data-open="${d.id}">Ver</button> <button class="danger" data-deldoc="${d.id}">Borrar</button></td></tr>`).join("") || '<tr><td colspan="4" class="muted">Sin documentos cargados.</td></tr>'}</tbody></table></div>`);
    $("#lg-up").onclick = () => run(async () => {
      const f = $("#lg-file").files[0];
      if (!f) return toast("Elegí un archivo.", true);
      const ext = f.name.split(".").pop().toLowerCase();
      if (!["pdf", "jpg", "jpeg", "png"].includes(ext)) return toast("Solo PDF, JPG o PNG.", true);
      if (f.size > 10485760) return toast("El archivo supera los 10 MB.", true);
      const path = `s/${s.id}/${crypto.randomUUID()}.${ext}`;
      $("#lg-up").disabled = true;
      check(await sb.storage.from("legajos").upload(path, f));
      const res = await fa().from("student_documents").insert({ student_id: s.id, type_key: $("#lg-type").value, path, file_name: f.name.slice(-200) });
      if (res.error) await sb.storage.from("legajos").remove([path]);
      check(res); toast("Documento cargado"); X().renderFam();
    });
    $$("[data-open]").forEach((b) => (b.onclick = () => run(async () => {
      const d = docs.find((x) => x.id === b.dataset.open);
      const { signedUrl } = check(await sb.storage.from("legajos").createSignedUrl(d.path, 60));
      const a = Object.assign(document.createElement("a"), { href: signedUrl, target: "_blank", rel: "noopener" });
      a.click();
    })));
    $$("[data-deldoc]").forEach((b) => (b.onclick = () => run(async () => {
      const d = docs.find((x) => x.id === b.dataset.deldoc);
      if (!confirm(`¿Borrar "${d.file_name}"? No se puede deshacer.`)) return;
      check(await fa().from("student_documents").delete().eq("id", d.id));
      check(await sb.storage.from("legajos").remove([d.path])); X().renderFam();
    })));
  }

  const TABLE = { student_records: "Datos del legajo", student_health: "Salud", student_documents: "Documentos", authorized_pickups: "Autorizados a retirar", student_guardians: "Roles de responsables", family_students: "Grupo familiar", guardians: "Responsables", guardian_restrictions: "Restricciones de comunicación" };
  const ACTION = { INSERT: "Creado", UPDATE: "Modificado", DELETE: "Borrado" };
  const historyData = (s) => fa().rpc("legajo_history", { p_student: s.id }).then(check);
  async function historial(s, el, rowsP = historyData(s)) {
    const rows = (await rowsP) ?? [];
    el.innerHTML = card("Historial", `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Usuario</th><th>Sección</th><th>Acción</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${new Date(r.at).toLocaleString("es-AR")}</td><td>${esc(r.who)}</td><td>${esc(TABLE[r.table_name] ?? r.table_name)}</td><td>${ACTION[r.action] ?? esc(r.action)}</td></tr>`).join("") || '<tr><td colspan="4" class="muted">Sin cambios todavía.</td></tr>'}</tbody></table></div>`);
  }

  // ---------- un legajo ----------
  async function detail(s) {
    const { famData, box, F } = X();
    const fams = famData.links.filter((l) => l.student_id === s.id).map((l) => famData.families.find((f) => f.id === l.family_id)).filter(Boolean);
    const gs = famData.guardians.filter((g) => fams.some((f) => f.id === g.family_id));
    // Hermanos: los otros chicos de sus grupos familiares (los activos; los dados de baja no figuran).
    const sibs = [...new Set(famData.links.filter((l) => fams.some((f) => f.id === l.family_id) && l.student_id !== s.id).map((l) => l.student_id))]
      .map((id) => famData.all.find((x) => x.id === id)).filter(Boolean);
    const teachersP = window.LEGDOC ? window.LEGDOC.studentPanel(s).catch(() => "") : "";
    // Los datos de la pestaña abierta se piden junto con el resto, no después.
    const sec = L.sec;   // si se cambia de pestaña mientras carga, este dibujo sigue con la suya
    const turn = L.turn = (L.turn ?? 0) + 1;   // y si ya empezó otro dibujo, este no pisa la pantalla
    const secP = sec === 3 ? docsData(s) : sec === 5 ? historyData(s) : null;
    secP?.catch(() => {});
    const [sum, rec, health, acc, links, restr] = await Promise.all([
      summaries([s.id]), one("student_records", s.id), one("student_health", s.id),
      gs.length ? fa().rpc("guardian_access", { p_guardian_ids: gs.map((g) => g.id) }).then(check) : [],
      fetchAll(() => fa().from("student_guardians").select("*").eq("student_id", s.id)),
      loadRestrictions(s.id),
    ]);
    const limits = restr.filter(inForce).map((r) => { const g = gs.find((x) => x.id === r.guardian_id); return g ? `${esc(g.first_name)} ${esc(g.last_name)}: <b>${LEVELS[r.level]}</b>` : ""; }).filter(Boolean);
    const teachers = await teachersP;
    if (turn !== L.turn) return;
    const m = sum[s.id], st = m.file_status, dir = S.profile?.role === "direccion";
    const withUser = new Set((acc ?? []).filter((a) => a.user_id).map((a) => a.guardian_id));
    const role = (g, k) => (links.find((l) => l.guardian_id === g.id) ?? g)[k];
    const actions = st === "review" ? (dir ? `<button data-state="observed">Observar</button> <button class="primary" data-state="approved">Aprobar</button>` : "")
      : st === "approved" ? `<button data-state="draft">Reabrir</button>`
      : `<button class="primary" data-state="review" ${m.pct < 70 ? "disabled" : ""}>Enviar a revisión</button>${m.pct < 70 ? ' <span class="hint">Se habilita con 70 %</span>' : ""}`;
    box().innerHTML = `
      <p><button id="lg-back">← Todos los legajos</button></p>
      <div class="panel"><div class="leg-head"><span class="leg-av">${esc(initials(s.full_name))}</span>
          <div><h2>${esc(s.full_name)}</h2><span class="hint">DNI ${esc(rec.dni ?? "sin cargar")} · ${esc(X().courseName(s.course_id))}${fams.length ? " · " + fams.map(code).join(" / ") : ""}</span></div>
          <span class="spacer"></span>${chip(st)} <span class="chip">${ACAD[rec.academic_status ?? "active"]}</span></div>
        ${st === "observed" ? `<p class="banner">Observación de Dirección: ${esc(rec.review_note)}</p>` : ""}
        ${limits.length ? `<p class="banner restr-banner">🔒 Comunicación con restricciones · ${limits.join(" · ")} <button class="link" data-sec="1">Ver</button></p>` : ""}
        <div class="leg-head" style="margin-top:.8rem">${bar(m.pct)}<span class="spacer"></span><button data-ficha="${s.id}" ${window.FICHA ? "" : "hidden"}>Ficha 360°</button> <button data-att ${sectionOn("fam_asis") ? "" : "hidden"}>Ver asistencia</button> ${actions}</div></div>
      <div class="leg-secs">${SECS.map((n, i) => `<button data-sec="${i}" class="${i === sec ? "on" : ""}">${n}${i < 5 ? (m.pending.some((p) => p.s === i) ? ' <i class="leg-dot">●</i>' : ' <i class="leg-ok">✓</i>') : ""}</button>`).join("")}</div>
      <div class="leg-layout"><div id="lg-body"></div><aside>
        <div class="panel"><h2>Responsables</h2>${gs.map((g) => `<p>${esc(g.last_name)}, ${esc(g.first_name)}<br>${role(g, "emergency") ? '<span class="chip alert" title="Emergencia">E</span>' : ""}${withUser.has(g.id) ? '<span class="chip ok" title="Con cuenta">U</span>' : ""}${role(g, "can_pick_up") ? '<span class="chip info" title="Puede retirar">R</span>' : ""}</p>`).join("") || '<p class="hint">Sin cargar</p>'}
          <p class="hint">${withUser.size}/${gs.length} con cuenta · E emergencia · U usuario · R retiro</p><button data-sec="1">Gestionar invitaciones</button></div>
        <div class="panel"><h2>Hermanos en el colegio</h2>${sibs.length ? `<div class="leg-sibs">${sibs.map((h) => `<button class="leg-sib" data-sib="${h.id}" title="Abrir su legajo"><span class="leg-sib-av">${esc(initials(h.full_name))}</span><span class="leg-sib-txt"><b>${esc(h.full_name)}</b><small>${esc(X().courseName(h.course_id))}</small></span><span class="leg-sib-go">›</span></button>`).join("")}</div>` : `<p class="hint">${fams.length ? "No tiene hermanos en el colegio." : "Sin familia cargada."}</p>`}</div>
        ${teachers}
        <div class="panel"><h2>Pendiente (${m.pending.length})</h2>${m.pending.length ? `<ul>${m.pending.map((p) => `<li><button class="link" data-sec="${p.s}">${esc(p.label)}</button></li>`).join("")}</ul>` : '<p class="hint">Nada pendiente.</p>'}</div>
      </aside></div>`;
    $("#lg-back").onclick = () => { F.famStudent = null; L.reuse = true; X().renderFam(); };
    $$("[data-sib]").forEach((b) => (b.onclick = () => { F.famStudent = b.dataset.sib; L.reuse = true; X().renderFam(); window.scrollTo(0, 0); }));
    window.LEGDOC?.bindStudentPanel(s);
    $("[data-ficha]")?.addEventListener("click", () => window.FICHA?.open(s, { from: "legajo" }));
    $("[data-att]").onclick = () => { F.tab = "asis"; F.view = "cal"; F.course = s.course_id; F.calWho = s.id; $$("[data-fam-tab]").forEach((x) => x.classList.toggle("active", x.dataset.famTab === "asis")); X().renderFam(); };
    $$("#fam-main [data-sec]").forEach((b) => (b.onclick = () => { L.sec = Number(b.dataset.sec); L.reuse = true; X().renderFam(); }));
    $$("[data-state]").forEach((b) => (b.onclick = () => run(async () => {
      let note = null;
      if (b.dataset.state === "observed") { note = prompt("Observación para Preceptoría:"); if (!note?.trim()) return; }
      check(await fa().rpc("set_file_status", { p_student: s.id, p_status: b.dataset.state, p_note: note }));
      toast("Legajo actualizado"); X().renderFam();
    })));
    const body = $("#lg-body");
    if (sec === 1) await responsables(s, body);
    else if (sec === 3) await documentos(s, body, m, secP);
    else if (sec === 5) await historial(s, body, secP);
    else if (sec === 6) { if (window.DISC) await window.DISC.legajoTab(s, body); }
    else { L.sid = s.id; body.innerHTML = [personal(s, rec), , salud(s, health), , academico(s, rec)][sec]; bindForms(s.id); }
  }

  window.LEG = {
    // Desde Disciplina: abre el legajo del alumno en la pestaña Disciplina.
    openDisciplina(id) { L.sec = 6; window.NXNAV.navigate("f:fam", { student: id }); },
    // Desde Mensajes (ficha de la persona): abre el legajo del alumno en Datos.
    open(id) { L.sec = 0; return window.NXNAV.navigate("f:fam", { student: id }); },
    // Desde el Inicio de Dirección: la lista de legajos filtrada en "En revisión".
    showReview() { L.filter = "review"; window.NXNAV.navigate("f:fam"); },
    async render() {
      const { F, famData } = X();
      if (!F.famStudent && window.LEGDOC?.active()) return window.LEGDOC.render();   // docentes: no usan las familias
      // Las familias se vuelven a pedir salvo al navegar dentro del legajo (después de guardar, sí se piden).
      const reuse = L.reuse && famData.guardians.length; L.reuse = false;
      if (!reuse) L.listCache = null;   // hubo un guardado o se entra de nuevo: datos frescos
      await Promise.all([reuse ? null : X().loadFamilies(), X().allStudents()]);
      const s = F.famStudent && famData.all.find((x) => x.id === F.famStudent);
      if (!s && window.LEGDOC?.active()) return window.LEGDOC.render();
      if (s) await detail(s); else await list();
    },
    // Ajustes: qué documentos son obligatorios (solo Dirección).
    async settings(el) {
      const types = await fetchAll(() => fa().from("document_types").select("*").order("sort"));
      el.innerHTML = `<h2>Documentos del legajo</h2><p class="hint">Tildá los obligatorios.</p>
        ${types.map((t) => `<label class="check"><input type="checkbox" data-dt="${esc(t.key)}" ${t.required ? "checked" : ""}> ${esc(t.name)}</label>`).join("")}
        <div class="toolbar"><label>Nuevo tipo de documento <input id="lg-newtype" maxlength="80"></label><button id="lg-addtype">Agregar</button></div>`;
      $$("[data-dt]", el).forEach((i) => (i.onchange = () => run(async () => { check(await fa().from("document_types").update({ required: i.checked }).eq("key", i.dataset.dt)); toast("Guardado"); })));
      $("#lg-addtype", el).onclick = () => run(async () => {
        const name = $("#lg-newtype", el).value.trim();
        if (!name) return;
        check(await fa().from("document_types").insert({ name })); toast("Agregado"); window.LEG.settings(el);
      });
    },
  };
})();
