import { IsIn, IsOptional, Matches } from 'class-validator';

export const PERIODOS_OPERACIONES = ['hoy', 'semana', 'mes', 'rango'] as const;
export type PeriodoOperaciones = (typeof PERIODOS_OPERACIONES)[number];

/**
 * Filtro por lo que se cobró: una de las dos opciones de masaje del sillón
 * (la que eligió el cliente al pagar) o las activaciones manuales.
 */
export const OPCIONES_OPERACIONES = ['1', '2', 'manual'] as const;
export type OpcionOperaciones = (typeof OPCIONES_OPERACIONES)[number];

/**
 * Estado, agrupado: los estados intermedios de una sesión (esperando pago,
 * esperando al cliente, esperando luz, levantando el sillón) duran minutos
 * y siempre terminan en completada o cancelada, así que para filtrar se
 * juntan en "en_curso".
 */
export const GRUPOS_ESTADO = ['en_curso', 'completada', 'cancelada'] as const;
export type GrupoEstado = (typeof GRUPOS_ESTADO)[number];

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Filtros de GET /admin/sesiones (tabla "Operaciones" del panel). Todos
 * opcionales: sin ninguno, la respuesta es la misma de antes.
 *
 * - `periodo`: hoy / semana (lunes a hoy) / mes calendario, en hora de
 *   Argentina, o `rango` con `desde`/`hasta` (YYYY-MM-DD, ambos inclusive;
 *   se puede mandar uno solo).
 * - `opcion`: '1' / '2' (opción de masaje que se cobró; se filtra por
 *   `Sesion.opcion` y no por el monto, así no depende de que el precio haya
 *   cambiado) o 'manual'. Las sesiones de antes de que existieran las
 *   opciones no tienen opción: solo aparecen sin este filtro.
 * - `estado`: en_curso / completada / cancelada (ver GRUPOS_ESTADO).
 */
export class FiltroOperacionesDto {
  @IsOptional()
  @IsIn(PERIODOS_OPERACIONES)
  periodo?: PeriodoOperaciones;

  @IsOptional()
  @Matches(FECHA_ISO, { message: 'desde debe tener formato AAAA-MM-DD' })
  desde?: string;

  @IsOptional()
  @Matches(FECHA_ISO, { message: 'hasta debe tener formato AAAA-MM-DD' })
  hasta?: string;

  @IsOptional()
  @IsIn(OPCIONES_OPERACIONES)
  opcion?: OpcionOperaciones;

  @IsOptional()
  @IsIn(GRUPOS_ESTADO)
  estado?: GrupoEstado;
}
