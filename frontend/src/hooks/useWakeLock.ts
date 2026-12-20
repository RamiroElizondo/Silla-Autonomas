"use client";

import { useEffect } from "react";

/**
 * Mantiene la pantalla del teléfono encendida mientras `activo` sea true
 * (Screen Wake Lock API). Si el teléfono se bloquea, la pestaña queda oculta,
 * el sondeo se pausa y el aviso de fin no llega: por eso la página de la
 * sesión lo pide durante GRACIA, MASAJE y SALIDA (ver
 * `mantenerPantallaEncendida` en lib/avisoFin.ts).
 *
 * El navegador suelta el lock solo cuando la pestaña se oculta; al volver a
 * estar visible se pide de nuevo. Si el navegador no lo soporta (o lo
 * rechaza, p. ej. con ahorro de batería), no hace nada.
 */
export function useWakeLock(activo: boolean) {
  useEffect(() => {
    if (!activo) return;
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;

    let vigente = true;
    let pidiendo = false;
    let sentinel: WakeLockSentinel | null = null;

    async function pedir() {
      if (!vigente || pidiendo) return;
      if (document.visibilityState !== "visible") return;
      if (sentinel && !sentinel.released) return;
      pidiendo = true;
      try {
        const nuevo = await navigator.wakeLock.request("screen");
        if (!vigente) {
          void nuevo.release().catch(() => {});
          return;
        }
        sentinel = nuevo;
      } catch {
        // Rechazado (batería baja, política del navegador): seguimos sin él.
      } finally {
        pidiendo = false;
      }
    }

    function alCambiarVisibilidad() {
      if (document.visibilityState === "visible") void pedir();
    }

    void pedir();
    document.addEventListener("visibilitychange", alCambiarVisibilidad);

    return () => {
      vigente = false;
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
      if (sentinel && !sentinel.released) void sentinel.release().catch(() => {});
      sentinel = null;
    };
  }, [activo]);
}
