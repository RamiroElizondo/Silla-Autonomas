"use client";

import { RefObject, useEffect, useLayoutEffect, useState } from "react";

export interface PosicionPanel {
  top: number;
  left: number;
  width: number;
}

/**
 * Ubica un panel flotante (calendario, desplegable) pegado a su botón, con
 * `position: fixed` dentro de un portal: así no lo recorta el
 * `overflow-hidden` de las tarjetas y no empuja el contenido. Va debajo del
 * botón, o arriba si abajo no entra, y nunca se sale de la pantalla. Se
 * reubica con el scroll, el resize y cuando cambia el alto del panel.
 *
 * También cierra el panel al tocar afuera (de botón y panel) o con Escape.
 *
 * `ancho`: "ancla" = el ancho del botón; un número = ese ancho fijo.
 * `anchoMinimo`: con "ancla", el panel nunca es más angosto que esto (en el
 * celular los botones son angostos y las opciones quedarían en dos líneas).
 */
export function usePanelFlotante({
  abierto,
  ancla,
  panel,
  onCerrar,
  ancho = "ancla",
  anchoMinimo = 0,
}: {
  abierto: boolean;
  ancla: RefObject<HTMLElement | null>;
  panel: RefObject<HTMLElement | null>;
  onCerrar: () => void;
  ancho?: "ancla" | number;
  anchoMinimo?: number;
}): PosicionPanel | null {
  const [pos, setPos] = useState<PosicionPanel | null>(null);

  useLayoutEffect(() => {
    if (!abierto) {
      setPos(null);
      return;
    }
    const ubicar = () => {
      const boton = ancla.current?.getBoundingClientRect();
      if (!boton) return;
      const margen = 12;
      const deseado = ancho === "ancla" ? Math.max(boton.width, anchoMinimo) : ancho;
      const width = Math.min(deseado, window.innerWidth - margen * 2);
      const alto = panel.current?.offsetHeight ?? 300;
      // Si el panel es más ancho que el botón y no entra hacia la derecha,
      // se alinea por el borde derecho del botón.
      const left =
        boton.left + width > window.innerWidth - margen
          ? Math.max(margen, boton.right - width)
          : Math.max(margen, boton.left);
      const abajo = boton.bottom + 6;
      const entraAbajo = abajo + alto <= window.innerHeight - margen;
      const arriba = boton.top - 6 - alto;
      setPos({ top: entraAbajo || arriba < margen ? abajo : arriba, left, width });
    };
    ubicar();
    window.addEventListener("scroll", ubicar, true);
    window.addEventListener("resize", ubicar);
    const obs = new ResizeObserver(ubicar);
    if (panel.current) obs.observe(panel.current);
    return () => {
      window.removeEventListener("scroll", ubicar, true);
      window.removeEventListener("resize", ubicar);
      obs.disconnect();
    };
  }, [abierto, ancla, panel, ancho, anchoMinimo]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ancla.current?.contains(t) || panel.current?.contains(t)) return;
      onCerrar();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", escape);
    };
  }, [abierto, ancla, panel, onCerrar]);

  return pos;
}

/** Estilo inline del panel según la posición calculada (oculto hasta tenerla). */
export function estiloPanel(pos: PosicionPanel | null): React.CSSProperties {
  return {
    position: "fixed",
    top: pos?.top ?? -9999,
    left: pos?.left ?? 0,
    width: pos?.width,
    visibility: pos ? "visible" : "hidden",
  };
}

/** Clases comunes de los paneles flotantes del panel admin. */
export const CLASE_PANEL_FLOTANTE =
  "z-40 rounded-2xl border border-borde bg-marfil shadow-[0_12px_32px_-12px_rgba(46,43,38,0.28)]";
