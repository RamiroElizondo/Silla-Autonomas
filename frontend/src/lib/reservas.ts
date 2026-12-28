import type {
  ColaResumen,
  EstadoSesionPublico,
  EstadoTurnoPublico,
  SillonParaPagar,
} from "./tipos";

/**
 * Lógica pura (sin storage ni red) de las reservas que recuerda un teléfono.
 *
 * Un mismo teléfono puede pagar más de un sillón (una pareja, un grupo): por
 * eso se guarda una lista y no una sola sesión. La regla al escanear el QR de
 * un sillón es: si ESE sillón es el que tengo reservado, voy a mi turno; si
 * tengo reservas para otros sillones o en la cola, las veo como atajos pero
 * puedo pagar este igual.
 */

export type ReservaGuardada =
  | { tipo: "sesion"; id: string; sillaId: string }
  /** `sillaId`: sillón desde cuyo QR se anotó (para volver ahí; no es el asignado). */
  | { tipo: "turno"; id: string; sillaId?: string };

export interface ReservaViva {
  tipo: "sesion" | "turno";
  id: string;
  /** Ruta de la vista de seguimiento de esta reserva. */
  ruta: string;
  etiqueta: string;
  /** Sillón en el que se va a sentar / está sentado, o null si todavía no tiene. */
  sillaId: string | null;
  /** Ya tiene un sillón concreto (sesión directa, o turno asignado / en uso). */
  conSillon: boolean;
}

/** Tope de reservas recordadas: evita que el storage crezca sin límite. */
export const MAX_RESERVAS_GUARDADAS = 10;

function esGuardada(v: unknown): v is ReservaGuardada {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id) return false;
  if (r.tipo === "turno") return r.sillaId === undefined || typeof r.sillaId === "string";
  return r.tipo === "sesion" && typeof r.sillaId === "string" && r.sillaId.length > 0;
}

/**
 * Lee lo guardado. Acepta también el formato anterior (un único objeto
 * `{ sillaId, sesionId }`) para no perder la sesión de quien ya tenía la
 * página abierta al desplegar este cambio.
 */
export function parsearGuardadas(crudo: string | null): ReservaGuardada[] {
  if (!crudo) return [];
  let v: unknown;
  try {
    v = JSON.parse(crudo);
  } catch {
    return [];
  }
  if (Array.isArray(v)) return v.filter(esGuardada).slice(-MAX_RESERVAS_GUARDADAS);
  const viejo = v as { sillaId?: unknown; sesionId?: unknown } | null;
  if (typeof viejo?.sillaId === "string" && typeof viejo?.sesionId === "string") {
    return [{ tipo: "sesion", id: viejo.sesionId, sillaId: viejo.sillaId }];
  }
  return [];
}

export function agregarReserva(
  lista: ReservaGuardada[],
  nueva: ReservaGuardada,
): ReservaGuardada[] {
  const previa = lista.find((r) => r.tipo === nueva.tipo && r.id === nueva.id);
  const sinRepetida = lista.filter((r) => r !== previa);
  // Volver a anotar un turno sin sillón de origen no debe borrar el que ya tenía.
  const final: ReservaGuardada =
    nueva.tipo === "turno" && nueva.sillaId === undefined && previa?.tipo === "turno" && previa.sillaId
      ? { ...nueva, sillaId: previa.sillaId }
      : nueva;
  return [...sinRepetida, final].slice(-MAX_RESERVAS_GUARDADAS);
}

/**
 * Sillón al que volver para pagar otro turno: el desde el que se anotó este
 * turno; si no se sabe, el de la sesión más reciente de este teléfono.
 */
export function sillaDeOrigen(lista: ReservaGuardada[], turnoId: string): string | null {
  const turno = lista.find((r) => r.tipo === "turno" && r.id === turnoId);
  if (turno?.tipo === "turno" && turno.sillaId) return turno.sillaId;
  for (let i = lista.length - 1; i >= 0; i--) {
    const r = lista[i];
    if (r.tipo === "sesion") return r.sillaId;
  }
  return null;
}

export function quitarReserva(
  lista: ReservaGuardada[],
  tipo: ReservaGuardada["tipo"],
  id: string,
): ReservaGuardada[] {
  return lista.filter((r) => !(r.tipo === tipo && r.id === id));
}

