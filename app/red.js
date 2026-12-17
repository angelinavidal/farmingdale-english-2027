/* Nexo – Cortes de internet. Se carga primero (index.html y mensajes.html), antes de crear el cliente de Supabase.
 * 1) NX_FETCH: el cliente de Supabase pide con esto. Ante un corte reintenta solo (3 veces en unos 7 s) lo que se puede
 *    repetir sin duplicar (lecturas, cambios, borrados, upserts). Envíos de mensajes y otras altas no se repiten solos.
 * 2) Franja arriba: "Sin conexión… lo que cargaste no se pierde" y, al volver, "Conexión recuperada".
 * 3) Cola de pendientes (NXNET.queue): cambios cortos (asistencia) que no se pudieron enviar quedan en el dispositivo
 *    y se envían solos al volver la conexión.
 * 4) Borradores: todo campo con data-draft="clave" se copia al dispositivo mientras se escribe; si la pantalla se vuelve
 *    a abrir sin haberse guardado, se recupera. Quien guarda bien llama a NXNET.clearDraft(prefijo). */
"use strict";
(function () {
  const OFF_MSG = "Se perdió la conexión a internet y no se pudo guardar. Lo que cargaste no se borró: se puede volver a intentar cuando vuelva la conexión.";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let online = navigator.onLine !== false, bar = null, hideT = null;

  // ---------- franja de conexión ----------
  function paint(state) {
    if (!document.body) return document.addEventListener("DOMContentLoaded", () => paint(state), { once: true });
    if (!bar) {
      bar = document.createElement("div"); bar.id = "nx-net"; bar.setAttribute("role", "status");
      bar.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);top:calc(8px + env(safe-area-inset-top,0px));z-index:9999;max-width:calc(100% - 20px);" +
        "padding:.55rem .9rem;border-radius:12px;font:500 13.5px/1.35 Inter,system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.18);display:none;text-align:center";
      document.body.appendChild(bar);
    }
    clearTimeout(hideT);
    const n = pending().length;
    if (state === "off") {
      bar.style.background = "#7c2d12"; bar.style.color = "#fff";
      bar.textContent = "Sin conexión a internet. Lo que estás cargando no se pierde" + (n ? ` (${n} ${n === 1 ? "cambio pendiente" : "cambios pendientes"} de guardar)` : "") + ".";
      bar.style.display = "block";
    } else if (state === "back") {
      bar.style.background = "#14532d"; bar.style.color = "#fff";
      bar.textContent = n ? `Conexión recuperada. Guardando ${n} ${n === 1 ? "cambio pendiente" : "cambios pendientes"}…` : "Conexión recuperada.";
      bar.style.display = "block";
      hideT = setTimeout(() => { if (online) bar.style.display = "none"; }, 3500);
    } else if (state === "saved") {
      bar.style.background = "#14532d"; bar.style.color = "#fff"; bar.textContent = "Cambios pendientes guardados ✓"; bar.style.display = "block";
      hideT = setTimeout(() => (bar.style.display = "none"), 2500);
    }
  }
  function setOnline(v) {
    if (v !== online) { online = v; paint(v ? "back" : "off"); }
    if (v && pending().length) flush();
  }
  window.addEventListener("online", () => setOnline(true));
  window.addEventListener("offline", () => setOnline(false));

  // ---------- fetch con reintentos ----------
  window.NX_FETCH = async function (input, init = {}) {
    const method = String(init.method || (input && input.method) || "GET").toUpperCase();
    let prefer = ""; try { prefer = new Headers(init.headers || {}).get("Prefer") || ""; } catch { /* nada */ }
    const repeatable = ["GET", "HEAD", "PATCH", "PUT", "DELETE"].includes(method) || (method === "POST" && /merge-duplicates/.test(prefer));
    const waits = repeatable ? [700, 2000, 4500] : [];
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(input, init);
        setOnline(true);
        return r;
      } catch (e) {
        if (e && e.name === "AbortError") throw e;
        if (i >= waits.length) { setOnline(false); throw new TypeError(OFF_MSG); }
        await sleep(waits[i]);
      }
    }
  };
  const isOffline = (e) => !online || /conexión a internet|Failed to fetch|NetworkError|Load failed|network/i.test(String(e?.message ?? e ?? ""));

  // ---------- cola de pendientes ----------
  const QK = "nx-outbox", handlers = {};
  function pending() { try { return JSON.parse(localStorage.getItem(QK) || "[]"); } catch { return []; } }
  function store(list) { try { localStorage.setItem(QK, JSON.stringify(list)); } catch { /* sin espacio */ } }
  // Un pendiente por clave: el último gana (p. ej. la marca de asistencia de un alumno en un día).
  function queue(kind, key, payload) {
    store([...pending().filter((p) => !(p.kind === kind && p.key === key)), { kind, key, payload, at: Date.now() }]);
    online = false; paint("off");
  }
  let flushing = false;
  async function flush() {
    if (flushing || !online) return;
    const list = pending().filter((p) => handlers[p.kind]);
    if (!list.length) return;
    flushing = true;
    let ok = 0;
    try {
      for (const p of list) {
        try { await handlers[p.kind](p.payload); ok++; store(pending().filter((x) => !(x.kind === p.kind && x.key === p.key && x.at === p.at))); }
        catch (e) {
          if (isOffline(e)) break;
          // Otro error (sesión vencida, permiso): se reintenta más tarde; a los 5 intentos se descarta y se avisa en consola.
          const tries = (p.tries ?? 0) + 1;
          store(pending().map((x) => (x.kind === p.kind && x.key === p.key && x.at === p.at ? { ...x, tries } : x)).filter((x) => (x.tries ?? 0) < 5));
          if (tries >= 5) console.error("Pendiente descartado tras 5 intentos", p, e);
        }
      }
    } finally { flushing = false; }
    if (ok) { paint("saved"); window.dispatchEvent(new CustomEvent("nx-flushed", { detail: { ok } })); }
  }
  setInterval(() => { if (pending().length && navigator.onLine !== false) { online = true; flush(); } }, 20000);

  // ---------- borradores ----------
  const DK = "nx-draft:";
  const dget = (k) => { try { return localStorage.getItem(DK + k); } catch { return null; } };
  function clearDraft(prefix) {
    try { Object.keys(localStorage).filter((k) => k.startsWith(DK + prefix)).forEach((k) => localStorage.removeItem(k)); } catch { /* nada */ }
  }
  document.addEventListener("input", (e) => {
    const el = e.target.closest?.("[data-draft]"); if (!el) return;
    try { localStorage.setItem(DK + el.dataset.draft, el.value); } catch { /* sin espacio */ }
  }, true);
  document.addEventListener("change", (e) => {
    const el = e.target.closest?.("select[data-draft]"); if (!el) return;
    try { localStorage.setItem(DK + el.dataset.draft, el.value); } catch { /* nada */ }
  }, true);
  let told = 0;
  function restore(root) {
    const els = root.matches?.("[data-draft]") ? [root] : [...(root.querySelectorAll?.("[data-draft]") ?? [])];
    let n = 0;
    for (const el of els) {
      const v = dget(el.dataset.draft);
      if (v == null || v === el.value) continue;
      el.value = v; n++;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.style.boxShadow = "0 0 0 2px #f2d48a";
    }
    if (n && Date.now() - told > 4000) {
      told = Date.now();
      const t = document.createElement("div");
      t.textContent = "Recuperamos lo que habías cargado y todavía no se guardó.";
      t.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(90px + env(safe-area-inset-bottom,0px));z-index:9999;background:#1f2937;color:#fff;padding:.6rem 1rem;border-radius:12px;font:500 13.5px Inter,system-ui,sans-serif;max-width:calc(100% - 24px);text-align:center";
      document.body.appendChild(t); setTimeout(() => t.remove(), 4500);
    }
  }
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && restore(n))))
    .observe(document.documentElement, { childList: true, subtree: true });

  window.NXNET = { queue, pending, flush, isOffline, clearDraft, handle: (kind, fn) => { handlers[kind] = fn; flush(); }, get online() { return online; }, OFF_MSG };
})();
