import { IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

/** Body de POST /admin/creditos/:id/anular. */
export class AnularCreditoDto {
  /** Por qué se anula: queda guardado junto al vale. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3, { message: 'Contá brevemente por qué se anula el vale' })
  @MaxLength(300)
  motivo: string;
}