export interface Evaluacion {
  /** La reserva sigue en pie y hay que mostrarla; null si no corresponde. */
  viva: ReservaViva | null;
  /** Ya terminó: hay que dejar de recordarla. */
  olvidar: boolean;
}

/** Estados en los que el cliente todavía está usando (o por usar) el sillón. */
const SESION_EN_CURSO = ["ESPERANDO_CONFIRMACION", "ESPERANDO_ENERGIA", "ACTIVA", "SALIDA"];

export function evaluarSesion(
  guardada: Extract<ReservaGuardada, { tipo: "sesion" }>,
  sesion: Pick<EstadoSesionPublico, "estado" | "sillaNombre">,
): Evaluacion {
  if (SESION_EN_CURSO.includes(sesion.estado)) {
    return {
      olvidar: false,
      viva: {
        tipo: "sesion",
        id: guardada.id,
        ruta: `/silla/${guardada.sillaId}/exito?sesion=${encodeURIComponent(guardada.id)}`,
        etiqueta: `Tu turno en ${sesion.sillaNombre}`,
        sillaId: guardada.sillaId,
        conSillon: true,
      },
    };
  }
  // Pendiente de pago: se deja guardada (puede volver de Mercado Pago).
  return { viva: null, olvidar: sesion.estado !== "PENDIENTE" };
}

export function evaluarTurno(
  guardada: Extract<ReservaGuardada, { tipo: "turno" }>,
  turno: Pick<EstadoTurnoPublico, "estado" | "codigo" | "sillaAsignada">,
): Evaluacion {
  const ruta = `/cola/${guardada.id}`;
  if (turno.estado === "EN_COLA") {
    return {
      olvidar: false,
      viva: {
        tipo: "turno",
        id: guardada.id,
        ruta,
        etiqueta: turno.codigo ? `Tu turno en la cola (${turno.codigo})` : "Tu turno en la cola",
        sillaId: null,
        conSillon: false,
      },
    };
  }
  if (turno.estado === "ASIGNADO" || turno.estado === "EN_USO") {
    return {
      olvidar: false,
      viva: {
        tipo: "turno",
        id: guardada.id,
        ruta,
        etiqueta: `Tu turno en ${turno.sillaAsignada?.nombre ?? "tu sillón"}`,
        sillaId: turno.sillaAsignada?.id ?? null,
        conSillon: true,
      },
    };
  }
  // ESPERANDO_PAGO: se deja guardado (puede volver de Mercado Pago).
  return { viva: null, olvidar: turno.estado !== "ESPERANDO_PAGO" };
}

/**
 * Al abrir el sillón `sillaId`: `redirigir` es la reserva que ya tiene en
 * ESE sillón (hay que llevarlo a su turno); `otras` son el resto, que se
 * muestran como atajos sin impedir que pague este sillón.
 */
export function clasificarParaSilla(
  vivas: ReservaViva[],
  sillaId: string,
): { redirigir: ReservaViva | null; otras: ReservaViva[] } {
  const redirigir = vivas.find((v) => v.conSillon && v.sillaId === sillaId) ?? null;
  return { redirigir, otras: vivas.filter((v) => v !== redirigir) };
}

/**
 * Reservas de pago directo que este teléfono guardó para el sillón `sillaId`,
 * de la más reciente a la más vieja. Sirve para reconocer una reserva propia
 * que quedó esperando pago (abrió Mercado Pago y volvió sin pagar).
 */
export function sesionesGuardadasDeSilla(lista: ReservaGuardada[], sillaId: string): string[] {
  return lista
    .filter((r) => r.tipo === "sesion" && r.sillaId === sillaId)
    .map((r) => r.id)
    .reverse();
}

/**
 * ¿Se le ofrece pagar ESTE sillón? Libre y con luz, o en PAGO_PENDIENTE por
 * una reserva de este mismo teléfono: su propio intento abandonado no puede
 * mandarlo a la cola (incidente 20/12). La reserva de otra persona sí cuenta
 * como ocupado.
 */
