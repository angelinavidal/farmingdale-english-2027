// Simulador en memoria de supabase-js, SOLO para probar la interfaz en local.
// Uso: tests/preview.html?role=docente|consulta|direccion
(function () {
  const role = new URLSearchParams(location.search).get("role") || "direccion";
  const uid = "u-" + role;
  const uuid = () => crypto.randomUUID();
  const subjects = [
    ["oral_work", "Oral Work", 1, true], ["use_of_english", "Use of English", 2, true], ["reading", "Reading", 3, true],
    ["literature", "Literature", 4, false], ["writing", "Writing", 5, true], ["working_habits", "Working Habits", 6, false],
  ].map(([id, name, sort, in_official_avg]) => ({ id, name, sort, in_official_avg }));
  const courses = [];
  for (let l = 1; l <= 6; l++) for (const d of "AB") courses.push({ id: `J${l}${d}`, name: `Junior ${l}${d}`, level: l, division: d });
  const T = {
    courses, subjects, students: window.MOCK_STUDENTS.map(([c, ln, fn]) => ({ id: uuid(), course_id: c, last_name: ln, first_name: fn, full_name: `${ln}, ${fn}`, active: true })),
    profiles: [
      { id: "u-direccion", email: "direccion@farmingdale.test", full_name: "Dirección Prueba", role: "direccion", active: true },
      { id: "u-docente", email: "docente@farmingdale.test", full_name: "Docente Prueba", role: "docente", active: true },
      { id: "u-consulta", email: "consulta@farmingdale.test", full_name: "Consulta Prueba", role: "consulta", active: true },
    ],
    course_access: [{ user_id: "u-docente", course_id: "J1A", can_edit: true }, { user_id: "u-docente", course_id: "J1B", can_edit: true }, { user_id: "u-consulta", course_id: "J1A", can_edit: false }],
    assessments: [], assessment_scores: [], term_grades: [], audit_log: [], alert_reviews: [], assessment_items: [], item_scores: [], report_marks: [], report_comments: [],
    report_descriptors: [
      ["ow1","oral_work",1,"Speaks clearly and organizes ideas effectively, demonstrating communication skills that are **in accordance with grade-level expectations.**"],
      ["ow2","oral_work",2,"Uses a good range of words correctly, including appropriate grammar and pronunciation."],
      ["ue1","use_of_english",1,"Shows good control of structures taught."],
      ["ue2","use_of_english",2,"Uses vocabulary learnt in class appropriately"],
      ["ue3","use_of_english",3,"Applies language learnt to communicate effectively."],
      ["rd1","reading",1,"Reads **grade-level** texts smoothly, accurately and with appropriate speed and intonation."],
      ["rd2","reading",2,"Understands texts, identifying main ideas and relevant details to answer questions and demonstrate understanding."],
      ["li1","literature",1,"Understands the main ideas and key details of a text."],
      ["li2","literature",2,"Interprets, analyzes and forms opinions about what is being read."],
      ["li3","literature",3,"Contributes ideas, answers questions, and joins discussions or activities"],
      ["wr1","writing",1,"Produces coherent pieces of writing with an appropriate development, organization and style."],
      ["wr2","writing",2,"Applies grade-level language and grammar conventions."],
      ["wh1","working_habits",1,"Participates actively in class."],
      ["wh2","working_habits",2,"Shows a positive attitude towards learning English."],
      ["wh3","working_habits",3,"Completes work on time and as required."],
      ["wh4","working_habits",4,"Shows respect towards adults, peers and school rules."],
    ].map(([id, subject_id, position, text]) => ({ id, subject_id, position, text, active: true })),
  };
  // Notas de prueba (igual que supabase/demo/cargar_notas_demo.sql). Desactivar con ?demo=0
  if (new URLSearchParams(location.search).get("demo") !== "0") {
    const names = ["Prueba escrita", "Dictado", "Lección oral", "Trabajo de cierre de unidad"];
    const ts = new Date().toISOString(), meta = { created_by: "u-direccion", created_at: ts, updated_by: "u-direccion", updated_at: ts };
    for (const c of courses) for (const s of subjects) for (const term of [1, 2, 3]) names.forEach((name, i) => {
      const d = new Date(Date.UTC(2027, 2 + (term - 1) * 3, 1 + i * 21 + Math.floor(Math.random() * 7)));
      T.assessments.push({ id: uuid(), course_id: c.id, subject_id: s.id, term, name, date: d.toISOString().slice(0, 10), ...meta });
    });
    for (const c of courses) for (const sid of ["use_of_english", "literature"]) for (const term of [1, 2, 3]) for (const n of [1, 2]) {
      const d = new Date(Date.UTC(2027, 2 + (term - 1) * 3, 11 + (n - 1) * 35 + Math.floor(Math.random() * 6)));
      const pa = { id: uuid(), course_id: c.id, subject_id: sid, term, name: `Práctica autónoma ${n}`, date: d.toISOString().slice(0, 10), ...meta };
      T.assessments.push(pa);
      [["Vocabulary", 5], ["Listening", 8], ["Reading comprehension", 5], ["Wh Words-Asking questions", 8], ["Writing", 10]].forEach(([name, max], k) => {
        const it = { id: uuid(), assessment_id: pa.id, position: k + 1, name, max_points: max };
        T.assessment_items.push(it);
        for (const st of T.students) if (st.course_id === c.id)
          T.item_scores.push({ item_id: it.id, student_id: st.id, points: Math.round(max * (0.4 + Math.random() * 0.55)), ...meta });
      });
    }
    const withItems = new Set(T.assessment_items.map((i) => i.assessment_id));
    for (const a of T.assessments) if (!withItems.has(a.id)) for (const st of T.students) if (st.course_id === a.course_id)
      T.assessment_scores.push({ assessment_id: a.id, student_id: st.id, score: 4 + Math.floor(Math.random() * 6), observation: null, ...meta });
    recalcPractice(); recalcTermGrades();
    const pick = () => ["C", "C", "U", "U", "U", "S", "S", "N"][Math.floor(Math.random() * 8)];
    for (const st of T.students) for (const d of T.report_descriptors) for (const term of [1, 2])
      T.report_marks.push({ student_id: st.id, descriptor_id: d.id, term, mark: pick(), ...meta });
  }
  const PK = { assessment_scores: ["assessment_id", "student_id"], term_grades: ["student_id", "subject_id", "term"], course_access: ["user_id", "course_id"], alert_reviews: ["student_id", "subject_id", "term"], item_scores: ["item_id", "student_id"], report_marks: ["student_id", "descriptor_id", "term"], report_comments: ["student_id", "term"] };
  const me = () => T.profiles.find((p) => p.id === uid);
  const canView = (c) => me().role === "direccion" || T.course_access.some((a) => a.user_id === uid && a.course_id === c);
  const canEdit = (c) => me().role === "direccion" || (me().role === "docente" && T.course_access.some((a) => a.user_id === uid && a.course_id === c && a.can_edit));
  const courseOf = (table, r) => table === "courses" ? r.id : r.course_id ?? (table === "term_grades" ? T.students.find((s) => s.id === r.student_id)?.course_id
    : ["assessment_scores", "assessment_items"].includes(table) ? T.assessments.find((a) => a.id === r.assessment_id)?.course_id
    : table === "item_scores" ? itemCourse(r.item_id)
    : ["report_marks", "report_comments"].includes(table) ? T.students.find((s) => s.id === r.student_id)?.course_id
      : r.week_id ? T.plan_weeks?.find((w) => w.id === r.week_id)?.course_id ?? null : null);
  // ítem → curso, con caché (evita recorrer todas las evaluaciones por cada puntaje).
  const itemCourseCache = new Map();
  function itemCourse(itemId) {
    if (!itemCourseCache.has(itemId)) {
      const aid = T.assessment_items.find((i) => i.id === itemId)?.assessment_id;
      itemCourseCache.set(itemId, T.assessments.find((a) => a.id === aid)?.course_id);
    }
    return itemCourseCache.get(itemId);
  }
  function view(name) {
    if (name === "low_grade_alerts") {
      const email = (id) => T.profiles.find((p) => p.id === id)?.email ?? null;
      return T.term_grades.filter((g) => g.score != null && g.score <= 6).map((g) => {
        const s = T.students.find((x) => x.id === g.student_id);
        const r = T.alert_reviews.find((x) => x.student_id === g.student_id && x.subject_id === g.subject_id && x.term === g.term);
        return { student_id: g.student_id, full_name: s.full_name, course_id: s.course_id, subject_id: g.subject_id, term: g.term, score: g.score,
          observation: g.observation, updated_at: g.updated_at, updated_by_email: email(g.updated_by),
          reviewed_at: r?.updated_at ?? null, reviewed_by_email: r ? email(r.updated_by) : null, pending: !r || r.reviewed_score !== g.score, active: s.active };
      }).filter((a) => a.active);
    }
    if (name === "official_grades") {
      const out = [];
      for (const s of T.students) for (const term of [1, 2, 3]) {
        const g = T.term_grades.filter((x) => x.student_id === s.id && x.term === term && subjects.find((u) => u.id === x.subject_id).in_official_avg && x.score != null);
        out.push({ student_id: s.id, course_id: s.course_id, term, notas_cargadas: g.length, official_avg: g.length === 4 ? Math.round(g.reduce((a, b) => a + b.score, 0) / 4 * 100) / 100 : null });
      }
      return out;
    }
    const m = {};
    for (const sc of T.assessment_scores) {
      if (sc.score == null) continue;
      const a = T.assessments.find((x) => x.id === sc.assessment_id);
      const k = [sc.student_id, a.subject_id, a.term].join("|");
      (m[k] ??= { student_id: sc.student_id, course_id: a.course_id, subject_id: a.subject_id, term: a.term, sum: 0, n: 0 }); m[k].sum += sc.score; m[k].n++;
    }
    return Object.values(m).map((x) => ({ ...x, avg_score: Math.round(x.sum / x.n * 100) / 100 }));
  }
  function visible(table, r) {
    if (table === "subjects" || table === "report_descriptors") return true;
    if (table === "profiles") return r.id === uid || me().role === "direccion";
    if (table === "course_access") return r.user_id === uid || me().role === "direccion";
    if (["audit_log", "low_grade_alerts", "alert_reviews"].includes(table)) return me().role === "direccion";
    return canView(courseOf(table, r));
  }
  function writable(table, r) {
    if (["students", "profiles", "course_access", "alert_reviews", "report_descriptors"].includes(table)) return me().role === "direccion";
    return canEdit(courseOf(table, r));
  }
  // Igual que la migración 005: nota de práctica = puntos ÷ total × 10 (2 decimales, mínimo 1), solo con todos los ítems.
  function recalcPractice() {
    const byA = {};
    for (const it of T.assessment_items) (byA[it.assessment_id] ??= []).push(it);
    const ptsMap = new Map(T.item_scores.map((x) => [x.item_id + "|" + x.student_id, x.points]));
    const rowMap = new Map(T.assessment_scores.map((x) => [x.assessment_id + "|" + x.student_id, x]));
    for (const [aid, its] of Object.entries(byA)) {
      const a = T.assessments.find((x) => x.id === aid); if (!a) continue;
      const total = its.reduce((t, i) => t + Number(i.max_points), 0);
      for (const st of T.students) {
        if (st.course_id !== a.course_id) continue;
        const ps = its.map((i) => ptsMap.get(i.id + "|" + st.id));
        const v = ps.every((x) => x != null) ? Math.max(1, Math.round(ps.reduce((t, x) => t + Number(x), 0) / total * 1000) / 100) : null;
        const row = rowMap.get(aid + "|" + st.id);
        if (row) row.score = v;
        else if (v != null) T.assessment_scores.push({ assessment_id: aid, student_id: st.id, score: v, observation: null, created_by: uid, updated_by: uid, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      }
    }
    T.assessment_scores = T.assessment_scores.filter((x) => !byA[x.assessment_id] || x.score != null || x.observation);
  }
  function recalcTermGrades() {
    const aById = Object.fromEntries(T.assessments.map((a) => [a.id, a]));
    const acc = {};
    for (const sc of T.assessment_scores) {
      const a = aById[sc.assessment_id]; if (!a || sc.score == null) continue;
      const k = [sc.student_id, a.subject_id, a.term].join("|");
      (acc[k] ??= { student_id: sc.student_id, subject_id: a.subject_id, term: a.term, sum: 0, n: 0 }); acc[k].sum += sc.score; acc[k].n++;
    }
    const key = (g) => [g.student_id, g.subject_id, g.term].join("|");
    const seen = new Set();
    T.term_grades = T.term_grades.filter((g) => {
      const x = acc[key(g)]; seen.add(key(g));
      g.score = x ? Math.round(x.sum / x.n * 100) / 100 : null;
      return g.score != null || g.observation;
    });
    const ts = new Date().toISOString();
    for (const [k, x] of Object.entries(acc)) if (!seen.has(k))
      T.term_grades.push({ student_id: x.student_id, subject_id: x.subject_id, term: x.term, score: Math.round(x.sum / x.n * 100) / 100, observation: null, created_by: uid, created_at: ts, updated_by: uid, updated_at: ts });
  }
  const denied = { data: null, error: { message: "new row violates row-level security policy" } };
  class Q {
    constructor(t) { this.t = t; this.f = []; this.op = "select"; this.ord = []; }
    select() { if (this.op === "select") this.op = "select"; this.ret = true; return this; }
    eq(c, v) { this.f.push((r) => r[c] == v); return this; }
    in(c, v) { this.f.push((r) => v.includes(r[c])); return this; }
    lte(c, v) { this.f.push((r) => r[c] != null && Number(r[c]) <= v); return this; }
    order(c, o = {}) { this.ord.push([c, o.ascending !== false]); return this; }
    range(a, b) { this.rg = [a, b]; return this; }
    limit(n) { this.rg = [0, n - 1]; return this; }
    single() { this.one = "single"; return this; }
    maybeSingle() { this.one = "maybe"; return this; }
    insert(v) { this.op = "insert"; this.v = [].concat(v); return this; }
    upsert(v) { this.op = "upsert"; this.v = [].concat(v); return this; }
    update(v) { this.op = "update"; this.v = v; return this; }
    delete() { this.op = "delete"; return this; }
    then(res, rej) { return Promise.resolve(this.exec()).then(res, rej); }
    rows() { return ["official_grades", "assessment_averages", "low_grade_alerts"].includes(this.t) ? view(this.t) : T[this.t]; }
    exec() {
      const res = this.exec0();
      // Igual que la base (migración 004): la nota trimestral = promedio de las evaluaciones.
      if (this.op !== "select" && ["assessments", "assessment_scores", "term_grades", "assessment_items", "item_scores"].includes(this.t)) { recalcPractice(); recalcTermGrades(); }
      return res;
    }
    exec0() {
      const t = this.t, all = this.rows();
      const match = all.filter((r) => visible(t, r) && this.f.every((f) => f(r)));
      const stamp = (r, ins) => ({ ...r, ...(ins ? { created_by: uid, created_at: new Date().toISOString() } : {}), updated_by: uid, updated_at: new Date().toISOString() });
      const log = (action, o, n) => T.audit_log.push({ id: T.audit_log.length + 1, at: new Date().toISOString(), user_email: me().email, table_name: t, action, old_data: o, new_data: n });
      let out;
      if (this.op === "select") {
        out = [...match];
        for (const [c, asc] of [...this.ord].reverse()) out.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1));
        if (this.rg) out = out.slice(this.rg[0], this.rg[1] + 1);
      } else if (this.op === "insert" || this.op === "upsert") {
        out = [];
        for (let r of this.v) {
          if (!writable(t, r)) return denied;
          if (r.score != null && (r.score < 1 || r.score > 10)) return { data: null, error: { message: "score_check" } };
          if (t === "item_scores") { const it = T.assessment_items.find((i) => i.id === r.item_id); if (r.points < 0 || r.points > it.max_points) return { data: null, error: { message: `El puntaje (${r.points}) supera el máximo del ítem (${it.max_points})` } }; }
          const k = PK[t], ex = k && all.find((x) => k.every((c) => x[c] === r[c]));
          if (ex && this.op === "upsert") { const o = { ...ex }; Object.assign(ex, stamp(r)); log("UPDATE", o, ex); out.push(ex); }
          else { r = stamp({ id: r.id ?? uuid(), ...r }, true); if (t === "students") r.full_name = `${r.last_name}, ${r.first_name}`; all.push(r); log("INSERT", null, r); out.push(r); }
        }
      } else if (this.op === "update") {
        out = match.filter((r) => writable(t, r));
        out.forEach((r) => { const o = { ...r }; Object.assign(r, stamp(this.v)); log("UPDATE", o, r); });
      } else {
        out = match.filter((r) => writable(t, r));
        T[t] = all.filter((r) => !out.includes(r));
        if (t === "assessments") {
          T.assessment_scores = T.assessment_scores.filter((s) => !out.some((a) => a.id === s.assessment_id));
          const gone = T.assessment_items.filter((i) => out.some((a) => a.id === i.assessment_id)).map((i) => i.id);
          T.assessment_items = T.assessment_items.filter((i) => !gone.includes(i.id));
          T.item_scores = T.item_scores.filter((x) => !gone.includes(x.item_id));
        }
        if (t === "assessment_items") T.item_scores = T.item_scores.filter((x) => !out.some((i) => i.id === x.item_id));
        out.forEach((r) => log("DELETE", r, null));
      }
      if (this.one) return { data: out[0] ?? null, error: out[0] || this.one === "maybe" ? null : { message: "no rows" } };
      return { data: out, error: null };
    }
  }
  // ?login=1 arranca sin sesión (como la página real); la contraseña de prueba es "prueba".
  const fullSession = { user: { id: uid, email: me().email } };
  let session = new URLSearchParams(location.search).get("login") === "1" ? null : fullSession;
  window.supabase = {
    createClient: () => ({
      from: (t) => new Q(t),
      auth: {
        getSession: async () => ({ data: { session } }), onAuthStateChange() {},
        signOut: async () => { session = null; },
        signInWithPassword: async ({ password }) => password === "prueba" ? ((session = fullSession), { data: { session }, error: null }) : { data: {}, error: { message: "Invalid login credentials" } },
        resetPasswordForEmail: async () => ({}), updateUser: async () => ({}),
      },
      functions: { invoke: async (n, { body }) => {
        if (body.action === "invite") { T.profiles.push({ id: uuid(), email: body.email, full_name: body.full_name, role: body.role, active: true }); }
        if (body.action === "set_active") T.profiles.find((p) => p.id === body.user_id).active = body.active;
        return { data: { ok: true }, error: null };
      } },
    }),
  };
  window.MOCK_DB = T;
})();
