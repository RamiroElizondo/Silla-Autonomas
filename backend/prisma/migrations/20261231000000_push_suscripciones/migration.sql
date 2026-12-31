-- Notificaciones push (Etapa 2 del aviso de fin de sesión): la suscripción
-- Web Push de un teléfono para un turno puntual, del pago directo (sesión) o
-- de la cola (turno). Se borra sola si se borra la sesión o el turno.
CREATE TABLE "push_suscripciones" (
    "id" TEXT NOT NULL,
    "sesion_id" TEXT,
    "turno_id" TEXT,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "creada_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_suscripciones_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "push_suscripciones_sesion_id_idx" ON "push_suscripciones"("sesion_id");

CREATE INDEX "push_suscripciones_turno_id_idx" ON "push_suscripciones"("turno_id");

CREATE INDEX "push_suscripciones_creada_en_idx" ON "push_suscripciones"("creada_en");

ALTER TABLE "push_suscripciones" ADD CONSTRAINT "push_suscripciones_sesion_id_fkey" FOREIGN KEY ("sesion_id") REFERENCES "sesiones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "push_suscripciones" ADD CONSTRAINT "push_suscripciones_turno_id_fkey" FOREIGN KEY ("turno_id") REFERENCES "turnos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