export function puedePagarSilla(params: {
  estado: string | undefined;
  sinEnergia: boolean;
  reservaPendientePropia: string | null;
}): boolean {
  if (params.sinEnergia) return false;
  if (params.estado === "LIBRE") return true;
  return params.estado === "PAGO_PENDIENTE" && params.reservaPendientePropia !== null;
}

/** Otro sillón que este teléfono dejó esperando pago, con su sesión. */
export type PendienteEnOtroSillon = SillonParaPagar & { sesionId: string };

export type ModoPago =
  /** Paga el sillón que escaneó. */
  | { modo: "este"; reemplazar: string | null }
  /** El que escaneó está ocupado, pero hay otro libre: se lo asigna directo. */
  | { modo: "otro"; sillon: SillonParaPagar; reemplazar: string | null }
  /** No hay ninguno para él: paga y espera su turno. */
  | { modo: "cola" }
  /** Todavía falta saber si hay otro sillón libre. */
  | { modo: "cargando" }
  | { modo: "ninguno" };

/**
 * Qué se le ofrece a quien escanea un QR:
 *  - su sillón libre y nadie esperando → lo paga;
 *  - su sillón ocupado y otro libre → se le asigna el otro, sin cola;
 *  - ninguno libre, o hay gente esperando → la cola.
 * El backend vuelve a verificarlo al pagar: esto decide solo la pantalla.
 */
export function decidirPago(params: {
  /** Sillón cuyo QR se escaneó. */
  sillaId: string;
  estado: string | undefined;
  sinEnergia: boolean;
  reservaPendientePropia: string | null;
  pendienteEnOtro: PendienteEnOtroSillon | null;
  cola: ColaResumen | null;
  /** Ya se intentó leer la cola al menos una vez (haya salido bien o no). */
  colaConsultada: boolean;
}): ModoPago {
  const { estado, reservaPendientePropia, pendienteEnOtro, cola } = params;
  if (!estado || estado === "FUERA_DE_SERVICIO") return { modo: "ninguno" };

  if (puedePagarSilla(params)) {
    const esSuya = estado === "PAGO_PENDIENTE";
    if (esSuya || !cola || cola.enCola === 0) {
      return { modo: "este", reemplazar: esSuya ? reservaPendientePropia : null };
    }
    return { modo: "cola" }; // libre, pero es del primero de la fila
  }
  // Su propio pago sin terminar en el otro sillón no puede mandarlo a la cola.
  if (pendienteEnOtro) {
    const { sesionId, ...sillon } = pendienteEnOtro;
    return { modo: "otro", sillon, reemplazar: sesionId };
  }
  // Se acaba de liberar el mismo que escaneó y su estado todavía no se refrescó.
  if (cola?.sillaLibre?.id === params.sillaId) return { modo: "este", reemplazar: null };
  if (cola?.sillaLibre) return { modo: "otro", sillon: cola.sillaLibre, reemplazar: null };
  return params.colaConsultada ? { modo: "cola" } : { modo: "cargando" };
}

/**
 * Pantalla de vuelta de Mercado Pago de un turno de la cola: una vez que el
 * pago entró, el cliente tiene que estar en la vista del turno (posición,
 * sillón asignado y botón de confirmar), no en un "ya estás anotado" que no
 * cambia cuando le toca (incidente 20/12: se le venció el turno ahí).
 */
export function debeIrAVistaDelTurno(estado: string | undefined): boolean {
  return estado === "EN_COLA" || estado === "ASIGNADO" || estado === "EN_USO";
}

/**
 * Título y explicación del vale en la pantalla del turno, según por qué se
 * emitió. Un turno que se venció sin confirmar no es un corte de luz.
 */
export function textoVale(credito: { motivo?: string; duracionMin: number }): {
  titulo: string;
  detalle: string;
} {
  if (credito.motivo === "turno_no_confirmado") {
    return {
      titulo: "No llegaste a confirmar tu sillón",
      detalle:
        `El sillón pasó al siguiente, pero no perdés lo que pagaste: te queda un vale ` +
        `por ${credito.duracionMin} minutos. Al reclamarlo volvés a la fila.`,
    };
  }
  return {
    titulo: "Se cortó la luz",
    detalle: `No perdés tu turno. Te queda un vale por ${credito.duracionMin} minutos.`,
  };
}
