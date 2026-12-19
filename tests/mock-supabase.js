const MOCK_LAT = Number(new URLSearchParams(location.search).get("lat")) || 0;
window.MOCK_REQS = 0;
window.MOCK_LOG = [];
const mockWait = (name = "") => { window.MOCK_REQS++; if (MOCK_LAT) window.MOCK_LOG.push(Math.round(performance.now() / 10) * 10 + " " + name); return MOCK_LAT ? new Promise((r) => setTimeout(r, MOCK_LAT)) : Promise.resolve(); };
// Simulador en memoria de supabase-js, SOLO para probar la interfaz en local.
// Uso: tests/preview.html?role=docente|consulta|direccion
(function () {
  const role = new URLSearchParams(location.search).get("role") || "direccion";
  // "Ver como": la pestaña nueva llega con #ver-como=<id de usuario> (en el simulador, el código es el id).
  const viewAsHash = new URLSearchParams(location.hash.slice(1)).get("ver-como");
  if (viewAsHash) sessionStorage.setItem("mock_view_as", viewAsHash);
  const uid = (sessionStorage.getItem("fd_view_as") === "1" || viewAsHash) && sessionStorage.getItem("mock_view_as") || "u-" + role;
  const uuid = () => crypto.randomUUID();
  const subjects = [
    ["oral_work", "Oral Work", 1, true], ["use_of_english", "Use of English", 2, true], ["reading", "Reading", 3, true],
    ["literature", "Literature", 4, false], ["writing", "Writing", 5, true], ["working_habits", "Working Habits", 6, false],
  ].map(([id, name, sort, in_official_avg]) => ({ id, name, sort, in_official_avg, department: "en", stages: ["primaria", "secundaria"], grading: "numeric" }));
  // 038: materias de Castellano (por nivel; Jardín conceptual)
  [["es_k_lenguaje", "Lenguaje", "jardin"], ["es_k_matematica", "Matemática", "jardin"], ["es_k_ambiente", "Ambiente natural y social", "jardin"],
   ["es_p_lenguaje", "Prácticas del Lenguaje", "primaria"], ["es_p_matematica", "Matemática", "primaria"], ["es_p_naturales", "Ciencias Naturales", "primaria"], ["es_p_sociales", "Ciencias Sociales", "primaria"],
   ["es_s_lengua", "Lengua y Literatura", "secundaria"], ["es_s_matematica", "Matemática", "secundaria"], ["es_s_historia", "Historia", "secundaria"]]
    .forEach(([id, name, st], i) => subjects.push({ id, name, sort: 100 + i, in_official_avg: st !== "jardin", department: "es", stages: [st], grading: st === "jardin" ? "conceptual" : "numeric" }));
  const courses = [];
  for (let l = 2; l <= 5; l++) for (const d of "AB") courses.push({ id: `K${l}${d}`, name: `Sala de ${l} ${d}`, level: l, division: d, stage: "jardin" });
  for (let l = 1; l <= 6; l++) for (const d of "AB") courses.push({ id: `J${l}${d}`, name: `Junior ${l}${d}`, level: l, division: d, stage: "primaria" });
  for (let l = 1; l <= 6; l++) for (const d of "AB") courses.push({ id: `S${l}${d}`, name: `Senior ${l}${d}`, level: l, division: d, stage: "secundaria" });
  const T = {
    courses, subjects, students: window.MOCK_STUDENTS.map(([c, ln, fn]) => ({ id: uuid(), course_id: c, last_name: ln, first_name: fn, full_name: `${ln}, ${fn}`, active: true })),
    profiles: [
      { id: "u-direccion", email: "direccion@farmingdale.test", full_name: "Dirección Prueba", role: "direccion", active: true },
      { id: "u-docente", email: "docente@farmingdale.test", full_name: "Docente Prueba", role: "docente", active: true },
      { id: "u-consulta", email: "consulta@farmingdale.test", full_name: "Consulta Prueba", role: "consulta", active: true },
      { id: "u-impresion", email: "impresion@farmingdale.test", full_name: "Impresión Prueba", role: "impresion", active: true },
      { id: "u-preceptoria", email: "preceptoria@farmingdale.test", full_name: "Preceptoría Prueba", role: "preceptoria", active: true },
      { id: "u-familia", email: "familia@farmingdale.test", full_name: "Familia Prueba", role: "familia", active: true },
      { id: "u-alumno", email: "ana.perez@usuarios.farmingdale.invalid", full_name: "Ana Pérez", role: "alumno", active: true },
    ],
    staff_records: [],
    staff_documents: [],
    course_access: [{ user_id: "u-docente", course_id: "J1A", can_edit: true }, { user_id: "u-docente", course_id: "J1B", can_edit: true }, { user_id: "u-consulta", course_id: "J1A", can_edit: false }],
    assessments: [], assessment_scores: [], term_grades: [], audit_log: [], alert_reviews: [], assessment_items: [], item_scores: [], report_marks: [], report_comments: [], concept_marks: [],
    // 058: Cambridge Exams (una fila por cohorte, como la migración).
    cambridge_cohorts: [{ year: "2026", updated_at: "2026-11-06T13:00:00.000Z", data: { speaking: "Viernes 6/11 · desde las 8:00 · en el colegio", written: "Sábado 7/11 · en el colegio",
      mocks: ["8/6 · Speaking: desde el 17/6", "24/9 (3.º a 5.º) · 25/9 (6.º)"], slots: ["8:10–9:30", "9:30–11:15", "11:00–12:50", "12:20–14:40"], note: "", students: [], messages: [], papers: [] } },
      { year: "2027", updated_at: "2026-11-06T13:00:00.000Z", data: { speaking: "", written: "", mocks: ["", ""], slots: ["", "", "", ""], note: "", students: [], messages: [], papers: [] } }],
    "planificacion.units": [], "planificacion.week_plans": [], "planificacion.comments": [], "planificacion.timetables": [], "planificacion.print_jobs": [],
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
  // Algunos alumnos de Jardín y Secundaria para probar Castellano.
  [["K3A", "Ríos", "Lola"], ["K3A", "Paz", "Benicio"], ["K3A", "Vera", "Alma"], ["S1A", "Godoy", "Tomás"], ["S1A", "Ponce", "Martina"], ["S1A", "Correa", "Lautaro"]]
    .forEach(([c, ln, fn]) => T.students.push({ id: uuid(), course_id: c, last_name: ln, first_name: fn, full_name: `${ln}, ${fn}`, active: true }));
  window.MOCK_T = T;
  // 025: ?super=1 (con role=direccion) es el Super Administrador; ?off=familias,fam_msg arranca con secciones ocultas.
  const params = new URLSearchParams(location.search), off = (params.get("off") ?? "").split(",");
  const isSuper = params.get("super") === "1" && role === "direccion";
  // ?depts=es: el docente de prueba tiene sus cursos en Castellano (Primaria 1A y 1B).
  if (params.get("depts") === "es") T.course_access.filter((a) => a.user_id === "u-docente").forEach((a) => (a.department = "es"));
  // 029: algunos roles personalizados de ejemplo (todos los usuarios usan uno; 067 agrega la base Padres).
  T.custom_roles = [["cr-doc", "Docente", "docente"], ["cr-dir", "Direccion", "direccion"], ["cr-pad", "Padres", "familia"], ["cr-pre", "Preceptor", "preceptoria"]].map(([id, name, base_role]) => ({ id, name, base_role, sections: [], description: null }));
  T.app_sections = ["evaluaciones", "planificacion", "familias", "mensajes", "admin", "fam_msg", "fam_cal", "fam_asis", "fam_fam", "fam_inf", "fam_app", "fam_imp", "fam_cfg", "actos", "admisiones", "vacantes", "familias_es", "admin_es", "eval_es", "aula"].map((key) => ({ key, enabled: !off.includes(key) }));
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
      // Dos temas, cada uno con sus ítems; la mitad del curso hace cada tema.
      const TEMAS = { 1: [["Vocabulary", 5], ["Listening", 8], ["Reading comprehension", 5], ["Wh Words-Asking questions", 8], ["Writing", 10]],
                      2: [["Vocabulary", 6], ["Grammar", 10], ["Reading comprehension", 8], ["Writing", 12]] };
      const mine = T.students.filter((st) => st.course_id === c.id);
      const themeOf = Object.fromEntries(mine.map((st, i) => [st.id, i % 2 ? 2 : 1]));
      for (const th of [1, 2]) TEMAS[th].forEach(([name, max], k) => {
        const it = { id: uuid(), assessment_id: pa.id, theme: th, position: k + 1, name, max_points: max };
        T.assessment_items.push(it);
        for (const st of mine) if (themeOf[st.id] === th)
          T.item_scores.push({ item_id: it.id, student_id: st.id, points: Math.round(max * (0.4 + Math.random() * 0.55)), ...meta });
      });
      for (const st of mine) T.assessment_scores.push({ assessment_id: pa.id, student_id: st.id, theme: themeOf[st.id], score: null, recovery_score: null, observation: null, ...meta });
    }
    const withItems = new Set(T.assessment_items.map((i) => i.assessment_id));
    for (const a of T.assessments) if (!withItems.has(a.id)) for (const st of T.students) if (st.course_id === a.course_id) {
      const sc0 = 4 + Math.floor(Math.random() * 6);
      // Demo: a algunos de los que sacaron menos de 7 ya se les tomó recuperatorio.
      T.assessment_scores.push({ assessment_id: a.id, student_id: st.id, score: sc0, recovery_score: sc0 < 7 && Math.random() < 0.4 ? Math.min(10, sc0 + 2 + Math.floor(Math.random() * 3)) : null, observation: null, ...meta });
    }
    recalcPractice(); recalcTermGrades();
    const pick = () => ["C", "C", "U", "U", "U", "S", "S", "N"][Math.floor(Math.random() * 8)];
    for (const st of T.students) for (const d of T.report_descriptors) for (const term of [1, 2])
      T.report_marks.push({ student_id: st.id, descriptor_id: d.id, term, mark: pick(), ...meta });
  }
  const PK = { assessment_scores: ["assessment_id", "student_id"], term_grades: ["student_id", "subject_id", "term"], course_access: ["user_id", "course_id", "department"], report_comments: ["student_id", "term", "department"], concept_marks: ["student_id", "subject_id", "term"], alert_reviews: ["student_id", "subject_id", "term"], item_scores: ["item_id", "student_id"], report_marks: ["student_id", "descriptor_id", "term"], report_comments: ["student_id", "term"], "planificacion.units": ["id"], staff_records: ["user_id"], "planificacion.comments": ["id"], "planificacion.timetables": ["grade"], cambridge_cohorts: ["year"] };
  const me = () => T.profiles.find((p) => p.id === uid);
  const canView = (c) => me().role === "direccion" || T.course_access.some((a) => a.user_id === uid && a.course_id === c);
  const canEdit = (c) => me().role === "direccion" || (me().role === "docente" && T.course_access.some((a) => a.user_id === uid && a.course_id === c && a.can_edit));
  const courseOf = (table, r) => table === "courses" ? r.id : r.course_id ?? (table === "term_grades" ? T.students.find((s) => s.id === r.student_id)?.course_id
    : ["assessment_scores", "assessment_items"].includes(table) ? T.assessments.find((a) => a.id === r.assessment_id)?.course_id
    : table === "item_scores" ? itemCourse(r.item_id)
    : ["report_marks", "report_comments", "concept_marks"].includes(table) ? T.students.find((s) => s.id === r.student_id)?.course_id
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
    if (name === "official_grades" || name === "official_grades_es") {
      const dep = name === "official_grades" ? "en" : "es", out = [];
      for (const s of T.students) for (const term of [1, 2, 3]) {
        const stage = T.courses.find((c) => c.id === s.course_id)?.stage ?? "primaria";
        const need = dep === "en" ? 4 : subjects.filter((u) => u.department === "es" && u.in_official_avg && u.stages?.includes(stage)).length;
        const g = T.term_grades.filter((x) => { const u = subjects.find((v) => v.id === x.subject_id); return x.student_id === s.id && x.term === term && u.department === dep && u.in_official_avg && x.score != null; });
        out.push({ student_id: s.id, course_id: s.course_id, term, notas_cargadas: g.length, official_avg: need && g.length === need ? Math.round(g.reduce((a, b) => a + b.score, 0) / need * 100) / 100 : null });
      }
      return out;
    }
    const m = {};
    for (const sc of T.assessment_scores) {
      if (sc.score == null) continue;
      const a = T.assessments.find((x) => x.id === sc.assessment_id);
      const k = [sc.student_id, a.subject_id, a.term].join("|");
      (m[k] ??= { student_id: sc.student_id, course_id: a.course_id, subject_id: a.subject_id, term: a.term, sum: 0, n: 0 }); m[k].sum += Number(sc.recovery_score ?? sc.score); m[k].n++;
    }
    return Object.values(m).map((x) => ({ ...x, avg_score: Math.round(x.sum / x.n * 100) / 100 }));
  }
  // Planificación (011): una por grado. Dirección y Consulta ven todo; la docente, los grados de sus cursos.
  const levelOf = (c) => T.courses.find((x) => x.id === c)?.level;
  const gradeOf = (table, r) => table === "planificacion.print_jobs" ? gradeOf("planificacion.week_plans", T["planificacion.week_plans"].find((w) => w.id === r.week_plan_id) ?? {})
    : table === "planificacion.week_plans" ? T["planificacion.units"].find((u) => u.id === r.unit_id)?.grade : r.grade;
  const viewGrade = (g) => ["direccion", "consulta"].includes(me().role) || T.course_access.some((a) => a.user_id === uid && levelOf(a.course_id) === g);
  const editGrade = (g) => me().role === "direccion" || (me().role === "docente" && T.course_access.some((a) => a.user_id === uid && a.can_edit && levelOf(a.course_id) === g));
  function visible(table, r) {
    if (table === "planificacion.print_jobs" && ["impresion", "direccion"].includes(me().role)) return true;
    if (table.startsWith("planificacion.")) return viewGrade(gradeOf(table, r));
    if (["subjects", "report_descriptors", "app_sections", "custom_roles"].includes(table)) return true;
    if (table === "cambridge_cohorts") return ["direccion", "docente", "consulta"].includes(me().role);
    if (me().role === "familia" && table !== "profiles" && table !== "course_access") return !!window.MOCK_FAM?.famVisible(table, r, CTX);
    if (me().role === "preceptoria" && ["courses", "students"].includes(table)) return true;
    if (table === "profiles") return r.id === uid || me().role === "direccion";
    if (table === "course_access") return r.user_id === uid || me().role === "direccion";
    if (["audit_log", "low_grade_alerts", "alert_reviews"].includes(table)) return me().role === "direccion";
    return canView(courseOf(table, r));
  }
  function writable(table, r) {
    if (table === "app_sections" || table === "custom_roles") return isSuper;
    if (table === "cambridge_cohorts") return ["direccion", "docente"].includes(me().role);
    if (table === "planificacion.print_jobs") return ["impresion", "direccion"].includes(me().role);
    if (table.startsWith("planificacion.")) return editGrade(gradeOf(table, r));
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
      for (const st of T.students) {
        if (st.course_id !== a.course_id) continue;
        // Igual que 013: con dos temas, los ítems del tema del alumno (sin tema = sin nota).
        const row = rowMap.get(aid + "|" + st.id);
        const two = its.some((i) => (i.theme ?? 1) === 2);
        const th = two ? row?.theme ?? null : row?.theme ?? 1;
        const mineIts = its.filter((i) => (i.theme ?? 1) === th);
        const tot = mineIts.reduce((t, i) => t + Number(i.max_points), 0);
        const ps = mineIts.map((i) => ptsMap.get(i.id + "|" + st.id));
        const v = mineIts.length && ps.every((x) => x != null) ? Math.max(1, Math.round(ps.reduce((t, x) => t + Number(x), 0) / tot * 1000) / 100) : null;
        if (row) row.score = v;
        else if (v != null) T.assessment_scores.push({ assessment_id: aid, student_id: st.id, score: v, observation: null, created_by: uid, updated_by: uid, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      }
    }
    T.assessment_scores = T.assessment_scores.filter((x) => !byA[x.assessment_id] || x.score != null || x.observation || x.theme != null || x.recovery_score != null);
  }
  // Igual que la migración 012: recuperatorio solo con nota original menor que 7.
  const recErr = (r) => r.recovery_score == null ? null
    : r.recovery_score < 1 || r.recovery_score > 10 ? { data: null, error: { message: "recovery_score_check" } }
    : r.score == null || r.score >= 7 ? { data: null, error: { message: `El recuperatorio es solo para notas menores que 7 (la nota del alumno es ${r.score ?? "vacía"}). Borrá primero la nota del recuperatorio.` } } : null;
  function recalcTermGrades() {
    const aById = Object.fromEntries(T.assessments.map((a) => [a.id, a]));
    const acc = {};
    for (const sc of T.assessment_scores) {
      const a = aById[sc.assessment_id]; if (!a || sc.score == null) continue;
      const k = [sc.student_id, a.subject_id, a.term].join("|");
      (acc[k] ??= { student_id: sc.student_id, subject_id: a.subject_id, term: a.term, sum: 0, n: 0 }); acc[k].sum += Number(sc.recovery_score ?? sc.score); acc[k].n++;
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
  const FILES = new Map(), READY = [];   // READY: archivos de ejemplo que se están generando
  // Planificación de ejemplo (se recrea en cada carga; desactivar con ?demo=0):
  // Junior 1 · "Our Amazing Planet", semana 1 con actividades, una imagen JPG y un PDF marcados para imprimir,
  // lunes y martes entregados, lunes aprobado por Dirección (ya aparece en la lista de Impresión).
  if (new URLSearchParams(location.search).get("demo") !== "0") {
    const U1 = "d0000000-0000-4000-8000-000000000001", ts = new Date().toISOString();
    const meta = { created_by: "u-docente", created_at: ts, updated_by: "u-docente", updated_at: ts };
    const IMG = `1/${U1}/1/a0/img-demo-planeta.jpg`, PDF = `1/${U1}/1/a1/demo-worksheet.pdf`, IMG2 = `1/${U1}/1/a0/img-demo-reciclaje.jpg`;
    T["planificacion.units"].push({ id: U1, grade: 1, title: "Our Amazing Planet", weeks: 4, start_date: "2027-05-03",
      objectives: "Describe environmental problems and suggest solutions.", contents: "Environmental vocabulary · reading comprehension", ...meta });
    const act = (o) => ({ id: uuid(), type: "", title: "", minutes: "", html: "", resources: "", link: "", files: [], print: {}, ...o });
    const day = (acts, sub) => ({ focus: "", notes: "", exceptions: {}, activities: acts, submittedAt: sub, submissionHistory: sub ? [{ at: sub }] : [] });
    const sub = "2027-04-27T14:30:00.000Z";
    T["planificacion.week_plans"].push({ id: "d0000000-0000-4000-8000-000000000101", unit_id: U1, week: 1, version: 3, review_status: "Under review",
      review_comment: null, approved_days: [0], ...meta, data: { teacher: "Docente Prueba", status: "Draft", submitted: "",
      weeklySubmittedAt: null, weeklySubmissionHistory: [], days: [
        day([act({ type: "Oral activity", title: "Picture discussion", minutes: "40",
               html: `<p>Show pictures of polluted rivers and beaches. Children describe what they see.</p><img data-sp="${IMG}"><p><b>Guiding questions:</b></p><ul><li>What can you see?</li><li>How can we help?</li></ul>`,
               print: { [IMG]: 25 } }),
             act({ type: "Written activity", title: "Worksheet: protect our planet", minutes: "30",
               html: "<p>Students complete the worksheet in pairs.</p>", files: [{ name: "Worksheet - Our planet.pdf", path: PDF, type: "application/pdf" }],
               print: { [PDF]: 25 } })], sub),
        day([act({ type: "Vocabulary", title: "Recycling words", minutes: "30", html: `<p>Match the words with the pictures.</p><img data-sp="${IMG2}">`, print: { [IMG2]: 2 } })], sub),
        day([act({ type: "Reading", title: "Reading: Our planet", minutes: "40", html: "<p>Shared reading of the text.</p>" })], null),
        day([act({})], null), day([act({})], null)] } });
    T["planificacion.timetables"].push({ grade: 1, ...meta, data: Object.fromEntries([0, 1, 2, 3, 4].map((d) => [d, {
      A: ["English", "English", d === 1 ? "Art" : "English", d === 3 ? "PE" : "English"], B: ["English", d === 2 ? "Music" : "English", "English", "English"] }])) });
    // Archivos de ejemplo: dos imágenes JPG dibujadas acá y un PDF de una página.
    const jpg = (bg, fg, text) => { const c = document.createElement("canvas"); c.width = 800; c.height = 560; const x = c.getContext("2d");
      x.fillStyle = bg; x.fillRect(0, 0, 800, 560); x.fillStyle = fg; x.beginPath(); x.arc(400, 250, 150, 0, 7); x.fill();
      x.fillStyle = "#fff"; x.font = "bold 44px sans-serif"; x.textAlign = "center"; x.fillText(text, 400, 500);
      return new Promise((r) => c.toBlob(r, "image/jpeg", 0.85)); };
    READY.push(jpg("#2b6f8f", "#4caf50", "Our Amazing Planet").then((b) => FILES.set(IMG, b)));
    READY.push(jpg("#3d7a3a", "#f2c14e", "Recycling").then((b) => FILES.set(IMG2, b)));
    const body = "BT /F1 28 Tf 72 720 Td (Worksheet - Our planet) Tj 0 -50 Td /F1 16 Tf (1. How can we help our planet?) Tj 0 -40 Td (2. Draw something you can recycle.) Tj ET";
    const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
      `<< /Length ${body.length} >>\nstream\n${body}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
    let pdf = "%PDF-1.4\n"; const off = [];
    objs.forEach((o, i) => { off.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = pdf.length;
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("") +
      `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    FILES.set(PDF, new Blob([pdf], { type: "application/pdf" }));
  }
  // Igual que planificacion.print_queue(): lo marcado para imprimir de los días aprobados.
  function printQueue() {
    if (!["impresion", "direccion"].includes(me().role)) return [];
    const out = [];
    for (const w of T["planificacion.week_plans"]) {
      const u = T["planificacion.units"].find((x) => x.id === w.unit_id); if (!u) continue;
      for (const d of w.approved_days || []) (w.data.days?.[d]?.activities || []).forEach((a, n) => {
        for (const [path, copies] of Object.entries(a.print || {})) {
          const f = (a.files || []).find((x) => x.path === path);
          if (!f && !(a.html || "").includes(path)) continue;
          const j = T["planificacion.print_jobs"].find((x) => x.week_plan_id === w.id && x.path === path);
          let day_date = null;
          if (u.start_date) { const dt = new Date(u.start_date + "T12:00:00"); dt.setDate(dt.getDate() + (w.week - 1) * 7 + d); day_date = dt.toISOString().slice(0, 10); }
          out.push({ week_plan_id: w.id, grade: u.grade, unit_title: u.title, week: w.week, day: d, day_date, activity: a.title || a.type || "Activity", activity_no: n + 1,
            kind: /\.pdf$/i.test(path) ? "pdf" : "image", path, name: f?.name || "Image", copies: +copies, printed_at: j?.printed_at ?? null,
            printed_by: j ? T.profiles.find((p) => p.id === j.printed_by)?.email ?? null : null });
        }
      });
    }
    return structuredClone(out.sort((a, b) => (a.day_date || "9") < (b.day_date || "9") ? -1 : 1));
  }
  const denied = { data: null, error: { message: "new row violates row-level security policy" } };
  // Families & Attendance (014): la lógica vive en tests/mock-familias.js.
  const CTX = { T, uid, me: () => me(), canView: (c) => canView(c), canEdit: (c) => canEdit(c), uuid };
  class Q {
    constructor(t) { this.t = t; this.f = []; this.op = "select"; this.ord = []; }
    select() { if (this.op === "select") this.op = "select"; this.ret = true; return this; }
    eq(c, v) { this.f.push((r) => r[c] == v); return this; }
    in(c, v) { this.f.push((r) => v.includes(r[c])); return this; }
    is(c, v) { this.f.push((r) => (r[c] ?? null) === v); return this; }
    lte(c, v) { this.f.push((r) => r[c] != null && (typeof v === "string" ? String(r[c]) <= v : Number(r[c]) <= v)); return this; }
    lt(c, v) { this.f.push((r) => r[c] != null && (typeof v === "string" ? String(r[c]) < v : Number(r[c]) < v)); return this; }
    gte(c, v) { this.f.push((r) => r[c] != null && (typeof v === "string" ? String(r[c]) >= v : Number(r[c]) >= v)); return this; }
    order(c, o = {}) { this.ord.push([c, o.ascending !== false]); return this; }
    range(a, b) { this.rg = [a, b]; return this; }
    limit(n) { this.rg = [0, n - 1]; return this; }
    single() { this.one = "single"; return this; }
    maybeSingle() { this.one = "maybe"; return this; }
    insert(v) { this.op = "insert"; this.v = [].concat(structuredClone(v)); return this; }
    upsert(v) { this.op = "upsert"; this.v = [].concat(structuredClone(v)); return this; }
    update(v) { this.op = "update"; this.v = structuredClone(v); return this; }
    delete() { this.op = "delete"; return this; }
    // ?lat=150 simula la demora de internet (ms por pedido) y cuenta los pedidos, para medir pantallas.
    then(res, rej) { return mockWait(this.t).then(() => this.exec()).then(res, rej); }
    rows() { return ["official_grades", "official_grades_es", "assessment_averages", "low_grade_alerts"].includes(this.t) ? view(this.t) : T[this.t]; }
    exec() {
      if (this.t.startsWith("familias.") && window.MOCK_FAM) return window.MOCK_FAM.exec(this, CTX);
      if (/^act(s|_)/.test(this.t) && window.MOCK_ACTOS) return window.MOCK_ACTOS.exec(this, CTX);
      if (this.t.startsWith("hor_") && window.MOCK_HOR) return window.MOCK_HOR.exec(this, CTX);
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
          if (t === "assessment_scores") { const e = recErr(this.op === "upsert" && ex ? { ...ex, ...r } : r); if (e) return e; }
          if (ex && this.op === "upsert") { const o = { ...ex }; Object.assign(ex, stamp(r)); log("UPDATE", o, ex); out.push(ex); }
          else if (t === "planificacion.week_plans" && all.some((x) => x.unit_id === r.unit_id && x.week === r.week)) return { data: null, error: { message: "duplicate key value violates unique constraint" } };
          else { r = stamp({ id: r.id ?? uuid(), ...r }, true);
            if (t === "planificacion.week_plans") Object.assign(r, { version: 1, review_status: "Draft", review_comment: null, approved_days: [] });
            if (t === "planificacion.comments") Object.assign(r, { author_name: me().full_name ?? me().email, resolved_at: null });
            if (t === "planificacion.print_jobs") Object.assign(r, { printed_by: uid, printed_at: new Date().toISOString() }); if (t === "students") r.full_name = `${r.last_name}, ${r.first_name}`; all.push(r); log("INSERT", null, r); out.push(r); }
        }
      } else if (this.op === "update") {
        out = match.filter((r) => writable(t, r));
        if (t === "assessment_scores") for (const r of out) { const e = recErr({ ...r, ...this.v }); if (e) return e; }
        out.forEach((r) => { const o = { ...r }; Object.assign(r, stamp(this.v));
          if (t === "planificacion.week_plans") {   // como el disparador de 011: versión y revisión
            r.version = JSON.stringify(o.data) !== JSON.stringify(r.data) ? o.version + 1 : o.version;
            if (me().role !== "direccion") {
              r.review_status = o.review_status; r.review_comment = o.review_comment;
              // Si cambia un día aprobado, pierde la aprobación.
              r.approved_days = (o.approved_days || []).filter((i) => JSON.stringify(o.data?.days?.[i]) === JSON.stringify(r.data?.days?.[i]));
            } else {
              if (r.review_status === "Approved" && o.review_status !== "Approved") r.approved_days = [0, 1, 2, 3, 4];
              r.approved_days = [...new Set(r.approved_days || [])].sort();
            }
          }
          log("UPDATE", o, r); });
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
      if (t.startsWith("planificacion.")) out = structuredClone(out);   // como la base real: copias, no referencias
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
      schema: (n) => ({ from: (t) => new Q(n + "." + t), rpc: async (f, args) => (await mockWait(n + "." + f + "()"), 0) || n === "familias" && window.MOCK_FAM ? window.MOCK_FAM.rpc(f, args, CTX) : f === "print_queue" ? { data: printQueue(), error: null } : { data: null, error: { message: "no rpc" } } }),
      // Storage en memoria. La aplicación de planificación se toma de Planificacion/prototipo_privado/.
      storage: { from: () => ({
        remove: async (paths) => (paths.forEach((p) => FILES.delete(p)), { data: [], error: null }),
        upload: async (path, blob) => (FILES.set(path, blob), { data: { path }, error: null }),
        download: async (path) => {
          if (path === "app-privada/planificacion/index.html") {
            const r = await fetch("/Planificacion/prototipo_privado/index.html?v=" + Date.now());
            return r.ok ? { data: await r.blob(), error: null } : { data: null, error: { message: "Object not found" } };
          }
          return FILES.has(path) ? { data: FILES.get(path), error: null } : { data: null, error: { message: "Object not found" } };
        },
        createSignedUrl: async (path) => (await Promise.all(READY), FILES.has(path)) ? { data: { signedUrl: URL.createObjectURL(FILES.get(path)) }, error: null } : { data: null, error: { message: "Object not found" } },
        createSignedUrls: async (paths) => (await Promise.all(READY), { data: paths.filter((p) => FILES.has(p)).map((p) => ({ path: p, signedUrl: URL.createObjectURL(FILES.get(p)) })), error: null }),
      }) },
      auth: {
        getSession: async () => ({ data: { session } }), onAuthStateChange() {},
        signOut: async () => { session = null; },
        signInWithPassword: async ({ password }) => password === "prueba" ? ((session = fullSession), { data: { session }, error: null }) : { data: {}, error: { message: "Invalid login credentials" } },
        resetPasswordForEmail: async () => ({}), updateUser: async () => ({}),
        verifyOtp: async () => ({ data: { session: fullSession }, error: null }),
      },
      rpc: async (f, args = {}) => (await mockWait(f + "()"), 0) || f.startsWith("act_") && window.MOCK_ACTOS ? window.MOCK_ACTOS.rpc(f, args, CTX) : f.startsWith("hor_") && window.MOCK_HOR ? window.MOCK_HOR.rpc(f, args, CTX) : f.startsWith("aula_") && window.MOCK_AULA ? window.MOCK_AULA.rpc(f, args, CTX) : f === "is_super" ? { data: isSuper, error: null } : f === "hidden_users" ? { data: isSuper ? [] : (window.MOCK_HIDDEN ?? []), error: null } : f === "audit_feed" ? { data: auditFeed(args), error: null }
        : f === "course_teachers" ? { data: T.course_access.filter((a) => a.course_id === args.p_course).map((a) => { const p = T.profiles.find((x) => x.id === a.user_id) ?? {}; return { user_id: a.user_id, full_name: p.full_name, email: p.email, department: a.department ?? "en", can_edit: a.can_edit }; }), error: null }
        : f === "staff_legajo" ? { data: {
            courses: T.course_access.filter((a) => a.user_id === args.p_user).map((a) => ({ course_id: a.course_id, name: (T.courses ?? []).find((c) => c.id === a.course_id)?.name, department: a.department ?? "en", can_edit: a.can_edit, since: "2026-03-01T12:00:00Z" })),
            activity: [{ day: "2026-12-14", table_name: "assessment_scores", inserts: 24, updates: 3, deletes: 0, total: 27 }, { day: "2026-12-14", table_name: "week_plans", inserts: 0, updates: 5, deletes: 0, total: 5 }, { day: "2026-12-10", table_name: "attendance", inserts: 20, updates: 1, deletes: 0, total: 21 }],
            exams: [{ id: "e1", date: "2026-12-02", name: "Unit 4 test", course_id: "J1A", subject: "Reading", term: 3, scores: 22 }, { id: "e2", date: "2026-11-18", name: "Spelling", course_id: "J1B", subject: "Writing", term: 3, scores: 0 }],
            plans: [{ unit: "Animals", grade: 1, department: "en", week: 3, week_start: "2026-12-14", deadline: "2026-12-09", submitted_at: "2026-12-09T18:00:00Z", review_status: "Approved", state: "on_time" }, { unit: "Animals", grade: 1, department: "en", week: 2, week_start: "2026-12-07", deadline: "2026-12-02", submitted_at: "2026-12-04T13:00:00Z", review_status: "Under review", state: "late" }, { unit: "Animals", grade: 1, department: "en", week: 1, week_start: "2026-11-30", deadline: "2026-11-25", submitted_at: null, review_status: "Draft", state: "overdue" }],
            acts: [{ kind: "task", act_id: "a1", act: "Acto de fin de año", date: "2026-12-16", act_date: "2026-12-18", task: "Ensayo de la canción", done: false, status: "confirmado" }, { kind: "person", act_id: "a2", act: "Día de la Tradición", date: "2026-11-10", act_date: "2026-11-10", task: null, done: true, status: "realizado" }],
          }, error: null }
        : { data: null, error: null },   // password_changed
      functions: { invoke: async (n, { body }) => {
        if (n === "aula-activar" && window.MOCK_AULA) return { data: window.MOCK_AULA.activar(body), error: null };
        if (n === "admin-users" && body.action === "create") {
          if (T.profiles.some((p) => p.email === body.email)) return { data: { error: "Ya existe un usuario con ese email" }, error: null };
          const id = uuid(); T.profiles.push({ id, email: body.email, full_name: body.full_name || null, role: body.role, active: true, must_change_password: true });
          let linked = 0;
          if (body.role === "alumno" && window.MOCK_AULA) { window.MOCK_AULA.link(body.student_id, id); linked = 1; }
          if (body.role === "familia" && body.guardian_id) (T["familias.guardians"] ?? []).filter((g) => g.id === body.guardian_id && !g.user_id).forEach((g) => { g.user_id = id; linked++; });
          else if (body.role === "familia") (T["familias.guardians"] ?? []).filter((g) => (g.email ?? "").toLowerCase() === body.email).forEach((g) => { g.user_id ??= id; linked++; });
          return { data: { ok: true, user_id: id, linked }, error: null };
        }
        if (n === "moderate-messages") {
          // Simulador: la "IA" marca si encuentra palabras fuertes.
          if (body.action === "status") return { data: { configured: true, model: "claude-haiku-5-5 (simulado)" }, error: null };
          const bad = /inútil|idiota|van a ver|amenaz|basura/i.test(body.text ?? "");
          return { data: { ok: true, result: bad ? { revisar: true, categoria: /van a ver|amenaz/i.test(body.text) ? "amenaza" : "falta_de_respeto", gravedad: "media", motivo: "El mensaje tiene expresiones agresivas hacia el personal." }
            : { revisar: false, categoria: "ninguna", gravedad: "ninguna", motivo: "Es un mensaje respetuoso." } }, error: null };
        }
        if (n === "send-report-emails" && window.MOCK_FAM) return window.MOCK_FAM.mail(body, CTX);
        if (n === "family-invites" && window.MOCK_FAM) return window.MOCK_FAM.invites(body, CTX);
        if (body.action === "invite") { const id = uuid(); T.profiles.push({ id, email: body.email, full_name: body.full_name, role: body.role, active: true }); return { data: { ok: true, user_id: id }, error: null }; }
        if (body.action === "set_active") T.profiles.find((p) => p.id === body.user_id).active = body.active;
        if (body.action === "view_as") {
          const t = T.profiles.find((p) => p.id === body.user_id);
          if (!t || t.role === "direccion") return { data: { error: "No se puede abrir la sesión de un perfil de Dirección" }, error: null };
          T.audit_log.push({ id: T.audit_log.length + 1, at: new Date().toISOString(), user_email: me().email, table_name: "profiles", action: "VIEW_AS", new_data: { email: t.email } });
          return { data: { ok: true, token_hash: t.id }, error: null };
        }
        return { data: { ok: true }, error: null };
      } },
    }),
  };
  window.MOCK_DB = T;
})();

