"use client";

import { useAudioDesbloqueado } from "@/hooks/useAvisoFinSesion";
import { desbloquearAudio } from "@/lib/audioAviso";

/**
 * Va debajo del reloj mientras dura el masaje. Si el cliente ya habilitó el
 * sonido en esta pestaña (tocó "Ya estoy, confirmar"), solo le recuerda que
 * deje la página abierta; si no (recargó, o Mercado Pago lo devolvió a otra
 * pestaña), ofrece el botón que lo habilita con un toque.
 */
export function AvisoSonidoFin() {
  const sonidoHabilitado = useAudioDesbloqueado();

  return (
    <div className="mt-3 w-full">
      {sonidoHabilitado ? (
        <p className="rounded-xl bg-panal px-4 py-3.5 text-center text-[13px] text-tinta-suave">
          Te avisamos con un sonido cuando termine. Dejá esta página abierta.
        </p>
      ) : (
        <button
          type="button"
          onClick={desbloquearAudio}
          className="w-full rounded-xl bg-brand-strong py-3.5 text-[15px] font-medium text-white transition hover:bg-brand-hover"
        >
          Avisame cuando termine
        </button>
      )}
    </div>
  );
}
