import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { EstadoSesion, EstadoTurno } from '@prisma/client';
import * as webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';
import {
  type MensajePush,
  mensajeFinSesion,
  mensajeTurnoAsignado,
  type SuscripcionPush,
  validarSuscripcion,
} from './push.util';

/** Pago directo (sesión) o turno de la cola: a quién pertenece la suscripción. */
export type DestinoPush = { sesionId: string } | { turnoId: string };

const ESTADOS_SESION_VIVA: EstadoSesion[] = [
  'PENDIENTE',
  'ESPERANDO_CONFIRMACION',
  'ESPERANDO_ENERGIA',
  'ACTIVA',
];
const ESTADOS_TURNO_VIVO: EstadoTurno[] = ['ESPERANDO_PAGO', 'EN_COLA', 'ASIGNADO', 'EN_USO'];

/** Tope de teléfonos por turno: alcanza para quien recarga o cambia de pestaña. */
export const MAX_SUSCRIPCIONES_POR_DESTINO = 5;
/** Una suscripción más vieja que esto ya no corresponde a ningún turno vivo. */
export const VIDA_MAXIMA_SUSCRIPCION_MS = 6 * 60 * 60_000;
/** Cuánto espera el envío al servicio de push antes de rendirse. */
export const TIMEOUT_ENVIO_MS = 5000;
/**
 * Si el teléfono está apagado o sin señal, el servicio de push guarda el
 * aviso hasta este tiempo; después ya no sirve (el sillón ya se liberó).
 */
export const TTL_AVISO_SEG = 120;

