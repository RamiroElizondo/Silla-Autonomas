"use client";

import { useCallback, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CLASE_PANEL_FLOTANTE,
  estiloPanel,
  usePanelFlotante,
} from "@/hooks/usePanelFlotante";

export interface OpcionDesplegable<T extends string> {
  valor: T;
  texto: string;
}

/**
 * Select con el estilo del panel (el <select> nativo se dibuja distinto en
 * cada sistema y su lista no se puede estilar). Lista flotante, con teclado:
 * ↑/↓ para moverse, Enter o Espacio para elegir, Escape para cerrar, y las
 * flechas con el botón cerrado también lo abren.
 */
export function Desplegable<T extends string>({
  etiqueta,
  valor,
  opciones,
  onCambiar,
}: {
  etiqueta: string;
  valor: T;
  opciones: OpcionDesplegable<T>[];
  onCambiar: (valor: T) => void;
}) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  const [activa, setActiva] = useState(0);
  const boton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLUListElement>(null);

  const cerrar = useCallback(() => setAbierto(false), []);
  const pos = usePanelFlotante({
    abierto,
    ancla: boton,
    panel,
    onCerrar: cerrar,
    anchoMinimo: 224,
  });

  const indiceActual = Math.max(0, opciones.findIndex((o) => o.valor === valor));
  const actual = opciones[indiceActual];

  function abrir() {
    setActiva(indiceActual);
    setAbierto(true);
  }

  function elegir(i: number) {
    onCambiar(opciones[i].valor);
    setAbierto(false);
    boton.current?.focus();
  }

  function teclado(e: React.KeyboardEvent) {
    if (!abierto) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        abrir();
      }
      return;
    }
    const ultima = opciones.length - 1;
    const mover: Record<string, () => number> = {
      ArrowDown: () => Math.min(ultima, activa + 1),
      ArrowUp: () => Math.max(0, activa - 1),
      Home: () => 0,
      End: () => ultima,
    };
    if (mover[e.key]) {
      e.preventDefault();
      setActiva(mover[e.key]());
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      elegir(activa);
    } else if (e.key === "Tab") {
      setAbierto(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span id={`${id}-etiqueta`} className="text-xs text-tinta-muted">
        {etiqueta}
      </span>
      <button
        ref={boton}
        type="button"
        onClick={() => (abierto ? setAbierto(false) : abrir())}
        onKeyDown={teclado}
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-labelledby={`${id}-etiqueta ${id}-valor`}
        aria-activedescendant={abierto ? `${id}-op-${activa}` : undefined}
        className={`flex w-full min-w-0 items-center gap-2 rounded-xl border bg-crema px-3 py-2 text-left text-base transition sm:text-sm ${
          abierto ? "border-borde-fuerte" : "border-borde hover:border-borde-fuerte"
        }`}
      >
        <span id={`${id}-valor`} className="flex-1 truncate">
          {actual?.texto}
        </span>
        <span
          aria-hidden="true"
          className={`shrink-0 text-tinta-muted transition-transform ${abierto ? "rotate-180" : ""}`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
            <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>

      {abierto &&
        createPortal(
          <ul
            ref={panel}
            role="listbox"
            aria-labelledby={`${id}-etiqueta`}
            style={estiloPanel(pos)}
            className={`${CLASE_PANEL_FLOTANTE} max-h-[22rem] overflow-y-auto p-1.5`}
          >
            {opciones.map((o, i) => {
              const elegida = o.valor === valor;
              return (
                <li
                  key={o.valor}
                  id={`${id}-op-${i}`}
                  role="option"
                  aria-selected={elegida}
                  onMouseEnter={() => setActiva(i)}
                  onMouseDown={(e) => e.preventDefault()} // no robarle el foco al botón
                  onClick={() => elegir(i)}
                  className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] px-3 py-2 text-base sm:min-h-9 sm:text-sm ${
                    elegida
                      ? "bg-brand-soft font-medium text-brand-ink"
                      : i === activa
                        ? "bg-panal text-tinta"
                        : "text-tinta-suave"
                  }`}
                >
                  <span className="flex-1 whitespace-nowrap">{o.texto}</span>
                  {elegida && (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </div>
  );
}
