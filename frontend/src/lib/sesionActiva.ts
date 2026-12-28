import { obtenerEstado, obtenerEstadoSesion, obtenerEstadoTurno } from "./api";
import {
  agregarReserva,
  clasificarParaSilla,
  evaluarSesion,
  evaluarTurno,
  parsearGuardadas,
  quitarReserva,
  sesionesGuardadasDeSilla,
  sillaDeOrigen,
  type Evaluacion,
  type PendienteEnOtroSillon,
  type ReservaGuardada,
  type ReservaViva,
} from "./reservas";

/**
 * Recuerda las reservas del cliente (pago directo y turnos de cola) para que,
 * si vuelve a la landing de un sillón (botón atrás, o escaneando de nuevo un
 * QR), lo mandemos a su turno en vez de a la pantalla de pago — pero solo si
 * la reserva es de ESE sillón: un mismo teléfono puede pagar varios (una
 * pareja), así que se guarda una lista. La lógica está en `reservas.ts`.
 *
 * Va en localStorage y no en sessionStorage: al escanear el QR el teléfono
 * suele abrir una pestaña nueva, y Mercado Pago a veces devuelve a otra
 * pestaña o al navegador de su app. localStorage se comparte entre pestañas
 * del mismo navegador (no entre navegadores distintos: eso no se puede).
 */
const CLAVE = "reservasActivas";
// Claves de versiones anteriores: se migran al leer.
const CLAVE_VIEJA_SESION = "sesionActiva";
const CLAVE_VIEJA_TURNO = "turnoPendiente"; // sessionStorage

function leer(): ReservaGuardada[] {
  let lista: ReservaGuardada[] = [];
  try {
    lista = parsearGuardadas(localStorage.getItem(CLAVE));
    const vieja = localStorage.getItem(CLAVE_VIEJA_SESION);
    if (vieja) {
      for (const r of parsearGuardadas(vieja)) lista = agregarReserva(lista, r);
      localStorage.removeItem(CLAVE_VIEJA_SESION);
    }
    const turnoViejo = sessionStorage.getItem(CLAVE_VIEJA_TURNO);
    if (turnoViejo) {
      lista = agregarReserva(lista, { tipo: "turno", id: turnoViejo });
      sessionStorage.removeItem(CLAVE_VIEJA_TURNO);
    }
  } catch {
    // sin storage (modo privado estricto): se pierde solo la redirección
  }
  return lista;
}

function escribir(lista: ReservaGuardada[]): void {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(lista));
  } catch {
    // idem
  }
}

function guardar(r: ReservaGuardada): void {
  escribir(agregarReserva(leer(), r));
}

function olvidar(tipo: ReservaGuardada["tipo"], id: string): void {
  escribir(quitarReserva(leer(), tipo, id));
}

export function recordarSesionActiva(sillaId: string, sesionId: string): void {
  guardar({ tipo: "sesion", id: sesionId, sillaId });
}

export function olvidarSesionActiva(sesionId: string): void {
  olvidar("sesion", sesionId);
}

export function recordarTurno(turnoId: string, sillaOrigenId?: string): void {
  guardar({ tipo: "turno", id: turnoId, sillaId: sillaOrigenId });
}

/** Sillón al que volver a "reservar otro turno" desde la vista de un turno. */
export function sillaOrigenDeTurno(turnoId: string): string | null {
  return sillaDeOrigen(leer(), turnoId);
}

export function olvidarTurno(turnoId: string): void {
  olvidar("turno", turnoId);
}

async function evaluar(r: ReservaGuardada): Promise<Evaluacion> {
  return r.tipo === "sesion"
    ? evaluarSesion(r, await obtenerEstadoSesion(r.id))
    : evaluarTurno(r, await obtenerEstadoTurno(r.id));
}

/**
 * Reservas que el cliente todavía tiene en pie, consultadas al backend: lo
 * guardado puede ser viejo. Las terminadas se olvidan; ante un error de red
 * una reserva se omite pero se conserva (mejor mostrar la landing).
 */
export async function reservasVivas(): Promise<ReservaViva[]> {
  const guardadas = leer();
  if (guardadas.length === 0) return [];
  const resultados = await Promise.allSettled(guardadas.map(evaluar));
  const vivas: ReservaViva[] = [];
  let lista = guardadas;
  resultados.forEach((res, i) => {
    if (res.status !== "fulfilled") return;
    if (res.value.olvidar) lista = quitarReserva(lista, guardadas[i].tipo, guardadas[i].id);
    else if (res.value.viva) vivas.push(res.value.viva);
  });
  if (lista.length !== guardadas.length) escribir(lista);
  return vivas;
}

/**
 * Para la landing del sillón `sillaId`: la reserva a la que hay que mandarlo
 * (si ya tiene una en este sillón) y las demás, para mostrarlas como atajos.
 */
export async function reservasParaSilla(
  sillaId: string,
): Promise<{ redirigir: ReservaViva | null; otras: ReservaViva[] }> {
  try {
    return clasificarParaSilla(await reservasVivas(), sillaId);
  } catch {
    return { redirigir: null, otras: [] };
  }
}

/**
 * Id de una reserva de este teléfono en `sillaId` que sigue esperando pago
 * (PENDIENTE en el backend), o null. Con ella la landing le deja volver a
 * pagar el sillón en vez de verlo "reservado" por él mismo.
 */
export async function reservaPendientePropia(sillaId: string): Promise<string | null> {
  for (const id of sesionesGuardadasDeSilla(leer(), sillaId)) {
    try {
      const sesion = await obtenerEstadoSesion(id);
      if (sesion.estado === "PENDIENTE") return id;
    } catch {
      // sesión que ya no existe o error de red: probamos la siguiente
    }
  }
  return null;
}

/**
 * Igual que `reservaPendientePropia`, pero en un sillón distinto del
 * escaneado: pasa cuando al escanear uno ocupado se le ofreció el otro, abrió
 * Mercado Pago y volvió sin pagar.
 */
export async function reservaPendienteEnOtroSillon(
  sillaId: string,
): Promise<PendienteEnOtroSillon | null> {
  for (const r of leer().reverse()) {
    if (r.tipo !== "sesion" || r.sillaId === sillaId) continue;
    try {
      const sesion = await obtenerEstadoSesion(r.id);
      if (sesion.estado !== "PENDIENTE") continue;
      const silla = await obtenerEstado(r.sillaId);
      if (silla.sinEnergia) continue;
      return { sesionId: r.id, id: silla.id, nombre: silla.nombre, opciones: silla.opciones };
    } catch {
      // sesión que ya no existe o error de red: probamos la siguiente
    }
  }
  return null;
}
