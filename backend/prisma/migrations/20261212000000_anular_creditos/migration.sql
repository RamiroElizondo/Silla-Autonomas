-- Revocación manual de vales desde el panel admin.
-- El nuevo valor del enum no se usa en esta misma migración (limitación de
-- Postgres con ADD VALUE dentro de una transacción), así que puede ir junto
-- con las columnas nuevas.
ALTER TYPE "EstadoCredito" ADD VALUE 'ANULADO';

ALTER TABLE "creditos" ADD COLUMN "anulado_en" TIMESTAMP(3);
ALTER TABLE "creditos" ADD COLUMN "motivo_anulacion" TEXT;
