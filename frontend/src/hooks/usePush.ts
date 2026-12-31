"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  activarPush,
  type DestinoPush,
  enviarSuscripcion,
  type EstadoPush,
  prepararPush,
  suscripcionActual,
} from "@/lib/push";

/**
 * Estado del aviso por notificación push y la acción para activarlo.
 *
 * Con `destino` (página de la sesión o del turno): si el navegador ya tenía
 * permiso y suscripción (los dio en la landing, antes de pagar), se asocia
 * sola a esta sesión o turno al montar, sin preguntar nada. El backend
 * reemplaza la suscripción si ya estaba, así que repetirlo no duplica.
 *
 * Sin `destino` (landing, antes de pagar): solo activa; la suscripción viaja
 * con el checkout (ver `suscripcionActual` en lib/push.ts).
 *
 * `estado` arranca en null mientras se prepara: no mostrar nada todavía.
 */
export function usePush(destino?: DestinoPush | null) {
  const [estado, setEstado] = useState<EstadoPush | null>(null);
  const [activando, setActivando] = useState(false);
  const clave = destino ? ("sesionId" in destino ? `s:${destino.sesionId}` : `t:${destino.turnoId}`) : null;
  const destinoRef = useRef(destino);
  destinoRef.current = destino;
  const asociadaRef = useRef<string | null>(null);

  useEffect(() => {
    let vigente = true;
    prepararPush().then((e) => {
      if (vigente) setEstado(e);
    });
    return () => {
      vigente = false;
    };
  }, []);

  useEffect(() => {
    if (estado !== "activo" || !clave || asociadaRef.current === clave) return;
    asociadaRef.current = clave;
    void suscripcionActual().then((sub) => {
      const d = destinoRef.current;
      if (sub && d) void enviarSuscripcion(d, sub);
    });
  }, [estado, clave]);

  /** Llamar desde el handler de un toque (el permiso lo exige). */
  const activar = useCallback(async () => {
    setActivando(true);
    try {
      const sub = await activarPush();
      if (!sub) {
        setEstado(typeof Notification !== "undefined" && Notification.permission === "denied" ? "bloqueado" : "disponible");
        return false;
      }
      const d = destinoRef.current;
      if (d) {
        const clave = "sesionId" in d ? `s:${d.sesionId}` : `t:${d.turnoId}`;
        asociadaRef.current = clave;
        await enviarSuscripcion(d, sub);
      }
      setEstado("activo");
      return true;
    } finally {
      setActivando(false);
    }
  }, []);

  return { estado, activando, activar };
}
