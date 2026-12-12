// Simulador de Actos escolares (031) para tests/preview.html. Mismas reglas que la base, simplificadas.
// ?actlv=primaria_es (con role=direccion) simula un directivo con ese nivel; sin eso, Dirección es dirección general.
(function () {
  const LEVELS = ["jardin", "primaria_es", "primaria_en", "secundaria_es", "secundaria_en"];
  const P = new URLSearchParams(location.search);
  const D = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const ts = (n, h) => new Date(D(n) + "T" + h + ":00").toISOString();
  const T = window.MOCK_T;
  T.profiles.push({ id: "u-dir-jardin", email: "jardin@farmingdale.test", full_name: "Sofía Lagos (Jardín)", role: "direccion", active: true },
    { id: "u-dir-prim", email: "primaria@farmingdale.test", full_name: "Marta Ríos (Primaria)", role: "direccion", active: true });
  T.act_heads = [{ user_id: "u-dir-jardin", level: "jardin" }, { user_id: "u-dir-prim", level: "primaria_es" }];
  if (P.get("actlv")) T.act_heads.push(...P.get("actlv").split(",").map((level) => ({ user_id: "u-direccion", level })));
  T.act_places = [
    { id: "pl1", name: "Patio cubierto", capacity: 400, fixed: "Mástil, equipo de sonido", active: true },
    { id: "pl2", name: "Salón de actos", capacity: 220, fixed: "Telón, proyector, pantalla", active: true },
    { id: "pl3", name: "Cancha de fútbol", capacity: 600, fixed: null, active: true },
  ];
  T.acts = [
    { id: "a1", title: "Acto del 25 de Mayo", levels: ["primaria_es"], date: D(9), start_time: "09:00:00", end_time: "10:30:00", setup_at: ts(8, "15:00"), place_id: "pl2", place_note: null, participants: "1° A y B, 4° A y B, coro de 6°", audience: ["J1A", "J1B", "J4A", "J4B"], notes: null, status: "confirmado" },
    { id: "a2", title: "Muestra de Jardín", levels: ["jardin"], date: D(9), start_time: "08:30:00", end_time: "11:00:00", setup_at: null, place_id: "pl2", place_note: null, participants: "Salas de 4 y 5", audience: null, notes: null, status: "confirmado" },
    { id: "a3", title: "Independence Day Show", levels: ["primaria_en"], date: D(30), start_time: "10:00:00", end_time: null, setup_at: null, place_id: "pl1", place_note: null, participants: null, audience: null, notes: null, status: "borrador" },
    { id: "a4", title: "Graduation Ceremony", levels: ["secundaria_en"], date: D(60), start_time: "18:00:00", end_time: "20:00:00", setup_at: null, place_id: "pl3", place_note: null, participants: "5th year", audience: null, notes: null, status: "borrador" },
  ];
  T.acts.forEach((a, i) => Object.assign(a, { created_at: new Date(Date.now() - (10 - i) * 864e5).toISOString(), created_by: a.levels[0] === "jardin" ? "u-dir-jardin" : "u-dir-prim" }));
  T.act_items = ["Sillas", "Fundas de silla", "Mesas", "Manteles", "Telón", "Proyector", "Pantalla", "Equipo de sonido", "Micrófonos inalámbricos", "Atril",
    "Tarima", "Banderas de ceremonia", "Mástil", "Decoración", "Alargues / zapatillas", "Iluminación", "Gazebo", "Vallas"].map((name, i) => ({ id: "it" + i, name, active: true, position: i + 1 }));
  T.act_people = [{ act_id: "a1", user_id: "u-docente" }, { act_id: "a1", user_id: "u-preceptoria" }, { act_id: "a3", user_id: "u-docente" }];
  T.act_requests = [
    ["Sillas", "180", ts(8, "17:00"), "hecho", null], ["Fundas de silla", "180", ts(8, "17:00"), "problema", "Hay 150. Faltan 30."],
    ["Telón cerrado al inicio", null, ts(9, "08:30"), "pendiente", null], ["Proyector y pantalla", "1", ts(9, "08:00"), "en_curso", "Probar con la notebook"],
    ["Banderas de ceremonia", "2", ts(9, "08:30"), "hecho", null],
  ].map(([item, qty, due_at, status, note], i) => ({ id: "r" + i, act_id: "a1", item, item_id: T.act_items.find((x) => item.startsWith(x.name))?.id ?? null, qty, due_at, status, note, position: i }));
  T.act_tasks = [{ id: "t1", act_id: "a1", title: "Ensayo general", user_id: "u-docente", due: D(6), done: true, position: 0 },
    { id: "t2", act_id: "a1", title: "Imágenes para la pantalla", user_id: "u-preceptoria", due: D(7), done: false, position: 1 }];
  T.act_notices = [{ id: "n1", act_id: "a1", subject: "Acto del 25 de Mayo", body: "Queridas familias:\n\nLos invitamos al acto del 25 de Mayo…", audience: ["J1A", "J1B", "J4A", "J4B"],
    status: "review", observation: null, created_by: "u-docente", submitted_by: "u-docente", submitted_at: new Date().toISOString(), reviewed_by: null, created_at: new Date().toISOString() }];

  const isDir = (C) => C.me().role === "direccion";
  const general = (C) => P.get("super") === "1" || (isDir(C) && !T.act_heads.some((h) => h.user_id === C.uid));
  const myLevels = (C) => general(C) ? LEVELS : isDir(C) ? T.act_heads.filter((h) => h.user_id === C.uid).map((h) => h.level) : [];
  const head = (C, levels) => isDir(C) && (levels ?? []).some((l) => myLevels(C).includes(l));
  const resp = (C, id) => T.act_people.some((p) => p.act_id === id && p.user_id === C.uid);
  const actOf = (id) => T.acts.find((a) => a.id === id);
  const see = (C, id) => { const a = actOf(id); return !!a && (head(C, a.levels) || resp(C, id)); };
  const access = (C) => myLevels(C).length ? "head" : T.act_people.some((p) => p.user_id === C.uid) ? "resp" : null;
  const vis = (t, r, C) => t === "acts" ? head(C, r.levels) || resp(C, r.id) : t === "act_places" || t === "act_items" ? !!access(C) : t === "act_heads" ? isDir(C) : see(C, r.act_id);
  const err = (m) => ({ data: null, error: { message: m } });

  function exec(q, C) {
    const t = q.t, all = T[t], match = all.filter((r) => vis(t, r, C) && q.f.every((f) => f(r)));
    let out;
    if (q.op === "select") {
      out = [...match];
      for (const [c, asc] of [...q.ord].reverse()) out.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1));
    } else if (q.op === "insert") {
      out = [];
      for (let r of q.v) {
        if (t === "acts" && !(isDir(C) && r.levels.every((l) => myLevels(C).includes(l)))) return err("new row violates row-level security policy");
        if (t === "act_places" && !isDir(C)) return err("new row violates row-level security policy");
        if (t === "act_people" && !see(C, r.act_id)) return err("new row violates row-level security policy");
        if (t === "act_people" && !head(C, actOf(r.act_id)?.levels)) return err("new row violates row-level security policy");
        if (t === "act_items" && !access(C)) return err("new row violates row-level security policy");
        if (t === "act_items" && T.act_items.some((x) => x.name.trim().toLowerCase() === r.name.trim().toLowerCase())) return err("duplicate key value violates unique constraint \"act_items_name\"");
        if (t === "act_requests" && r.item_id && T.act_requests.some((x) => x.act_id === r.act_id && x.item_id === r.item_id)) return err("duplicate key value violates unique constraint \"act_requests_item\"");
        if (t === "act_heads" && !general(C)) return err("new row violates row-level security policy");
        if (["act_requests", "act_tasks", "act_notices"].includes(t) && !see(C, r.act_id)) return err("new row violates row-level security policy");
        r = { id: C.uuid(), ...r };
        if (t === "acts") r = { start_time: null, end_time: null, setup_at: null, place_id: null, audience: null, ...r, status: "borrador", created_by: C.uid, created_at: new Date().toISOString() };
        if (t === "act_requests") r.status ??= "pendiente";
        if (t === "act_tasks") r.done ??= false;
        if (t === "act_places") r.active ??= true;
        if (t === "act_items") Object.assign(r, { active: true, position: Math.max(0, ...T.act_items.map((x) => x.position)) + 1 });
        if (t === "act_notices") Object.assign(r, { status: "draft", created_by: C.uid, created_at: new Date().toISOString() });
        all.push(r); out.push(r);
      }
    } else if (q.op === "update") {
      out = match;
      for (const r of out) {
        if (t === "acts" && !head(C, r.levels) && (("levels" in q.v && JSON.stringify(q.v.levels) !== JSON.stringify(r.levels)) || ("status" in q.v && q.v.status !== r.status)))
          return err("Solo un directivo del nivel cambia el nivel o el estado del acto.");
        if (t === "act_notices" && !["draft", "observed"].includes(r.status)) { out = []; break; }
        if ((t === "act_places" || t === "act_items") && !isDir(C)) { out = []; break; }
        Object.assign(r, q.v);
        if (t === "acts" && Array.isArray(r.audience) && !r.audience.length) r.audience = null;
      }
    } else if (q.op === "delete") {
      out = t === "acts" ? match.filter((r) => head(C, r.levels)) : t === "act_people" ? match.filter((r) => head(C, actOf(r.act_id)?.levels)) : match;
      T[t] = all.filter((r) => !out.includes(r));
      if (t === "acts") for (const k of ["act_people", "act_requests", "act_tasks", "act_notices"]) T[k] = T[k].filter((r) => !out.some((a) => a.id === r.act_id));
    }
    out = structuredClone(out);
    if (q.one) return { data: out[0] ?? null, error: out[0] || q.one === "maybe" ? null : { message: "no rows" } };
    return { data: out, error: null };
  }

  function rpc(f, a, C) {
    const ok = (data) => ({ data: structuredClone(data), error: null });
    if (f === "act_access") return ok(access(C));
    if (f === "act_my_levels") return ok(myLevels(C));
    if (f === "act_options") return ok(access(C) ? {
      staff: T.profiles.filter((p) => p.active && p.role && p.role !== "familia").map((p) => ({ id: p.id, name: p.full_name || p.email, role: p.role })).sort((x, y) => x.name.localeCompare(y.name)),
      courses: T.courses.map((c) => ({ id: c.id, name: c.name })), heads: T.act_heads, my_levels: myLevels(C), general: general(C) } : null);
    if (f === "act_conflicts") return ok(T.acts.filter((x) => x.place_id === a.p_place && x.date === a.p_date && x.id !== a.p_act && x.status !== "suspendido"
      && (!a.p_start || !x.end_time || x.end_time > a.p_start) && (!a.p_end || !x.start_time || x.start_time < a.p_end)).map((x) => ({ title: x.title, start_time: x.start_time, end_time: x.end_time, levels: x.levels, status: x.status,
      created_by_name: C.T.profiles.find((p) => p.id === x.created_by)?.full_name ?? "Sofía Lagos", created_at: x.created_at ?? "2026-12-01T12:00:00Z" })));
    if (f === "act_conflicted") {
      const ov = (a, b) => (!a.start_time || !b.end_time || b.end_time > a.start_time) && (!a.end_time || !b.start_time || b.start_time < a.end_time);
      return ok(T.acts.filter((a) => a.status === "confirmado" && a.place_id && see(C, a.id)
        && T.acts.some((b) => b.id !== a.id && b.status === "confirmado" && b.place_id === a.place_id && b.date === a.date && ov(a, b))).map((a) => a.id));
    }
    if (f === "act_history") return ok([{ at: new Date().toISOString(), who: "Marta Ríos (Primaria)", table_name: "act_requests", action: "UPDATE", old_data: { status: "pendiente" }, new_data: { item: "Sillas", status: "hecho" } },
      { at: new Date(Date.now() - 864e5).toISOString(), who: "Docente Prueba", table_name: "act_requests", action: "INSERT", old_data: null, new_data: { item: "Fundas de silla" } }]);
    const n = T.act_notices.find((x) => x.id === a.p_notice);
    if (f === "act_notice_submit") { if (!n || !see(C, n.act_id)) return err("Aviso inexistente."); Object.assign(n, { status: "review", submitted_by: C.uid, submitted_at: new Date().toISOString() }); return ok(null); }
    if (f === "act_notice_review") {
      if (!n || !head(C, actOf(n.act_id)?.levels)) return err("Solo un directivo del nivel aprueba el aviso.");
      if (n.status === "sent") return err("Este aviso ya se envió.");
      if (!a.p_approve && !String(a.p_observation ?? "").trim()) return err("Escribí qué hay que corregir.");
      Object.assign(n, a.p_approve ? { status: "sent", observation: null } : { status: "observed", observation: a.p_observation.trim() }, { reviewed_by: C.uid, reviewed_at: new Date().toISOString() });
      return ok(a.p_approve ? C.uuid() : null);
    }
    if (f === "act_duplicate") {
      const s = actOf(a.p_act); if (!s || !head(C, s.levels)) return err("Solo un directivo del nivel duplica el acto.");
      const id = C.uuid(); T.acts.push({ ...structuredClone(s), id, date: a.p_date, title: a.p_title || s.title, status: "borrador" });
      T.act_people.push(...T.act_people.filter((p) => p.act_id === s.id).map((p) => ({ ...p, act_id: id })));
      T.act_requests.push(...T.act_requests.filter((r) => r.act_id === s.id).map((r) => ({ ...r, id: C.uuid(), act_id: id, status: "pendiente", note: null })));
      T.act_tasks.push(...T.act_tasks.filter((r) => r.act_id === s.id).map((r) => ({ ...r, id: C.uuid(), act_id: id, done: false })));
      return ok(id);
    }
    return null;
  }
  window.MOCK_ACTOS = { exec, rpc };
})();
