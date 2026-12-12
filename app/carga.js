/* Nexo – barra de "cargando…" arriba de la pantalla.
 * Mientras la app espera datos de la base (más de 150 ms), se ve una línea fina que se mueve:
 * así un cambio de pantalla nunca parece trabado. Se carga antes que Supabase porque el cliente
 * toma fetch al crearse. No cambia ninguna consulta: solo cuenta las que están en curso. */
"use strict";
(function () {
  const orig = window.fetch;
  if (!orig) return;
  let open = 0, timer = null, bar = null;
  const el = () => {
    if (bar) return bar;
    bar = document.createElement("div");
    bar.id = "nx-load"; bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-label", "Cargando");
    bar.innerHTML = "<i></i>";
    (document.body ?? document.documentElement).appendChild(bar);
    return bar;
  };
  const done = () => { open = Math.max(0, open - 1); if (!open) { clearTimeout(timer); timer = null; bar?.classList.remove("on"); } };
  window.fetch = function (input, init) {
    const url = String(input?.url ?? input ?? "");
    const track = /supabase\.co\/(rest|functions|storage)\//.test(url);
    const p = orig.call(this, input, init);
    if (!track) return p;
    open++;
    if (!timer) timer = setTimeout(() => { timer = null; if (open) el().classList.add("on"); }, 150);
    p.then(done, done);
    return p;
  };
})();
