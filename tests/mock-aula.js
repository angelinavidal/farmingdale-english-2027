// Simulador del Aula virtual (089) para tests/preview.html. Reglas simplificadas (las reales las prueba aula.test.mjs).
// ?role=alumno entra como Ana Pérez (Senior 1A); ?role=familia ve el aula de su hijo desde el portal (pestaña Aula).
(function () {
  const T = window.MOCK_T;
  const now = Date.now(), iso = (d) => new Date(now + d * 864e5).toISOString();
  const sec = [["Pérez", "Ana", "u-alumno"], ["Gómez", "Luis"], ["Ríos", "Sofía"], ["Luna", "Mateo"], ["Vega", "Julia"]]
    .map(([ln, fn, user_id]) => ({ id: crypto.randomUUID(), course_id: "S1A", last_name: ln, first_name: fn, full_name: `${ln}, ${fn}`, active: true, user_id: user_id ?? null }));
  T.students.push(...sec);
  T.course_access.push({ user_id: "u-docente", course_id: "S1A", can_edit: true, department: "en" });
  const A = { items: [], subs: [], comments: [], favs: new Set() };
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
        return { student_id: s.id, student_name: s.full_name, user_id: s.user_id ?? null, email: p?.email, active: p?.active, must_change_password: p?.must_change_password }; }));
      return err("no rpc " + f);
    },
    link(studentId, userId) { const s = T.students.find((x) => x.id === studentId); if (s) s.user_id = userId; },
  };
})();
