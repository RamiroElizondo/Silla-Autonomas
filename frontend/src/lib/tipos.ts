/** Respuesta de GET /admin/auth/me */
export interface UsuarioAdmin {
  id: string;
  email: string;
}

export type EstadoSilla =
  | "LIBRE"
  | "PAGO_PENDIENTE"
  | "RESERVADA"
  | "EN_USO"
  | "FUERA_DE_SERVICIO";

/**
 * Fase del turno en curso (ver backend/src/sesiones/reloj.util.ts):
 * GRACIA = encendida esperando que el cliente presione START (reloj congelado),
 * MASAJE = el reloj corre, PAUSA = terminó y la silla está apagada unos
 * segundos, RETORNO = corriente para que, presionando START, la silla se levante.
 */
export type FaseTurno = "GRACIA" | "MASAJE" | "PAUSA" | "RETORNO";

/** Número de opción de masaje de un sillón (ver backend/src/sillas/opciones.util.ts). */
export type NumeroOpcion = 1 | 2;

/** Una de las dos opciones de masaje que el cliente elige antes de pagar. */
export interface OpcionMasaje {
  opcion: NumeroOpcion;
  duracionMin: number;
  precio: number;
}

/** Respuesta de GET /sillas/:id/estado */
export interface EstadoPublico {
  id: string;
  nombre: string;
  estado: EstadoSilla;
  /** Las dos opciones del sillón; viene seleccionada `opcionPorDefecto`. */
  opciones: OpcionMasaje[];
  opcionPorDefecto: NumeroOpcion;
  /** Duración del turno en curso (EN_USO) o de la opción por defecto. */
  duracionMin: number;
  segundosRestantes: number | null;
  fase?: FaseTurno | null;
  /** En PAUSA/RETORNO: segundos hasta que termine esa sub-fase. */
  segundosSalida?: number | null;
  /** En PAUSA/RETORNO: segundos hasta que el sillón quede libre (las dos juntas). */
  segundosParaLiberar?: number | null;
  /** El Shelly no responde: casi siempre corte de luz en el local. */
  sinEnergia: boolean;
}

/** ANULADO: el dueño lo revocó desde el panel. */
export type EstadoCredito = "DISPONIBLE" | "CANJEADO" | "VENCIDO" | "ANULADO";

/** Vale por tiempo pagado que no se pudo prestar (corte de energía, turno vencido). */
export interface CreditoPublico {
  codigo: string;
  duracionMin: number;
  estado: EstadoCredito;
  venceEn: string;
  /** corte_de_energia | sin_energia_al_pagar | turno_no_confirmado | … */
  motivo?: string;
}

/** Respuesta de POST /sillas/:id/checkout */
export interface CheckoutRespuesta {
  sesionId: string;
  initPoint: string;
}

export interface SaludSilla {
  sillaId: string;
  nombre: string;
  deviceId: string;
  online: boolean;
  releEncendido: boolean | null;
  potenciaW: number | null;
  /** Temperatura interna del relé en °C, si el modelo la reporta */
  temperaturaC: number | null;
  alertas: string[];
  ultimoChequeo: string;
}

/** Item de GET /admin/sillas */
export interface SillaAdmin {
  id: string;
  nombre: string;
  estado: EstadoSilla;
  opcion1DuracionMin: number;
  opcion1Precio: number;
  opcion2DuracionMin: number;
  opcion2Precio: number;
  graciaInicioSeg: number;
  pausaRetornoSeg: number;
  retornoSeg: number;
  deviceIdShelly: string;
  modeloShelly: string | null;
  finSesionActual: string | null;
  creadaEn: string;
  salud: SaludSilla | null;
}

/** Dispositivo Shelly tal como lo devuelve la Cloud Control API v2 */
export interface DispositivoCloud {
  deviceId: string;
  online: boolean;
  modelo: string | null;
  generacion: string | null;
  releEncendido: boolean | null;
  potenciaW: number | null;
  temperaturaC: number | null;
  midePotencia: boolean;
  /** "off" | "on" | "restore_last" | "match_input" — debe ser "off". */
  initialState: string | null;
}

