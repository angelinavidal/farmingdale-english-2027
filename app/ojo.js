/* Farmingdale – botón "ojo" en cada campo de contraseña: tocarlo muestra lo que se escribe, tocarlo otra vez lo oculta.
 * Se aplica solo a todos los <input type="password"> de la página, también a los que aparezcan después.
 * Lo cargan index.html y mensajes.html. Al enviar el formulario la clave vuelve a ocultarse. */
"use strict";
(function () {
  const EYE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
  const EYE_OFF = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-2.8 3.7M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/></svg>`;

  const css = document.createElement("style");
  css.textContent = `
.pw-wrap{position:relative;display:block;margin-top:.3rem}
.pw-wrap>input{display:block;width:100%;margin:0!important;padding-right:2.8rem!important}
.pw-eye{position:absolute;right:.2rem;top:50%;transform:translateY(-50%);width:2.4rem;height:2.4rem;border:0;background:none;padding:0;margin:0;display:grid;place-items:center;color:#6b7686;cursor:pointer;border-radius:8px;-webkit-tap-highlight-color:transparent}
.pw-eye:hover,.pw-eye:focus-visible{color:#0F766E;background:rgba(15,118,110,.08);outline:none}
.pw-eye svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}`;
  document.head.appendChild(css);

  function setShown(input, btn, shown) {
    input.type = shown ? "text" : "password";
    btn.innerHTML = shown ? EYE_OFF : EYE;
    btn.setAttribute("aria-label", shown ? "Ocultar contraseña" : "Mostrar contraseña");
    btn.title = btn.getAttribute("aria-label");
    btn.setAttribute("aria-pressed", String(shown));
  }
  function enhance(input) {
    if (input.dataset.pwEye) return;
    input.dataset.pwEye = "1";
    const wrap = document.createElement("span");
    wrap.className = "pw-wrap";
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "pw-eye";
    wrap.appendChild(btn);
    setShown(input, btn, false);
    // Que tocar el ojo no le saque el foco al campo (el teclado del celular no se cierra).
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      const shown = input.type === "password";
      const { selectionStart: a, selectionEnd: b } = input;
      setShown(input, btn, shown);
      if (document.activeElement === input) try { input.setSelectionRange(a, b); } catch { /* */ }
    });
    input.form?.addEventListener("submit", () => setShown(input, btn, false));
  }
  const scan = (root) => root.querySelectorAll?.('input[type="password"]').forEach(enhance);
  const start = () => {
    scan(document);
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.nodeType !== 1) return;
      if (n.matches?.('input[type="password"]')) enhance(n); else scan(n);
    }))).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
