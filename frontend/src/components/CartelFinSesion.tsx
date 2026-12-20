import type { FaseTurno } from "@/lib/tipos";
import { BotonControl } from "./BotonControl";

/**
 * Cartel grande que tapa la pantalla cuando termina el masaje (paso a
 * SALIDA). Acompaña al sonido y la vibración de useAvisoFinSesion: el
 * cliente que levanta el teléfono tiene que entender de un vistazo qué
 * hacer.
 *
 * La salida tiene dos tramos (ver AvisoFaseSilla): en PAUSA el sillón está
 * apagado unos segundos y apretar START no hace nada todavía; en RETORNO
 * vuelve la corriente y ahí sí hay que apretarlo dos veces. Por eso el
 * detalle cambia según la fase, para que no lo aprieten antes de tiempo.
 */
export function CartelFinSesion({
  fase,
  segundosSalida,
  onCerrar,
}: {
  fase: FaseTurno | null | undefined;
  segundosSalida: number | null;
  onCerrar: () => void;
}) {
  const enPausa = fase === "PAUSA";

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="cartel-fin-titulo"
      aria-describedby="cartel-fin-detalle"
      className="fixed inset-0 z-50 flex items-center justify-center bg-tinta/60 px-6"
    >
      <div className="w-full max-w-sm rounded-2xl border border-brand bg-brand-soft p-7 text-center text-brand-ink shadow-xl">
        <p className="text-xs uppercase tracking-[0.12em]">Terminó tu masaje</p>
        <h2 id="cartel-fin-titulo" className="mt-2 text-[26px] font-medium leading-tight">
          Apretá START dos veces
        </h2>

        <div className="relative mx-auto mt-6 w-fit">
          <BotonControl tipo="start" tamano={120} />
          <span className="absolute -right-3 -top-3 rounded-full bg-brand-strong px-2.5 py-1 text-sm font-medium text-white">
            ×2
          </span>
        </div>

        <p id="cartel-fin-detalle" className="mt-6 text-[15px] leading-snug">
          {enPausa
            ? "Quedate sentado: el sillón se vuelve a encender en unos segundos. Ahí apretá START dos veces para que se levante."
            : "El sillón vuelve a la posición normal y te podés bajar."}
        </p>
        {enPausa && segundosSalida !== null && (
          <p className="mt-3 text-[32px] font-medium leading-none tabular-nums">
            {segundosSalida}s
          </p>
        )}

        <button
          type="button"
          onClick={onCerrar}
          className="mt-6 w-full rounded-xl bg-brand-strong py-4 text-[15px] font-medium text-white transition hover:bg-brand-hover"
        >
          Entendido
        </button>
      </div>
    </div>
  );
}
