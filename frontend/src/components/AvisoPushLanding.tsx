"use client";

import { usePush } from "@/hooks/usePush";

function Campana() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path
        d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20.5a2 2 0 0 0 4 0"
        stroke="#6E6759"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Aviso de fin de sesión en la landing, justo debajo del botón de pagar: es
 * el momento en que el cliente todavía está parado, con el teléfono en la
 * mano y prestando atención. Después ya se está acostando.
 *
 * El permiso de notificaciones sale recién al tocar el botón, nunca solo.
 * La suscripción no se manda acá: viaja con el checkout (ver `pagar` en la
 * landing y `suscripcionActual` en lib/push.ts).
 */
export function AvisoPushLanding() {
  const { estado, activando, activar } = usePush();

  return (
    <div className="mt-5 rounded-xl bg-panal px-4 py-3.5 text-[13px] text-tinta-suave">
      <div className="flex items-center gap-3">
        <Campana />
        <span>
          {estado === "activo"
            ? "Te avisamos con una notificación cuando termine, aunque bloquees el teléfono."
            : "Dejá esta página abierta: te avisamos cuando termine"}
        </span>
      </div>

      {estado === "disponible" && (
        <button
          type="button"
          onClick={() => void activar()}
          disabled={activando}
          className="mt-3 w-full rounded-xl border border-brand-borde bg-marfil py-3 text-[14px] font-medium text-brand-ink transition hover:bg-brand-soft disabled:opacity-60"
        >
          {activando ? "Activando…" : "Avisarme también con una notificación"}
        </button>
      )}

      {estado === "ios-sin-instalar" && (
        <p className="mt-2.5 border-t border-borde pt-2.5 text-[12px] leading-snug text-tinta-muted">
          ¿Querés el aviso con el teléfono bloqueado? En iPhone, tocá Compartir y
          después &quot;Agregar a inicio&quot;. Abrí Relajá desde ese ícono y activalo antes
          de pagar.
        </p>
      )}

      {estado === "bloqueado" && (
        <p className="mt-2.5 text-[12px] leading-snug text-tinta-muted">
          Las notificaciones de esta página están bloqueadas en tu teléfono. Te avisamos
          con un sonido si dejás la página abierta.
        </p>
      )}
    </div>
  );
}
