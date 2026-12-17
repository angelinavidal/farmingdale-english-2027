/* Farmingdale – ¿celular o computadora? Se carga primero, en el <head> de index.html y de mensajes.html.
 * Desde un celular se entra a la versión para el teléfono (mensajes.html), y las demás secciones se abren desde
 * su menú; desde una PC (o tablet), SIEMPRE la app completa (index.html). El "#…" de la dirección se conserva: ahí vienen los links de invitación
 * y de "olvidé mi contraseña", que cada página resuelve. */
(function () {
  const ua = navigator.userAgent || "";
  // Teléfono: lo dice el navegador (iPhone, Android con "Mobile"…) o es táctil con pantalla chica.
  const phone = /iPhone|iPod|Android.+Mobile|Windows Phone|Mobile.+Firefox|Opera Mini/i.test(ua)
    || (matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600);
  window.FD_IS_PHONE = phone;
  const inMobile = /\/mensajes(\.html)?$/.test(location.pathname);
  // "Ver como" (Dirección abre la sesión de otro usuario): en un teléfono (o simulando uno) se ve la versión
  // para el celular, igual que la ve esa persona; en la computadora, la app completa.
  if (/ver-como=/.test(location.hash)) {
    if (phone && !inMobile) location.replace("mensajes.html" + location.hash);
    return;
  }
  // Desde Mensajes en el celular se puede abrir otra sección de la app completa (?seccion=...).
  const section = new URLSearchParams(location.search).has("seccion");
  if (phone && !inMobile && !section) location.replace("mensajes.html" + location.search + location.hash);
  else if (!phone && inMobile) location.replace("./" + location.search + location.hash);
})();
