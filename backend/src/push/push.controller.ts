import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { LIMITE_CONFIRMACION, LIMITE_ESTADO } from '../common/throttle.config';
import { SuscripcionPushDto } from './dto/suscripcion-push.dto';
import { PushService } from './push.service';

/**
 * Endpoints públicos del push. La suscripción también puede llegar junto
 * con el checkout (campo `pushSuscripcion`); estos sirven para quien activa
 * el aviso después de pagar, desde la página de su sesión o de su turno.
 */
@Controller()
export class PushController {
  constructor(private readonly push: PushService) {}

  /** Clave pública VAPID; null si el push está apagado (el frontend oculta el botón). */
  @Get('push/config')
  @Throttle({ default: LIMITE_ESTADO })
  config() {
    return { clavePublica: this.push.clavePublica() };
  }

  @Post('sesiones/:id/push')
  @Throttle({ default: LIMITE_CONFIRMACION })
  async suscribirSesion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuscripcionPushDto,
  ) {
    return { ok: await this.push.guardar({ sesionId: id }, dto.suscripcion) };
  }

  @Post('cola/:id/push')
  @Throttle({ default: LIMITE_CONFIRMACION })
  async suscribirTurno(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuscripcionPushDto,
  ) {
    return { ok: await this.push.guardar({ turnoId: id }, dto.suscripcion) };
  }
}
