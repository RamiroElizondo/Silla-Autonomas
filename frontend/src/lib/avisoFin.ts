/**
 * Lógica pura del aviso de fin de sesión (Etapa 1: Wake Lock, sonido y
 * vibración), sin React ni DOM, para testearla con Vitest igual que
 * `polling.ts`. La usan `useWakeLock` y `useAvisoFinSesion` desde la página
 * de la sesión (`/silla/[id]/exito`).
 */
import type { EstadoSesion, EstadoTurno } from "./tipos";

/**
 * Mientras el sillón está encendido para este cliente (gracia esperando
 * START, masaje, o la salida con pausa + retorno) la pantalla no se tiene
 * que apagar: si se bloquea el teléfono, la pestaña queda oculta, el sondeo
 * se pausa y el aviso de fin no llega nunca. ACTIVA cubre GRACIA y MASAJE
 * (también con un corte de luz en curso: conviene que vea cuándo vuelve).
 * En COMPLETADA, CANCELADA o antes de confirmar, se suelta.
 */
export function mantenerPantallaEncendida(estado: EstadoSesion | null | undefined): boolean {
  return estado === "ACTIVA" || estado === "SALIDA";
}

/**
 * Lo mismo para quien vino por la cola (/cola/[turnoId]): además de mientras
 * usa el sillón, la pantalla se mantiene encendida mientras espera su turno
 * (EN_COLA) y mientras tiene que confirmar (ASIGNADO). Ahí la página le dice
 * "dejá esta pantalla abierta, te avisamos acá": si el teléfono se bloquea,
 * el sondeo se pausa y no se entera de que le tocó. Con el turno pagándose,
 * terminado o cancelado, se suelta.
 */
export function mantenerPantallaEncendidaTurno(estado: EstadoTurno | null | undefined): boolean {
  return estado === "EN_COLA" || estado === "ASIGNADO" || estado === "EN_USO";
}

/**
 * ¿Hay que avisar ahora que terminó el masaje? Solo en el paso a SALIDA
 * desde otro estado que esta misma página ya había visto, y una sola vez por
 * sesión. Si la página se abre (o se recarga) con la sesión ya en SALIDA, no
 * suena: el cliente ya está mirando la pantalla, y además el audio no estaría
 * desbloqueado.
 */
export function debeAvisarFin(params: {
  /** Último estado que vio la página para esta sesión (null = recién cargó). */
  anterior: EstadoSesion | null;
  actual: EstadoSesion | null;
  yaAvisada: boolean;
}): boolean {
  if (params.yaAvisada) return false;
  if (params.actual !== "SALIDA") return false;
  return params.anterior !== null && params.anterior !== "SALIDA";
}

/** Vibración del aviso (solo Android: iOS no implementa `navigator.vibrate`). */
export const PATRON_VIBRACION_FIN = [400, 200, 400, 200, 400];

/** Cuántas veces suena el aviso y cuánto silencio deja entre una y otra. */
export const REPETICIONES_SONIDO_FIN = 3;
export const SEPARACION_SONIDO_FIN_S = 0.35;

/**
 * En qué instantes (segundos del reloj del AudioContext) arranca cada
 * repetición, una detrás de otra con un silencio en el medio.
 */
export function instantesRepeticion(params: {
  inicio: number;
  duracion: number;
  veces: number;
  separacion: number;
}): number[] {
  const { inicio, duracion, veces, separacion } = params;
  return Array.from({ length: Math.max(0, veces) }, (_, i) => inicio + i * (duracion + separacion));
}