/** Respuesta de GET /admin/shelly/dispositivos/:deviceId */
export interface VerificacionDispositivo {
  deviceId: string;
  encontrado: boolean;
  /** false si no existe en la cuenta o está offline */
  vinculable: boolean;
  motivo: string | null;
  /** Configuración riesgosa que no impide vincular (ej. initial_state). */
  advertencia: string | null;
  dispositivo: DispositivoCloud | null;
}

/** Payload de POST /admin/sillas */
export interface CrearSillaPayload {
  nombre: string;
  opcion1DuracionMin: number;
  opcion1Precio: number;
  opcion2DuracionMin: number;
  opcion2Precio: number;
  deviceIdShelly: string;
  graciaInicioSeg?: number;
  pausaRetornoSeg?: number;
  retornoSeg?: number;
}

/** Payload de PATCH /admin/sillas/:id (todos opcionales) */
export type ActualizarSillaPayload = Partial<CrearSillaPayload>;

/** Respuesta de GET /admin/sillas/:id/probar */
export interface ResultadoPrueba {
  online: boolean;
  releEncendido?: boolean | null;
  potenciaW?: number | null;
  temperaturaC?: number | null;
  modelo?: string | null;
  initialState?: string | null;
  advertencia?: string | null;
}

export type EstadoSesion =
  | "PENDIENTE"
  | "ESPERANDO_CONFIRMACION"
  | "ESPERANDO_ENERGIA"
  | "ACTIVA"
  | "SALIDA"
  | "COMPLETADA"
  | "CANCELADA";

/** Respuesta de GET /sesiones/:id/estado (la sesión propia del cliente) */
export interface EstadoSesionPublico {
  id: string;
  estado: EstadoSesion;
  sillaId: string;
  sillaNombre: string;
  duracionMin: number;
  segundosRestantes: number | null;
  fase?: FaseTurno | null;
  /** En PAUSA/RETORNO: segundos hasta que termine esa sub-fase. */
  segundosSalida?: number | null;
  /** ESPERANDO_CONFIRMACION: lo que le queda al cliente para sentarse y confirmar. */
  segundosVentana: number | null;
  /** Corte de energía en curso: la silla está apagada y el reloj, congelado. */
  interrumpida: boolean;
  cortes: number;
  segundosCompensados: number;
  motivoCierre: string | null;
  /** Pago tardío con el sillón ocupado: el turno de la cola donde quedó el cliente. */
  turnoPagoTardioId?: string | null;
  credito: CreditoPublico | null;
}

/** Respuesta de POST /cola/canjear */
export interface CanjeRespuesta {
  turnoId: string;
  codigo: string;
  duracionMin: number;
}

/** Item de GET /admin/cola: cliente que pagó y espera (o no confirmó) su silla. */
export interface TurnoColaAdmin {
  id: string;
  codigo: string | null;
  estado: "EN_COLA" | "ASIGNADO";
  monto: number;
  duracionMin: number;
  pagadoEn: string | null;
  asignadoEn: string | null;
  silla: { nombre: string } | null;
}

/** Item de GET /admin/sesiones */
export interface SesionAdmin {
  id: string;
  sillaId: string;
  estado: EstadoSesion;
  monto: number;
  duracionMin: number;
  esManual: boolean;
  creadaEn: string;
  inicio: string | null;
  finProgramado: string | null;
  finReal: string | null;
  motivoCierre: string | null;
  /** Cortes de energía que tuvo la sesión y segundos devueltos por ellos. */
  cortes: number;
  segundosCompensados: number;
  silla?: { nombre: string };
}

/** Item de GET /admin/creditos */
export interface CreditoAdmin {
  id: string;
  codigo: string;
  estado: EstadoCredito;
  duracionMin: number;
  motivo: string;
  creadoEn: string;
  venceEn: string;
  canjeadoEn: string | null;
  anuladoEn: string | null;
  motivoAnulacion: string | null;
  sesionOrigen: { id: string; silla: { nombre: string } } | null;
  /** Turno pagado que se venció sin confirmar y originó el vale. */
  turnoOrigen?: { id: string; codigo: string | null; silla: { nombre: string } | null } | null;
  turnoGenerado: { id: string; codigo: string | null; estado: EstadoTurno } | null;
}

