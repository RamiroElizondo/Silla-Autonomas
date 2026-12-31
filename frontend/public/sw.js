/*
 * Service worker de Relajá: solo para las notificaciones push del aviso de
 * fin de sesión y de turno asignado. No cachea nada ni intercepta pedidos
 * (no hay handler de "fetch"), así que no puede dejar una versión vieja de
 * la página pegada.
 *
 * El mensaje lo arma el backend (PushService / push.util.ts):
 *   { titulo, cuerpo, url, etiqueta }
 */

self.addEventListener("install", () => {
  // Una versión nueva de este archivo toma el control sin esperar a que se
  // cierren todas las pestañas.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let mensaje = {};
  try {
    mensaje = event.data ? event.data.json() : {};
  } catch {
    mensaje = {};
  }
  const titulo = mensaje.titulo || "Relajá";
  // Chrome exige mostrar una notificación por cada push (userVisibleOnly):
  // aunque el mensaje venga roto, se muestra algo.
  event.waitUntil(
    self.registration.showNotification(titulo, {
      body: mensaje.cuerpo || "Abrí la página para ver tu turno.",
      tag: mensaje.etiqueta || "relaja",
      renotify: true,
      // Que no se vaya sola: el cliente tiene que verla al levantar el teléfono.
      requireInteraction: true,
      vibrate: [400, 200, 400, 200, 400],
      icon: "/iconos/icono-192.png",
      badge: "/iconos/badge-96.png",
      data: { url: urlPropia(mensaje.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const destino = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ventanas) => {
      const url = new URL(destino, self.location.origin);
      // Si la página del turno ya está abierta, se la trae al frente.
      for (const ventana of ventanas) {
        const abierta = new URL(ventana.url);
        if (abierta.pathname === url.pathname && "focus" in ventana) return ventana.focus();
      }
      return self.clients.openWindow(url.href);
    }),
  );
});

/** Solo rutas de este mismo sitio: nunca abrir un link de afuera. */
function urlPropia(url) {
  if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//")) return "/";
  return url;
}
