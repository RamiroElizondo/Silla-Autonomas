import { BadRequestException } from '@nestjs/common';
import { EstadoSesion, Prisma } from '@prisma/client';
import { FiltroOperacionesDto, GrupoEstado } from './dto/filtro-operaciones.dto';

/** Estados de sesión que abarca cada grupo del filtro. */
export const ESTADOS_POR_GRUPO: Record<GrupoEstado, EstadoSesion[]> = {
  en_curso: ['PENDIENTE', 'ESPERANDO_CONFIRMACION', 'ESPERANDO_ENERGIA', 'ACTIVA', 'SALIDA'],
  completada: ['COMPLETADA'],
  cancelada: ['CANCELADA'],
};

/** Argentina no tiene horario de verano: UTC-3 fijo. */
export const OFFSET_AR_MS = 3 * 60 * 60_000;
const DIA_MS = 24 * 60 * 60_000;

/**
 * Inicio del día, de la semana (lunes) o del mes en curso en hora de
 * Argentina, como instante UTC.
 */
export function inicioEnArgentina(ahora: Date, unidad: 'dia' | 'semana' | 'mes'): Date {
  const local = new Date(ahora.getTime() - OFFSET_AR_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  let d = local.getUTCDate();
  if (unidad === 'mes') d = 1;
  if (unidad === 'semana') d -= (local.getUTCDay() + 6) % 7; // 0 = lunes
  return new Date(Date.UTC(y, m, d) + OFFSET_AR_MS);
}

/** "2026-12-05" → 00:00 de ese día en Argentina, como instante UTC. */
function diaArgentina(fecha: string, campo: string): Date {
  const [y, m, d] = fecha.split('-').map(Number);
  const instante = new Date(Date.UTC(y, m - 1, d) + OFFSET_AR_MS);
  // Date.UTC acepta 2026-02-31 y lo corre a marzo: lo rechazamos.
  const local = new Date(instante.getTime() - OFFSET_AR_MS);
  if (local.getUTCFullYear() !== y || local.getUTCMonth() !== m - 1 || local.getUTCDate() !== d) {
    throw new BadRequestException(`${campo} no es una fecha válida`);
  }
  return instante;
}

/**
 * Traduce los filtros de la tabla "Operaciones" a un `where` de Prisma sobre
 * Sesion. La fecha que se filtra es `creadaEn` (la misma que muestra la
 * tabla y que usan las métricas).
 */
export function construirFiltroOperaciones(
  f: FiltroOperacionesDto,
  ahora = new Date(),
): Prisma.SesionWhereInput {
  const where: Prisma.SesionWhereInput = {};

  const creadaEn: Prisma.DateTimeFilter = {};
  switch (f.periodo) {
    case 'hoy':
      creadaEn.gte = inicioEnArgentina(ahora, 'dia');
      break;
    case 'semana':
      creadaEn.gte = inicioEnArgentina(ahora, 'semana');
      break;
    case 'mes':
      creadaEn.gte = inicioEnArgentina(ahora, 'mes');
      break;
    case 'rango': {
      const desde = f.desde ? diaArgentina(f.desde, 'desde') : undefined;
      // `hasta` inclusive: se corta al inicio del día siguiente.
      const hasta = f.hasta ? new Date(diaArgentina(f.hasta, 'hasta').getTime() + DIA_MS) : undefined;
      if (desde && hasta && desde >= hasta) {
        throw new BadRequestException('La fecha "desde" no puede ser posterior a "hasta"');
      }
      if (desde) creadaEn.gte = desde;
      if (hasta) creadaEn.lt = hasta;
      break;
    }
  }
  if (Object.keys(creadaEn).length > 0) where.creadaEn = creadaEn;

  if (f.opcion === 'manual') where.esManual = true;
  else if (f.opcion) Object.assign(where, { opcion: Number(f.opcion), esManual: false });

  if (f.estado) where.estado = { in: ESTADOS_POR_GRUPO[f.estado] };

  return where;
}