/** Respuesta paginada de GET /admin/creditos */
export interface CreditosRespuesta {
  items: CreditoAdmin[];
  total: number;
}

export interface HistorialRespuesta {
  items: SesionAdmin[];
  total: number;
  /** Cobrado dentro del filtro (sin manuales ni canceladas). */
  resumen: { ingresos: number };
}

/** Filtros de la tabla "Operaciones" (GET /admin/sesiones). */
export interface FiltroOperaciones {
  periodo?: "hoy" | "semana" | "mes" | "rango";
  /** AAAA-MM-DD, inclusive. Solo con periodo "rango". */
  desde?: string;
  hasta?: string;
  /** Opción de masaje cobrada (1 o 2) o activaciones manuales. */
  opcion?: "1" | "2" | "manual";
  /** Agrupado: los estados intermedios van todos en "en_curso". */
  estado?: "en_curso" | "completada" | "cancelada";
}

/**
 * Item de GET /admin/pagos/revision (Bloque B del hardening): un pago
 * aprobado que no llegó a activar ningún servicio, o que Mercado Pago marcó
 * refunded/charged_back/cancelled después de haber sido aprobado. El dueño
 * lo resuelve a mano con POST /admin/pagos/:id/resolver.
 */
export interface PagoRevision {
  id: string;
  paymentIdMp: string;
  monto: number;
  estado: "PENDIENTE" | "APROBADO" | "RECHAZADO" | "REEMBOLSADO";
  motivoRevision: string | null;
  recibidoEn: string;
  sesion: { id: string; sillaId: string; silla: { nombre: string } } | null;
  turno: { id: string; sillaId: string | null; codigo: string | null } | null;
}

/** Payload de POST /admin/pagos/:id/resolver */
export interface ResolverPagoPayload {
  accion: "emitir_vale" | "marcar_reembolsado" | "ignorar";
  nota?: string;
  /** Obligatorio para 'emitir_vale' cuando el pago no tiene sesión ni turno. */
  duracionMinVale?: number;
}

/* ---------- Cola compartida ---------- */

export type EstadoTurno =
  | "ESPERANDO_PAGO"
  | "EN_COLA"
  | "ASIGNADO"
  | "EN_USO"
  | "COMPLETADA"
  | "CANCELADA";

/** Respuesta de GET /cola/estado */
export interface ColaResumen {
  enCola: number;
  /** Libres y con luz. */
  sillasLibres: number;
  sillasTotal: number;
  /**
   * Sillón que se puede pagar directo ahora (libre, con luz y sin fila), con
   * sus precios. Null si no hay ninguno o si hay gente esperando.
   */
  sillaLibre: SillonParaPagar | null;
}

/** Lo mínimo de un sillón para poder pagarlo desde el QR de otro. */
export interface SillonParaPagar {
  id: string;
  nombre: string;
  opciones: OpcionMasaje[];
}

/** Respuesta de POST /cola/checkout */
export interface TurnoCheckoutRespuesta {
  turnoId: string;
  initPoint: string;
}

/** Respuesta de GET /cola/:id/estado */
export interface EstadoTurnoPublico {
  id: string;
  codigo: string | null;
  estado: EstadoTurno;
  posicion: number | null;
  sillasLibres: number | null;
  sillaAsignada: { id: string; nombre: string } | null;
  /** EN_COLA con todos los sillones sin luz: el turno espera, no se pierde. */
  sinEnergia?: boolean;
  segundosVentana: number | null;
  segundosRestantesSesion: number | null;
  /** Fase del sillón asignado (gracia de inicio, masaje, pausa o retorno). */
  fase?: FaseTurno | null;
  /** En PAUSA/RETORNO: segundos hasta que termine esa sub-fase. */
  segundosSalida?: number | null;
  /** Para EN_COLA sin sillas libres: lo que falta para que se libere la primera silla. */
  segundosProximaSilla: number | null;
  duracionMin: number;
  sesionEstado: EstadoSesion | null;
  interrumpida: boolean;
  motivoCierre: string | null;
  credito: CreditoPublico | null;
}
