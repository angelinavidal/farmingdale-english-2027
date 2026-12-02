// Simulador de Families & Attendance (migración 014) para tests/preview.html. SOLO para probar la interfaz:
// copia en JavaScript las reglas de la base (permisos, flujo de informes, importación). ?role=preceptoria
(function () {
  const T = window.MOCK_DB;
  const TABLES = ["settings", "days_off", "attendance", "attendance_days", "families", "guardians", "family_students", "monthly_reports"];
  for (const t of TABLES) T["familias." + t] ??= [];
  const F = (t) => T["familias." + t];
  F("settings").push({ id: 1, late_weight: 0.5, early_weight: 0.5, yearly_limit: 20, warn_pct: 80 });
  const KEY = { settings: ["id"], days_off: ["date"], attendance: ["student_id", "date"], attendance_days: ["course_id", "date"],
    families: ["id"], guardians: ["id"], family_students: ["family_id", "student_id"], monthly_reports: ["id"] };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const weekend = (s) => { const [y, m, d] = s.split("-").map(Number); return [0, 6].includes(new Date(y, m - 1, d).getDay()); };
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const err = (message) => ({ data: null, error: { message } });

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

  // ---------- permisos (como las políticas de 014) ----------
  function rules(ctx) {
    const role = ctx.me().role, staff = ["direccion", "preceptoria"].includes(role);
    const courseOf = (sid) => T.students.find((s) => s.id === sid)?.course_id;
    const viewSt = (sid) => staff || ctx.canView(courseOf(sid));
    return {
      role, staff, courseOf,
      visible(t, r) {
        if (["settings", "days_off"].includes(t)) return true;
        if (["attendance", "monthly_reports"].includes(t)) return viewSt(r.student_id);
        if (t === "attendance_days") return staff || ctx.canView(r.course_id);
        return staff;   // families, guardians, family_students
      },
      writable(t, r) {
        if (t === "settings") return role === "direccion";
        if (t === "monthly_reports") return role === "direccion" || ctx.canEdit(courseOf(r.student_id)) || role === "preceptoria";
        return staff;
      },
    };
  }
  function reportGuard(ctx, R, n, o) {
    const dir = R.role === "direccion", teacher = ctx.canEdit(R.courseOf(n.student_id));
    if (dir) {
      if (n.status === "Approved" && (!o || o.status !== "Approved")) { n.snapshot = reportData(n.student_id, n.month); n.reviewed_by = ctx.uid; n.reviewed_at = new Date().toISOString(); n.delivered_at = null; }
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
        if (t === "monthly_reports" && all.some((x) => x.student_id === v.student_id && x.month === v.month && x.id !== v.id)) return err("duplicate key value violates unique constraint");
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
  function reportData(sid, month) {
    const s = T.students.find((x) => x.id === sid); if (!s) return null;
    const m1d = new Date(+month.slice(0, 4), +month.slice(5, 7), 1), m1 = iso(m1d), y0 = month.slice(0, 4) + "-01-01";
    const cfg = F("settings")[0], w = (st) => (st === "absent" ? 1 : st === "late" ? cfg.late_weight : cfg.early_weight);
    const asmts = T.assessments.filter((a) => a.course_id === s.course_id);
    const inMonth = asmts.filter((a) => a.date >= month && a.date < m1);
    const term = inMonth.length ? Math.max(...inMonth.map((a) => a.term)) : asmts.filter((a) => a.date < m1).sort((a, b) => (a.date < b.date ? 1 : -1))[0]?.term ?? 1;
    const subj = Object.fromEntries(T.subjects.map((x) => [x.id, x]));
    const evaluations = inMonth.map((a) => ({ a, sc: T.assessment_scores.find((x) => x.assessment_id === a.id && x.student_id === sid) }))
      .filter(({ sc }) => sc && (sc.score != null || sc.recovery_score != null))
      .sort((x, y) => subj[x.a.subject_id].sort - subj[y.a.subject_id].sort || (x.a.date < y.a.date ? -1 : 1))
      .map(({ a, sc }) => ({ subject_id: a.subject_id, subject: subj[a.subject_id].name, name: a.name, date: a.date, score: sc.score, recovery_score: sc.recovery_score ?? null }));
    const tg = T.subjects.map((x) => ({ subject_id: x.id, subject: x.name, in_official_avg: x.in_official_avg, score: T.term_grades.find((g) => g.student_id === sid && g.subject_id === x.id && g.term === term)?.score ?? null }));
    const off4 = tg.filter((x) => x.in_official_avg && x.score != null);
    const att = F("attendance").filter((a) => a.student_id === sid);
    const mAtt = att.filter((a) => a.date >= month && a.date < m1);
    let school = 0; const today = iso(new Date());
    for (let d = new Date(+month.slice(0, 4), +month.slice(5, 7) - 1, 1); iso(d) < m1 && iso(d) <= today; d.setDate(d.getDate() + 1))
      if (!weekend(iso(d)) && !F("days_off").some((o) => o.date === iso(d))) school++;
    const fams = F("family_students").filter((l) => l.student_id === sid).map((l) => F("families").find((f) => f.id === l.family_id)).filter(Boolean);
    return {
      student: { id: s.id, full_name: s.full_name, course_id: s.course_id, course: T.courses.find((c) => c.id === s.course_id).name },
      month, term,
      families: fams.map((f) => ({ id: f.id, name: f.name, guardians: F("guardians").filter((g) => g.family_id === f.id && g.receives_reports).map((g) => ({ name: `${g.last_name}, ${g.first_name}`, relation: g.relation })) })),
      evaluations, term_grades: tg,
      official_avg: off4.length === 4 ? Math.round(off4.reduce((a, x) => a + Number(x.score), 0) / 4 * 100) / 100 : null,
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
      return { data: reportData(args.p_student, args.p_month), error: null };
    }
    if (f === "import_guardians") {
      if (!R.staff) return err("Solo Dirección o Preceptoría pueden importar familias.");
      return { data: importGuardians(args.p_rows, args.p_dry_run !== false), error: null };
    }
    return err("no rpc " + f);
  }
  window.MOCK_FAM = { exec, rpc };
})();
