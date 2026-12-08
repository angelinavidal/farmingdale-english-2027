/* Farmingdale – "tener la app en el celular" (ícono en la pantalla de inicio), lo más simple posible.
 * Lo usan instalar.html (la página del link / QR que manda el colegio) y mensajes.html (aviso en la bandeja y menú).
 *  - Android (Chrome, Samsung, Edge): un toque → la ventana "Instalar" del propio teléfono.
 *  - iPhone: Apple no deja instalar desde la página; se muestran los pasos con una flecha que señala el botón exacto.
 *  - Abierto dentro de WhatsApp / Instagram / Facebook…: esos navegadores internos no instalan; se ofrece saltar a
 *    Chrome (Android, automático) o a Safari (iPhone).
 * Se carga en el <head>: tiene que estar escuchando antes de que Chrome avise que se puede instalar. */
"use strict";
(function () {
  const ua = navigator.userAgent || "";
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const ipad = /iPad/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const inApp = (/Instagram/i.test(ua) && "Instagram") || (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua) && "Facebook")
    || (/LinkedInApp/i.test(ua) && "LinkedIn") || (/musical_ly|BytedanceWebview|TikTok/i.test(ua) && "TikTok")
    || (/Snapchat/i.test(ua) && "Snapchat") || (/\bLine\//i.test(ua) && "Line") || (/\bGSA\//i.test(ua) && "Google")
    || (android && /; wv\)/.test(ua) && "otra app") || null;
  const browser = ios
    ? (/CriOS/.test(ua) ? "chrome" : /FxiOS/.test(ua) ? "firefox" : /EdgiOS/.test(ua) ? "edge" : inApp ? "app" : "safari")
    : (/SamsungBrowser/.test(ua) ? "samsung" : /Firefox/.test(ua) ? "firefox" : /EdgA/.test(ua) ? "edge" : /OPR|Opera/.test(ua) ? "opera" : "chrome");
  // Brave se hace pasar por Safari / Chrome / Firefox; lo delata navigator.brave (cuando lo tiene).
  const brave = !!navigator.brave;
  const browserName = () => brave ? "Brave" : { chrome: "Chrome", firefox: "Firefox", edge: "Edge", app: inApp }[browser] || "este navegador";
  // Desde iOS 26 Safari "congela" la versión del sistema en el texto del navegador; la de Safari (Version/26) sí es real.
  const safariVersion = Number((ua.match(/Version\/(\d+)/) || [])[1] || 0);
  // Versión de iOS (para Chrome en iPhone, que antes de iOS 16.4 no puede agregar a inicio).
  const iosV = (ua.match(/OS (\d+)_(\d+)/) || []).slice(1).map(Number);
  const iosOld = ios && iosV.length === 2 && (iosV[0] < 16 || (iosV[0] === 16 && iosV[1] < 4));
  const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const phoneOrTablet = ios || android;

  // ---------- Android: Chrome avisa que se puede instalar ----------
  let deferred = null, installed = false;
  const listeners = new Set();
  const notify = () => listeners.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; notify(); });
  window.addEventListener("appinstalled", () => { deferred = null; installed = true; try { localStorage.setItem("fd_inst_ok", "1"); } catch { /* */ } notify(); });
  if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch((e) => console.warn("sw", e)));
  // ¿Ya está instalada en este teléfono? (Chrome Android lo sabe por el manifest)
  navigator.getInstalledRelatedApps?.().then((apps) => { if (apps?.length) { installed = true; notify(); } }).catch(() => {});

  const here = () => location.host + location.pathname.replace(/[^/]*$/, "") + "instalar.html";
  const chromeIntent = () => `intent://${here()}#Intent;scheme=https;package=com.android.chrome;end`;
  const safariLink = () => `x-safari-https://${here()}`;

  // ---------- íconos (dibujos parecidos a los del teléfono) ----------
  const I = {
    share: `<svg viewBox="0 0 24 24"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M7 10H5.5A1.5 1.5 0 0 0 4 11.5v8A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 18.5 10H17"/></svg>`,
    add: `<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/></svg>`,
    dots: `<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.7" class="f"/><circle cx="12" cy="12" r="1.7" class="f"/><circle cx="19" cy="12" r="1.7" class="f"/></svg>`,
    kebab: `<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.7" class="f"/><circle cx="12" cy="12" r="1.7" class="f"/><circle cx="12" cy="19" r="1.7" class="f"/></svg>`,
    burger: `<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`,
    phone: `<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3M12 7v6M9.5 10.5 12 13l2.5-2.5"/></svg>`,
    compass: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>`,
  };
  const key = (icon, txt) => `<span class="fdi-key">${I[icon] ?? ""}${txt ? `<b>${txt}</b>` : ""}</span>`;

  // ---------- qué hay que tocar, según el teléfono y el navegador ----------
  // where = dónde está el botón del paso 1 (para la flecha): bottom-center | bottom-right | top-right | null
  function plan() {
    if (ios && browser === "app") return {
      title: `Primero abrilo en Safari`, where: "top-right",
      intro: `Estás dentro de ${inApp}, que no deja agregar el ícono.`,
      open: { href: safariLink(), label: "Abrir en Safari" },
      steps: [`Si el botón no funciona, tocá ${key("dots")} arriba a la derecha`, `Elegí <b>Abrir en el navegador</b> (o <b>Abrir en Safari</b>)`, `Ahí te vamos a mostrar los pasos`],
    };
    // Chrome en iPhone: Apple le permite agregar a inicio recién desde iOS 16.4; antes, solo Safari.
    if (ios && browser === "chrome" && !brave && iosOld) return {
      title: "Abrilo en Safari", where: null, open: { href: safariLink(), label: "Abrir en Safari" }, copy: true,
      intro: "En tu iPhone, Chrome no deja agregar el ícono: se hace desde Safari.",
      steps: [`Tocá <b>Abrir en Safari</b>`, `Seguí los pasos que aparecen ahí`],
    };
    if (ios && browser === "chrome" && !brave) return {
      title: "Agregá Farmingdale a tu inicio", where: "top-right",
      steps: [`Tocá ${key("share")} <b>Compartir</b>, a la derecha de la dirección <small>(arriba; o abajo, si tenés la barra abajo)</small>`,
        `Deslizá hacia arriba y tocá ${key("add", "Agregar a inicio")} <small>(si no aparece, tocá “Editar acciones” o “Más”)</small>`, `Tocá <b>Agregar</b>`],
      after: [`<p class="fdi-alt">¿No encontrás <b>Compartir</b>? Tocá ${key("dots")} y después ${key("share", "Compartir")}. O, si te resulta más fácil, <a href="${safariLink()}">abrilo en Safari</a>.</p>`],
    };
    if (ios && (brave || (browser !== "safari" && browser !== "chrome"))) return {
      title: "Abrilo en Safari", where: null, open: { href: safariLink(), label: "Abrir en Safari" }, copy: true,
      intro: `En el iPhone, ${browserName()} no deja agregar el ícono: se hace desde Safari (una sola vez; después entrás tocando el ícono).`,
      steps: [`Tocá <b>Abrir en Safari</b>`, `Seguí los pasos que aparecen ahí`],
    };
    if (ios) {
      const sv = [`<p class="fdi-alt">¿No encontrás estos botones o no aparece <b>Agregar a inicio</b>? Puede que estés en <b>Brave</b>, otro navegador o dentro de WhatsApp: esos no dejan agregarlo. Abrilo en Safari:</p>
        <a class="fdi-btn fdi-btn2" href="${safariLink()}">Abrir en Safari</a>${copyHTML()}`];
      if (ipad) return { title: "Agregá Farmingdale a tu inicio", where: "top-right", after: sv,
        steps: [`Tocá ${key("share")} <b>Compartir</b>, arriba a la derecha`, `Tocá ${key("add", "Agregar a inicio")}`, `Tocá <b>Agregar</b>`] };
      // iOS 26: el menú es ≡ a la izquierda de la dirección (abajo); en algunas configuraciones es ···.
      if (safariVersion >= 26) return { title: "Agregá Farmingdale a tu inicio", where: "bottom-left", after: sv,
        steps: [`Tocá ${key("burger")} abajo, a la izquierda de la dirección <small>(en algunos iPhone es ${key("dots")})</small>`, `Tocá ${key("share")} <b>Compartir</b>`, `Tocá ${key("add", "Agregar a inicio")} <small>(si no lo ves, deslizá hacia arriba o tocá “Ver más”)</small>`, `Tocá <b>Agregar</b>`] };
      return { title: "Agregá Farmingdale a tu inicio", where: "bottom-center", after: sv,
        steps: [`Tocá ${key("share")} <b>Compartir</b>, abajo en el medio`, `Deslizá hacia arriba y tocá ${key("add", "Agregar a inicio")}`, `Tocá <b>Agregar</b>, arriba a la derecha`] };
    }
    if (android && inApp) return {
      title: "Primero abrilo en Chrome", where: "top-right", open: { href: chromeIntent(), label: "Abrir en Chrome" },
      intro: `Estás dentro de ${inApp}, que no deja instalar.`,
      steps: [`Tocá <b>Abrir en Chrome</b>`, `Ahí tocá <b>Instalar</b>`],
    };
    if (android && browser === "samsung") return {
      title: "Agregá Farmingdale a tu inicio", where: "bottom-right",
      steps: [`Tocá ${key("burger")} abajo a la derecha`, `Tocá <b>Agregar página a</b>`, `Elegí <b>Pantalla de inicio</b> y tocá <b>Agregar</b>`],
    };
    if (android) return {
      title: "Agregá Farmingdale a tu inicio", where: "top-right",
      steps: [`Tocá ${key("kebab")} arriba a la derecha`, `Tocá <b>Instalar app</b> o <b>Agregar a la pantalla principal</b>`, `Tocá <b>Instalar</b>`],
      after: [`<p class="fdi-alt">¿No aparece? Puede que estés dentro de otra app: <a href="${chromeIntent()}">abrilo en Chrome</a>. Si ya la instalaste, buscá el ícono <b>Farmingdale</b> en tu teléfono.</p>`],
    };
    return null;   // computadora
  }

  function copyHTML() {
    return `<button type="button" class="fdi-btn fdi-btn2" data-fdi-copy>📋 Copiar el link</button>
      <p class="fdi-alt fdi-copied" hidden>¡Copiado! Abrí <b>Safari</b>, tocá la barra de la dirección, elegí <b>Pegar y abrir</b> y seguí los pasos.</p>`;
  }
  function guideHTML(p = plan()) {
    if (!p) return "";
    return `${p.intro ? `<p class="fdi-intro">${p.intro}</p>` : ""}
      ${p.open ? `<a class="fdi-btn" href="${p.open.href}">${p.open.label}</a>` : ""}${p.copy ? copyHTML() : ""}
      <ol class="fdi-steps">${p.steps.map((s) => `<li>${s}</li>`).join("")}</ol>${(p.after ?? []).join("")}`;
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-fdi-copy]");
    if (!b) return;
    const url = "https://" + here();
    try { await navigator.clipboard.writeText(url); }
    catch {
      const t = document.createElement("textarea"); t.value = url; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select(); t.setSelectionRange(0, url.length); try { document.execCommand("copy"); } catch { /* */ } t.remove();
    }
    b.textContent = "✓ Link copiado";
    b.parentElement.querySelector(".fdi-copied")?.removeAttribute("hidden");
  });
  function arrow(where) {
    document.querySelector(".fdi-arrow")?.remove();
    if (!where) return;
    const a = document.createElement("div");
    a.className = "fdi-arrow " + where;
    a.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 3v17M5 13l7 7 7-7"/></svg>`;
    document.body.appendChild(a);
  }

  // ---------- estilos (propios, para que sirvan en cualquier página) ----------
  function css() {
    if (document.getElementById("fdi-css")) return;
    const s = document.createElement("style"); s.id = "fdi-css";
    s.textContent = `
.fdi-steps{list-style:none;counter-reset:fdi;margin:1rem 0 0;padding:0;text-align:left}
.fdi-steps li{counter-increment:fdi;position:relative;padding:.75rem .2rem .75rem 2.9rem;border-top:1px solid #e2e7e0;line-height:1.5;font-size:1.02rem}
.fdi-steps li:first-child{border-top:0}
.fdi-steps li::before{content:counter(fdi);position:absolute;left:.2rem;top:.65rem;width:1.9rem;height:1.9rem;border-radius:50%;background:#1f4d36;color:#fff;font-weight:700;display:grid;place-items:center;font-size:.95rem}
.fdi-steps small{color:#6b7686}
.fdi-key{display:inline-flex;align-items:center;gap:.3rem;vertical-align:middle;background:#eef2ee;border:1px solid #d6ddd5;border-radius:8px;padding:.12rem .4rem;margin:0 .1rem;white-space:nowrap}
.fdi-key svg{width:20px;height:20px;fill:none;stroke:#0a6cff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.fdi-key svg .f{fill:#0a6cff;stroke:none}
.fdi-key b{font-weight:600}
.fdi-intro{margin:.2rem 0 .4rem;color:#1c2430}
.fdi-alt{font-size:.88rem;color:#6b7686;margin:.8rem 0 0;line-height:1.45;text-align:left}
.fdi-alt a{color:#2d6b4b}
.fdi-btn{display:block;width:100%;text-align:center;text-decoration:none;background:#1f4d36;color:#fff;border:0;border-radius:14px;padding:1rem;font:inherit;font-weight:700;font-size:1.08rem;margin-top:.8rem;cursor:pointer}
.fdi-btn:disabled{opacity:.6}
.fdi-btn2{background:#fff;color:#1f4d36;border:1.5px solid #1f4d36;padding:.8rem;font-size:1rem;margin-top:.6rem}
.fdi-arrow{position:fixed;z-index:10001;width:64px;height:64px;color:#fff;background:#c8102e;border-radius:50%;display:grid;place-items:center;box-shadow:0 6px 20px rgba(0,0,0,.35);animation:fdi-b 1s ease-in-out infinite;pointer-events:none}
.fdi-arrow svg{width:36px;height:36px;fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
.fdi-arrow.bottom-center{bottom:calc(10px + env(safe-area-inset-bottom,0px));left:calc(50% - 32px)}
.fdi-arrow.bottom-left{bottom:calc(10px + env(safe-area-inset-bottom,0px));left:calc(30% - 32px)}
.fdi-arrow.bottom-right{bottom:calc(10px + env(safe-area-inset-bottom,0px));right:12px}
.fdi-arrow.top-right{top:calc(10px + env(safe-area-inset-top,0px));right:12px}
.fdi-arrow.top-right svg{transform:rotate(180deg)}
@keyframes fdi-b{0%,100%{transform:translateY(0)}50%{transform:translateY(10px)}}
.fdi-arrow.top-right{animation-name:fdi-t}
@keyframes fdi-t{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
.fdi-ov{position:fixed;inset:0;z-index:10000;background:rgba(10,25,18,.72);display:flex;align-items:center;justify-content:center;padding:calc(84px + env(safe-area-inset-top,0px)) 16px calc(84px + env(safe-area-inset-bottom,0px));font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#1c2430}
.fdi-card{background:#fff;border-radius:20px;padding:1.3rem 1.2rem 1.1rem;width:100%;max-width:400px;max-height:100%;overflow:auto;box-shadow:0 10px 40px rgba(0,0,0,.3);text-align:center}
.fdi-card img{width:64px;height:64px;border-radius:14px}
.fdi-card h2{font-size:1.2rem;color:#1f4d36;margin:.5rem 0 .2rem}
.fdi-close{display:block;width:100%;margin-top:1rem;background:none;border:1px solid #e2e7e0;border-radius:12px;padding:.8rem;font:inherit;font-weight:600;cursor:pointer}`;
    document.head.appendChild(s);
  }

  // Pasos en una ventana sobre la página, con la flecha señalando el botón.
  function showGuide() {
    css();
    const p = plan();
    if (!p) return;
    close();
    const ov = document.createElement("div");
    ov.className = "fdi-ov"; ov.id = "fdi-ov";
    ov.innerHTML = `<div class="fdi-card" role="dialog" aria-modal="true"><img src="img/apple-touch-icon.png" alt=""><h2>${p.title}</h2>${guideHTML(p)}<button class="fdi-close" type="button">Cerrar</button></div>`;
    ov.onclick = (e) => { if (e.target === ov || e.target.closest(".fdi-close")) close(); };
    document.body.appendChild(ov);
    arrow(p.where);
  }
  function close() { document.getElementById("fdi-ov")?.remove(); document.querySelector(".fdi-arrow")?.remove(); }

  // El toque en "Instalar". Android: si Chrome todavía no avisó, se lo espera un momento; si no avisa, los pasos.
  async function install() {
    if (!deferred && android && !inApp && !installed) await new Promise((ok) => { const t = setTimeout(ok, 2500); listeners.add(function f() { if (deferred) { clearTimeout(t); listeners.delete(f); ok(); } }); });
    if (deferred) {
      const d = deferred; deferred = null;
      try { d.prompt(); const r = await d.userChoice; notify(); return r?.outcome === "accepted" ? "accepted" : "dismissed"; }
      catch (e) { console.warn(e); }
    }
    showGuide();
    return "guide";
  }

  window.FDInstall = {
    env: { ios, ipad, android, inApp, browser, brave, safariVersion, phoneOrTablet },
    standalone, plan, guideHTML, arrow, css, showGuide, close, install,
    canPrompt: () => !!deferred,
    installed: () => installed || standalone() || (() => { try { return localStorage.getItem("fd_inst_ok") === "1"; } catch { return false; } })(),
    onChange: (f) => listeners.add(f),
    chromeIntent, safariLink,
  };
})();
