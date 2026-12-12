/* Farmingdale – Evaluación y Seguimiento, Departamento de Castellano (migración 038).
 * Usa las mismas pantallas que Student Assessment & Progress (app.js, con S.dept = "es") y agrega:
 *   · Boletín de calificaciones en español (Primaria y Secundaria: notas trimestrales y promedio).
 *   · Informe conceptual de Jardín (Logrado / En proceso / No logrado), sin notas numéricas.
 * Los permisos reales (cursos asignados por departamento) los aplica la base. */
"use strict";
(function () {
  const CM = { L: "Logrado", EP: "En proceso", NL: "No logrado" };
  const TERM = { 1: "1.er trimestre", 2: "2.º trimestre", 3: "3.er trimestre" };
  const stageOf = (courseId) => S.courses.find((c) => c.id === courseId)?.stage ?? "primaria";
  const isJardin = () => stageOf(S.course) === "jardin";
  const avg = (xs) => { const v = xs.filter((x) => x != null).map(Number); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null; };

  async function loadData(students) {
    const ids = students.map((s) => s.id);
    const subs = S.subjects.map((x) => x.id);
    if (!ids.length) return { G: {}, K: {}, C: {} };
    const [grades, concept, comments] = await Promise.all([
      isJardin() ? [] : fetchAll(() => sb.from("term_grades").select("student_id, subject_id, term, score").in("student_id", ids).in("subject_id", subs)),
      isJardin() ? fetchAll(() => sb.from("concept_marks").select("student_id, subject_id, term, mark, comment").in("student_id", ids)) : [],
      fetchAll(() => sb.from("report_comments").select("student_id, term, comment").eq("department", "es").in("student_id", ids)),
    ]);
    const G = {}, K = {}, C = {};
    grades.forEach((r) => (((G[r.student_id] ??= {})[r.subject_id] ??= {})[r.term] = r.score));
    concept.forEach((r) => (((K[r.student_id] ??= {})[r.subject_id] ??= {})[r.term] = r));
    comments.forEach((r) => ((C[r.student_id] ??= {})[r.term] = r.comment));
    return { G, K, C };
  }

  // ---------- Boletín (un alumno) ----------
  function boletinHTML(s, G, K, C, editable = false) {
    const jardin = stageOf(s.course_id) === "jardin";
    const g = G[s.id] ?? {}, k = K[s.id] ?? {}, c = C[s.id] ?? {};
    const yearAvg = (sid) => avg([1, 2, 3].map((t) => g[sid]?.[t]));
    const termAvg = (t) => { const v = S.subjects.filter((x) => x.in_official_avg).map((x) => g[x.id]?.[t]); return v.every((x) => x != null) ? avg(v) : null; };
    const table = jardin
      ? `<table class="rc-table bo-table"><thead><tr><th>Área</th>${[1, 2, 3].map((t) => `<th class="num ${t === S.term ? "current" : ""}">${TERM[t]}</th>`).join("")}</tr></thead>
          <tbody>${S.subjects.map((sub) => `<tr><td><b>${esc(sub.name)}</b>${[1, 2, 3].map((t) => k[sub.id]?.[t]?.comment ? `<div class="bo-obs"><span class="hint">${t}.º:</span> ${esc(k[sub.id][t].comment)}</div>` : "").join("")}</td>
            ${[1, 2, 3].map((t) => `<td class="num">${k[sub.id]?.[t]?.mark ? `<span class="cm cm-${k[sub.id][t].mark}">${CM[k[sub.id][t].mark]}</span>` : ""}</td>`).join("")}</tr>`).join("")}</tbody></table>
         <p class="rc-scale"><span class="cm cm-L">Logrado</span> <span class="cm cm-EP">En proceso</span> <span class="cm cm-NL">No logrado</span></p>`
      : `<table class="rc-table bo-table"><thead><tr><th>Materia</th>${[1, 2, 3].map((t) => `<th class="num ${t === S.term ? "current" : ""}">${TERM[t]}</th>`).join("")}<th class="num">Promedio anual</th></tr></thead>
          <tbody>${S.subjects.map((sub) => `<tr><td>${esc(sub.name)}</td>${[1, 2, 3].map((t) => `<td class="num">${g[sub.id]?.[t] != null ? grade(g[sub.id][t]) : ""}</td>`).join("")}<td class="num"><b>${yearAvg(sub.id) != null ? grade(yearAvg(sub.id)) : ""}</b></td></tr>`).join("")}
            <tr class="bo-total"><td><b>Promedio general</b></td>${[1, 2, 3].map((t) => `<td class="num"><b>${termAvg(t) != null ? grade(termAvg(t)) : ""}</b></td>`).join("")}<td class="num"><b>${(() => { const v = avg([1, 2, 3].map(termAvg)); return [1, 2, 3].every((t) => termAvg(t) != null) && v != null ? grade(v) : ""; })()}</b></td></tr>
          </tbody></table>
         <p class="rc-scale">Escala de 1 a 10. Las notas de 6 o menos se muestran en rojo. El promedio general aparece cuando están las notas de todas las materias.</p>`;
    return `<article class="report-card boletin">
      <header class="rc-head">
        <img src="img/logo-completo.png" alt="Farmingdale College">
        <div class="rc-who"><div class="rc-title">${jardin ? "Informe de desempeño" : "Boletín de calificaciones"} · ${window.CAL.year}</div>
          <div class="hint">Departamento de Castellano</div>
          <div class="rc-student">${esc(s.full_name)}</div><div class="hint">${esc(courseName(s.course_id))}</div></div>
      </header>
      ${table}
      <section class="rc-comments">
        <h3>Observaciones</h3>
        ${[1, 2, 3].map((t) => `<div class="rc-cm"><label class="rc-cm-label">${TERM[t]}</label>
          ${editable ? `<textarea class="rc-cm-input" data-cm-term="${t}" maxlength="2000" rows="3" placeholder="Observaciones del trimestre">${esc(c[t] ?? "")}</textarea>`
                     : `<div class="rc-cm-text">${c[t] ? esc(c[t]).replace(/\n/g, "<br>") : '<span class="hint">—</span>'}</div>`}</div>`).join("")}
        ${editable ? `<div class="rc-cm-actions no-print"><button class="primary" id="rc-cm-save">Guardar observaciones</button></div>` : ""}
      </section>
    </article>`;
  }

  async function boletin() {
    const st = activeStudents();
    if (!st.length) return (main().innerHTML = `<div class="empty">No hay alumnos en este curso.</div>`);
    if (!st.some((s) => s.id === S.rcStudent)) S.rcStudent = st[0].id;
    const s = st.find((x) => x.id === S.rcStudent);
    const pos = st.indexOf(s), prev = st[pos - 1], next = st[pos + 1];
    const { G, K, C } = await loadData([s]);
    const editable = canEdit(s.course_id);
    main().innerHTML = `
      <div class="toolbar no-print">
        <label>Alumno <select id="rc-student">${st.map((x) => `<option value="${x.id}" ${x.id === s.id ? "selected" : ""}>${esc(x.full_name)}</option>`).join("")}</select></label>
        <button id="rc-prev" ${prev ? "" : "disabled"}>‹ Anterior</button>
        <button id="rc-next" ${next ? "" : "disabled"}>Siguiente ›</button>
        <div class="spacer"></div>
        <button onclick="window.print()">Imprimir este</button>
        <button id="rc-print-all">Imprimir todo el curso</button>
      </div>
      ${boletinHTML(s, G, K, C, editable)}`;
    $("#rc-cm-save")?.addEventListener("click", () => run(async () => {
      const up = [], del = [];
      $$("textarea[data-cm-term]").forEach((ta) => {
        const t = Number(ta.dataset.cmTerm), v = ta.value.trim(), old = C[s.id]?.[t] ?? "";
        if (v === old) return;
        if (v) up.push({ student_id: s.id, term: t, comment: v, department: "es" }); else del.push(t);
      });
      if (!up.length && !del.length) return toast("No hay cambios para guardar.");
      if (up.length) check(await sb.from("report_comments").upsert(up));
      for (const t of del) check(await sb.from("report_comments").delete().eq("student_id", s.id).eq("term", t).eq("department", "es"));
      toast("Observaciones guardadas");
      await boletin();
    }));
    $("#rc-student").onchange = (e) => { S.rcStudent = e.target.value; run(boletin); };
    $("#rc-prev").onclick = () => { S.rcStudent = prev.id; run(boletin); };
    $("#rc-next").onclick = () => { S.rcStudent = next.id; run(boletin); };
    $("#rc-print-all").onclick = () => run(async () => {
      const { G, K, C } = await loadData(st);
      let box = $("#print-all");
      if (!box) { box = document.createElement("div"); box.id = "print-all"; document.body.appendChild(box); }
      box.innerHTML = st.map((x) => `<div class="print-page">${boletinHTML(x, G, K, C)}</div>`).join("");
      document.body.classList.add("printing-all");
      const done = () => { document.body.classList.remove("printing-all"); box.innerHTML = ""; window.removeEventListener("afterprint", done); };
      window.addEventListener("afterprint", done);
      await Promise.all([...box.querySelectorAll("img")].map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })));
      window.print();
    });
  }

  // ---------- Informe conceptual (Jardín): un área, un trimestre → alumnos ----------
  async function conceptual() {
    S.cmSubject = S.subjects.some((x) => x.id === S.cmSubject) ? S.cmSubject : S.subjects[0]?.id;
    const st = activeStudents(), sub = S.cmSubject;
    const editable = canEdit(); const dis = editable ? "" : "disabled";
    const rows = st.length && sub ? await fetchAll(() => sb.from("concept_marks").select("student_id, mark, comment").eq("subject_id", sub).eq("term", S.term).in("student_id", st.map((s) => s.id))) : [];
    const byS = Object.fromEntries(rows.map((r) => [r.student_id, r]));
    const done = st.filter((s) => byS[s.id]?.mark).length;
    main().innerHTML = `
      <div class="toolbar">
        <div><h2>${esc(courseName(S.course))} · Informe conceptual · ${TERM[S.term]}</h2>
          <div class="hint">En Jardín no hay notas numéricas: cada área se valora como Logrado, En proceso o No logrado, con una observación opcional.</div></div>
        <div class="spacer"></div>
        <label>Área <select id="cm-subject">${S.subjects.map((x) => `<option value="${x.id}" ${x.id === sub ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
      </div>
      <div class="stats"><span>Alumnos: <b>${st.length}</b></span><span>Valorados: <b>${done}</b></span></div>
      ${st.length ? `<div class="table-wrap"><table class="cm-table"><thead><tr><th>#</th><th>Alumno</th><th>Valoración</th><th>Observación</th></tr></thead><tbody>
        ${st.map((s, i) => `<tr data-cm-st="${s.id}"><td class="num">${i + 1}</td><td>${esc(s.full_name)}</td>
          <td><select data-cm-mark ${dis}><option value=""></option>${Object.entries(CM).map(([k, l]) => `<option value="${k}" ${byS[s.id]?.mark === k ? "selected" : ""}>${l}</option>`).join("")}</select></td>
          <td><input data-cm-comment maxlength="1000" value="${esc(byS[s.id]?.comment ?? "")}" ${dis} placeholder="—"></td></tr>`).join("")}
      </tbody></table></div>
      ${editable ? `<div class="toolbar" style="margin-top:1rem"><div class="spacer"></div><button class="primary" id="cm-save">Guardar ${esc(S.subjects.find((x) => x.id === sub)?.name ?? "")} · ${TERM[S.term]}</button></div>` : ""}` : `<div class="empty">No hay alumnos en este curso.</div>`}`;
    $("#cm-subject").onchange = (e) => { S.cmSubject = e.target.value; run(conceptual); };
    $("#cm-save")?.addEventListener("click", () => run(async () => {
      const up = [], del = [];
      $$("tr[data-cm-st]").forEach((tr) => {
        const id = tr.dataset.cmSt, mark = $("[data-cm-mark]", tr).value || null, comment = $("[data-cm-comment]", tr).value.trim() || null;
        const old = byS[id];
        if ((old?.mark ?? null) === mark && (old?.comment ?? null) === comment) return;
        if (mark || comment) up.push({ student_id: id, subject_id: sub, term: S.term, mark, comment }); else del.push(id);
      });
      if (!up.length && !del.length) return toast("No hay cambios para guardar.");
      if (up.length) check(await sb.from("concept_marks").upsert(up));
      if (del.length) check(await sb.from("concept_marks").delete().eq("subject_id", sub).eq("term", S.term).in("student_id", del));
      toast("Informe guardado");
      await conceptual();
    }));
  }

  window.CAST = { boletin, conceptual, isJardin };
})();
