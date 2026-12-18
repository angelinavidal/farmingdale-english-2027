/* Nexo – Comentarios de Dirección sobre la planificación (migración 052).
 * Una capa transparente arriba de la hoja de la planificación (#plan-root) con globitos. Dirección toca "Comentar" y después el lugar de la hoja; la docente lo ve,
 * responde y Dirección lo marca como resuelto. Los permisos los aplica la base.
 * La planificación le dice en qué hoja está (pantalla, grado, unidad, semana y día) con state().
 * app.js la arma con PLAN_NOTES(root, cliente, state) cada vez que se entra, y la desarma al salir. */
"use strict";
window.PLAN_NOTES = function (ROOT, SB, state) {
  if (window.FD_ROLE === "impresion" || !SB) return { destroy() {} };
  const sb = SB, DEPT = window.FD_DEPT === "es" ? "es" : "en", DIR = window.FD_ROLE === "direccion";
  const T = () => sb.schema("planificacion").from("comments");
  // Un solo globito (burbuja con cola), en el color elegido por Pablo: #713218.
  const BUBBLES = '<svg viewBox="0 0 28 26" aria-hidden="true"><path d="M7 3h14a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4h-8l-6 5 1.5-5H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4z" fill="#fff"/></svg>';
  const css = `
  #fdn-layer{position:absolute;left:0;top:0;width:100%;pointer-events:none;z-index:900}
  .fdn-pin{position:absolute;width:38px;height:35px;margin:-33px 0 0 -5px;border:0;background:none;padding:0;cursor:pointer;pointer-events:auto;color:#713218;filter:drop-shadow(0 1px 2px rgba(0,0,0,.18));transition:transform .12s}
  .fdn-pin:hover{transform:scale(1.12)}
  .fdn-pin svg{width:38px;height:35px;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round}
  .fdn-pin.done{color:#9A9A93;opacity:.55}
  .fdn-pin i{position:absolute;right:-6px;top:-7px;min-width:18px;height:18px;border-radius:9px;background:#713218;color:#fff;font:600 11px/18px Inter,system-ui,sans-serif;font-style:normal;text-align:center;padding:0 3px}
  .fdn-pop, .fdn-pop *{box-sizing:border-box;letter-spacing:normal;text-transform:none}
  .fdn-pop button, .fdn-bar button, .fdn-pin{margin:0;min-height:0;box-shadow:none}
  .fdn-pop{position:absolute;width:380px;max-width:calc(100vw - 24px);background:#fff;border:1px solid #E4E4DF;border-radius:12px;box-shadow:0 12px 32px rgba(28,28,26,.16);pointer-events:auto;font:15px/1.5 Inter,system-ui,sans-serif;color:#1C1C1A;z-index:2}
  .fdn-pop .fdn-h{display:flex;align-items:center;gap:.4rem;padding:.6rem .8rem;border-bottom:1px solid #F1F1EE;font-weight:600;font-size:12.5px;color:#0B3B37}
  .fdn-pop .fdn-h span{flex:1}
  .fdn-pop .fdn-h button{border:0;background:none;font-size:18px;line-height:1;color:#9A9A93;cursor:pointer;padding:0 .2rem}
  .fdn-list{max-height:340px;overflow:auto;padding:.3rem .8rem}
  .fdn-msg{padding:.5rem 0;border-top:1px solid #F4F4F1}.fdn-msg:first-child{border-top:0}
  .fdn-msg b{font-weight:600;font-size:13.5px}.fdn-msg small{color:#9A9A93;font-size:11.5px;margin-left:.3rem}
  .fdn-msg p{margin:.2rem 0 0;white-space:pre-wrap}
  .fdn-form{padding:.6rem .8rem .7rem;border-top:1px solid #F1F1EE}
  .fdn-form textarea{width:100%;box-sizing:border-box;min-height:110px;font-size:15px;border:1px solid #E4E4DF;border-radius:8px;padding:.45rem .55rem;font:inherit;resize:vertical;outline:none}
  .fdn-form textarea:focus{border-color:#713218;box-shadow:0 0 0 3px rgba(113,50,24,.14)}
  .fdn-acts{display:flex;gap:.35rem;align-items:center;margin-top:.45rem}
  .fdn-acts .sp{flex:1}
  .fdn-btn{border:1px solid #E4E4DF;background:#fff;border-radius:8px;padding:.3rem .65rem;font:500 14px Inter,system-ui,sans-serif;cursor:pointer;color:#1C1C1A}
  .fdn-btn.p{background:#713218;border-color:#713218;color:#fff}
  .fdn-btn.l{border:0;background:none;color:#6E6E68;padding:.3rem .3rem}
  .fdn-bar{position:fixed;right:18px;bottom:18px;z-index:950;display:flex;gap:.4rem;align-items:center;font:500 14.5px Inter,system-ui,sans-serif}
  .fdn-bar button{display:inline-flex;align-items:center;gap:.4rem;border:1px solid #E4E4DF;background:#fff;color:#1C1C1A;border-radius:99px;padding:.42rem .8rem;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.08);font:inherit}
  .fdn-bar button svg{width:22px;height:20px;stroke:#713218;stroke-width:2;stroke-linejoin:round}
  .fdn-bar button.on{background:#713218;color:#fff;border-color:#713218}.fdn-bar button.on svg{stroke:#fff}
  .fdn-bar .soft{color:#6E6E68}
  #plan-root.fdn-placing, #plan-root.fdn-placing *{cursor:crosshair!important}
  .fdn-hint{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:960;background:#0B3B37;color:#fff;border-radius:99px;padding:.4rem .9rem;font:500 12.5px Inter,system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.2)}
  @media print{#fdn-layer,.fdn-bar,.fdn-hint{display:none!important}}`;
  if (!document.getElementById("fdn-css")) { const style = document.createElement("style"); style.id = "fdn-css"; style.textContent = css; document.head.appendChild(style); }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const when = (t) => new Date(t).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  // Hoja actual de la planificación (pantalla, unidad, semana y día) y su grado.
  const cur = () => {
    try {
      const { screen: sc, grade, unitId, week, day } = state() ?? {};
      if (!sc || sc === "Print queue") return null;
      const g = Number(grade || 0);
      const key = sc === "Planning" ? [sc, unitId ?? "", week ?? "", day ?? ""].join("|") : sc;
      return g ? { grade: g, page: key } : null;
    } catch { return null; }
  };

  let rows = [], loadedGrade = null, showDone = false, placing = false, openId = null, lastKey = "";
  const layer = document.createElement("div"); layer.id = "fdn-layer";
  const bar = document.createElement("div"); bar.className = "fdn-bar";
  const place = () => { if (!layer.isConnected) ROOT.appendChild(layer); if (!bar.isConnected) ROOT.appendChild(bar); };
  const box = () => ROOT.getBoundingClientRect();   // posiciones: x en % del ancho de la hoja, y en px desde su borde de arriba

  async function load(force) {
    const c = cur(); if (!c) return;
    if (!force && loadedGrade === c.grade) return;
    loadedGrade = c.grade;
    try {
      const { data, error } = await T().select("*").eq("department", DEPT).eq("grade", c.grade).order("created_at");
      if (!error) rows = data ?? [];
    } catch { /* sin conexión: queda lo que había */ }
  }
  const roots = (c) => rows.filter((r) => !r.parent_id && r.page === c.page && (showDone || !r.resolved_at));
  const replies = (id) => rows.filter((r) => r.parent_id === id);

  function paint() {
    place();
    const c = cur();
    layer.style.height = ROOT.scrollHeight + "px";
    if (!c) { layer.innerHTML = ""; bar.innerHTML = ""; return; }
    const list = roots(c), pending = rows.filter((r) => !r.parent_id && r.page === c.page && !r.resolved_at).length;
    layer.innerHTML = list.map((r) => { const n = replies(r.id).length;
      return `<button class="fdn-pin ${r.resolved_at ? "done" : ""}" data-pin="${r.id}" style="left:${r.x}%;top:${r.y}px" title="${esc(r.author_name ?? "Comentario")}: ${esc(r.body.slice(0, 80))}">${BUBBLES}${n ? `<i>${n + 1}</i>` : ""}</button>`; }).join("")
      + (openId ? popHtml(openId) : "");
    const done = rows.filter((r) => !r.parent_id && r.page === c.page && r.resolved_at).length;
    bar.innerHTML = (DIR ? `<button class="${placing ? "on" : ""}" data-fdn="add">${BUBBLES}${placing ? "Tocá la hoja…" : "Comentar"}</button>` : "")
      + (pending && !DIR ? `<button data-fdn="first">${BUBBLES}${pending} comentario${pending === 1 ? "" : "s"} de Dirección</button>` : "")
      + (done ? `<button class="soft" data-fdn="done">${showDone ? "Ocultar" : "Ver"} resueltos (${done})</button>` : "");
    bind();
  }
  function popHtml(id) {
    const r = id === "new" ? null : rows.find((x) => x.id === id);
    const pos = r ?? draft; if (!pos) return "";
    const left = `calc(${Math.min(pos.x, 62)}% + 34px)`;
    const vis = -box().top, bottomVis = vis + window.innerHeight - 16, h = 300;
    const top = Math.max(vis + 70, Math.min(pos.y - 34, bottomVis - h));   // siempre a la vista
    const msgs = r ? [r, ...replies(r.id)] : [];
    const mine = (m) => m.created_by === window.FD_ME;
    return `<div class="fdn-pop" style="left:${left};top:${top}px" data-pop>
      <div class="fdn-h">${BUBBLES.replace("<svg", '<svg style="width:18px;height:16px;stroke:#713218;stroke-width:2"')}<span>${r ? (r.resolved_at ? "Comentario resuelto" : "Comentario") : "Nuevo comentario"}</span><button data-fdn="close" title="Cerrar">×</button></div>
      ${msgs.length ? `<div class="fdn-list">${msgs.map((m) => `<div class="fdn-msg"><b>${esc(m.author_name ?? "")}</b><small>${when(m.created_at)}</small>${mine(m) ? ` <button class="fdn-btn l" data-del="${m.id}" title="Borrar">Borrar</button>` : ""}<p>${esc(m.body)}</p></div>`).join("")}</div>` : ""}
      <div class="fdn-form"><textarea data-txt placeholder="${r ? "Responder…" : "Escribí el comentario para la docente…"}" maxlength="2000"></textarea>
        <div class="fdn-acts">${r && (DIR || mine(r)) ? `<button class="fdn-btn l" data-fdn="resolve">${r.resolved_at ? "Reabrir" : "✓ Resolver"}</button>` : ""}<span class="sp"></span>
          <button class="fdn-btn p" data-fdn="save">${r ? "Responder" : "Guardar"}</button></div></div></div>`;
  }
  let draft = null;
  function bind() {
    layer.querySelectorAll("[data-pin]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); openId = openId === b.dataset.pin ? null : b.dataset.pin; draft = null; paint(); focusTxt(); }));
    const q = (s) => layer.querySelector(s);
    q('[data-fdn="close"]')?.addEventListener("click", () => { openId = null; draft = null; paint(); });
    q('[data-fdn="save"]')?.addEventListener("click", save);
    q('[data-fdn="resolve"]')?.addEventListener("click", resolve);
    layer.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => del(b.dataset.del)));
    q("[data-txt]")?.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save(); if (e.key === "Escape") { openId = null; draft = null; paint(); } });
    bar.querySelector('[data-fdn="add"]')?.addEventListener("click", () => setPlacing(!placing));
    bar.querySelector('[data-fdn="done"]')?.addEventListener("click", () => { showDone = !showDone; paint(); });
    bar.querySelector('[data-fdn="first"]')?.addEventListener("click", () => { const c = cur(), r = c && roots(c)[0]; if (r) { openId = r.id; paint(); window.scrollTo({ top: Math.max(0, (document.body.classList.contains("is-phone") ? document.body.scrollTop : window.scrollY) + box().top + r.y - 160), behavior: "smooth" }); } });
  }
  const focusTxt = () => setTimeout(() => layer.querySelector("[data-txt]")?.focus(), 0);
  let hint = null;
  function setPlacing(on) {
    placing = on; ROOT.classList.toggle("fdn-placing", on);
    if (on && !hint) { hint = document.createElement("div"); hint.className = "fdn-hint"; hint.textContent = "Tocá el lugar de la hoja donde va el comentario · Esc para cancelar"; ROOT.appendChild(hint); }
    if (!on && hint) { hint.remove(); hint = null; }
    paint();
  }
  // Con "Comentar" activo, el próximo clic en la hoja marca el lugar (y no toca la planificación).
  ROOT.addEventListener("click", (e) => {
    if (!placing || e.target.closest(".fdn-bar,.fdn-pop,.fdn-pin")) return;
    e.preventDefault(); e.stopPropagation();
    const b = box();
    draft = { x: Math.max(0, Math.min(100, ((e.clientX - b.left) / (b.width || 1)) * 100)), y: Math.max(0, e.clientY - b.top) };
    openId = "new"; setPlacing(false);
    layer.insertAdjacentHTML("beforeend", "");
    paint(); focusTxt();
  }, true);
  const onKey = (e) => { if (e.key === "Escape" && placing) setPlacing(false); };
  document.addEventListener("keydown", onKey);

  async function save() {
    const t = layer.querySelector("[data-txt]"), body = t?.value.trim();
    if (!body) return t?.focus();
    const c = cur(); if (!c) return;
    const btn = layer.querySelector('[data-fdn="save"]'); if (btn) btn.disabled = true;
    const row = openId === "new" ? { department: DEPT, grade: c.grade, page: c.page, x: +draft.x.toFixed(2), y: Math.round(draft.y), body }
      : { department: DEPT, grade: c.grade, page: c.page, parent_id: openId, body };
    const { data, error } = await T().insert(row).select("*").single();
    if (error) { if (btn) btn.disabled = false; return alertMsg(error.message); }
    if (openId === "new") { openId = data.id; draft = null; }
    await load(true); paint();
  }
  async function resolve() {
    const r = rows.find((x) => x.id === openId); if (!r) return;
    const { error } = await T().update({ resolved_at: r.resolved_at ? null : new Date().toISOString() }).eq("id", r.id);
    if (error) return alertMsg(error.message);
    if (!r.resolved_at && !showDone) openId = null;
    await load(true); paint();
  }
  async function del(id) {
    const { error } = await T().delete().eq("id", id);
    if (error) return alertMsg(error.message);
    if (id === openId) openId = null;
    await load(true); paint();
  }
  const alertMsg = (m) => { try { window.toast?.(m, true); } catch { /* sin aviso */ } };

  // La planificación vuelve a dibujar la hoja al navegar: se repinta la capa cuando cambia la hoja.
  let t = null;
  const mo = new MutationObserver((muts) => {
    if (muts.every((m) => layer.contains(m.target) || bar.contains(m.target) || m.target === layer || m.target === bar)) return;
    clearTimeout(t);
    t = setTimeout(async () => {
      const c = cur(), key = c ? c.grade + "§" + c.page : "";
      if (key !== lastKey) { lastKey = key; openId = null; draft = null; await load(true); }   // al cambiar de hoja, comentarios al día
      paint();
    }, 120);
  });
  mo.observe(ROOT, { childList: true, subtree: true });
  (async () => { await load(true); const c = cur(); lastKey = c ? c.grade + "§" + c.page : ""; paint(); })();
  return { destroy() { mo.disconnect(); clearTimeout(t); document.removeEventListener("keydown", onKey); layer.remove(); bar.remove(); hint?.remove(); } };
};
