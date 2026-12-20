-- Vale automático para un turno pagado que se venció sin que el cliente
-- confirmara (incidente 20/12): el crédito apunta al turno que lo originó.
ALTER TABLE "creditos" ADD COLUMN "turno_origen_id" TEXT;

CREATE UNIQUE INDEX "creditos_turno_origen_id_key" ON "creditos"("turno_origen_id");

ALTER TABLE "creditos" ADD CONSTRAINT "creditos_turno_origen_id_fkey" FOREIGN KEY ("turno_origen_id") REFERENCES "turnos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
