/* Ficha rápida de una persona (desde Mensajes) y barra "Volver al mensaje".
 * PCARD.open({ user | family }, { conv, subject }): muestra nombre, rol, alumnos y contacto,
 * con un botón al legajo. Al ir al legajo queda una barra para volver a la conversación. */
(function () {
  const ROLE = { direccion: "Dirección", preceptoria: "Preceptoría", docente: "Docente", consulta: "Consulta", impresion: "Impresión" };
  const ini = (n) => (n ?? "").replace(/^Familia\s+/, "").split(/[\s,–-]+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const fa = () => sb.schema("familias");
  const isFam = () => S.profile?.role === "familia";

  function close(bg) { bg.remove(); document.removeEventListener("keydown", bg._esc); }

  async function open(who, ctx) {
    const bg = document.createElement("div");
    bg.className = "pcard-bg";
    bg.innerHTML = `<div class="pcard" role="dialog" aria-modal="true"><p class="hint">Cargando…</p></div>`;
    document.body.appendChild(bg);
    bg._esc = (e) => { if (e.key === "Escape") close(bg); };
    document.addEventListener("keydown", bg._esc);
    bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-pc-close]")) close(bg); });
    const { data: p, error } = await fa().rpc("person_card", { p_user: who.user || null, p_family: who.family || null });
    if (error || !p) { $(".pcard", bg).innerHTML = `<button class="pcard-x" data-pc-close aria-label="Cerrar"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button><p class="hint">${esc(error?.message ?? "No se encontraron datos de esta persona.")}</p>`; return; }
    paint(bg, p, ctx);
  }

  function paint(bg, p, ctx) {
    const staff = p.kind === "staff", rows = [];
    const sub = staff ? ROLE[p.role] ?? p.role ?? "" : p.kind === "family" ? "Familia" : `Familia${p.relation ? " · " + p.relation : ""}${p.family ? " · " + p.family : ""}`;
    if (p.students?.length) rows.push(["Alumnos", p.students.map((s) => `${esc(s.name)} <span class="hint">(${esc(s.course ?? "")})</span>`).join("<br>")]);
    if (staff && p.courses?.length) rows.push(["Cursos", esc(p.courses.join(", "))]);
    if (p.kind === "family" && p.guardians?.length) rows.push(["Responsables", p.guardians.map((g) => `${esc(g.name)} <span class="hint">${esc(g.relation ?? "")}${g.phone ? " · " + esc(g.phone) : ""}</span>`).join("<br>")]);
    if (p.email) rows.push(["Correo electrónico", esc(p.email)]);
    if (p.phone) rows.push(["Teléfono", esc(p.phone)]);
    // Botones al legajo: uno por alumno (familias) o el legajo docente (solo Dirección).
    const go = isFam() ? [] : staff
      ? (window.LEGDOC?.canOpen?.() && p.role === "docente" ? [`<button class="primary" data-go-teacher="${esc(p.id)}">Ver legajo docente →</button>`] : [])
      : (p.students ?? []).map((s) => `<button class="${p.students.length > 1 ? "" : "primary"}" data-go-student="${esc(s.id)}">${p.students.length > 1 ? "Legajo de " + esc(s.name.split(",")[1]?.trim() || s.name) : "Ver legajo"} →</button>`);
    $(".pcard", bg).innerHTML = `<button class="pcard-x" data-pc-close aria-label="Cerrar"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="pcard-av">${esc(ini(p.name))}</div>
      <div class="pcard-main"><h3>${esc(p.name ?? "")}</h3><div class="pcard-role">${esc(sub)}</div>
        <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></div>
      ${go.length ? `<div class="pcard-go">${go.join("")}</div>` : ""}`;
    $$("[data-go-student]", bg).forEach((b) => (b.onclick = async () => { close(bg); await window.LEG?.open(b.dataset.goStudent); backBar(ctx); }));
    $$("[data-go-teacher]", bg).forEach((b) => (b.onclick = async () => { close(bg); await window.LEGDOC?.open(b.dataset.goTeacher); backBar(ctx); }));
  }

  // Barra fija "Volver al mensaje": queda visible mientras se mira el legajo.
  function backBar(ctx) {
    $("#back-to-msg")?.remove();
    if (!ctx?.conv) return;
    const bar = document.createElement("div");
    bar.id = "back-to-msg";
    bar.innerHTML = `<button class="btm-go">← Volver al mensaje</button><span class="btm-subj">${esc(ctx.subject ?? "")}</span><button class="btm-x" aria-label="Cerrar">✕</button>`;
    document.body.appendChild(bar);
    $(".btm-go", bar).onclick = () => { bar.remove(); window.MSG?.focus(ctx.conv); window.NXNAV?.navigate("mensajes", { conv: ctx.conv }); };
    $(".btm-x", bar).onclick = () => bar.remove();
  }

  window.PCARD = { open, backBar };
})();
