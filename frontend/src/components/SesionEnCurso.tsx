import Link from "next/link";
import type { ReactNode } from "react";
import type { FaseTurno } from "@/lib/tipos";
import { formatearTimer } from "@/hooks/useEstadoSilla";
import { AvisoFaseSilla } from "./AvisoFaseSilla";
import { BarraProgreso } from "./BarraProgreso";

/**
 * Lo que ve el cliente mientras su sillón está encendido. Es el mismo bloque
 * para el pago directo (`/silla/[id]/exito`) y para quien entró por la cola
 * (`/cola/[turnoId]`): aviso de "encendido", reloj en tarjeta blanca y,
 * debajo, las indicaciones del control cuando corresponden.
 */
export function SesionEnCurso({
  sillaNombre,
  segundos,
  totalSegundos,
  fase,
  nota,
  hrefOtroTurno,
  mostrarEncendido = true,
  accion,
}: {
  sillaNombre: string | null | undefined;
  segundos: number | null;
  totalSegundos: number;
  fase: FaseTurno | null | undefined;
  /** Línea chica bajo la tarjeta (ej. tiempo devuelto por cortes). */
  nota?: string;
  /** Si viene, muestra el botón para reservar otro turno (acompañante). */
  hrefOtroTurno?: string;
  /** Línea "Tu sillón está encendido. Disfrutá." (la página puede ocultarla a los segundos). */
  mostrarEncendido?: boolean;
  /** Va debajo de "Reservar otro turno" (ej. el botón "Avisame cuando termine"). */
  accion?: ReactNode;
}) {
  return (
    <>
      {mostrarEncendido && (
        <p className="mt-3 text-lg font-medium text-tinta">
          {sillaNombre ?? "Tu sillón"} está encendido. Disfrutá.
        </p>
      )}
      <div
        className={`${mostrarEncendido ? "mt-6" : ""} w-full rounded-2xl border border-borde bg-marfil p-7 text-center`}
      >
        <p className="text-[13px] text-tinta-muted">Tiempo restante</p>
        <p className="mt-2 text-[52px] font-medium leading-none tabular-nums">
          {formatearTimer(segundos)}
        </p>
        {totalSegundos > 0 && (
          <div className="mt-5">
            <BarraProgreso restante={segundos} totalSegundos={totalSegundos} />
          </div>
        )}
      </div>
      {nota && <p className="mt-3 text-xs text-tinta-muted">{nota}</p>}
      {hrefOtroTurno && (
        <Link
          href={hrefOtroTurno}
          className="mt-4 block w-full rounded-xl border border-brand-strong py-3.5 text-center text-[15px] font-medium text-brand-strong transition hover:bg-brand-soft"
        >
          ¿Venís acompañado? Reservar otro turno
        </Link>
      )}
      {accion}
      <AvisoFaseSilla fase={fase} />
    </>
  );
}