/**
 * Notificaciones push (Web Push con claves VAPID) para el cliente: le avisa
 * que le tocó el sillón (cola) y que terminó el masaje, aunque tenga el
 * teléfono bloqueado o esté en otra app.
 *
 * Es un extra: si faltan las claves VAPID, el push queda apagado y todo lo
 * demás anda igual (sonido, cartel y pantalla de la TV). Por eso nada de acá
 * tira hacia afuera: un fallo del push nunca puede frenar el checkout ni el
 * retorno del sillón.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly clave: string | null;

  constructor(private readonly prisma: PrismaService) {
    const publica = process.env.VAPID_PUBLIC_KEY?.trim();
    const privada = process.env.VAPID_PRIVATE_KEY?.trim();
    const sujeto = process.env.VAPID_SUBJECT?.trim() || 'mailto:soporte@relaja.com.ar';
    this.clave = null;
    if (publica && privada) {
      try {
        webpush.setVapidDetails(sujeto, publica, privada);
        this.clave = publica;
      } catch (e) {
        this.logger.error(`Claves VAPID inválidas, push deshabilitado: ${e}`);
      }
    }
  }

  get habilitado(): boolean {
    return this.clave !== null;
  }

  /** Clave pública VAPID que necesita el navegador para suscribirse (null = push apagado). */
  clavePublica(): string | null {
    return this.clave;
  }

  /**
   * Guarda la suscripción para ese turno. Devuelve false si no la guardó
   * (push apagado, suscripción inválida, tope alcanzado o error de base).
   * Si el mismo teléfono ya estaba suscripto a ese turno, la reemplaza.
   */
  async guardar(destino: DestinoPush, entrada: unknown): Promise<boolean> {
    if (!this.habilitado) return false;
    const sub = validarSuscripcion(entrada);
    if (!sub) return false;
    const donde = 'sesionId' in destino ? { sesionId: destino.sesionId } : { turnoId: destino.turnoId };
    try {
      if (!(await this.destinoVivo(destino))) return false;
      await this.prisma.pushSuscripcion.deleteMany({ where: { ...donde, endpoint: sub.endpoint } });
      const cantidad = await this.prisma.pushSuscripcion.count({ where: donde });
      if (cantidad >= MAX_SUSCRIPCIONES_POR_DESTINO) return false;
      await this.prisma.pushSuscripcion.create({
        data: { ...donde, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
      });
      return true;
    } catch (e) {
      this.logger.warn(`No se pudo guardar la suscripción push: ${e}`);
      return false;
    }
  }

  /**
   * Solo se aceptan suscripciones para turnos que todavía pueden recibir un
   * aviso: no para uno ya terminado o cancelado (ni para un id inventado).
   */
  private async destinoVivo(destino: DestinoPush): Promise<boolean> {
    if ('sesionId' in destino) {
      const sesion = await this.prisma.sesion.findUnique({
        where: { id: destino.sesionId },
        select: { estado: true },
      });
      return !!sesion && ESTADOS_SESION_VIVA.includes(sesion.estado);
    }
    const turno = await this.prisma.turno.findUnique({
      where: { id: destino.turnoId },
      select: { estado: true },
    });
    return !!turno && ESTADOS_TURNO_VIVO.includes(turno.estado);
  }

  /**
   * Terminó el masaje de la sesión. Le llega al teléfono que pagó directo
   * (suscripción de la sesión) y al que vino por la cola (suscripción del
   * turno enlazado a la sesión). Después de avisar se borran: no hay nada
   * más que contarle sobre ese turno.
   */
  async avisarFinSesion(params: {
    sesionId: string;
    sillaId: string;
    conRetorno: boolean;
  }): Promise<void> {
    if (!this.habilitado) return;
    try {
      const turno = await this.prisma.turno.findUnique({
        where: { sesionId: params.sesionId },
        select: { id: true },
      });
      const subs = await this.prisma.pushSuscripcion.findMany({
        where: {
          OR: [{ sesionId: params.sesionId }, ...(turno ? [{ turnoId: turno.id }] : [])],
        },
      });
      if (subs.length === 0) return;
      const url = turno
        ? `/cola/${turno.id}`
        : `/silla/${params.sillaId}/exito?sesion=${params.sesionId}`;
      await this.enviarATodas(
        subs,
        mensajeFinSesion({ url, conRetorno: params.conRetorno, etiqueta: `fin-${params.sesionId}` }),
      );
      await this.prisma.pushSuscripcion.deleteMany({ where: { id: { in: subs.map((s) => s.id) } } });
    } catch (e) {
      this.logger.warn(`No se pudo avisar el fin de la sesión ${params.sesionId} por push: ${e}`);
    }
  }

  /** A un turno de la cola le tocó un sillón: tiene que ir a confirmar. */
  async avisarTurnoAsignado(params: {
    turnoId: string;
    sillaNombre: string;
    minutosParaConfirmar: number;
  }): Promise<void> {
    if (!this.habilitado) return;
    try {
      const subs = await this.prisma.pushSuscripcion.findMany({ where: { turnoId: params.turnoId } });
      if (subs.length === 0) return;
      await this.enviarATodas(
        subs,
        mensajeTurnoAsignado({
          url: `/cola/${params.turnoId}`,
          sillaNombre: params.sillaNombre,
          minutosParaConfirmar: params.minutosParaConfirmar,
          etiqueta: `turno-${params.turnoId}`,
        }),
      );
    } catch (e) {
      this.logger.warn(`No se pudo avisar el turno ${params.turnoId} por push: ${e}`);
    }
  }

  /**
   * Limpieza: suscripciones de turnos que terminaron sin aviso de fin
   * (cancelados, vencidos, pagos que nunca llegaron). Cada 30 minutos.
   */
  @Interval(30 * 60_000)
  async limpiarViejas(): Promise<void> {
    try {
      const limite = new Date(Date.now() - VIDA_MAXIMA_SUSCRIPCION_MS);
      await this.prisma.pushSuscripcion.deleteMany({ where: { creadaEn: { lt: limite } } });
    } catch (e) {
      this.logger.warn(`No se pudieron limpiar suscripciones push viejas: ${e}`);
    }
  }

  private async enviarATodas(
    subs: { id: string; endpoint: string; p256dh: string; auth: string }[],
    mensaje: MensajePush,
  ): Promise<void> {
    const vencidas: string[] = [];
    await Promise.all(
      subs.map(async (s) => {
        const sub: SuscripcionPush = { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } };
        try {
          await webpush.sendNotification(sub, JSON.stringify(mensaje), {
            TTL: TTL_AVISO_SEG,
            urgency: 'high',
            timeout: TIMEOUT_ENVIO_MS,
          });
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          // 404/410: el navegador dio de baja la suscripción (permiso
          // revocado, datos borrados). No sirve más.
          if (status === 404 || status === 410) vencidas.push(s.id);
          else this.logger.warn(`Fallo el envío push (${status ?? 'sin respuesta'}): ${e}`);
        }
      }),
    );
    if (vencidas.length > 0) {
      await this.prisma.pushSuscripcion.deleteMany({ where: { id: { in: vencidas } } });
    }
  }
}
