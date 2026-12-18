/* Nexo – Revisión de Coordinación en la planificación, más clara.
 * Se inyecta dentro de la planificación (iframe), igual que plan_notas.js, sin tocar su código:
 * el desplegable "Review status" se reemplaza por botones (Borrador · En revisión · Pedir cambios · Aprobada)
 * que eligen esa misma opción, y el estado actual se ve en el título del bloque.
 * Funciona en Inglés y en Castellano (usa los textos de las opciones, que ya vienen traducidos). */
"use strict";
(function () {
  if (window.FD_ROLE !== "direccion") return;
  const css = `
  .fdr-note{margin:.2rem 0 .7rem;color:#6B7280;font-size:14px}
  .fdr-steps{display:flex;flex-wrap:wrap;gap:.5rem;margin:.3rem 0 .4rem}
  .fdr-st{flex:0 0 auto;width:auto;border:1px solid #D9DDE1;background:#fff;color:#374151;border-radius:999px;padding:.55rem 1.1rem;font-size:15px;font-weight:500;cursor:pointer;margin:0}
  .fdr-st:hover{border-color:#9CA3AF}
  .fdr-st.on{color:#fff;border-color:transparent}
  .fdr-st.on[data-v="Draft"]{background:#6B7280}
  .fdr-st.on[data-v="Under review"]{background:#3B6A94}
  .fdr-st.on[data-v="Changes requested"]{background:#B45309}
  .fdr-st.on[data-v="Approved"]{background:#3E8E41}
  .fdr-st[data-v="Approved"]:not(.on){border-color:#9CCB9A;color:#2F6E32}
  .fdr-badge{display:inline-block;margin-left:.5rem;padding:.12rem .6rem;border-radius:999px;font-size:13px;font-weight:600;vertical-align:middle;background:#EEF0F2;color:#4B5563}
  .fdr-badge[data-v="Under review"]{background:#E3EEF8;color:#2C5478}
  .fdr-badge[data-v="Changes requested"]{background:#FDF0DE;color:#8A4B08}
  .fdr-badge[data-v="Approved"]{background:#E3F1E2;color:#2F6E32}
  .fdr-hidden{display:none!important}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const ES = window.FD_DEPT === "es";
  const NOTE = ES
    ? "Para aprobar la semana tocá <b>Aprobada</b>. Con los días tildados, Impresión ve sus materiales."
    : "To approve the week, click <b>Approved</b>. Printing sees the materials of the ticked days.";

  function enhance() {
    for (const sel of document.querySelectorAll('select[onchange*="reviewStatus"]')) {
      if (sel.dataset.fdr) continue;
      sel.dataset.fdr = "1";
      const box = document.createElement("div"); box.className = "fdr-steps";
      const paint = () => {
        box.querySelectorAll(".fdr-st").forEach((b) => b.classList.toggle("on", b.dataset.v === sel.value));
        const sum = sel.closest("details")?.querySelector("summary");
        if (sum) {
          let bd = sum.querySelector(".fdr-badge");
          if (!bd) { bd = document.createElement("span"); bd.className = "fdr-badge"; sum.appendChild(bd); }
          bd.dataset.v = sel.value; bd.textContent = sel.selectedOptions[0]?.textContent ?? sel.value;
        }
      };
      for (const o of sel.options) {
        const b = document.createElement("button"); b.type = "button"; b.className = "fdr-st"; b.dataset.v = o.value;
        b.textContent = (o.value === "Approved" ? "✔ " : "") + o.textContent;
        b.onclick = () => { if (sel.value === o.value) return; sel.value = o.value; paint(); sel.dispatchEvent(new Event("change", { bubbles: true })); };
        box.appendChild(b);
      }
      sel.classList.add("fdr-hidden");
      sel.after(box);
      const note = document.createElement("p"); note.className = "fdr-note"; note.innerHTML = NOTE;
      box.after(note);
      paint();
    }
  }
  enhance();
  new MutationObserver(enhance).observe(document.body, { childList: true, subtree: true });
})();