// Registro detallado (simplificado; en la base lo arma public.audit_feed, migración 023)
function auditFeed({ p_limit = 100, p_offset = 0, p_area = null }) {
  const T = window.MOCK_T;
  if (!T) return [];
  const AREA = (t) => ["profiles", "course_access"].includes(t) ? "admin" : ["units", "timetables", "week_plans", "print_jobs"].includes(t) ? "plan"
    : ["assessments", "assessment_scores", "assessment_items", "item_scores", "term_grades", "students", "report_marks", "report_comments"].includes(t) ? "eval" : "fam";
  const SEC = { assessments: "Evaluaciones", assessment_scores: "Evaluaciones", item_scores: "Evaluaciones", assessment_items: "Evaluaciones", term_grades: "Notas del Trimestre", students: "Alumnos",
    report_marks: "Report Cards", report_comments: "Report Cards", profiles: "Usuarios", course_access: "Usuarios (cursos asignados)" };
  const IMP = ["score", "recovery_score", "theme", "points", "mark", "comment", "status", "role", "active", "can_edit", "date", "email", "configured", "observation"];
  return [...T.audit_log].reverse().map((r) => {
    const d = r.new_data ?? r.old_data ?? {}, t = r.table_name, ar = AREA(t);
    const aid = t === "assessments" ? d.id : d.assessment_id ?? T.assessment_items.find((i) => i.id === d.item_id)?.assessment_id;
    const a = T.assessments.find((x) => x.id === aid), st = T.students.find((x) => x.id === (t === "students" ? d.id : d.student_id));
    const course = a?.course_id ?? st?.course_id ?? d.course_id ?? null, cname = T.courses.find((c) => c.id === course)?.name;
    const subj = a?.subject_id ?? d.subject_id, sname = T.subjects.find((x) => x.id === subj)?.name;
    const item = t === "assessments" ? [sname, "T" + d.term, d.name].join(" · ") : t === "assessment_scores" ? [st?.full_name, a?.name, sname].filter(Boolean).join(" · ")
      : t === "term_grades" ? [st?.full_name, sname, "T" + d.term].join(" · ") : t === "students" ? st?.full_name ?? `${d.last_name}, ${d.first_name}`
      : t === "profiles" ? d.full_name || d.email : t === "course_access" ? (T.profiles.find((p) => p.id === d.user_id)?.full_name ?? "") : null;
    const changes = r.action === "UPDATE"
      ? Object.keys(r.new_data ?? {}).filter((k) => JSON.stringify(r.old_data?.[k]) !== JSON.stringify(r.new_data[k]) && !/(_by|_at|_id)$/.test(k) && k !== "id" && !(t === "students" && k === "full_name")).map((k) => ({ f: k, a: r.old_data?.[k] ?? null, b: r.new_data[k] }))
      : Object.keys(d).filter((k) => IMP.includes(k) && d[k] !== null && d[k] !== "").map((k) => ({ f: k, [r.action === "DELETE" ? "a" : "b"]: d[k] }));
    return { id: r.id, at: r.at, who: r.user_email ?? "Sistema", action: r.action, table_name: t, area: ar, place: [cname, SEC[t]].filter(Boolean).join(" · "), item, changes };
  }).filter((r) => !p_area || r.area === p_area).slice(p_offset, p_offset + p_limit);
}
