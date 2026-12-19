// Simulador del Aula virtual (089) para tests/preview.html. Reglas simplificadas (las reales las prueba aula.test.mjs).
// ?role=alumno entra como Ana Pérez (Senior 1A); ?role=familia ve el aula de su hijo desde el portal (pestaña Aula).
(function () {
  const T = window.MOCK_T;
  const now = Date.now(), iso = (d) => new Date(now + d * 864e5).toISOString();
  const sec = [["Pérez", "Ana", "u-alumno"], ["Gómez", "Luis"], ["Ríos", "Sofía"], ["Luna", "Mateo"], ["Vega", "Julia"]]
    .map(([ln, fn, user_id]) => ({ id: crypto.randomUUID(), course_id: "S1A", last_name: ln, first_name: fn, full_name: `${ln}, ${fn}`, active: true, user_id: user_id ?? null }));
  T.students.push(...sec);
  T.course_access.push({ user_id: "u-docente", course_id: "S1A", can_edit: true, department: "en" });
  const A = { items: [], subs: [], comments: [], favs: new Set(), codes: [] };
  const C = (id) => T.courses.find((c) => c.id === id), Sj = (id) => T.subjects.find((s) => s.id === id);
  const role = (ctx) => ctx.me().role;
  const staffCan = (ctx, c, s) => role(ctx) === "direccion" || (role(ctx) === "docente" && T.course_access.some((a) => a.user_id === ctx.uid && a.course_id === c && (a.department ?? "en") === Sj(s).department && a.can_edit));
  const staffView = (ctx, c, s) => staffCan(ctx, c, s) || ["preceptoria"].includes(role(ctx)) || (["consulta", "docente"].includes(role(ctx)) && T.course_access.some((a) => a.user_id === ctx.uid && a.course_id === c && (a.department ?? "en") === Sj(s).department));
  const myKids = (ctx) => role(ctx) === "alumno" ? T.students.filter((s) => s.user_id === ctx.uid)
    : role(ctx) === "familia" ? T.students.filter((s) => s.course_id === "J1A").slice(0, 1).concat(sec.slice(1, 2)) : [];
  const sees = (i, st) => i.status === "publicado" && new Date(i.publish_at) <= new Date() && st.course_id === i.course_id && (!i.recipients || i.recipients.includes(st.id));
  const who = (u) => T.profiles.find((p) => p.id === u)?.full_name ?? "Usuario";
  const sub = (i, st) => A.subs.find((b) => b.item_id === i.id && b.student_id === st);
  const json = (i, ctx, st) => ({ ...i, scheduled: new Date(i.publish_at) > new Date(), author_name: who(i.created_by), can_edit: staffCan(ctx, i.course_id, i.subject_id),
    fav: A.favs.has(i.id + ctx.uid), comments: A.comments.filter((c) => c.item_id === i.id).length,
    submitted: A.subs.filter((b) => b.item_id === i.id && b.status !== "devuelta").length, to_grade: A.subs.filter((b) => b.item_id === i.id && b.status === "entregada").length,
    targets: i.recipients?.length ?? T.students.filter((s) => s.course_id === i.course_id).length,
    mine: st ? (() => { const b = sub(i, st); return b ? { ...b, submitted_by: who(b.submitted_by) } : null; })() : null });
  const ok = (data) => ({ data, error: null }), err = (m) => ({ data: null, error: { message: m } });
  const add = (o) => { const i = { id: crypto.randomUUID(), recipients: null, status: "publicado", publish_at: iso(-1), due_at: null, gradable: false, term: null, allow_comments: false, attachments: [], body: "", created_by: "u-docente", created_at: iso(-1), edited_at: null, ...o }; A.items.push(i); return i; };
  // Datos de ejemplo: Reading de Senior 1A.
  add({ course_id: "S1A", subject_id: "reading", kind: "material", title: "Bienvenidos al aula de Reading", body: "¡Hola a todos! Acá van a encontrar el material de la materia.\nVideo de presentación: https://www.youtube.com/watch?v=dQw4w9WgXcQ", allow_comments: true, publish_at: iso(-10) });
  add({ course_id: "S1A", subject_id: "reading", kind: "material", title: "Libro: The Giver (link a Drive)", body: "Lo dejo en Drive porque pesa mucho: https://drive.google.com/file/d/ejemplo/view", publish_at: iso(-6) });
  const tp = add({ course_id: "S1A", subject_id: "reading", kind: "tarea", title: "TP 1: Chapter 1–3", body: "Respondan las 5 preguntas del archivo adjunto.", gradable: true, term: 1, due_at: iso(3), publish_at: iso(-4) });
  add({ course_id: "S1A", subject_id: "reading", kind: "evaluacion", title: "Quiz de vocabulario", body: "Evaluación escrita en clase. Repasen las palabras de la unidad 1.", gradable: true, term: 1, due_at: iso(7), publish_at: iso(-1) });
  add({ course_id: "S1A", subject_id: "reading", kind: "tarea", title: "Lectura de la semana próxima", body: "", publish_at: iso(5) });
  A.subs.push({ item_id: tp.id, student_id: sec[1].id, body: "Respuestas en el archivo.", attachments: [], status: "entregada", submitted_at: iso(-1), submitted_by: "u-docente", score: null, feedback: null });
  A.subs.push({ item_id: tp.id, student_id: sec[2].id, body: "1) ... 2) ...", attachments: [], status: "corregida", submitted_at: iso(-2), submitted_by: "u-docente", score: 9, feedback: "¡Muy bien!" });
  A.comments.push({ id: crypto.randomUUID(), item_id: A.items[0].id, user_id: "u-alumno", body: "¡Gracias profe!", created_at: iso(-9) });

  const classes = (ctx) => {
    if (["direccion", "docente", "consulta", "preceptoria"].includes(role(ctx))) {
      const out = [];
      for (const c of T.courses) for (const s of T.subjects) {
        if (s.stages && !s.stages.includes(c.stage)) continue;
        if (!staffView(ctx, c.id, s.id)) continue;
        if (role(ctx) === "direccion" && !["J1A", "S1A", "S1B"].includes(c.id)) continue;   // simulador: pocos cursos
        out.push({ course_id: c.id, course_name: c.name, stage: c.stage, subject_id: s.id, subject_name: s.name, department: s.department, grading: s.grading, can_edit: staffCan(ctx, c.id, s.id),
          items: A.items.filter((i) => i.course_id === c.id && i.subject_id === s.id).length,
          to_grade: A.subs.filter((b) => { const i = A.items.find((x) => x.id === b.item_id); return i && i.course_id === c.id && i.subject_id === s.id && b.status === "entregada"; }).length });
      }
      return out;
    }
    return myKids(ctx).flatMap((st) => T.subjects.filter((s) => !s.stages || s.stages.includes(C(st.course_id).stage)).map((s) => ({
      student_id: st.id, student_name: `${st.first_name} ${st.last_name}`, course_id: st.course_id, course_name: C(st.course_id).name, stage: C(st.course_id).stage,
      subject_id: s.id, subject_name: s.name, department: s.department,
      items: A.items.filter((i) => i.subject_id === s.id && sees(i, st)).length,
      pending: A.items.filter((i) => i.subject_id === s.id && i.kind !== "material" && sees(i, st) && !(sub(i, st.id) && sub(i, st.id).status !== "devuelta")).length })));
  };

  window.MOCK_AULA = {
    rpc(f, a, ctx) {
      const on = T.app_sections.find((x) => x.key === "aula")?.enabled !== false;
      if (!on && f === "aula_me") return ok({ on: false, students: [] });
      if (!on && f === "aula_classes") return ok([]);
      if (f === "aula_me") return ok({ on: true, students: myKids(ctx).map((s) => ({ id: s.id, name: `${s.first_name} ${s.last_name}`, course_id: s.course_id, course_name: C(s.course_id).name })) });
      if (f === "aula_classes") return ok(classes(ctx));
      if (f === "aula_term_of") { const m = Number(a.d.slice(5, 7)); return ok(m >= 3 && m <= 5 ? 1 : m >= 6 && m <= 8 ? 2 : 3); }
      if (f === "aula_items_of") {
        const st = a.p_student && T.students.find((s) => s.id === a.p_student);
        return ok(A.items.filter((i) => i.course_id === a.p_course && i.subject_id === a.p_subject && (st ? sees(i, st) : (staffCan(ctx, i.course_id, i.subject_id) || i.status === "publicado")))
          .sort((x, y) => y.publish_at.localeCompare(x.publish_at)).map((i) => json(i, ctx, a.p_student)));
      }
      if (f === "aula_pending") { const st = T.students.find((s) => s.id === a.p_student);
        return ok(A.items.filter((i) => i.kind !== "material" && sees(i, st) && !(sub(i, st.id) && sub(i, st.id).status !== "devuelta")).map((i) => ({ ...json(i, ctx, st.id), subject_name: Sj(i.subject_id).name }))); }
      if (f === "aula_save_item") {
        if (!staffCan(ctx, a.p_course, a.p_subject)) return err("Solo podés publicar en tus materias y cursos.");
        const o = { kind: a.p_kind, title: a.p_title, body: a.p_body, attachments: a.p_attachments, recipients: a.p_recipients?.length ? a.p_recipients : null, status: a.p_status,
          due_at: a.p_due_at, gradable: a.p_gradable, term: a.p_term, allow_comments: a.p_allow_comments };
        if (a.p_id) { const i = A.items.find((x) => x.id === a.p_id); Object.assign(i, o, { edited_at: new Date().toISOString() }); return ok(i.id); }
        return ok(add({ ...o, course_id: a.p_course, subject_id: a.p_subject, created_by: ctx.uid, publish_at: a.p_publish_at ?? new Date().toISOString() }).id);
      }
      if (f === "aula_delete_item") { A.items = A.items.filter((i) => i.id !== a.p_id); return ok(null); }
      if (f === "aula_toggle_fav") { const k = a.p_id + ctx.uid; A.favs.has(k) ? A.favs.delete(k) : A.favs.add(k); return ok(A.favs.has(k)); }
      if (f === "aula_comments_of") return ok(A.comments.filter((c) => c.item_id === a.p_item).map((c) => ({ ...c, author_name: who(c.user_id), mine: c.user_id === ctx.uid, staff: !["alumno", "familia"].includes(T.profiles.find((p) => p.id === c.user_id)?.role), can_delete: c.user_id === ctx.uid })));
      if (f === "aula_add_comment") { A.comments.push({ id: crypto.randomUUID(), item_id: a.p_item, user_id: ctx.uid, body: a.p_body, created_at: new Date().toISOString() }); return ok(null); }
      if (f === "aula_delete_comment") { A.comments = A.comments.filter((c) => c.id !== a.p_comment); return ok(null); }
      if (f === "aula_submit") {
        const b = A.subs.find((x) => x.item_id === a.p_item && x.student_id === a.p_student);
        if (b?.status === "corregida") return err("Ya está corregida: no se puede cambiar.");
        const n = { item_id: a.p_item, student_id: a.p_student, body: a.p_body, attachments: a.p_attachments, status: "entregada", submitted_at: new Date().toISOString(), submitted_by: ctx.uid, score: null, feedback: null };
        b ? Object.assign(b, n) : A.subs.push(n); return ok(null);
      }
      if (f === "aula_submissions_of") { const i = A.items.find((x) => x.id === a.p_item);
        return ok(T.students.filter((s) => s.course_id === i.course_id && (!i.recipients || i.recipients.includes(s.id))).sort((x, y) => x.full_name.localeCompare(y.full_name)).map((s) => { const b = sub(i, s.id);
          return { student_id: s.id, student_name: s.full_name, status: b?.status ?? "pendiente", body: b?.body, attachments: b?.attachments ?? [], submitted_at: b?.submitted_at, submitted_by: b ? who(b.submitted_by) : null,
            late: b?.submitted_at && i.due_at && b.submitted_at > i.due_at, score: b?.score ?? null, feedback: b?.feedback ?? null }; })); }
      if (f === "aula_grade") {
        let b = A.subs.find((x) => x.item_id === a.p_item && x.student_id === a.p_student);
        if (!b) A.subs.push((b = { item_id: a.p_item, student_id: a.p_student, body: "", attachments: [] }));
        Object.assign(b, { status: a.p_status, score: a.p_status === "devuelta" ? null : a.p_score, feedback: a.p_feedback });
        // Con nota y calificable: pasa a Evaluación y Seguimiento como evaluación marcada "aula" (091).
        const it = A.items.find((x) => x.id === a.p_item), T = window.MOCK_T;
        if (it?.gradable && b.score != null && T) {
          let as = T.assessments.find((x) => x.id === it.assessment_id);
          if (!as) T.assessments.push((as = { id: crypto.randomUUID(), course_id: it.course_id, subject_id: it.subject_id, term: it.term, name: it.title, date: (it.due_at ?? it.publish_at).slice(0, 10), source: "aula", created_at: new Date().toISOString() })), (it.assessment_id = as.id);
          T.assessment_scores = T.assessment_scores.filter((x) => !(x.assessment_id === as.id && x.student_id === a.p_student));
          T.assessment_scores.push({ assessment_id: as.id, student_id: a.p_student, score: b.score, recovery_score: null, observation: "Aula virtual" });
        }
        return ok(null);
      }
      if (f === "aula_student_accounts") return ok(T.students.filter((s) => s.course_id === a.p_course).map((s) => { const p = T.profiles.find((x) => x.id === s.user_id);
        return { student_id: s.id, student_name: s.full_name, user_id: s.user_id ?? null, email: p?.email, active: p?.active, must_change_password: p?.must_change_password, via: s.aula_via ?? (s.user_id ? "colegio" : null) }; }));
      const accC = (c) => C(c)?.stage === "secundaria" || (C(c)?.stage === "primaria" && Number(C(c)?.level) === 6);
      const codeOk = (c) => accC(c) && (role(ctx) === "direccion" || (role(ctx) === "docente" && T.course_access.some((x) => x.user_id === ctx.uid && x.course_id === c)));
      const mkCode = () => Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
      if (f === "aula_code_courses") return ok(T.courses.filter((c) => codeOk(c.id) && (role(ctx) !== "direccion" || ["S1A", "S1B", "P6A"].includes(c.id))).map((c) => ({ id: c.id, name: c.name })));
      if (f === "aula_course_code") {
        if (!codeOk(a.p_course)) return err("No tenés ese curso.");
        let c = A.codes.find((x) => x.kind === "curso" && x.course_id === a.p_course && new Date(x.expires_at) > new Date(Date.now() + 180000));
        if (!c || a.p_new) { c = { code: mkCode(), kind: "curso", course_id: a.p_course, expires_at: new Date(Date.now() + 1200000).toISOString(), fails: {} }; A.codes.push(c); }
        return ok({ code: c.code, expires_at: c.expires_at });
      }
      if (f === "aula_student_code") {
        const st = T.students.find((x) => x.id === a.p_student);
        if (!st || !(codeOk(st.course_id) || myKids(ctx).includes(st))) return err("No podés dar un código para ese alumno.");
        const c = { code: mkCode(), kind: "alumno", course_id: st.course_id, student_id: st.id, expires_at: new Date(Date.now() + 7 * 864e5).toISOString() }; A.codes.push(c);
        return ok({ code: c.code, expires_at: c.expires_at, student_name: `${st.first_name} ${st.last_name}`, has_user: !!st.user_id });
      }
      if (f === "aula_family_children") return ok(myKids(ctx).filter((s) => accC(s.course_id)).map((s) => ({ student_id: s.id, student_name: `${s.first_name} ${s.last_name}`, first_name: s.first_name, course_name: C(s.course_id).name, has_user: !!s.user_id, email: T.profiles.find((p) => p.id === s.user_id)?.email })));
      return err("no rpc " + f);
    },
    // Simulador de la función aula-activar (092).
    activar(body, ctx) {
      const norm = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
      const finish = (st, pass, via) => {
        if (String(pass ?? "").length < 8) return { error: "La contraseña tiene que tener al menos 8 caracteres." };
        if (st.user_id) return { ok: true, reset: true, user: (T.profiles.find((p) => p.id === st.user_id)?.email ?? "").split("@")[0] };
        let user = `${norm(st.first_name.split(" ")[0])}.${norm(st.last_name.split(" ")[0])}`, n = 1;
        while (T.profiles.some((p) => p.email.startsWith(user + "@"))) user = user.replace(/\d+$/, "") + ++n;
        const id = "u-" + Math.random().toString(36).slice(2);
        T.profiles.push({ id, email: user + "@usuarios.farmingdale.invalid", full_name: `${st.first_name} ${st.last_name}`, role: "alumno", active: true });
        st.user_id = id; st.aula_via = via; return { ok: true, user };
      };
      if (body.action === "family") { const st = T.students.find((x) => x.id === body.student_id); return st ? finish(st, body.password, "familia") : { error: "Ese alumno no es de tu familia" }; }
      const code = String(body.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      const c = A.codes.find((x) => x.code === code && !x.used && new Date(x.expires_at) > new Date());
      if (!c) return { error: "Ese código no existe o ya venció. Pedile uno nuevo al docente." };
      if (body.action === "check") {
        if (c.kind === "alumno") { const st = T.students.find((x) => x.id === c.student_id); return { ok: true, kind: "alumno", course: C(c.course_id).name, student: { id: st.id, name: `${st.first_name} ${st.last_name}` }, has_user: !!st.user_id }; }
        return { ok: true, kind: "curso", course: C(c.course_id).name, students: T.students.filter((s) => s.course_id === c.course_id && !s.user_id).map((s) => ({ id: s.id, name: `${s.last_name}, ${s.first_name}` })) };
      }
      if (c.kind === "alumno") { const r = finish(T.students.find((x) => x.id === c.student_id), body.password, "codigo"); if (r.ok) c.used = true; return r; }
      const st = T.students.find((x) => x.id === body.student_id && x.course_id === c.course_id);
      if (!st) return { error: "Elegí tu nombre de la lista." };
      if (st.user_id) return { error: "Ese alumno ya activó su usuario. Si no fuiste vos, avisale al docente." };
      if ((c.fails[st.id] ?? 0) >= 3) return { error: "Demasiados intentos con este nombre. Pedile al docente un código personal." };
      if (String(body.dni ?? "").replace(/\D/g, "") !== "40" + String(st.id).replace(/\D/g, "").padStart(6, "0").slice(-6)) { c.fails[st.id] = (c.fails[st.id] ?? 0) + 1; return { error: `El DNI no coincide (te quedan ${3 - c.fails[st.id]} intentos).` }; }
      return finish(st, body.password, "clase");
    },
    link(studentId, userId) { const s = T.students.find((x) => x.id === studentId); if (s) s.user_id = userId; },
  };
})();
