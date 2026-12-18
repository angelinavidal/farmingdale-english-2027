// Simulador de Families & Attendance (migración 014) para tests/preview.html. SOLO para probar la interfaz:
// copia en JavaScript las reglas de la base (permisos, flujo de informes, importación). ?role=preceptoria
(function () {
  const T = window.MOCK_DB;
  const TABLES = ["settings", "days_off", "attendance", "attendance_days", "families", "guardians", "family_students", "monthly_reports", "email_queue", "invites", "conversations", "conv_staff", "messages", "conv_reads", "conv_pins", "message_flags", "flag_notes", "events", "student_guardians", "student_records", "student_health", "authorized_pickups", "document_types", "student_documents", "guardian_restrictions", "admission_settings", "admission_vacancies", "admission_applicants", "admission_guardians", "admission_evaluations", "admission_private", "admission_log", "posts", "post_likes", "post_saves", "post_comments"];
  for (const t of TABLES) T["familias." + t] ??= [];
  const F = (t) => T["familias." + t];
  F("settings").push({ id: 1, school_year: 2027, t1_start: "2027-03-01", t1_end: "2027-05-28", t2_start: "2027-05-31", t2_end: "2027-09-03", t3_start: "2027-09-06", t3_end: "2027-12-10", late_weight: 0.5, early_weight: 0.5, yearly_limit: 20, warn_pct: 80, mail_from_name: "Farmingdale College", mail_reply_to: null, auto_send: false, auto_send_day: 5, daily_limit: 280, invite_hourly_limit: 25, noapp_mail: false, school_contact: null, ai_moderation: false, mail_enabled: new URLSearchParams(location.search).get("mail") !== "0" });
  const KEY = { settings: ["id"], days_off: ["date"], attendance: ["student_id", "date"], attendance_days: ["course_id", "date"],
    families: ["id"], guardians: ["id"], family_students: ["family_id", "student_id"], monthly_reports: ["id"], email_queue: ["id"], invites: ["id"], conversations: ["id"], messages: ["id"], events: ["id"], conv_staff: ["conversation_id", "user_id"], conv_reads: ["conversation_id", "user_id"], conv_pins: ["user_id", "conversation_id"], message_flags: ["id"], flag_notes: ["id"],
    guardian_restrictions: ["id"], admission_settings: ["id"], admission_vacancies: ["cycle", "stage", "level"], admission_applicants: ["id"], admission_guardians: ["id"], admission_evaluations: ["id"], admission_private: ["applicant_id"], admission_log: ["id"], student_guardians: ["student_id", "guardian_id"], student_records: ["student_id"], student_health: ["student_id"], authorized_pickups: ["id"], document_types: ["key"], student_documents: ["id"] };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const weekend = (s) => { const [y, m, d] = s.split("-").map(Number); return [0, 6].includes(new Date(y, m - 1, d).getDay()); };
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const err = (message) => ({ data: null, error: { message } });

  // Admisiones (046): ajustes y algunos postulantes de ejemplo.
  F("admission_settings").push({ id: 1, cycle: 2028, reserve_days: 7, documents: ["DNI del alumno", "Partida de nacimiento", "Último boletín"], evaluations: ["Entrevista con la familia", "Diagnóstico de inglés"] });
  [["Paz", "Mora", "jardin", 3, "inquiry"], ["Díaz", "Olivia", "jardin", 4, "visit"], ["Gómez", "Valentina", "primaria", 3, "evaluation"]].forEach(([last_name, first_name, stage, level, step], i) => {
    const id = "adm-" + i;
    F("admission_applicants").push({ id, cycle: 2028, stage, level, last_name, first_name, step, step_since: "2026-12-01", priority: i === 2 ? "sibling" : "none", documents: [], consent: true, resolution: null, created_at: "2026-11-12T12:00:00Z" });
    F("admission_guardians").push({ id: "admg-" + i, applicant_id: id, last_name, first_name: "Laura", relation: "Madre", email: "laura@ejemplo.com", phone: "11 5555-0000" });
  });

  // ---------- datos de ejemplo (desactivar con ?demo=0) ----------
  if (new URLSearchParams(location.search).get("demo") !== "0") {
    const uuid = () => crypto.randomUUID();
    const ts = new Date().toISOString(), meta = { created_by: "u-preceptoria", created_at: ts, updated_by: "u-preceptoria", updated_at: ts };
    let seed = 7; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const NAMES = ["María", "Laura", "Carolina", "Paula", "Andrea", "Lucía", "Diego", "Martín", "Pablo", "Gustavo", "Javier", "Sergio"];
    const byLast = {};
    T.students.forEach((s, i) => {
      if (i % 9 === 8) return;   // algunos alumnos sin familia cargada
      const last = s.last_name.split(" ")[0];
      // Hermanos: mismo primer apellido en cursos distintos comparten familia (a veces).
      let fam = byLast[last] && rnd() < 0.6 && !F("family_students").some((l) => l.family_id === byLast[last] && T.students.find((x) => x.id === l.student_id)?.course_id === s.course_id) ? byLast[last] : null;
      if (!fam) {
        fam = uuid(); byLast[last] = fam;
        F("families").push({ id: fam, name: s.last_name, notes: null, ...meta });
        const mom = { id: uuid(), family_id: fam, last_name: ["Sosa", "Gómez", "Fernández", "Rodríguez", "López", "Díaz"][i % 6], first_name: NAMES[i % 6], relation: "Madre",
          dni: String(25000000 + i * 137), email: `madre${i}@ejemplo.com`, phone: `11 5555-${String(1000 + i).slice(-4)}`, phone2: null, address: `Calle ${100 + i}`,
          receives_reports: true, emergency: true, can_pick_up: true, notes: null, ...meta };
        const dad = { id: uuid(), family_id: fam, last_name: last, first_name: NAMES[6 + (i % 6)], relation: "Padre",
          dni: String(24000000 + i * 131), email: i % 4 ? `padre${i}@ejemplo.com` : null, phone: `11 4444-${String(2000 + i).slice(-4)}`, phone2: null, address: null,
          receives_reports: i % 7 !== 0, emergency: false, can_pick_up: true, notes: null, ...meta };
        F("guardians").push(mom, dad);
      }
      F("family_students").push({ family_id: fam, student_id: s.id });
    });
    // Asistencia de los últimos 70 días hábiles y de marzo–junio de 2027 (las notas de prueba son de 2027).
    const days = [];
    for (let d = new Date(), n = 0; n < 70; d.setDate(d.getDate() - 1)) { const s = iso(d); if (!weekend(s)) { days.push(s); n++; } }
    for (let d = new Date(2027, 2, 1); d < new Date(2027, 5, 30); d.setDate(d.getDate() + 1)) { const s = iso(d); if (!weekend(s)) days.push(s); }
    const today = iso(new Date());
    F("days_off").push({ date: days[12], reason: "Jornada institucional", ...meta });
    for (const day of days) {
      if (day === days[12] || (day === today)) continue;
      for (const c of T.courses) F("attendance_days").push({ course_id: c.id, date: day, taken_by: "u-preceptoria", taken_at: day + "T12:30:00Z" });
    }
    T.students.forEach((s, i) => {
      const risk = i % 11 === 0 ? 0.12 : 0.03;
      for (const day of days) {
        if (day === days[12] || day === today) continue;
        const r = rnd();
        const st = r < risk ? "absent" : r < risk + 0.025 ? "late" : r < risk + 0.03 ? "early_leave" : null;
        if (st) F("attendance").push({ student_id: s.id, date: day, status: st, justified: st === "absent" && rnd() < 0.5, reason: null, ...meta });
      }
    });
  }

  // ---------- legajos (026) ----------
  ["DNI del Alumno (Frente)", "DNI del Alumno (Dorso)", "Partida de Nacimiento", "Permiso de Imagen", "Reglamento Firmado", "Carnet de Vacunación", "Libre Deuda (Institución Anterior)", "DNI del Responsable", "Foto Carnet", "Otro"]
    .forEach((name, i) => F("document_types").push({ key: "d" + i, name, required: i < 7, sort: i + 1 }));
  F("families").forEach((f, i) => (f.code = i + 1));
  function legajo(sid) {
    const r = F("student_records").find((x) => x.student_id === sid) ?? {}, h = F("student_health").find((x) => x.student_id === sid) ?? {};
    const fams = F("family_students").filter((l) => l.student_id === sid).map((l) => l.family_id);
    const gs = F("guardians").filter((g) => fams.includes(g.family_id)).map((g) => ({ ...g, ...F("student_guardians").find((x) => x.student_id === sid && x.guardian_id === g.id) }));
    const req = F("document_types").filter((t) => t.required), have = (k) => F("student_documents").some((d) => d.student_id === sid && d.type_key === k);
    const c = [[0, "Nombre", true], [0, "Apellido", true], [0, "DNI del alumno", r.dni], [0, "Fecha de nacimiento", r.birth_date],
      [1, "Responsable del alumno", gs.length], [1, "Teléfono de los responsables", gs.length && gs.every((g) => g.phone)], [1, "Contacto de emergencia", gs.some((g) => g.emergency)],
      [2, "Tipo de cobertura médica", h.coverage_type], [2, "Teléfono de emergencia", h.emergency_phone], ...req.map((t) => [3, t.name, have(t.key)]),
      [4, "Curso", true], [4, "Fecha de inicio de clases", r.start_date]];
    const done = c.filter((x) => x[2]).length;
    return { student_id: sid, done, total: c.length, pct: Math.floor((100 * done) / c.length), pending: c.filter((x) => !x[2]).map(([s, label]) => ({ s, label })),
      docs_done: req.filter((t) => have(t.key)).length, docs_total: req.length, file_status: r.file_status ?? "draft" };
  }
  function legajoRpc(f, args, ctx) {
    const role = ctx.me().role, staff = ["direccion", "preceptoria"].includes(role);
    if (!staff) return f === "set_file_status" ? err("Solo Dirección o Preceptoría.") : { data: [], error: null };
    if (f === "legajo_summary") return { data: args.p_ids.map(legajo), error: null };
    if (f === "legajo_history") return { data: T.audit_log.filter((l) => /^(student_|authorized|guardians|family_students)/.test(l.table_name) && (l.new_data ?? l.old_data)?.student_id === args.p_student)
      .reverse().map((l) => ({ at: l.at, who: l.user_email, table_name: l.table_name, action: l.action })), error: null };
    let r = F("student_records").find((x) => x.student_id === args.p_student);
    if (!r) F("student_records").push((r = { student_id: args.p_student, file_status: "draft" }));
    if (args.p_status === "review" && legajo(args.p_student).pct < 70) return err("Para enviar a revisión el legajo tiene que estar al 70 % o más.");
    if (["approved", "observed"].includes(args.p_status) && role !== "direccion") return err("Solo Dirección aprueba u observa legajos.");
    Object.assign(r, { file_status: args.p_status, review_note: args.p_note });
    return { data: null, error: null };
  }

  // ---------- familias con cuenta (017) ----------
  function myKids(ctx) {
    const fams = F("guardians").filter((g) => g.user_id === ctx.uid).map((g) => g.family_id);
    return [...new Set(F("family_students").filter((l) => fams.includes(l.family_id)).map((l) => l.student_id))];
  }
  let FAMCTX = null;
  const kidCourses = (ctx) => [...new Set(T.students.filter((s) => myKids(ctx).includes(s.id)).map((s) => s.course_id))];
  const myFams = (ctx) => [...new Set(F("guardians").filter((g) => g.user_id === ctx.uid).map((g) => g.family_id))];
  const name = (uid) => { const p = T.profiles.find((x) => x.id === uid); if (p) return p.full_name || p.email; const g = F("guardians").find((x) => x.user_id === uid); return g ? g.first_name + " " + g.last_name : "—"; };
  const isFamUser = (uid) => uid === "u-familia" || F("guardians").some((g) => g.user_id === uid && !T.profiles.some((p) => p.id === uid && p.role !== "familia"));
  const teach = (ctx, edit) => T.course_access.filter((a) => a.user_id === ctx.uid && (a.can_edit || !edit)).map((a) => a.course_id);
  const levelOf = (g, s) => F("guardian_restrictions").find((r) => r.guardian_id === g && r.student_id === s && !r.ended_at)?.level ?? "normal";
  function canSee(ctx, c) {
    const role = ctx.me().role;
    if (role === "direccion") return true;
    if (role === "familia") {
      if (c.kind === "direct") return myFams(ctx).includes(c.family_id) && (!c.guardian_ids || F("guardians").some((g) => g.user_id === ctx.uid && c.guardian_ids.includes(g.id)));
      return (!c.audience || c.audience.some((x) => kidCourses(ctx).includes(x))) && F("messages").some((m) => m.conversation_id === c.id && m.status !== "draft" && m.send_at <= new Date().toISOString());
    }
    return c.created_by === ctx.uid || F("conv_staff").some((s) => s.conversation_id === c.id && s.user_id === ctx.uid);
  }
  const amMember = (ctx, c) => c.created_by === ctx.uid || F("conv_staff").some((s) => s.conversation_id === c.id && s.user_id === ctx.uid);
  const canPost = (ctx, c) => canSee(ctx, c) && ctx.me().role !== "consulta" && (c.kind === "direct" || ctx.me().role === "direccion" || c.created_by === ctx.uid);
  const ROLE_ORD = { direccion: 1, preceptoria: 2, docente: 3, consulta: 4 };
  const visMsg = (ctx, m) => (m.status !== "draft" && m.send_at <= new Date().toISOString()) || m.author_id === ctx.uid || (m.status === "scheduled" && ctx.me().role === "direccion");
  function addMsg(ctx, conv, body, att, sendAt, draft) {
    const now = new Date().toISOString(), sched = !draft && sendAt && sendAt > new Date(Date.now() + 60e3).toISOString();
    const m = { id: crypto.randomUUID(), conversation_id: conv, author_id: ctx.uid, body: body ?? "", attachments: att ?? [], status: draft ? "draft" : sched ? "scheduled" : "sent", send_at: sched ? sendAt : now, created_at: now };
    F("messages").push(m); markRead(ctx, conv); return m.id;
  }
  function markRead(ctx, conv) { const r = F("conv_reads").find((x) => x.conversation_id === conv && x.user_id === ctx.uid); if (r) Object.assign(r, { read_at: new Date().toISOString(), marked_unread: false }); else F("conv_reads").push({ conversation_id: conv, user_id: ctx.uid, read_at: new Date().toISOString() }); }
  const famUsersOf = (aud) => [...new Set(F("guardians").filter((g) => g.user_id && F("family_students").some((l) => l.family_id === g.family_id && (!aud || aud.includes(T.students.find((s) => s.id === l.student_id)?.course_id)))).map((g) => g.user_id))];
  const audLabel = (a) => !a ? "Todo el colegio" : a.map((x) => T.courses.find((c) => c.id === x)?.name ?? x).join(", ");
  function msgRpc(f, args, ctx) {
    const role = ctx.me().role, now = new Date().toISOString(), conv = (id) => F("conversations").find((c) => c.id === id);
    const fail = (m) => ({ data: null, error: { message: m } });
    // 054: mensajes marcados.
    if (f === "flag_message") {
      if (role === "familia") return fail("Solo el personal del colegio puede marcar mensajes.");
      const m = F("messages").find((x) => x.id === args.p_msg);
      if (!m) return fail("No encontramos ese mensaje.");
      const prev = F("message_flags").find((x) => x.message_id === m.id && x.source === "manual" && x.flagged_by === ctx.uid);
      if (prev) Object.assign(prev, { reason: args.p_reason, status: "pendiente" });
      else F("message_flags").push({ id: crypto.randomUUID(), message_id: m.id, conversation_id: m.conversation_id, source: "manual", category: "otro", severity: "media",
        reason: args.p_reason, flagged_by: ctx.uid, status: "pendiente", review_note: null, reviewed_by: null, reviewed_at: null, created_at: now });
      return { data: prev?.id ?? F("message_flags").at(-1).id };
    }
    if (f === "review_flag") {
      if (role !== "direccion") return fail("Solo Dirección revisa los mensajes marcados.");
      const x = F("message_flags").find((y) => y.id === args.p_id); if (!x) return fail("No encontramos esa marca.");
      Object.assign(x, { status: args.p_status, review_note: args.p_status === "cerrado" ? x.review_note : args.p_note || null, reviewed_by: args.p_status === "pendiente" ? null : ctx.uid, reviewed_at: args.p_status === "pendiente" ? null : now });
      if (args.p_status === "cerrado" && args.p_note) F("flag_notes").push({ id: crypto.randomUUID(), flag_id: x.id, note: args.p_note, created_by: ctx.uid, author: name(ctx.uid), created_at: now });
      return { data: null };
    }
    if (f === "add_flag_note") {
      if (role !== "direccion") return fail("Solo Dirección escribe el seguimiento.");
      F("flag_notes").push({ id: crypto.randomUUID(), flag_id: args.p_id, note: args.p_note, created_by: ctx.uid, author: name(ctx.uid), created_at: now });
      return { data: null };
    }
    if (f === "add_staff") {
      if (!["direccion", "preceptoria", "docente"].includes(role)) return fail("Solo el personal del colegio puede agregar destinatarios.");
      let n = 0;
      for (const u of args.p_staff ?? []) if (!F("conv_staff").some((x) => x.conversation_id === args.p_conv && x.user_id === u)) { F("conv_staff").push({ conversation_id: args.p_conv, user_id: u }); n++; }
      return { data: n };
    }
    if (f === "flagged_messages") {
      if (role !== "direccion") return { data: [] };
      const rows = F("message_flags").filter((x) => args.p_all || ["pendiente", "seguimiento"].includes(x.status)).map((x) => {
        const m = F("messages").find((y) => y.id === x.message_id) ?? {}, c = conv(x.conversation_id) ?? {};
        return { ...x, subject: c.subject, title: c.kind === "announcement" ? "Comunicado" : !c.family_id ? "Mensaje interno" : "Familia " + (F("families").find((y) => y.id === c.family_id)?.name ?? ""),
          student_name: T.students.find((s) => s.id === c.student_id)?.full_name ?? null, author_name: name(m.author_id), from_family: isFamUser(m.author_id),
          body: (m.body ?? "").slice(0, 600), send_at: m.send_at, flagged_by_name: x.flagged_by ? name(x.flagged_by) : null, reviewed_by_name: x.reviewed_by ? name(x.reviewed_by) : null };
      }).sort((a, b) => (a.status === "pendiente") === (b.status === "pendiente") ? (a.created_at < b.created_at ? 1 : -1) : a.status === "pendiente" ? -1 : 1);
      return { data: rows };
    }
    if (f === "unanswered") {
      // Igual que familias.unanswered() (053), pero con 24 h hábiles simplificadas: salta sábados y domingos.
      if (role === "familia") return { data: [] };
      const due = (t) => { let d = new Date(t), left = 24 * 3600e3; while (left > 0) { const day = d.getDay(), eod = new Date(d); eod.setHours(24, 0, 0, 0);
        if (day === 0 || day === 6) { d = eod; continue; } const step = Math.min(left, eod - d); d = new Date(+d + step); left -= step; } return d.toISOString(); };
      const out = F("conversations").filter((c) => c.kind === "direct" && c.family_id && (role === "direccion" || amMember(ctx, c))).map((c) => {
        const live = F("messages").filter((m) => m.conversation_id === c.id && m.status !== "draft" && m.send_at <= now).sort((a, b) => (a.send_at < b.send_at ? -1 : 1));
        const lastStaff = live.filter((m) => !isFamUser(m.author_id)).at(-1)?.send_at ?? "";
        const since = live.find((m) => isFamUser(m.author_id) && m.send_at > lastStaff)?.send_at;
        if (!since) return null;
        const d = due(since);
        return { id: c.id, title: "Familia " + (F("families").find((x) => x.id === c.family_id)?.name ?? ""), subject: c.subject,
          student_name: T.students.find((s) => s.id === c.student_id)?.full_name ?? null, waiting_since: since, due_at: d, overdue: d <= now, am_member: amMember(ctx, c) };
      }).filter(Boolean).sort((a, b) => (a.waiting_since < b.waiting_since ? -1 : 1));
      return { data: out };
    }
    if (f === "inbox") {
      const box = args.p_box;
      const out = F("conversations").filter((c) => canSee(ctx, c) && (!args.p_only_mine || amMember(ctx, c))).map((c) => {
        const vis = F("messages").filter((m) => m.conversation_id === c.id && visMsg(ctx, m)).sort((a, b) => (a.send_at < b.send_at ? -1 : 1));
        const live = vis.filter((m) => m.status !== "draft" && m.send_at <= now), last = (["scheduled", "drafts"].includes(box) ? vis : live).at(-1);
        const pend = vis.find((m) => m.status === (box === "drafts" ? "draft" : "scheduled") && (m.author_id === ctx.uid || (box === "scheduled" && role === "direccion")));
        const read = F("conv_reads").find((r) => r.conversation_id === c.id && r.user_id === ctx.uid)?.read_at ?? "";
        const staffNames = (excl) => F("conv_staff").filter((s) => s.conversation_id === c.id && s.user_id !== excl).map((s) => name(s.user_id)).join(", ");
        const title = c.kind === "announcement" ? "Comunicado · " + audLabel(c.audience) : role === "familia" ? (staffNames() || "Colegio")
          : !c.family_id ? "Interno · " + staffNames(ctx.uid) : "Familia " + (F("families").find((x) => x.id === c.family_id)?.name ?? "");
        return { c, live, id: c.id, kind: c.kind, subject: c.subject, title, student_name: T.students.find((s) => s.id === c.student_id)?.full_name ?? null, last_at: last?.send_at ?? c.created_at,
          last_body: (last?.body ?? "").slice(0, 160), last_author: last ? name(last.author_id) : null, unread: Math.max(live.filter((m) => m.author_id !== ctx.uid && m.send_at > read).length, F("conv_reads").find((r) => r.conversation_id === c.id && r.user_id === ctx.uid)?.marked_unread ? 1 : 0),
          has_attachments: vis.some((m) => m.attachments.length), pending_id: pend?.id ?? null, pending_at: pend?.send_at ?? null, internal: c.kind === "direct" && !c.family_id };
      }).filter((x) => box === "inbox" ? x.kind === "direct" && x.live.length : box === "announcements" ? x.kind === "announcement" && x.live.length : !!x.pending_id)
        .sort((a, b) => (a.last_at < b.last_at ? 1 : -1)).map(({ c, live, ...rest }) => rest);
      return { data: out, error: null };
    }
    if (f === "thread") {
      const c = conv(args.p_conv); if (!c || !canSee(ctx, c)) return fail("No podés ver esta conversación.");
      const famU = c.kind === "direct" ? [...new Set(F("guardians").filter((g) => g.family_id === c.family_id && g.user_id && (!c.guardian_ids || c.guardian_ids.includes(g.id))).map((g) => g.user_id))] : famUsersOf(c.audience);
      const reads = F("conv_reads").filter((r) => r.conversation_id === c.id);
      return { data: { id: c.id, kind: c.kind, subject: c.subject, created_by: c.created_by, created_by_name: name(c.created_by), to_school: c.to_school, audience: c.audience, audience_label: audLabel(c.audience),
        family_id: c.family_id, family_name: F("families").find((x) => x.id === c.family_id)?.name ?? null,
        guardians: role !== "familia" && c.guardian_ids ? F("guardians").filter((g) => c.guardian_ids.includes(g.id)).map((g) => `${g.first_name} ${g.last_name} (${g.relation})`) : null, student_id: c.student_id ?? null, student_name: T.students.find((s) => s.id === c.student_id)?.full_name ?? null,
        staff: F("conv_staff").filter((s) => s.conversation_id === c.id).map((s) => name(s.user_id)), staff_ids: F("conv_staff").filter((s) => s.conversation_id === c.id).map((s) => s.user_id),
        internal: c.kind === "direct" && !c.family_id, am_member: amMember(ctx, c), can_post: canPost(ctx, c),
        messages: F("messages").filter((m) => m.conversation_id === c.id && visMsg(ctx, m)).sort((a, b) => (a.send_at < b.send_at ? -1 : 1)).map((m) => ({ id: m.id, author: name(m.author_id), mine: m.author_id === ctx.uid,
          from_family: isFamUser(m.author_id), body: m.body, attachments: m.attachments, status: m.status, send_at: m.send_at })),
        reads: role === "familia" ? { school_read_at: reads.filter((r) => !isFamUser(r.user_id)).map((r) => r.read_at).sort().pop() ?? null }
          : { total: famU.length, read: reads.filter((r) => famU.includes(r.user_id)).length, readers: reads.filter((r) => famU.includes(r.user_id)).map((r) => ({ name: name(r.user_id), at: r.read_at })),
              staff_readers: reads.filter((r) => r.user_id !== ctx.uid && F("conv_staff").some((s) => s.conversation_id === c.id && s.user_id === r.user_id)).map((r) => ({ name: name(r.user_id), at: r.read_at })) } }, error: null };
    }
    if (f === "msg_authors") {
      const c = conv(args.p_conv); if (!c || !canSee(ctx, c)) return fail("No podés ver esta conversación.");
      return { data: { authors: Object.fromEntries(F("messages").filter((m) => m.conversation_id === c.id).map((m) => [m.id, m.author_id])),
        automatic: F("messages").filter((m) => m.conversation_id === c.id && m.automatic).map((m) => m.id), staff: Object.fromEntries(F("conv_staff").filter((x) => x.conversation_id === c.id).map((x) => [name(x.user_id), x.user_id])), created_by: c.created_by }, error: null };
    }
    if (f === "person_card") {
      const studs = (fid) => F("family_students").filter((l) => l.family_id === fid).map((l) => T.students.find((x) => x.id === l.student_id)).filter(Boolean)
        .map((x) => ({ id: x.id, name: x.full_name, course: T.courses.find((c) => c.id === x.course_id)?.name ?? x.course_id }));
      if (args.p_family) {
        if (role === "familia") return fail("Sin permiso.");
        const fm = F("families").find((x) => x.id === args.p_family); if (!fm) return { data: null, error: null };
        return { data: { kind: "family", family_id: fm.id, name: "Familia " + fm.name, family: fm.name, students: studs(fm.id),
          guardians: F("guardians").filter((g) => g.family_id === fm.id).map((g) => ({ name: g.first_name + " " + g.last_name, relation: g.relation, email: g.email, phone: g.phone })) }, error: null };
      }
      const u = args.p_user, pr = T.profiles.find((x) => x.id === u);
      if (pr && pr.role !== "familia") {
        if (role === "familia") return { data: { kind: "staff", id: u, name: name(u), role: pr.role }, error: null };
        return { data: { kind: "staff", id: u, name: name(u), role: pr.role, email: pr.email, phone: null,
          courses: [...new Set(T.course_access.filter((a) => a.user_id === u).map((a) => T.courses.find((c) => c.id === a.course_id)?.name ?? a.course_id))] }, error: null };
      }
      if (role === "familia") return fail("Sin permiso.");
      const g = F("guardians").find((x) => x.user_id === u);
      const fm = g && F("families").find((x) => x.id === g.family_id);
      return { data: { kind: "guardian", id: u, name: name(u), email: g?.email ?? pr?.email, phone: g?.phone, relation: g?.relation, family_id: g?.family_id, family: fm?.name, students: g ? studs(g.family_id) : [] }, error: null };
    }
    if (f === "mark_unread") { const r = F("conv_reads").find((x) => x.conversation_id === args.p_conv && x.user_id === ctx.uid); if (r) r.marked_unread = true; else F("conv_reads").push({ conversation_id: args.p_conv, user_id: ctx.uid, read_at: new Date().toISOString(), marked_unread: true }); return { data: null, error: null }; }
    if (f === "mark_read") { const c = conv(args.p_conv); if (c && canSee(ctx, c)) markRead(ctx, c.id); return { data: null, error: null }; }
    if (f === "start_conversation") {
      let fam = args.p_family ?? null; const staff = [...(args.p_staff ?? [])];
      if (role === "familia") { fam ??= myFams(ctx)[0]; if (!myFams(ctx).includes(fam)) return fail("Familia inválida."); if (!staff.length) return fail("Elegí a quién del colegio le escribís."); }
      else if (["direccion", "preceptoria", "docente"].includes(role)) {
        if (fam && role === "docente") { const fc = F("family_students").filter((l) => l.family_id === fam).map((l) => T.students.find((s) => s.id === l.student_id)?.course_id); if (!fc.some((c) => teach(ctx, false).includes(c))) return fail("Solo podés escribirle a las familias de tus cursos."); }
        if (!fam && !staff.filter((u) => u !== ctx.uid).length) return fail("Elegí al menos un destinatario.");
        staff.push(ctx.uid);
      } else return fail("No tenés permiso para escribir mensajes.");
      let guard = args.p_guardians ?? null;
      if (guard) {
        if (role === "familia") return fail("La familia no elige tutores.");
        const fg = F("guardians").filter((g) => g.family_id === fam).map((g) => g.id);
        if (!guard.length) return fail("Elegí al menos un tutor de la familia.");
        if (guard.some((x) => !fg.includes(x))) return fail("Ese tutor no es de la familia.");
        if (fg.every((x) => guard.includes(x))) guard = null;
      }
      const id = crypto.randomUUID();
      F("conversations").push({ id, kind: "direct", subject: args.p_subject, family_id: fam, student_id: args.p_student ?? null, to_school: false, audience: null, created_by: ctx.uid, created_at: now, guardian_ids: guard });
      [...new Set(staff)].forEach((u) => F("conv_staff").push({ conversation_id: id, user_id: u }));
      addMsg(ctx, id, args.p_body, args.p_attachments, args.p_send_at, args.p_draft);
      return { data: id, error: null };
    }
    if (f === "send_announcement") {
      if (role === "docente" && (!args.p_courses?.length || !args.p_courses.every((c) => teach(ctx, true).includes(c)))) return fail("Solo podés mandar comunicados a tus cursos.");
      if (!["direccion", "preceptoria", "docente"].includes(role)) return fail("No tenés permiso.");
      const id = crypto.randomUUID();
      F("conversations").push({ id, kind: "announcement", subject: args.p_subject, family_id: null, student_id: null, to_school: false, audience: args.p_courses?.length ? args.p_courses : null, created_by: ctx.uid, created_at: now });
      [...new Set([...(args.p_staff ?? []), ctx.uid])].forEach((u) => F("conv_staff").push({ conversation_id: id, user_id: u }));
      addMsg(ctx, id, args.p_body, args.p_attachments, args.p_send_at, args.p_draft);
      return { data: id, error: null };
    }
    if (f === "post_message") {
      const c = conv(args.p_conv); if (!c || !canPost(ctx, c)) return fail("No podés escribir en esta conversación.");
      if (role !== "familia" && !F("conv_staff").some((s) => s.conversation_id === c.id && s.user_id === ctx.uid)) F("conv_staff").push({ conversation_id: c.id, user_id: ctx.uid });
      return { data: addMsg(ctx, c.id, args.p_body, args.p_attachments, args.p_send_at, args.p_draft), error: null };
    }
    if (f === "publish_message" || f === "delete_message") {
      const m = F("messages").find((x) => x.id === args.p_msg);
      if (!m || m.author_id !== ctx.uid || m.status === "sent") return fail("No se puede.");
      if (f === "publish_message") Object.assign(m, { status: "sent", send_at: now });
      else { T["familias.messages"] = F("messages").filter((x) => x !== m); if (!F("messages").some((x) => x.conversation_id === m.conversation_id)) T["familias.conversations"] = F("conversations").filter((c) => c.id !== m.conversation_id); }
      return { data: null, error: null };
    }
    if (f === "my_contacts") {
      const courses = kidCourses(ctx);
      const teachers = T.profiles.filter((p) => p.active && (["direccion", "preceptoria"].includes(p.role) || (p.role === "docente" && T.course_access.some((a) => a.user_id === p.id && courses.includes(a.course_id)))))
        .sort((a, b) => ROLE_ORD[a.role] - ROLE_ORD[b.role])
        .map((p) => ({ user_id: p.id, name: p.full_name || p.email, role: p.role, courses: p.role === "docente" ? T.course_access.filter((a) => a.user_id === p.id && courses.includes(a.course_id)).map((a) => T.courses.find((c) => c.id === a.course_id).name).join(", ") : null }));
      return { data: { families: myFams(ctx).map((id) => ({ id, name: F("families").find((x) => x.id === id)?.name })), teachers }, error: null };
    }
    if (f === "staff_directory") {
      if (!["direccion", "preceptoria", "docente"].includes(role)) return { data: [], error: null };
      return { data: T.profiles.filter((p) => p.active && ROLE_ORD[p.role]).sort((a, b) => ROLE_ORD[a.role] - ROLE_ORD[b.role] || (a.full_name ?? "").localeCompare(b.full_name ?? ""))
        .map((p) => ({ user_id: p.id, name: p.full_name || p.email, role: p.role, courses: T.course_access.filter((a) => a.user_id === p.id).map((a) => a.course_id).sort().join(", ") || null })), error: null };
    }
    if (f === "parents_left_without_kids") {
      if (!["direccion", "preceptoria"].includes(role)) return { data: [], error: null };
      const fams = F("family_students").filter((x) => x.student_id === args.p_student).map((x) => x.family_id);
      const users = [...new Set(F("guardians").filter((g) => fams.includes(g.family_id) && g.user_id).map((g) => g.user_id))];
      const out = users.filter((u) => !F("guardians").filter((g) => g.user_id === u).some((g) => F("family_students").some((x) => x.family_id === g.family_id && x.student_id !== args.p_student && T.students.find((s) => s.id === x.student_id)?.active)))
        .map((u) => ({ user_id: u, full_name: T.profiles.find((p) => p.id === u)?.full_name ?? u }));
      return { data: out, error: null };
    }
    if (f === "export_messages") {
      if (role !== "direccion") return { data: [], error: null };
      const out = [];
      for (const c of F("conversations").filter((x) => !args.p_conv || x.id === args.p_conv))
        for (const m of F("messages").filter((x) => x.conversation_id === c.id))
          out.push({ conversation_id: c.id, tipo: c.kind === "announcement" ? "Comunicado" : c.family_id ? "Mensaje" : "Interno", asunto: c.subject,
            familia: F("families").find((x) => x.id === c.family_id)?.name ?? null, alumno: T.students.find((x) => x.id === c.student_id)?.full_name ?? null,
            destinatarios: (c.kind === "announcement" ? audLabel(c.audience) + " · " : "") + F("conv_staff").filter((x) => x.conversation_id === c.id).map((x) => name(x.user_id)).join(", "),
            fecha: m.send_at, autor: name(m.author_id), mensaje: m.body, adjuntos: m.attachments.map((a) => a.name ?? a.kind).join(" | "), estado: m.status === "sent" ? "Enviado" : m.status === "scheduled" ? "Programado" : "Borrador", archivos: m.attachments ?? [] });
      return { data: out, error: null };
    }
    if (f === "share_reports") {
      if (!["direccion", "preceptoria"].includes(role)) return fail("Solo Dirección o Preceptoría envían informes a las familias.");
      const out = { reports: 0, families: 0, already_sent: 0, not_approved: 0, no_family: [] };
      for (const r of F("monthly_reports").filter((x) => args.p_report_ids.includes(x.id))) {
        if (r.status !== "Approved") { out.not_approved++; continue; }
        if (r.shared_at && !args.p_resend) { out.already_sent++; continue; }
        const st = T.students.find((x) => x.id === r.student_id), fams = F("family_students").filter((l) => l.student_id === r.student_id).map((l) => l.family_id);
        if (!fams.length) { out.no_family.push(st.full_name); continue; }
        const mes = new Date(r.month + "T12:00:00").toLocaleDateString("es-AR", { month: "long", year: "numeric" }).replace(" de ", " ");
        for (const fam of fams) {
          const id = crypto.randomUUID();
          F("conversations").push({ id, kind: "direct", subject: `Informe de ${mes} · ${st.full_name}`, family_id: fam, student_id: st.id, to_school: false, audience: null, created_by: ctx.uid, created_at: now });
          F("conv_staff").push({ conversation_id: id, user_id: ctx.uid });
          F("messages").push({ id: crypto.randomUUID(), conversation_id: id, author_id: ctx.uid, body: `Les compartimos el informe mensual de ${mes} de ${st.first_name}.`,
            attachments: [{ kind: "report", student_id: st.id, month: r.month, student_name: st.full_name }], status: "sent", send_at: now, created_at: now });
          out.families++;
        }
        r.shared_at = now; out.reports++;
      }
      return { data: out, error: null };
    }
    if (f === "admission_summary") {
      const grid = [...[2, 3, 4, 5].map((l) => ["jardin", l]), ...[1, 2, 3, 4, 5, 6].map((l) => ["primaria", l]), ...[1, 2, 3, 4, 5, 6].map((l) => ["secundaria", l])];
      const ord = (s, l) => l + (s === "jardin" ? 0 : s === "primaria" ? 5 : 11);
      const live = F("admission_applicants").filter((a) => a.cycle === args.p_cycle && a.step !== "withdrawn");
      return { data: grid.map(([stage, level]) => {
        const v = F("admission_vacancies").find((x) => x.cycle === args.p_cycle && x.stage === stage && x.level === level) ?? { capacity: 0, leaving: 0 };
        const target = ord(stage, level) - (args.p_cycle - 2027);
        const cur = T.students.filter((s) => { const c = T.courses.find((x) => x.id === s.course_id); return s.active && c && ord(c.stage ?? "primaria", c.level) === target; }).length;
        const mine = live.filter((a) => a.stage === stage && a.level === level), continuing = Math.max(cur - v.leaving, 0);
        const reserved = mine.filter((a) => a.step === "reserved").length, admitted = mine.filter((a) => a.resolution === "admitted" && !["reserved", "enrolled"].includes(a.step)).length;
        return { stage, level, capacity: v.capacity, leaving: v.leaving, continuing, reserved, admitted, free: v.capacity - continuing - reserved - admitted, waitlist: mine.filter((a) => a.resolution === "waitlist").length };
      }), error: null };
    }
    if (f === "admission_new" || f === "admission_add_sibling") {
      const apps = F("admission_applicants"), gs = F("admission_guardians"), now = new Date().toISOString();
      const add = (child, extra) => { const id = crypto.randomUUID(); apps.push({ step: "inquiry", step_since: now.slice(0, 10), priority: "none", documents: [], resolution: null, created_at: now, ...extra, ...child, id }); return id; };
      if (f === "admission_new") {
        const group = args.p_children.length > 1 ? crypto.randomUUID() : null; let first;
        for (const c of args.p_children) { const id = add(c, { ...args.p_common, cycle: args.p_cycle, family_group: group }); first ??= id; for (const g of args.p_adults) gs.push({ ...g, id: crypto.randomUUID(), applicant_id: id }); }
        return { data: first, error: null };
      }
      const a = apps.find((x) => x.id === args.p_id); a.family_group ??= crypto.randomUUID();
      const id = add(args.p_child, { cycle: a.cycle, family_group: a.family_group, address: a.address, city: a.city, consent: a.consent });
      for (const g of gs.filter((x) => x.applicant_id === a.id)) gs.push({ ...g, id: crypto.randomUUID(), applicant_id: id });
      return { data: id, error: null };
    }
    if (f === "admission_enroll") {
      const a = F("admission_applicants").find((x) => x.id === args.p_id);
      const id = crypto.randomUUID();
      T.students.push({ id, course_id: (T.courses.find((c) => (c.stage ?? "primaria") === a.stage && c.level === a.level && c.division === args.p_division) ?? {}).id, last_name: a.last_name, first_name: a.first_name, full_name: `${a.last_name}, ${a.first_name}`, active: false });
      a.step = "enrolled"; a.student_id = id;
      const sib = a.family_group && F("admission_applicants").find((x) => x.family_group === a.family_group && x.id !== a.id && x.student_id && x.student_id !== id);
      let fam = sib && F("family_students").find((l) => l.student_id === sib.student_id)?.family_id;
      if (!fam) { fam = crypto.randomUUID(); F("families").push({ id: fam, name: a.last_name, code: 900 + F("families").length }); }
      F("family_students").push({ family_id: fam, student_id: id });
      for (const g of F("admission_guardians").filter((x) => x.applicant_id === a.id)) {
        let gg = F("guardians").find((x) => x.family_id === fam && x.last_name === g.last_name && x.first_name === g.first_name);
        if (!gg) { gg = { id: crypto.randomUUID(), family_id: fam, last_name: g.last_name, first_name: g.first_name, relation: g.relation, email: g.email, receives_reports: true, emergency: true, can_pick_up: true }; F("guardians").push(gg); }
        F("student_guardians").push({ student_id: id, guardian_id: gg.id, relation: g.relation, emergency: true, can_pick_up: true });
      }
      return { data: id, error: null };
    }
    if (f === "admission_activate") { const a = F("admission_applicants").find((x) => x.id === args.p_id); T.students.find((s) => s.id === a.student_id).active = true; return { data: null, error: null }; }
    if (f === "set_restriction") {
      if (role !== "direccion") return fail("Solo Dirección carga o levanta restricciones.");
      for (const r of F("guardian_restrictions")) if (r.student_id === args.p_student && r.guardian_id === args.p_guardian && !r.ended_at) r.ended_at = new Date().toISOString();
      if (args.p_level !== "normal") F("guardian_restrictions").push({ id: crypto.randomUUID(), student_id: args.p_student, guardian_id: args.p_guardian, level: args.p_level, reason: args.p_reason,
        valid_from: args.p_from, valid_to: args.p_to, doc_path: args.p_doc_path, doc_name: args.p_doc_name, ended_at: null });
      return { data: null, error: null };
    }
    if (f === "families_of_course") {
      if (!["direccion", "preceptoria"].includes(role) && !teach(ctx, false).includes(args.p_course)) return { data: [], error: null };
      const out = [];
      for (const s of T.students.filter((x) => x.course_id === args.p_course && x.active).sort((a, b) => a.full_name.localeCompare(b.full_name)))
        for (const l of F("family_students").filter((x) => x.student_id === s.id)) {
          const gs = F("guardians").filter((g) => g.family_id === l.family_id);
          out.push({ student_id: s.id, student_name: s.full_name, family_id: l.family_id, family_name: F("families").find((x) => x.id === l.family_id)?.name, guardians: gs.map((g) => `${g.first_name} ${g.last_name} (${g.relation})`).join(", "), with_app: gs.filter((g) => g.user_id).length,
            guardian_list: gs.map((g) => ({ id: g.id, name: `${g.first_name} ${g.last_name}`, relation: g.relation, with_app: !!g.user_id,
              blocked: ["none", "info_only"].includes(levelOf(g.id, s.id)), separate: gs.some((x) => levelOf(x.id, s.id) === "separate"),
              level: ["direccion", "preceptoria"].includes(role) ? levelOf(g.id, s.id) : null })) });
        }
      return { data: out, error: null };
    }
    return null;
  }
  function famVisible(table, r, ctx) {
    const kids = myKids(ctx ?? FAMCTX);
    if (table === "students") return kids.includes(r.id);
    if (table === "courses") return T.students.some((s) => kids.includes(s.id) && s.course_id === r.id);
    return false;
  }
  // La cuenta de prueba "u-familia" es la madre de una familia con dos hijos, con informes aprobados.
  if (new URLSearchParams(location.search).get("demo") !== "0") {
    const two = F("families").find((f) => F("family_students").filter((l) => l.family_id === f.id).length >= 2) ?? F("families")[0];
    const mom = F("guardians").find((g) => g.family_id === two.id);
    if (mom) Object.assign(mom, { user_id: "u-familia", email: "familia@farmingdale.test" });
    T.__famKids = F("family_students").filter((l) => l.family_id === two.id).map((l) => l.student_id);
  }

  // ---------- permisos (como las políticas de 014) ----------
  function rules(ctx) {
    const role = ctx.me().role, staff = ["direccion", "preceptoria"].includes(role);
    const courseOf = (sid) => T.students.find((s) => s.id === sid)?.course_id;
    const viewSt = (sid) => staff || ctx.canView(courseOf(sid));
    return {
      role, staff, courseOf,
      visible(t, r) {
        if (["settings", "days_off"].includes(t)) return true;
        if (t === "conv_pins") return r.user_id === ctx.uid;
        if (t === "message_flags") return role === "direccion" || r.flagged_by === ctx.uid;
        if (t === "attendance" && role === "familia") return myKids(ctx).includes(r.student_id);
        if (t === "events") return role !== "familia" || !r.audience || r.audience.some((c) => kidCourses(ctx).includes(c));
        if (["conversations", "conv_staff", "messages", "conv_reads"].includes(t)) return false;
        if (["attendance", "monthly_reports"].includes(t)) return viewSt(r.student_id);
        if (t === "attendance_days") return staff || ctx.canView(r.course_id);
        if (t === "flag_notes") return role === "direccion";
        return staff;   // families, guardians, family_students
      },
      writable(t, r) {
        if (["attendance", "attendance_days"].includes(t)) {
          const cid = t === "attendance" ? courseOf(r.student_id) : r.course_id, stage = T.courses.find((c) => c.id === cid)?.stage;
          return role === "direccion" || (role === "preceptoria" && stage === "secundaria") || (role === "docente" && stage !== "secundaria" && ctx.canEdit(cid));
        }
        if (t === "settings") return role === "direccion";
        if (t === "email_queue" || t === "invites") return false;   // solo con las funciones
        if (t === "events") return staff || (role === "docente" && r.audience?.length && r.audience.every((c) => ctx.canEdit(c)) && (!r.created_by || r.created_by === ctx.uid));
        if (t === "monthly_reports") return role === "direccion" || ctx.canEdit(courseOf(r.student_id)) || role === "preceptoria";
        return staff;
      },
    };
  }
  function reportGuard(ctx, R, n, o) {
    const dir = R.role === "direccion", teacher = ctx.canEdit(R.courseOf(n.student_id));
    if (dir) {
      if (n.status === "Approved" && (!o || o.status !== "Approved")) { n.snapshot = reportData(n.student_id, n.month, n.department ?? "en"); n.reviewed_by = ctx.uid; n.reviewed_at = new Date().toISOString(); n.delivered_at = null; }
      else if (n.status === "Changes requested" && (!o || o.status !== n.status || o.review_comment !== n.review_comment)) { n.reviewed_by = ctx.uid; n.reviewed_at = new Date().toISOString(); }
      if (n.status !== "Approved") { n.snapshot = null; n.delivered_at = null; }
    } else if (teacher) {
      if (!o) { if (!["Draft", "Under review"].includes(n.status)) n.status = "Draft"; Object.assign(n, { review_comment: null, snapshot: null, delivered_at: null }); }
      else {
        Object.assign(n, { review_comment: o.review_comment, reviewed_at: o.reviewed_at, snapshot: o.snapshot, delivered_at: o.delivered_at });
        if (n.status !== o.status && !(n.status === "Under review" && ["Draft", "Changes requested"].includes(o.status)) && !(n.status === "Draft" && o.status === "Under review"))
          return err("Solo Dirección aprueba u observa informes.");
        if (o.status === "Approved" && n.comment !== o.comment) Object.assign(n, { status: "Under review", snapshot: null, delivered_at: null });
      }
    } else if (R.role === "preceptoria" && o) {
      if (n.comment !== o.comment || n.status !== o.status) return err("Preceptoría solo puede marcar informes como entregados.");
      if (o.status !== "Approved") return err("Solo se entregan informes aprobados por Dirección.");
      if (n.delivered_at && !o.delivered_at) { n.delivered_at = new Date().toISOString(); n.delivered_by = ctx.uid; }
    } else return err("No tenés permiso para modificar este informe.");
    return null;
  }
  function check(ctx, R, t, n, o) {
    if (["attendance", "attendance_days"].includes(t)) {
      if (weekend(n.date)) return err("Es fin de semana: no hay clases.");
      if (F("days_off").some((d) => d.date === n.date)) return err("Es un día sin clases.");
      if (t === "attendance_days") Object.assign(n, { taken_by: ctx.uid, taken_at: new Date().toISOString() });
    }
    if (t === "guardians" && n.dni && F("guardians").some((g) => g.dni === n.dni && g.id !== n.id)) return err("duplicate key value violates unique constraint guardians_dni");
    if (t === "monthly_reports") return reportGuard(ctx, R, n, o);
    return null;
  }

  // ---------- consultas ----------
  function exec(q, ctx) {
    const t = q.t.slice("familias.".length), R = rules(ctx), all = F(t), key = KEY[t];
    const match = all.filter((r) => R.visible(t, r) && q.f.every((f) => f(r)));
    const now = new Date().toISOString();
    const log = (action, o, n) => T.audit_log.push({ id: T.audit_log.length + 1, at: now, user_email: ctx.me().email, table_name: t, action, old_data: o, new_data: n });
    let out = [];
    if (q.op === "select") {
      out = [...match];
      for (const [c, asc] of [...q.ord].reverse()) out.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1));
      if (q.rg) out = out.slice(q.rg[0], q.rg[1] + 1);
    } else if (q.op === "insert" || q.op === "upsert") {
      for (const v of q.v) {
        const ex = key.every((c) => v[c] != null) ? all.find((x) => key.every((c) => x[c] === v[c])) : null;
        if (t === "monthly_reports" && all.some((x) => x.student_id === v.student_id && x.month === v.month && (x.department ?? "en") === (v.department ?? "en") && x.id !== v.id)) return err("duplicate key value violates unique constraint");
        if (ex && q.op === "insert") return err("duplicate key value violates unique constraint");
        const n = ex ? { ...ex, ...v, updated_by: ctx.uid, updated_at: now } : { id: crypto.randomUUID(), status: t === "monthly_reports" ? "Draft" : undefined, justified: false, ...v, created_by: ctx.uid, created_at: now, updated_by: ctx.uid, updated_at: now };
        if (!R.writable(t, n) || (t === "monthly_reports" && !ex && R.role === "preceptoria")) return err("new row violates row-level security policy");
        const e = check(ctx, R, t, n, ex); if (e) return e;
        if (ex) { const o = { ...ex }; Object.assign(ex, n); log("UPDATE", o, ex); out.push(ex); }
        else { all.push(n); log("INSERT", null, n); out.push(n); }
      }
    } else if (q.op === "update") {
      for (const r of match.filter((x) => R.writable(t, x))) {
        const n = { ...r, ...q.v, updated_by: ctx.uid, updated_at: now };
        const e = check(ctx, R, t, n, r); if (e) return e;
        const o = { ...r }; Object.assign(r, n); log("UPDATE", o, r); out.push(r);
      }
    } else if (q.op === "delete") {
      out = match.filter((r) => R.writable(t, r));
      T["familias." + t] = all.filter((r) => !out.includes(r));
      if (t === "families") { T["familias.guardians"] = F("guardians").filter((g) => !out.some((f) => f.id === g.family_id)); T["familias.family_students"] = F("family_students").filter((l) => !out.some((f) => f.id === l.family_id)); }
      out.forEach((r) => log("DELETE", r, null));
    }
    out = structuredClone(out);
    if (q.one) return { data: out[0] ?? null, error: out[0] || q.one === "maybe" ? null : { message: "no rows" } };
    return { data: out, error: null };
  }

  // ---------- funciones (rpc) ----------
  function reportData(sid, month, dept = "en") {
    const s = T.students.find((x) => x.id === sid); if (!s) return null;
    const stage = T.courses.find((c) => c.id === s.course_id)?.stage ?? "primaria";
    const subOk = (x) => (x.department ?? "en") === dept && (!x.stages || x.stages.includes(stage));
    const m1d = new Date(+month.slice(0, 4), +month.slice(5, 7), 1), m1 = iso(m1d), y0 = month.slice(0, 4) + "-01-01";
    const cfg = F("settings")[0], w = (st) => (st === "absent" ? 1 : st === "late" ? cfg.late_weight : cfg.early_weight);
    const asmts = T.assessments.filter((a) => a.course_id === s.course_id && subOk(T.subjects.find((x) => x.id === a.subject_id) ?? {}));
    const inMonth = asmts.filter((a) => a.date >= month && a.date < m1);
    const term = inMonth.length ? Math.max(...inMonth.map((a) => a.term)) : asmts.filter((a) => a.date < m1).sort((a, b) => (a.date < b.date ? 1 : -1))[0]?.term ?? 1;
    const subj = Object.fromEntries(T.subjects.map((x) => [x.id, x]));
    const evaluations = inMonth.map((a) => ({ a, sc: T.assessment_scores.find((x) => x.assessment_id === a.id && x.student_id === sid) }))
      .filter(({ sc }) => sc && (sc.score != null || sc.recovery_score != null))
      .sort((x, y) => subj[x.a.subject_id].sort - subj[y.a.subject_id].sort || (x.a.date < y.a.date ? -1 : 1))
      .map(({ a, sc }) => ({ subject_id: a.subject_id, subject: subj[a.subject_id].name, name: a.name, date: a.date, score: sc.score, recovery_score: sc.recovery_score ?? null }));
    const tg = T.subjects.filter((x) => subOk(x) && x.grading !== "conceptual").map((x) => ({ subject_id: x.id, subject: x.name, in_official_avg: x.in_official_avg, score: T.term_grades.find((g) => g.student_id === sid && g.subject_id === x.id && g.term === term)?.score ?? null }));
    const off4 = tg.filter((x) => x.in_official_avg && x.score != null);
    const att = F("attendance").filter((a) => a.student_id === sid);
    const mAtt = att.filter((a) => a.date >= month && a.date < m1);
    let school = 0; const today = iso(new Date());
    for (let d = new Date(+month.slice(0, 4), +month.slice(5, 7) - 1, 1); iso(d) < m1 && iso(d) <= today; d.setDate(d.getDate() + 1))
      if (!weekend(iso(d)) && !F("days_off").some((o) => o.date === iso(d))) school++;
    const fams = F("family_students").filter((l) => l.student_id === sid).map((l) => F("families").find((f) => f.id === l.family_id)).filter(Boolean);
    const need = dept === "en" ? 4 : tg.filter((x) => x.in_official_avg).length;
    return {
      department: dept, stage,
      concept: T.subjects.filter((x) => subOk(x) && x.grading === "conceptual").map((x) => { const c = (T.concept_marks ?? []).find((m) => m.student_id === sid && m.subject_id === x.id && m.term === term); return { subject: x.name, mark: c?.mark ?? null, comment: c?.comment ?? null }; }),
      student: { id: s.id, full_name: s.full_name, course_id: s.course_id, course: T.courses.find((c) => c.id === s.course_id).name },
      month, term,
      families: fams.map((f) => ({ id: f.id, name: f.name, guardians: F("guardians").filter((g) => g.family_id === f.id && g.receives_reports).map((g) => ({ name: `${g.last_name}, ${g.first_name}`, relation: g.relation })) })),
      evaluations, term_grades: tg,
      official_avg: need && off4.length === need ? Math.round(off4.reduce((a, x) => a + Number(x.score), 0) / need * 100) / 100 : null,
      attendance: { school_days: school, absent: mAtt.filter((a) => a.status === "absent").length, absent_justified: mAtt.filter((a) => a.status === "absent" && a.justified).length,
        late: mAtt.filter((a) => a.status === "late").length, early_leave: mAtt.filter((a) => a.status === "early_leave").length,
        month_total: mAtt.reduce((a, x) => a + w(x.status), 0), year_total: att.filter((a) => a.date >= y0 && a.date < m1).reduce((a, x) => a + w(x.status), 0),
        yearly_limit: cfg.yearly_limit, dates: mAtt.map((a) => ({ date: a.date, status: a.status, justified: a.justified })) },
    };
  }
  const yes = (t, d) => ["si", "s", "x", "yes", "y", "1", "true", "verdadero"].includes(norm(t)) ? true : ["no", "n", "0", "false", "falso"].includes(norm(t)) ? false : d;
  function importGuardians(rows, dry) {
    const snap = ["families", "guardians", "family_students"].map((t) => structuredClone(F(t)));
    const out = []; let nNew = 0, nUpd = 0, nErr = 0, nFam = 0;
    for (const r of rows) {
      const course = String(r.course ?? "").replace(/\s/g, "").toUpperCase();
      const dni = String(r.dni ?? "").replace(/\D/g, "") || null, email = String(r.email ?? "").trim().toLowerCase() || null;
      const last = String(r.last_name ?? "").trim(), first = String(r.first_name ?? "").trim();
      const st = T.students.find((s) => s.course_id === course && s.active && norm(s.full_name) === norm(r.student));
      let status = null, msg = null, g = null, fam = null;
      if (!st) {
        const sug = T.students.filter((s) => s.course_id === course && norm(s.full_name.split(",")[0]) === norm(String(r.student).split(",")[0])).slice(0, 3).map((s) => s.full_name).join(" / ");
        status = "error"; msg = !T.courses.some((c) => c.id === course) ? "Curso inexistente: " + (r.course || "(vacío)") : `Alumno no encontrado en ${course}${sug ? ` · ¿Quisiste decir ${sug}?` : ""}`;
      } else if (!last || !first) { status = "error"; msg = "Falta apellido o nombre del tutor"; }
      else if (dni && !/^\d{6,9}$/.test(dni)) { status = "error"; msg = "DNI inválido: " + r.dni; }
      else if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { status = "error"; msg = "Email inválido: " + email; }
      if (!status) {
        g = (dni && F("guardians").find((x) => x.dni === dni)) || (email && F("guardians").find((x) => x.email === email))
          || F("guardians").find((x) => F("family_students").some((l) => l.family_id === x.family_id && l.student_id === st.id) && norm(x.last_name) === norm(last) && norm(x.first_name) === norm(first));
        if (g && dni && g.dni === dni && norm(g.last_name) !== norm(last)) { status = "error"; msg = `El DNI ${dni} ya es de ${g.last_name}, ${g.first_name}`; }
      }
      if (!status) {
        const ts = new Date().toISOString();
        if (g) {
          fam = g.family_id;
          Object.assign(g, { last_name: last, first_name: first, relation: r.relation?.trim() || g.relation, dni: dni ?? g.dni, email: email ?? g.email, phone: r.phone?.trim() || g.phone,
            phone2: r.phone2?.trim() || g.phone2, address: r.address?.trim() || g.address, receives_reports: yes(r.receives_reports, g.receives_reports), emergency: yes(r.emergency, g.emergency), can_pick_up: yes(r.can_pick_up, g.can_pick_up), updated_at: ts });
          status = "update"; nUpd++; msg = "Ya cargado: se actualizan sus datos";
        } else {
          fam = F("family_students").find((l) => l.student_id === st.id)?.family_id;
          if (!fam) { fam = crypto.randomUUID(); F("families").push({ id: fam, name: st.last_name, notes: null, created_at: ts }); nFam++; }
          F("guardians").push({ id: crypto.randomUUID(), family_id: fam, last_name: last, first_name: first, relation: r.relation?.trim() || "Tutor/a", dni, email, phone: r.phone?.trim() || null,
            phone2: r.phone2?.trim() || null, address: r.address?.trim() || null, receives_reports: yes(r.receives_reports, true), emergency: yes(r.emergency, false), can_pick_up: yes(r.can_pick_up, false), notes: null, created_at: ts });
          status = "new"; nNew++; msg = "Tutor nuevo";
        }
        if (!F("family_students").some((l) => l.family_id === fam && l.student_id === st.id)) {
          F("family_students").push({ family_id: fam, student_id: st.id });
          if (status === "update") msg = "Ya cargado: se suma este alumno a su familia (hermanos)";
        }
      } else nErr++;
      out.push({ row: r.row, status, message: msg, family_id: fam });
    }
    if (dry) ["families", "guardians", "family_students"].forEach((t, i) => (T["familias." + t] = snap[i]));
    return { dry_run: dry, rows: out, new: nNew, updated: nUpd, errors: nErr, new_families: nFam };
  }
  async function rpc(f, args, ctx) {
    const R = rules(ctx);
    if (["legajo_summary", "legajo_history", "set_file_status"].includes(f)) return legajoRpc(f, args, ctx);
    if (f === "course_contacts") {
      if (!R.staff && !ctx.canView(args.p_course)) return { data: [], error: null };
      const out = [];
      for (const s of T.students.filter((x) => x.course_id === args.p_course).sort((a, b) => a.full_name.localeCompare(b.full_name)))
        for (const l of F("family_students").filter((x) => x.student_id === s.id))
          for (const g of F("guardians").filter((x) => x.family_id === l.family_id))
            out.push({ student_id: s.id, guardian_id: g.id, full_name: `${g.last_name}, ${g.first_name}`, relation: g.relation, phone: g.phone, phone2: g.phone2, emergency: g.emergency, can_pick_up: g.can_pick_up });
      return { data: out, error: null };
    }
    if (f === "report_data") {
      if (!(R.role === "direccion" || ctx.canView(R.courseOf(args.p_student)))) return err("No tenés permiso para ver este informe.");
      return { data: reportData(args.p_student, args.p_month, args.p_dept ?? "en"), error: null };
    }
    FAMCTX = ctx;
    const mr = msgRpc(f, args, ctx); if (mr) return mr;
    if (f === "link_guardian") {
      if (R.role !== "direccion") return err("Solo Dirección.");
      const p = T.profiles.find((x) => x.id === args.p_user);
      if (p?.role !== "familia") return err("La cuenta tiene que tener un rol de padres.");
      const g = F("guardians").find((x) => x.id === args.p_guardian);
      if (!g) return err("No se encontró ese responsable.");
      if (args.p_link === false) { if (g.user_id === args.p_user) g.user_id = null; }
      else { if (g.user_id && g.user_id !== args.p_user) return err("Ese responsable ya tiene otra cuenta."); g.user_id = args.p_user; }
      return { data: null, error: null };
    }
    if (f === "my_grades") {
      if (R.role !== "familia") return err("Solo para familias.");
      if (!myKids(ctx).includes(args.p_student)) return err("Alumno no vinculado a tu cuenta.");
      const sid = args.p_student, A = Object.fromEntries(T.assessments.map((a) => [a.id, a]));
      const sc = T.assessment_scores.filter((x) => x.student_id === sid && (x.score != null || x.recovery_score != null) && A[x.assessment_id]);
      const tg = T.term_grades.filter((x) => x.student_id === sid), cm = T.concept_marks.filter((x) => x.student_id === sid);
      const ids = new Set([...tg, ...cm].map((x) => x.subject_id).concat(sc.map((x) => A[x.assessment_id].subject_id)));
      return { data: {
        subjects: T.subjects.filter((s) => ids.has(s.id)).map((s) => ({ id: s.id, name: s.name, department: s.department, grading: s.grading })),
        terms: tg.map(({ subject_id, term, score, observation }) => ({ subject_id, term, score, observation })),
        concepts: cm.map(({ subject_id, term, mark, comment }) => ({ subject_id, term, mark, comment })),
        assessments: sc.map((x) => { const a = A[x.assessment_id]; return { subject_id: a.subject_id, term: a.term, date: a.date, name: a.name, score: x.score, recovery_score: x.recovery_score, observation: x.observation }; }).sort((a, b) => a.date.localeCompare(b.date)),
      }, error: null };
    }
    if (f === "my_home") {
      if (R.role !== "familia") return err("Solo para familias.");
      const kids = myKids(ctx), cfg = F("settings")[0], today = iso(new Date()), m0 = today.slice(0, 8) + "01", y0 = today.slice(0, 4) + "-01-01";
      const w = (st) => (st === "absent" ? 1 : st === "late" ? cfg.late_weight : cfg.early_weight);
      const att = (sid, from) => F("attendance").filter((a) => a.student_id === sid && a.date >= from && a.date <= today);
      return { data: {
        today, settings: { yearly_limit: cfg.yearly_limit, warn_pct: cfg.warn_pct, late_weight: cfg.late_weight, early_weight: cfg.early_weight },
        guardians: F("guardians").filter((g) => g.user_id === ctx.uid).map((g) => ({ id: g.id, name: g.first_name + " " + g.last_name, relation: g.relation, family: F("families").find((f) => f.id === g.family_id)?.name, email: g.email, phone: g.phone })),
        children: T.students.filter((s) => kids.includes(s.id) && s.active).sort((a, b) => a.full_name.localeCompare(b.full_name)).map((s) => ({
          id: s.id, full_name: s.full_name, first_name: s.first_name, course_id: s.course_id, course: T.courses.find((c) => c.id === s.course_id).name,
          month_total: att(s.id, m0).reduce((a, x) => a + w(x.status), 0), month_absent: att(s.id, m0).filter((x) => x.status === "absent").length,
          year_total: att(s.id, y0).reduce((a, x) => a + w(x.status), 0),
          reports: F("monthly_reports").filter((r) => r.student_id === s.id && r.status === "Approved").map((r) => r.month).sort().reverse() })),
      }, error: null };
    }
    if (f === "my_reports") {
      if (!myKids(ctx).includes(args.p_student)) return { data: [], error: null };
      return { data: F("monthly_reports").filter((r) => r.student_id === args.p_student && r.status === "Approved").sort((a, b) => (a.month < b.month ? 1 : -1))
        .map((r) => ({ id: r.id, month: r.month, comment: r.comment, snapshot: r.snapshot, reviewed_at: r.reviewed_at })), error: null };
    }
    if (["queue_invites", "cancel_invites", "retry_invites", "guardian_access"].includes(f) && !R.staff) return f === "guardian_access" ? { data: [], error: null } : err("Solo Dirección o Preceptoría.");
    if (f === "guardian_access") {
      return { data: F("guardians").filter((g) => !args.p_guardian_ids || args.p_guardian_ids.includes(g.id)).map((g) => {
        const i = F("invites").filter((x) => x.guardian_id === g.id).sort((a, b) => (a.queued_at < b.queued_at ? 1 : -1))[0];
        return { guardian_id: g.id, user_id: g.user_id ?? null, last_sign_in_at: g.user_id === "u-familia" ? new Date().toISOString() : null,
          invite_status: i?.status ?? null, invite_at: i?.sent_at ?? i?.queued_at ?? null, invite_error: i?.last_error ?? null };
      }), error: null };
    }
    if (f === "queue_invites") {
      const out = { queued: 0, no_email: 0, already_active: 0, already_pending: 0 };
      for (const g of F("guardians").filter((x) => args.p_guardian_ids.includes(x.id))) {
        if (!g.email) out.no_email++;
        else if (g.user_id && !args.p_resend) out.already_active++;
        else if (F("invites").some((i) => i.email === g.email.toLowerCase() && ["pending", "sending"].includes(i.status))) out.already_pending++;
        else { F("invites").push({ id: crypto.randomUUID(), guardian_id: g.id, email: g.email.toLowerCase(), status: "pending", attempts: 0, last_error: null, queued_at: new Date().toISOString() }); out.queued++; }
      }
      return { data: out, error: null };
    }
    if (f === "cancel_invites" || f === "retry_invites") {
      let n = 0;
      for (const q of F("invites").filter((x) => args.p_ids.includes(x.id))) {
        if (f === "cancel_invites" && ["pending", "failed"].includes(q.status)) { q.status = "cancelled"; n++; }
        if (f === "retry_invites" && q.status === "failed") { Object.assign(q, { status: "pending", attempts: 0, last_error: null }); n++; }
      }
      return { data: n, error: null };
    }
    if (["queue_reports", "queue_month", "cancel_emails", "retry_emails"].includes(f) && !R.staff) return err("Solo Dirección o Preceptoría.");
    if (f === "queue_month") {
      const ids = F("monthly_reports").filter((r) => r.month === args.p_month.slice(0, 7) + "-01" && r.status === "Approved"
        && (!args.p_course || R.courseOf(r.student_id) === args.p_course)).map((r) => r.id);
      return rpc("queue_reports", { p_report_ids: ids, p_resend: args.p_resend }, ctx);
    }
    if (f === "queue_reports") {
      const out = { queued: 0, already_sent: 0, already_pending: 0, not_approved: 0, no_recipients: [] };
      for (const rep of F("monthly_reports").filter((r) => args.p_report_ids.includes(r.id))) {
        if (rep.status !== "Approved") { out.not_approved++; continue; }
        const fams = F("family_students").filter((l) => l.student_id === rep.student_id).map((l) => l.family_id);
        const gs = F("guardians").filter((g) => fams.includes(g.family_id) && g.receives_reports && g.email);
        if (!gs.length) out.no_recipients.push(T.students.find((s) => s.id === rep.student_id).full_name);
        for (const g of gs) {
          const q = F("email_queue").filter((x) => x.report_id === rep.id && x.email === g.email);
          if (q.some((x) => ["pending", "sending"].includes(x.status))) out.already_pending++;
          else if (!args.p_resend && q.some((x) => x.status === "sent")) out.already_sent++;
          else { F("email_queue").push({ id: crypto.randomUUID(), report_id: rep.id, guardian_id: g.id, to_name: g.first_name + " " + g.last_name, email: g.email, status: "pending", attempts: 0, last_error: null, queued_by: ctx.uid, queued_at: new Date().toISOString(), sent_at: null }); out.queued++; }
        }
      }
      return { data: out, error: null };
    }
    if (f === "cancel_emails" || f === "retry_emails") {
      let n = 0;
      for (const q of F("email_queue").filter((x) => args.p_ids.includes(x.id))) {
        if (f === "cancel_emails" && ["pending", "failed"].includes(q.status)) { q.status = "cancelled"; n++; }
        if (f === "retry_emails" && q.status === "failed") { Object.assign(q, { status: "pending", attempts: 0, last_error: null }); n++; }
      }
      return { data: n, error: null };
    }
    if (f === "import_guardians") {
      if (!R.staff) return err("Solo Dirección o Preceptoría pueden importar familias.");
      return { data: importGuardians(args.p_rows, args.p_dry_run !== false), error: null };
    }
    // ---------- Publicaciones (085) ----------
    if (f.includes("post")) {
      const role = ctx.me().role, staffR = ["direccion", "preceptoria"].includes(role), now = new Date().toISOString();
      const seeAud = (aud) => role !== "familia" || !aud || aud.some((c) => kidCourses(ctx).includes(c));
      const canEdit = (aud, owner) => staffR || (role === "docente" && aud?.length && aud.every((c) => ctx.canEdit(c)) && (!owner || owner === ctx.uid));
      const see = (p) => seeAud(p.audience) && (p.publish_at <= now || p.created_by === ctx.uid || canEdit(p.audience, p.created_by));
      const LBL = (a) => !a ? "Todo el colegio" : T.courses.filter((c) => a.includes(c.id)).map((c) => c.name).join(", ");
      const get = (id) => F("posts").find((p) => p.id === id);
      const json = (p) => ({ ...p, audience_label: LBL(p.audience), scheduled: p.publish_at > now, author_id: p.created_by, author_name: name(p.created_by),
        author_role: T.profiles.find((x) => x.id === p.created_by)?.role, mine: p.created_by === ctx.uid, can_edit: !!canEdit(p.audience, p.created_by),
        likes: F("post_likes").filter((l) => l.post_id === p.id).length, liked: F("post_likes").some((l) => l.post_id === p.id && l.user_id === ctx.uid),
        saved: F("post_saves").some((l) => l.post_id === p.id && l.user_id === ctx.uid), comments: F("post_comments").filter((c) => c.post_id === p.id).length });
      const ok = (data) => ({ data, error: null });
      if (f === "post_feed") {
        const t = args.p_tab;
        let l = F("posts").filter(see).filter((p) => t === "feed" ? p.publish_at <= now : t === "mine" ? p.created_by === ctx.uid
          : t === "saved" ? p.publish_at <= now && F("post_saves").some((x) => x.post_id === p.id && x.user_id === ctx.uid)
          : t === "scheduled" ? p.publish_at > now && canEdit(p.audience, p.created_by) : false);
        if (args.p_before) l = l.filter((p) => p.publish_at < args.p_before);
        l.sort((a, b) => (t === "feed" ? (b.pinned - a.pinned) : 0) || b.publish_at.localeCompare(a.publish_at));
        return ok(l.slice(0, args.p_limit ?? 20).map(json));
      }
      if (f === "save_post") {
        if (!["direccion", "preceptoria", "docente"].includes(role)) return err("No tenés permiso para publicar.");
        const aud = args.p_audience?.length ? args.p_audience : null;
        const old = args.p_id ? get(args.p_id) : null;
        if (!canEdit(aud, old ? old.created_by : null) || (old && !canEdit(old.audience, old.created_by))) return err("Solo podés publicar para tus cursos.");
        const row = { title: args.p_title || null, body: args.p_body ?? "", audience: aud, attachments: args.p_attachments ?? [], allow_comments: args.p_allow_comments !== false, pinned: staffR && !!args.p_pinned };
        if (old) { Object.assign(old, row, old.publish_at > now ? { publish_at: args.p_publish_at ?? now } : { edited_at: now }); return ok(old.id); }
        const id = crypto.randomUUID();
        F("posts").push({ id, ...row, publish_at: args.p_publish_at ?? now, created_by: ctx.uid, created_at: now, edited_at: null });
        return ok(id);
      }
      const p = get(args.p_id);
      if (f === "delete_post") { if (!p || !canEdit(p.audience, p.created_by)) return err("No podés borrar esta publicación."); F("posts").splice(F("posts").indexOf(p), 1); return ok(null); }
      if (f === "delete_post_comment") { const c = F("post_comments").find((x) => x.id === args.p_comment); const q = c && get(c.post_id);
        if (!c || !(c.user_id === ctx.uid || canEdit(q.audience, q.created_by))) return err("No podés borrar este comentario."); F("post_comments").splice(F("post_comments").indexOf(c), 1); return ok(null); }
      if (!p || !see(p)) return err("Publicación no disponible.");
      const tog = (t) => { const L = F(t), i = L.findIndex((x) => x.post_id === p.id && x.user_id === ctx.uid); if (i >= 0) { L.splice(i, 1); return ok(false); } L.push({ post_id: p.id, user_id: ctx.uid }); return ok(true); };
      if (f === "toggle_post_like") return tog("post_likes");
      if (f === "toggle_post_save") return tog("post_saves");
      if (f === "post_comments_of") return ok(F("post_comments").filter((c) => c.post_id === p.id).map((c) => ({ ...c, author_name: name(c.user_id), mine: c.user_id === ctx.uid,
        from_family: isFamUser(c.user_id), can_delete: c.user_id === ctx.uid || !!canEdit(p.audience, p.created_by) })));
      if (f === "add_post_comment") { if (!p.allow_comments) return err("Esta publicación no admite comentarios."); const id = crypto.randomUUID();
        F("post_comments").push({ id, post_id: p.id, user_id: ctx.uid, body: args.p_body.trim(), created_at: now }); return ok(id); }
    }
    return err("no rpc " + f);
  }
  // Función send-report-emails simulada: "manda" la cola (un email de ejemplo falla para ver el error).
  async function mail(body, ctx) {
    if (!["direccion", "preceptoria"].includes(ctx.me().role)) return { data: { error: "Solo Dirección o Preceptoría" }, error: null };
    if (body.action === "status") return { data: { configured: true, provider: "simulador", from_email: "informes@farmingdale.test" }, error: null };
    if (body.action === "test") return { data: { ok: true, sent_to: ctx.me().email }, error: null };
    let sent = 0, failed = 0;
    for (const q of F("email_queue").filter((x) => x.status === "pending")) {
      q.attempts++;
      if (q.email.startsWith("padre12")) { q.last_error = "Simulador: buzón inexistente"; q.status = q.attempts >= 3 ? "failed" : "pending"; failed++; continue; }
      Object.assign(q, { status: "sent", sent_at: new Date().toISOString() }); sent++;
      const r = F("monthly_reports").find((x) => x.id === q.report_id); if (r && !r.delivered_at) r.delivered_at = q.sent_at;
    }
    return { data: { ok: true, sent, failed, pending: F("email_queue").filter((x) => x.status === "pending").length }, error: null };
  }
  // Informes aprobados de ejemplo para los hijos de la cuenta de familia.
  if (T.__famKids) {
    const today = new Date(), m = (k) => iso(new Date(today.getFullYear(), today.getMonth() - k, 1));
    for (const sid of T.__famKids) for (const k of [1, 2]) {
      const month = m(k);
      F("monthly_reports").push({ id: crypto.randomUUID(), student_id: sid, month, status: "Approved", comment: "Muy buen mes: participa en clase con entusiasmo y avanza en lectura. Seguimos trabajando la escritura.",
        review_comment: "Nota interna de Dirección (la familia no la ve)", reviewed_at: month.slice(0, 8) + "28T12:00:00Z", snapshot: reportData(sid, month), delivered_at: null });
    }
  }
  // Mensajes, comunicados y eventos de ejemplo.
  if (T.__famKids) {
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    const famF = F("family_students").find((l) => l.student_id === T.__famKids[0]).family_id;
    const kid = T.students.find((s) => s.id === T.__famKids.find((k) => T.students.find((s) => s.id === k)?.course_id === "J1A") ?? T.__famKids[0]);
    const kidCourse = kid.course_id;
    const conv = (o) => { F("conversations").push({ to_school: false, audience: null, family_id: null, student_id: null, created_at: ago(50), ...o }); return o.id; };
    const msg = (c, author, body, h, att = []) => F("messages").push({ id: crypto.randomUUID(), conversation_id: c, author_id: author, body, attachments: att, status: "sent", send_at: ago(h), created_at: ago(h) });
    const c1 = conv({ id: crypto.randomUUID(), kind: "direct", subject: "Reunión con la docente", family_id: famF, student_id: kid.id, to_school: true, created_by: "u-preceptoria" });
    F("conv_staff").push({ conversation_id: c1, user_id: "u-preceptoria" });
    msg(c1, "u-preceptoria", "Hola familia, ¿pueden venir el jueves a las 17 a una reunión con la docente?", 30, [{ kind: "attendance", student_id: kid.id, student_name: kid.full_name, month: iso(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)) }]);
    msg(c1, "u-familia", "¡Sí! El jueves vamos. Gracias.", 26);
    F("conv_reads").push({ conversation_id: c1, user_id: "u-preceptoria", read_at: ago(25) });
    F("conv_reads").push({ conversation_id: c1, user_id: "u-familia", read_at: ago(26) });
    const c2 = conv({ id: crypto.randomUUID(), kind: "announcement", subject: "Acto de fin de año", audience: null, created_by: "u-direccion" });
    F("conv_staff").push({ conversation_id: c2, user_id: "u-direccion" });
    msg(c2, "u-direccion", "Les recordamos que el acto de fin de año es el viernes a las 10 en el SUM. Los chicos vienen con remera blanca.", 5);
    const c3 = conv({ id: crypto.randomUUID(), kind: "announcement", subject: "Salida educativa", audience: [kidCourse], created_by: "u-docente" });
    F("conv_staff").push({ conversation_id: c3, user_id: "u-docente" });
    msg(c3, "u-docente", "El jueves salimos al museo. Por favor firmen la autorización.", 2);
    const d = (n, h = 12) => { const x = new Date(); x.setDate(x.getDate() + n); x.setHours(h, 0, 0, 0); return x.toISOString(); };
    F("events").push(
      { id: crypto.randomUUID(), title: "Acto de fin de año", starts_at: d(3, 10), ends_at: null, all_day: false, location: "SUM", description: "Remera blanca.", attachments: [], audience: null, remind: true, created_by: "u-direccion" },
      { id: crypto.randomUUID(), title: "Salida al museo · " + kidCourse, starts_at: d(1, 9), ends_at: d(1, 12), all_day: false, location: "Museo de Ciencias Naturales", description: "Traer vianda.", attachments: [], audience: [kidCourse], remind: true, created_by: "u-docente" },
      { id: crypto.randomUUID(), title: "Entrega de boletines", starts_at: d(8), ends_at: null, all_day: true, location: null, description: null, attachments: [], audience: null, remind: true, created_by: "u-direccion" });
  }
  // Publicaciones de ejemplo (085).
  {
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    const p = (o) => F("posts").push({ id: crypto.randomUUID(), title: null, body: "", audience: null, attachments: [], allow_comments: true, pinned: false, edited_at: null, created_at: o.publish_at, ...o });
    p({ title: "Inicio de clases y calendario importante", body: "Estimadas familias:\nles compartimos las fechas importantes de febrero del ciclo lectivo 2027, con el inicio de clases.\n\nSaludos cordiales.", publish_at: ago(20), created_by: "u-direccion", pinned: true });
    p({ title: "Organización 1er año 2027", body: "Estimadas familias de 6° grado:\n\n" + "Tal como les informamos oportunamente, durante este año hemos trabajado en la planificación y organización del ingreso de nuestros alumnos al Nivel Secundario. ".repeat(6), audience: T.courses.filter((c) => (c.stage ?? "primaria") === "secundaria").map((c) => c.id).slice(0, 3), publish_at: ago(30), created_by: "u-preceptoria" });
    p({ title: "¡Gracias por venir al acto!", body: "Fue una mañana hermosa. Más fotos en https://farmingdale.edu.ar", publish_at: ago(2), created_by: "u-direccion" });
    p({ title: "Feria de ciencias", body: "Se publica el lunes.", publish_at: new Date(Date.now() + 3 * 864e5).toISOString(), created_by: "u-direccion" });
    F("post_comments").push({ id: crypto.randomUUID(), post_id: F("posts")[0].id, user_id: "u-preceptoria", body: "¡Gracias! Cualquier duda nos escriben.", created_at: ago(10) });
  }
  async function invites(body, ctx) {
    if (!["direccion", "preceptoria"].includes(ctx.me().role)) return { data: { error: "Solo Dirección o Preceptoría" }, error: null };
    let sent = 0, failed = 0;
    for (const q of F("invites").filter((x) => x.status === "pending")) {
      q.attempts++;
      if (q.email.startsWith("padre12")) { Object.assign(q, { status: q.attempts >= 3 ? "failed" : "pending", last_error: "Simulador: email rechazado" }); failed++; continue; }
      const uid = crypto.randomUUID();
      F("guardians").filter((g) => (g.email ?? "").toLowerCase() === q.email).forEach((g) => (g.user_id ??= uid));
      Object.assign(q, { status: "sent", sent_at: new Date().toISOString() }); sent++;
    }
    return { data: { ok: true, sent, failed, pending: F("invites").filter((x) => x.status === "pending").length, note: null }, error: null };
  }
  window.MOCK_FAM = { exec, rpc, mail, invites, famVisible };
})();
