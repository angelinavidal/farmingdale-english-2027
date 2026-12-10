/* Farmingdale – service worker mínimo. Es lo que Chrome/Samsung piden para ofrecer "Instalar" en Android.
 * No guarda nada en caché (así cada publicación se ve enseguida): solo, si no hay internet al abrir la app,
 * muestra un aviso en vez de la pantalla de error del navegador. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
const OFFLINE = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sin conexión</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:-apple-system,Roboto,sans-serif;background:#f4f6f2;color:#1c2430;text-align:center;padding:24px">
<div><p style="font-size:3rem;margin:0">📶</p><h1 style="color:#0F766E;font-size:1.3rem">Sin conexión</h1>
<p>Revisá que el teléfono tenga internet y volvé a intentar.</p>
<button onclick="location.reload()" style="font:inherit;font-weight:600;background:#0F766E;color:#fff;border:0;border-radius:12px;padding:.85rem 1.4rem">Reintentar</button></div></body></html>`;
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
