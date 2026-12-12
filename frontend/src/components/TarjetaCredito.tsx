"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, canjearCredito } from "@/lib/api";
import { recordarTurno } from "@/lib/sesionActiva";
import type { CreditoPublico } from "@/lib/tipos";

/**
 * Vale por el tiempo que quedó sin prestar. El botón es el que confirma que
 * el cliente sigue en el local: por eso no le preguntamos nada antes de
 * emitirlo — si ya se fue, no lo canjea y el vale vence solo.
 */
export function TarjetaCredito({
  credito,
  titulo = "Se cortó la luz",
  detalle,
}: {
  credito: CreditoPublico;
  titulo?: string;
  detalle?: string;
}) {
  const router = useRouter();
  const [canjeando, setCanjeando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const yaUsado = credito.estado !== "DISPONIBLE";

  async function reclamar() {
    setCanjeando(true);
    setError(null);
    try {
      const { turnoId } = await canjearCredito(credito.codigo);
      recordarTurno(turnoId);
      router.push(`/cola/${turnoId}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) {
        setError("Demasiados intentos. Probá de nuevo más tarde.");
      } else {
        setError(e instanceof Error ? e.message : "No se pudo reclamar el turno");
      }
      setCanjeando(false);
    }
  }

  return (
    <div className="mt-6 w-full rounded-2xl border border-borde bg-marfil p-6 text-center">
      <p className="text-[15px] font-medium">{titulo}</p>
      <p className="mt-2 text-sm text-tinta-muted">
        {detalle ??
          `No te cobramos de nuevo: te queda un vale por ${credito.duracionMin} minutos.`}
      </p>

      <p className="mt-5 text-xs uppercase tracking-[0.12em] text-tinta-muted">
        Tu código
      </p>
      <p className="mt-1 text-3xl font-medium tabular-nums">{credito.codigo}</p>

      {yaUsado ? (
        <p className="mt-4 text-sm text-tinta-suave">
          {credito.estado === "ANULADO"
            ? "Este vale fue anulado. Si creés que es un error, consultá en el local."
            : `Este vale ya fue ${credito.estado === "CANJEADO" ? "usado" : "vencido"}.`}
        </p>
      ) : (
        <>
          <button
            onClick={reclamar}
            disabled={canjeando}
            className="mt-5 w-full rounded-xl bg-brand-strong py-4 text-[15px] font-medium text-white transition hover:bg-brand-hover disabled:bg-brand-muted"
          >
            {canjeando ? "Reclamando…" : "Reclamar mi turno"}
          </button>
          {error && (
            <p className="mt-3 text-sm text-brand-ink">{error}</p>
          )}
          <p className="mt-3 text-xs text-arena">
            Anotá el código: si te vas, podés usarlo hasta el{" "}
            {new Date(credito.venceEn).toLocaleDateString("es-AR")}
          </p>
        </>
      )}
    </div>
  );
}
