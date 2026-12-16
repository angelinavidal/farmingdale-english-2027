// Simulador de Horarios (074) para tests/preview.html. Mismas reglas que la base, simplificadas:
// Dirección escribe todo; el resto del personal lee y ve solo lo publicado; cada docente su disponibilidad.
// ?hor=vacio arranca sin datos (para probar la pantalla de "Para empezar"). Los cambios se guardan en la pestaña
// (sessionStorage) para poder recargar con otro ?role= y ver lo publicado; ?hor=nuevo vuelve a los datos de ejemplo.
(function () {
  const T = window.MOCK_T, P = new URLSearchParams(location.search);
  let seq = 1000;
  const TABLES = ["hor_aulas", "hor_curso_aula", "hor_materias", "hor_docentes", "hor_campanas", "hor_bloques", "hor_disponibilidad", "hor_asignaciones", "hor_codocentes", "hor_versiones", "hor_clases"];
  TABLES.forEach((t) => (T[t] = []));
  const PK = { hor_curso_aula: ["course_id"], hor_disponibilidad: ["docente_id", "anio", "stage", "dia", "modulo"], hor_codocentes: ["asignacion_id", "docente_id"] };
  T.hor_aulas.push(...[["Laboratorio", "laboratorio", 1], ["Sala de informática", "informatica", 1], ["Gimnasio / Patio", "gimnasio", 2], ["Sala de música", "musica", 1]]
    .map(([nombre, tipo, c]) => ({ id: ++seq, nombre, tipo, capacidad_simultanea: c, activa: true })));
  const saved = P.get("hor") ? null : JSON.parse(sessionStorage.getItem("mock_hor") || "null");
  if (saved) { Object.assign(T, saved.T); seq = saved.seq; }
  else if (P.get("hor") !== "vacio") {
    const y = 2027;
    const camp = { id: ++seq, anio: y, stage: null, dias: [1, 2, 3, 4, 5] };
    T.hor_campanas.push(camp);
    const sched = [["modulo", "07:45", "08:25"], ["modulo", "08:25", "09:05"], ["recreo", "09:05", "09:20"], ["modulo", "09:20", "10:00"], ["modulo", "10:00", "10:40"],
      ["recreo", "10:40", "10:55"], ["modulo", "10:55", "11:35"], ["modulo", "11:35", "12:15"], ["almuerzo", "12:15", "13:00"], ["modulo", "13:00", "13:40"], ["modulo", "13:40", "14:20"]];
    let n = 0;
    sched.forEach(([tipo, a, b], i) => T.hor_bloques.push({ id: ++seq, campana_id: camp.id, orden: i + 1, tipo, modulo: tipo === "modulo" ? ++n : null, inicio: a + ":00", fin: b + ":00" }));
    const mats = [["Matemática", "#dbe8f7"], ["Prácticas del Lenguaje", "#fbe9d7"], ["Ciencias Naturales", "#e3f1e0"], ["Ciencias Sociales", "#fff3c4"], ["Educación Física", "#dff3f1"], ["Música", "#f1e0f5"], ["Plástica", "#f9dfe3"], ["Informática", "#e8e4f7"]];
    mats.forEach(([nombre, color]) => T.hor_materias.push({ id: ++seq, nombre, color }));
    const docs = [["Docente Prueba", "u-docente", 5, null, null], ["Laura Gómez", null, null, null, null], ["Pablo Sosa", null, null, null, 4], ["Carla Ruiz", null, null, null, null],
      ["Diego Paz (Ed. Física)", null, 6, null, null], ["Ana Vera (Música)", null, null, null, null], ["Inés Mora (Plástica)", null, null, null, null], ["Tomás Gil (Informática)", null, null, null, null]];
    docs.forEach(([nombre, user_id, hd, hs, dd]) => T.hor_docentes.push({ id: ++seq, nombre, user_id, max_horas_dia: hd, max_horas_semana: hs, max_dias_semana: dd, activo: true }));
    const M = (k) => T.hor_materias[k].id, D = (k) => T.hor_docentes[k].id;
    // Plan de Primaria castellano: J1A–J3B (6 cursos)
    const cursos = ["J1A", "J1B", "J2A", "J2B", "J3A", "J3B"];
    cursos.forEach((c, i) => {
      const grado = D(i < 2 ? 0 : i < 4 ? 1 : i % 2 ? 3 : 2);
      [[0, grado, 6, 1, "curso", 2], [1, grado, 6, 1, "curso", 2], [2, D(i % 2 ? 3 : 2), 3, 0, "curso", 1], [3, D(i % 2 ? 2 : 3), 3, 0, "curso", 1],
       [4, D(4), 2, 1, "gimnasio", 1], [5, D(5), 1, 0, "musica", 1], [6, D(6), 1, 0, "curso", 1], [7, D(7), 1, 0, "informatica", 1]]
        .forEach(([m, d, h, dbl, aula, mx]) => T.hor_asignaciones.push({ id: ++seq, anio: y, course_id: c, materia_id: M(m), docente_id: d, horas_semana: h, modulos_dobles: dbl, tipo_aula: aula, max_bloques_dia: mx }));
    });
    // Disponibilidad de ejemplo
    [[0, 5, 7, "bloqueo"], [0, 5, 8, "bloqueo"], [0, 1, 1, "preferencia"], [4, 3, 1, "bloqueo"], [4, 3, 2, "bloqueo"], [2, 2, 7, "preferencia"], [2, 2, 8, "preferencia"]]
      .forEach(([d, dia, modulo, tipo]) => T.hor_disponibilidad.push({ docente_id: D(d), anio: y, stage: "primaria", dia, modulo, tipo, peso: 10, cargado_por: "docente" }));
    T.hor_versiones.push({ id: ++seq, anio: y, estado: "borrador", creado_at: new Date().toISOString(), publicado_at: null, publicado_por: null, nota: null });
  }

  const role = (C) => C.me().role;
  const staff = (C) => ["direccion", "docente", "consulta", "preceptoria", "impresion"].includes(role(C));
  const myDoc = (C) => T.hor_docentes.find((d) => d.user_id === C.uid)?.id;
  function visible(t, r, C) {
    if (role(C) === "direccion") return true;
    if (!staff(C)) return false;
    if (t === "hor_versiones") return r.estado === "publicado";
    if (t === "hor_clases") return T.hor_versiones.some((v) => v.id === r.version_id && v.estado === "publicado");
    if (t === "hor_disponibilidad") return r.docente_id === myDoc(C);
    return true;
  }
  function writable(t, r, C) {
    if (role(C) === "direccion") return true;
    return t === "hor_disponibilidad" && r.docente_id === myDoc(C) && (r.cargado_por ?? "docente") === "docente";
  }
  const denied = { data: null, error: { message: "new row violates row-level security policy" } };
  const save = () => sessionStorage.setItem("mock_hor", JSON.stringify({ seq, T: Object.fromEntries(TABLES.map((t) => [t, T[t]])) }));
  function exec(q, C) { const r = exec0(q, C); if (q.op !== "select") save(); return r; }
  function exec0(q, C) {
    const t = q.t, all = T[t];
    const match = all.filter((r) => visible(t, r, C) && q.f.every((f) => f(r)));
    let out;
    if (q.op === "select") {
      out = [...match];
      for (const [c, asc] of [...q.ord].reverse()) out.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1));
      if (q.rg) out = out.slice(q.rg[0], q.rg[1] + 1);
    } else if (q.op === "insert" || q.op === "upsert") {
      out = [];
      for (const r0 of q.v) {
        if (!writable(t, r0, C)) return denied;
        if (t === "hor_clases") {
          const v = T.hor_versiones.find((x) => x.id === r0.version_id);
          if (v?.estado !== "borrador") return { data: null, error: { message: "Solo se puede modificar el borrador." } };
          if (all.some((x) => x.version_id === r0.version_id && x.course_id === r0.course_id && x.dia === r0.dia && x.modulo === r0.modulo)) return { data: null, error: { message: "duplicate key value violates unique constraint" } };
        }
        const k = PK[t], ex = k && all.find((x) => k.every((c) => x[c] === r0[c]));
        if (ex && q.op === "upsert") { Object.assign(ex, r0); out.push(ex); continue; }
        if (ex) return { data: null, error: { message: "duplicate key value violates unique constraint" } };
        const r = { ...r0 };
        if (!k) r.id = ++seq;
        if (t === "hor_clases") { r.bloque_id ??= crypto.randomUUID(); r.fijada ??= false; r.origen ??= "manual"; }
        if (t === "hor_docentes") r.activo ??= true;
        if (t === "hor_aulas") { r.activa ??= true; r.capacidad_simultanea ??= 1; }
        if (t === "hor_asignaciones") { r.modulos_dobles ??= 0; r.max_bloques_dia ??= 1; r.tipo_aula ??= "curso"; }
        all.push(r); out.push(r);
      }
    } else if (q.op === "update") {
      out = match.filter((r) => writable(t, r, C));
      out.forEach((r) => Object.assign(r, q.v));
    } else {
      out = match.filter((r) => writable(t, r, C));
      T[t] = all.filter((r) => !out.includes(r));
      // Cascadas
      if (t === "hor_versiones") T.hor_clases = T.hor_clases.filter((c) => !out.some((v) => v.id === c.version_id));
      if (t === "hor_asignaciones") { T.hor_clases = T.hor_clases.filter((c) => !out.some((a) => a.id === c.asignacion_id)); T.hor_codocentes = T.hor_codocentes.filter((c) => !out.some((a) => a.id === c.asignacion_id)); }
      if (t === "hor_campanas") T.hor_bloques = T.hor_bloques.filter((b) => !out.some((c) => c.id === b.campana_id));
      if (t === "hor_docentes") { T.hor_disponibilidad = T.hor_disponibilidad.filter((x) => !out.some((d) => d.id === x.docente_id)); T.hor_asignaciones.forEach((a) => out.some((d) => d.id === a.docente_id) && (a.docente_id = null)); }
    }
    out = structuredClone(out);
    if (q.one) return { data: out[0] ?? null, error: out[0] || q.one === "maybe" ? null : { message: "no rows" } };
    return { data: out, error: null };
  }
  function copy(from, to) {
    T.hor_clases.filter((c) => c.version_id === from).forEach((c) => T.hor_clases.push({ ...c, id: ++seq, version_id: to }));
  }
  function rpc(f, a, C) {
    const dir = role(C) === "direccion", y = a.p_anio;
    const err = (m) => ({ data: null, error: { message: m } });
    if (f === "hor_cursos") return { data: staff(C) ? T.courses.filter((c) => (c.year ?? 2027) === y).map(({ id, name, stage, level, division }) => ({ id, name, stage, level, division })) : [], error: null };
    if (f === "hor_personal") return { data: dir ? T.profiles.filter((p) => p.active && ["docente", "direccion", "preceptoria", "consulta"].includes(p.role)).map(({ id, full_name, email, role }) => ({ id, full_name, email, role })) : [], error: null };
    if (!dir) return err("Solo Dirección arma horarios.");
    const get = (e) => T.hor_versiones.find((v) => v.anio === y && v.estado === e);
    if (f === "hor_borrador") {
      if (get("borrador")) return { data: get("borrador").id, error: null };
      const b = { id: ++seq, anio: y, estado: "borrador", creado_at: new Date().toISOString(), publicado_at: null, publicado_por: null, nota: null };
      T.hor_versiones.push(b);
      if (get("publicado")) copy(get("publicado").id, b.id);
      return { data: b.id, error: null };
    }
    if (f === "hor_publicar") {
      const b = get("borrador"); if (!b) return err("No hay borrador para publicar.");
      if (get("publicado")) get("publicado").estado = "archivado";
      const n = { id: ++seq, anio: y, estado: "publicado", creado_at: new Date().toISOString(), publicado_at: new Date().toISOString(), publicado_por: C.uid, nota: a.p_nota };
      T.hor_versiones.push(n); copy(b.id, n.id);
      return { data: n.id, error: null };
    }
    if (f === "hor_descartar_borrador") {
      const b = get("borrador"); if (b) { T.hor_versiones = T.hor_versiones.filter((v) => v !== b); T.hor_clases = T.hor_clases.filter((c) => c.version_id !== b.id); }
      return rpc("hor_borrador", a, C);
    }
    return err("no rpc");
  }
  window.MOCK_HOR = { exec, rpc: (f, a, C) => { const r = rpc(f, a, C); save(); return r; } };
})();
