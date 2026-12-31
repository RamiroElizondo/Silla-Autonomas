import { Body, Controller, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { resolverIpConfiable } from '../common/client-ip.util';
import { LIMITE_CHECKOUT, LIMITE_CONFIRMACION } from '../common/throttle.config';
import { CancelarPagoDto } from './dto/cancelar-pago.dto';
import { CheckoutDto } from './dto/checkout.dto';
import { PushService } from '../push/push.service';
import { PagosService } from './pagos.service';

@Controller('sillas')
export class PagosController {
  constructor(
    private readonly pagos: PagosService,
    private readonly push: PushService,
  ) {}

  /**
   * El cliente toca "Pagar" en la landing.
   * Devuelve { sesionId, initPoint } para redirigir a Checkout Pro.
   */
  @Post(':id/checkout')
  @Throttle({ default: LIMITE_CHECKOUT })
  async checkout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CheckoutDto,
    @Req() req: Request,
  ) {
    const ipCliente = resolverIpConfiable(req);
    const respuesta = await this.pagos.iniciarCheckout(
      id,
      dto.origin,
      dto.turnstileToken,
      ipCliente,
      dto.opcion,
      dto.reemplazarSesionId,
    );
    // Aviso push opcional: se guarda después de crear la sesión y nunca
    // frena el checkout (guardar no tira; si la suscripción es mala, se ignora).
    if (dto.pushSuscripcion) {
      await this.push.guardar({ sesionId: respuesta.sesionId }, dto.pushSuscripcion);
    }
    return respuesta;
  }

  /**
   * El cliente cancela/abandona el checkout de MP y vuelve a `/fracaso`.
   * Libera la silla al instante en vez de esperar el timeout de 3 min.
   * Best-effort: si la sesión ya no está PENDIENTE (ya se activó, ya expiró),
   * no hace nada — es idempotente.
   */
  @Post(':id/cancelar-pago')
  @Throttle({ default: LIMITE_CONFIRMACION })
  cancelarPago(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelarPagoDto) {
    return this.pagos.cancelarCheckout(id, dto.sesionId);
  }
}
