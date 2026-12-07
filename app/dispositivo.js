/* Farmingdale – ¿celular o computadora? Se carga primero, en el <head> de index.html y de mensajes.html.
 * Desde un celular se usa SOLO la versión para el teléfono (mensajes.html); desde una PC (o tablet), SIEMPRE
 * la app completa (index.html). El "#…" de la dirección se conserva: ahí vienen los links de invitación
 * y de "olvidé mi contraseña", que cada página resuelve. */
(function () {
  const ua = navigator.userAgent || "";
  // Teléfono: lo dice el navegador (iPhone, Android con "Mobile"…) o es táctil con pantalla chica.
  const phone = /iPhone|iPod|Android.+Mobile|Windows Phone|Mobile.+Firefox|Opera Mini/i.test(ua)
    || (matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600);
  window.FD_IS_PHONE = phone;
  const inMobile = /\/mensajes\.html$/.test(location.pathname);
  // "Ver como" (Dirección abre la sesión de otro usuario) es de la app completa: no se toca.
  if (/ver-como=/.test(location.hash)) return;
  if (phone && !inMobile) location.replace("mensajes.html" + location.search + location.hash);
  else if (!phone && inMobile) location.replace("./" + location.search + location.hash);
})();
