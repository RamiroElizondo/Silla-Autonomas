import { IsString, Length } from 'class-validator';

export class CanjearCreditoDto {
  /** Código del vale, ej. "VALE-A2B4-9CDE" (o un "LUZ-…" viejo). Se normaliza en CreditosService. */
  @IsString()
  @Length(4, 20)
  codigo!: string;
}
