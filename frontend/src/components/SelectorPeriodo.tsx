"use client";

import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CLASE_PANEL_FLOTANTE,
  estiloPanel,
  usePanelFlotante,
} from "@/hooks/usePanelFlotante";
import {
  celdasDelMes,
  fechaLarga,
  hoyEnLocal,
  partes,
  sumarMeses,
  textoRango,
  tituloMes,
} from "@/lib/fechas";

const DIAS_SEMANA = ["L", "M", "M", "J", "V", "S", "D"];
const NOMBRES_DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

interface Rango {
  desde?: string;
  hasta?: string;
}

/**
 * Selector de período (desde–hasta) con el estilo del panel, en lugar de los
 * <input type="date"> del navegador, que en cada sistema se ven distinto.
 * Flota por encima del contenido (no empuja la tabla hacia abajo). Se
 * renderiza en un portal con `position: fixed` porque la tarjeta que lo
 * contiene tiene `overflow-hidden` y lo recortaría; se ubica debajo del
 * botón, o arriba si abajo no entra, y nunca se sale de la pantalla.
 *
 * Se elige tocando el primer día y después el último; recién ahí se aplica.
 * "Listo" con un solo día elegido filtra desde ese día en adelante.
 */
export function SelectorPeriodo({
  desde,
  hasta,
  onCambiar,
  abiertoAlInicio = false,
}: {
  desde?: string;
  hasta?: string;
  onCambiar: (rango: Rango) => void;
  abiertoAlInicio?: boolean;
}) {
  const hoy = hoyEnLocal();
  const anioActual = partes(hoy).anio;
  const [abierto, setAbierto] = useState(abiertoAlInicio);
  const [borrador, setBorrador] = useState<Rango>({ desde, hasta });
  const [hover, setHover] = useState<string | null>(null);
  const [vista, setVista] = useState(() => {
    const { anio, mes0 } = partes(hasta ?? desde ?? hoy);
    return { anio, mes0 };
  });
  const raiz = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cerrar = useCallback(() => setAbierto(false), []);
  const pos = usePanelFlotante({ abierto, ancla: raiz, panel, onCerrar: cerrar, ancho: 320 });

  // Al abrir, el borrador arranca de lo que está aplicado.
  function abrir() {
    setBorrador({ desde, hasta });
    const { anio, mes0 } = partes(hasta ?? desde ?? hoy);
    setVista({ anio, mes0 });
    setAbierto(true);
  }

  function elegir(dia: string) {
    if (!borrador.desde || borrador.hasta || dia < borrador.desde) {
      setBorrador({ desde: dia });
      return;
    }
    const rango = { desde: borrador.desde, hasta: dia };
    setBorrador(rango);
    onCambiar(rango);
    setAbierto(false);
  }

  function listo() {
    onCambiar(borrador);
    setAbierto(false);
  }

  // Mientras se elige el último día, el hover (escritorio) muestra cómo queda.
  const inicio = borrador.desde;
  const fin =
    borrador.hasta ?? (inicio && hover && hover >= inicio ? hover : undefined);

  const celdas = celdasDelMes(vista.anio, vista.mes0);
  const mesActual = partes(hoy);
  const esMesActual = vista.anio === mesActual.anio && vista.mes0 === mesActual.mes0;
  const texto = textoRango(desde, hasta, anioActual);

  const ayuda = !borrador.desde
    ? "Tocá el primer día"
    : borrador.hasta
      ? "Tocá otro día para empezar de nuevo"
      : "Ahora tocá el último día";

  return (
    <div ref={raiz} className="sm:max-w-[20rem]">
      <button
        type="button"
        onClick={() => (abierto ? setAbierto(false) : abrir())}
        aria-expanded={abierto}
        className={`flex w-full items-center gap-2.5 rounded-xl border bg-crema px-3 py-2 text-left text-base transition sm:text-sm ${
          abierto ? "border-borde-fuerte" : "border-borde hover:border-borde-fuerte"
        }`}
      >
        <IconoCalendario />
        <span className={`flex-1 truncate ${texto ? "text-tinta" : "text-arena"}`}>
          {texto ?? "Elegí los días"}
        </span>
        <span
          aria-hidden="true"
          className={`text-tinta-muted transition-transform ${abierto ? "rotate-180" : ""}`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
            <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>

      {abierto &&
        createPortal(
        <div
          ref={panel}
          role="dialog"
          aria-label="Elegir período"
          style={estiloPanel(pos)}
          className={`${CLASE_PANEL_FLOTANTE} p-3`}
        >
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setVista((v) => sumarMeses(v.anio, v.mes0, -1))}
              aria-label="Mes anterior"
              className="flex h-9 w-9 items-center justify-center rounded-full text-tinta-suave transition hover:bg-panal"
            >
              <Flecha direccion="izq" />
            </button>
            <p className="text-sm font-medium" aria-live="polite">
              {tituloMes(vista.anio, vista.mes0)}
            </p>
            <button
              type="button"
              onClick={() => setVista((v) => sumarMeses(v.anio, v.mes0, 1))}
              disabled={esMesActual}
              aria-label="Mes siguiente"
              className="flex h-9 w-9 items-center justify-center rounded-full text-tinta-suave transition hover:bg-panal disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <Flecha direccion="der" />
            </button>
          </div>

          <div className="mt-2 grid grid-cols-7 text-center text-xs text-tinta-muted">
            {DIAS_SEMANA.map((d, i) => (
              <abbr key={i} title={NOMBRES_DIAS[i]} className="py-1 no-underline">
                {d}
              </abbr>
            ))}
          </div>

          <div
            className="grid grid-cols-7 gap-y-1"
            onMouseLeave={() => setHover(null)}
          >
            {celdas.map((dia, i) => {
              if (!dia) return <span key={i} />;
              const col = i % 7;
              const futuro = dia > hoy;
              const esInicio = dia === inicio;
              const esFin = dia === fin;
              const dentro = !!(inicio && fin && dia > inicio && dia < fin);
              const tramo = dentro || (inicio && fin && inicio !== fin && (esInicio || esFin));
              // La franja del rango: redondeada en las puntas y en los bordes de la semana.
              const franja = tramo
                ? [
                    "bg-brand-soft",
                    esInicio || col === 0 ? "rounded-l-full" : "",
                    esFin || col === 6 ? "rounded-r-full" : "",
                  ].join(" ")
                : "";
              const punta = esInicio || esFin;
              return (
                <div key={dia} className={franja}>
                  <button
                    type="button"
                    disabled={futuro}
                    onClick={() => elegir(dia)}
                    onMouseEnter={() => setHover(dia)}
                    aria-label={fechaLarga(dia)}
                    aria-pressed={punta || dentro}
                    aria-current={dia === hoy ? "date" : undefined}
                    className={`relative mx-auto flex h-9 w-9 items-center justify-center rounded-full text-[13px] tabular-nums transition ${
                      punta
                        ? "bg-brand-strong font-medium text-white"
                        : futuro
                          ? "cursor-default text-arena/50"
                          : dentro
                            ? "text-brand-ink hover:bg-brand-borde/60"
                            : "text-tinta hover:bg-panal"
                    }`}
                  >
                    {partes(dia).dia}
                    {dia === hoy && !punta && (
                      <span className="absolute bottom-1 h-1 w-1 rounded-full bg-brand" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between gap-3 border-t border-borde-suave pt-3">
            <p className="text-xs text-tinta-muted">{ayuda}</p>
            <button
              type="button"
              onClick={listo}
              className="inline-flex min-h-9 items-center rounded-[10px] px-3 text-[13px] font-medium text-brand-ink transition hover:bg-brand-soft"
            >
              Listo
            </button>
          </div>
        </div>,
          document.body,
        )}
    </div>
  );
}

function IconoCalendario() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0 text-tinta-muted">
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function Flecha({ direccion }: { direccion: "izq" | "der" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d={direccion === "izq" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
