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
  // Una sola renovación a la vez, aunque fallen varios pedidos juntos.
  let renewing = null;
  const renew = () => renewing ?? (renewing = (async () => {
    try {
      const c = window.FD_SB;
      if (!c) return null;
      const { data } = await c.auth.refreshSession();
      return data?.session?.access_token ?? null;
    } catch { return null; } finally { setTimeout(() => (renewing = null), 0); }
  })());
  const done = () => { open = Math.max(0, open - 1); if (!open) { clearTimeout(timer); timer = null; bar?.classList.remove("on"); } };
  window.fetch = function (input, init) {
    const url = String(input?.url ?? input ?? "");
    const track = /supabase\.co\/(rest|functions|storage)\//.test(url);
    // Si una lectura (GET) no llega a salir por un corte de conexión, se reintenta sola hasta 2 veces.
    // Solo lecturas: repetirlas no cambia nada. Los envíos (POST, PATCH…) no se repiten.
    const method = String(init?.method ?? input?.method ?? "GET").toUpperCase();
    const retry = (tries) => orig.call(this, input, init).catch((e) => {
      if (tries <= 0 || e?.name !== "TypeError" || init?.signal?.aborted) throw e;
      return new Promise((r) => setTimeout(r, 700)).then(() => retry(tries - 1));
    });
    const first = track && (method === "GET" || method === "HEAD") ? retry(2) : orig.call(this, input, init);
    if (!track) return first;
    const quiet = (window.NX_QUIET | 0) > 0;   // consultas de fondo (avisos): sin barra
    // Si el permiso de la sesión (dura 1 hora) venció antes de renovarse solo —pasa al volver de una
    // compu suspendida o de una pestaña en segundo plano—, se renueva en el momento y se repite el pedido.
    // La base rechazó el pedido sin hacer nada, así que repetirlo es seguro.
    const p = first.then(async (res) => {
      if (res.status !== 401 || typeof input !== "string") return res;
      const txt = await res.clone().text().catch(() => "");
      if (!/JWT expired/i.test(txt)) return res;
      const tok = await renew();
      if (!tok) return res;
      const h = new Headers(init?.headers ?? {});
      h.set("Authorization", "Bearer " + tok);
      return orig.call(this, input, { ...init, headers: h });
    });
    if (quiet) return p;
    open++;
    if (!timer) timer = setTimeout(() => { timer = null; if (open) el().classList.add("on"); }, 150);
    p.then(done, done);
    return p;
  };
})();
