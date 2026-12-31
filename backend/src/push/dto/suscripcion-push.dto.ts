import { IsObject } from 'class-validator';

/**
 * Cuerpo de POST /sesiones/:id/push y /cola/:id/push: la suscripción tal
 * como la da el navegador (`PushSubscription.toJSON()`). El contenido se
 * valida aparte en `validarSuscripcion` (endpoint de un servicio de push
 * real, claves en base64url).
 */
export class SuscripcionPushDto {
  @IsObject()
  suscripcion!: Record<string, unknown>;
}
