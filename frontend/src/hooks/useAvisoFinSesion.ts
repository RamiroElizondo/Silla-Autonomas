"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { audioDesbloqueado, reproducirAvisoFin, suscribirAudio } from "@/lib/audioAviso";
import { debeAvisarFin, PATRON_VIBRACION_FIN } from "@/lib/avisoFin";
import type { EstadoSesion } from "@/lib/tipos";

/**
 * Avisa al cliente que terminó su masaje: al pasar la sesión a SALIDA (una
 * sola vez por sesión) suena el aviso, vibra (Android) y devuelve
 * `cartelVisible` para que la página muestre el cartel grande. El cartel se
 * va solo cuando la sesión sale de SALIDA, o al cerrarlo.
 *
 * El sonido solo sale si antes hubo un toque que desbloqueó el audio (ver
 * lib/audioAviso.ts); la vibración y el cartel no dependen de eso.
 *
 * Recibe solo id + estado para servir a las dos vistas: la sesión del pago
 * directo (/silla/[id]/exito) y el turno de la cola (/cola/[turnoId]), que
 * pasa su `sesionEstado`.
 */
export function useAvisoFinSesion(
  sesion: { id: string; estado: EstadoSesion | null } | null,
) {
  const [cartelVisible, setCartelVisible] = useState(false);
  const anteriorRef = useRef<{ id: string; estado: EstadoSesion } | null>(null);
  const avisadasRef = useRef(new Set<string>());

  const id = sesion?.id ?? null;
  const estado = sesion?.estado ?? null;

  useEffect(() => {
    if (!id || !estado) return;
    const anterior = anteriorRef.current?.id === id ? anteriorRef.current.estado : null;
    anteriorRef.current = { id, estado };
    if (!debeAvisarFin({ anterior, actual: estado, yaAvisada: avisadasRef.current.has(id) })) {
      return;
    }
    avisadasRef.current.add(id);
    setCartelVisible(true);
    void reproducirAvisoFin();
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(PATRON_VIBRACION_FIN);
      } catch {
        // sin permiso de vibración: alcanza con el cartel
      }
    }
  }, [id, estado]);

  useEffect(() => {
    if (estado !== "SALIDA") setCartelVisible(false);
  }, [estado]);

  const cerrarCartel = useCallback(() => setCartelVisible(false), []);

  return { cartelVisible, cerrarCartel };
}

/** Si el cliente ya habilitó el sonido en esta pestaña (para ocultar el botón "Avisame"). */
export function useAudioDesbloqueado(): boolean {
  return useSyncExternalStore(suscribirAudio, audioDesbloqueado, () => false);
}
