"use client";

import { useAudioDesbloqueado } from "@/hooks/useAvisoFinSesion";
import { usePush } from "@/hooks/usePush";
import { desbloquearAudio } from "@/lib/audioAviso";
import type { DestinoPush } from "@/lib/push";

/**
 * Va debajo del reloj mientras dura el masaje.
 *
 * - Sin sonido habilitado en esta pestaña (recargó, o Mercado Pago lo
 *   devolvió a otra): botón "Avisame cuando termine", que con el mismo toque
 *   habilita el sonido y, si se puede, pide el permiso de notificaciones.
 * - Con sonido (tocó "Ya estoy, confirmar"): le recuerda que deje la página
 *   abierta y, si el push está disponible y no lo activó, ofrece sumarlo.
 *
 * En iPhone sin la página agregada a inicio no se ofrece el push (no hay):
 * a esa altura ya está en el sillón, no es momento de explicarle cómo
 * instalarla. Eso se ofrece en la landing, antes de pagar.
 */
export function AvisoSonidoFin({ destino }: { destino?: DestinoPush | null }) {
  const sonidoHabilitado = useAudioDesbloqueado();
  const { estado, activando, activar } = usePush(destino);
  const pushActivo = estado === "activo";

  function alTocarAvisame() {
    // Sincrónico y primero: Safari solo cuenta el toque como gesto en el
    // mismo handler (ver lib/audioAviso.ts).
    desbloquearAudio();
    if (estado === "disponible") void activar();
  }

  if (!sonidoHabilitado) {
    return (
      <div className="mt-3 w-full">
        <button
          type="button"
          onClick={alTocarAvisame}
          className="w-full rounded-xl bg-brand-strong py-3.5 text-[15px] font-medium text-white transition hover:bg-brand-hover"
        >
          Avisame cuando termine
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3 w-full">
      <p className="rounded-xl bg-panal px-4 py-3.5 text-center text-[13px] text-tinta-suave">
        {pushActivo
          ? "Te avisamos con un sonido y una notificación cuando termine. Dejá esta página abierta."
          : "Te avisamos con un sonido cuando termine. Dejá esta página abierta."}
      </p>
      {estado === "disponible" && (
        <button
          type="button"
          onClick={() => void activar()}
          disabled={activando}
          className="mt-2 w-full rounded-xl border border-brand-borde bg-marfil py-3 text-[14px] font-medium text-brand-ink transition hover:bg-brand-soft disabled:opacity-60"
        >
          {activando ? "Activando…" : "Avisarme también con una notificación"}
        </button>
      )}
    </div>
  );
}
