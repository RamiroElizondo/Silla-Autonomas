"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EstadoBadge } from "@/components/EstadoBadge";
import { FormCodigoCredito } from "@/components/FormCodigoCredito";
import { SelectorOpcion } from "@/components/SelectorOpcion";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { formatearTimer, useEstadoSilla } from "@/hooks/useEstadoSilla";
import { iniciarCheckout, obtenerResumenCola, unirseCola } from "@/lib/api";
import { debeSondearAhora } from "@/lib/polling";
import { puedePagarSilla, type ReservaViva } from "@/lib/reservas";
import {
  recordarSesionActiva,
  recordarTurno,
  reservaPendientePropia,
  reservasParaSilla,
} from "@/lib/sesionActiva";
import type { ColaResumen, NumeroOpcion } from "@/lib/tipos";

const TURNSTILE_REQUERIDO = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

export default function LandingSilla({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const [chequeandoTurno, setChequeandoTurno] = useState(true);
  // Otras reservas de este mismo teléfono (otro sillón, o la cola): se ofrecen
  // como atajo, pero no impiden pagar este sillón (pareja, grupo).
  const [otrasReservas, setOtrasReservas] = useState<ReservaViva[]>([]);
  const { estado, segundosParaLiberar, error } = useEstadoSilla(id, 5000);
  const [pagando, setPagando] = useState(false);
  const [errorPago, setErrorPago] = useState<string | null>(null);
  const [cola, setCola] = useState<ColaResumen | null>(null);
  const [uniendose, setUniendose] = useState(false);
  const [errorCola, setErrorCola] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  // null = el cliente todavía no tocó nada: vale la opción por defecto del
  // sillón (la 2), que llega con el estado.
  const [opcionElegida, setOpcionElegida] = useState<NumeroOpcion | null>(null);

  // Si ya tenés un turno en curso EN ESTE sillón (pagaste y estás esperando o
  // confirmando), te mandamos directo ahí en vez de mostrar esta vista
  // genérica — pasa seguido que la gente vuelve a escanear el QR para "ver
  // cómo va". Si lo que tenés es en otro sillón o en la cola, no te sacamos
  // de acá: podés pagar este también (una pareja con un solo teléfono) y
  // ves tus otros turnos como atajos. Con ?nuevo=1 no redirige nunca.
  useEffect(() => {
    let vigente = true;
    // "Reservar otro turno" (para un acompañante) llega con ?nuevo=1: se
    // quiere ver la pantalla de pago aunque ya haya una reserva en este sillón.
    const quiereOtro = new URLSearchParams(window.location.search).get("nuevo") === "1";
    reservasParaSilla(id).then(({ redirigir, otras }) => {
      if (!vigente) return;
      if (redirigir && !quiereOtro) {
        router.replace(redirigir.ruta);
        return;
      }
      setOtrasReservas(redirigir ? [redirigir, ...otras] : otras);
      setChequeandoTurno(false);
    });
    return () => {
      vigente = false;
    };
  }, [id, router]);

  // Reserva de este mismo teléfono que quedó esperando pago en este sillón
  // (abrió Mercado Pago y volvió sin pagar). Incidente 20/12: el cliente vio
  // "reservado" por su propio intento, pagó la cola y se le venció el turno.
  const [pendientePropia, setPendientePropia] = useState<string | null>(null);
  const estadoSilla = estado?.estado;
  useEffect(() => {
    if (estadoSilla !== "PAGO_PENDIENTE") {
      setPendientePropia(null);
      return;
    }
    let vigente = true;
    reservaPendientePropia(id).then((sid) => {
      if (vigente) setPendientePropia(sid);
    });
    return () => {
      vigente = false;
    };
  }, [estadoSilla, id]);

  // Sin energía la silla figura libre en la base pero no puede encender. No
  // ofrecemos pagarla: cobrar y no poder entregar es peor que no vender.
  const sinEnergia = estado?.sinEnergia === true && estado.estado !== "FUERA_DE_SERVICIO";
  const sePuedePagarAca = puedePagarSilla({
    estado: estadoSilla,
    sinEnergia,
    reservaPendientePropia: pendientePropia,
  });
  const ocupada =
    estado &&
    estado.estado !== "LIBRE" &&
    estado.estado !== "FUERA_DE_SERVICIO" &&
    !sePuedePagarAca;
  const mostrarCola = Boolean(ocupada) || sinEnergia;
  const opcion: NumeroOpcion = opcionElegida ?? estado?.opcionPorDefecto ?? 2;
  const elegida = estado?.opciones.find((o) => o.opcion === opcion) ?? null;
  const montoElegido = elegida ? ` $${elegida.precio.toLocaleString("es-AR")}` : "";

  // Cuando esta silla puntual no está disponible, mostramos cuánta gente
  // espera en la cola compartida — se puede pagar igual y te asignamos la
  // primera silla que se libere (no necesariamente esta).
  useEffect(() => {
    if (!mostrarCola) return;
    let cancelado = false;

    async function cargar() {
      // Mismo criterio de pausa-en-oculto que los hooks de useEstado* (ver
      // su comentario): no tiene sentido sondear la cola si nadie está
      // mirando esta pestaña en este momento.
      const oculto = typeof document !== "undefined" && document.visibilityState === "hidden";
      if (!debeSondearAhora({ oculto, pausarEnOculto: true })) return;
      try {
        const data = await obtenerResumenCola();
        if (!cancelado) setCola(data);
      } catch {
        // silencioso: no bloquea la vista principal
      }
    }

    function alCambiarVisibilidad() {
      if (document.visibilityState === "visible") cargar();
    }

    cargar();
    const intervalo = setInterval(cargar, 5000);
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    return () => {
      cancelado = true;
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
  }, [mostrarCola]);

  async function pagar() {
    setPagando(true);
    setErrorPago(null);
    try {
      const { sesionId, initPoint } = await iniciarCheckout(
        id,
        turnstileToken,
        opcion,
        pendientePropia,
      );
      // Lo guardamos para que /fracaso pueda liberar la silla al toque si
      // el cliente cancela, y para que /exito pueda seguir ESTA sesión
      // (cortes de luz, vales) y no el estado general de la silla.
      sessionStorage.setItem(`sesionPendiente:${id}`, sesionId);
      recordarSesionActiva(id, sesionId);
      window.location.href = initPoint;
    } catch (e) {
      setErrorPago(e instanceof Error ? e.message : "No se pudo iniciar el pago");
      setPagando(false);
    }
  }

  async function unirmeACola() {
    setUniendose(true);
    setErrorCola(null);
    try {
      const { turnoId, initPoint } = await unirseCola(turnstileToken, opcion, id);
      recordarTurno(turnoId, id);
      // Recordamos desde qué silla (QR) arrancó, para que si se arrepiente en
      // Mercado Pago el "Volver a empezar" lo traiga de vuelta acá.
      sessionStorage.setItem(`sillaOrigen:${turnoId}`, id);
      window.location.href = initPoint;
    } catch (e) {
      setErrorCola(e instanceof Error ? e.message : "No se pudo iniciar el pago");
      setUniendose(false);
    }
  }

  if (chequeandoTurno) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md items-center justify-center px-6">
        <p className="animate-pulse text-sm text-tinta-muted">Cargando…</p>
      </main>
    );
  }

  if (error && !estado) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
        <p className="text-lg font-medium">No pudimos conectar</p>
        <p className="mt-2 text-sm text-tinta-muted">
          Revisá tu conexión e intentá de nuevo en unos segundos.
        </p>
      </main>
    );
  }

  if (!estado) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md items-center justify-center px-6">
        <p className="animate-pulse text-sm text-tinta-muted">Cargando…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-6 pb-10 pt-8">
      <p className="text-xs uppercase tracking-[0.12em] text-tinta-muted">
        Relajá · San Juan
      </p>
      <h1 className="mt-1.5 text-3xl font-medium">{estado.nombre}</h1>
      <div className="mt-3.5">
        <EstadoBadge
          estado={estado.estado}
          sinEnergia={sinEnergia}
        />
      </div>

      {otrasReservas.length > 0 && (
        <div className="mt-5 rounded-xl border border-borde bg-panal px-4 py-3.5 text-sm">
          <p className="text-tinta-muted">
            {otrasReservas.length === 1
              ? "Ya tenés un turno en curso"
              : `Ya tenés ${otrasReservas.length} turnos en curso`}
          </p>
          <ul className="mt-1.5 space-y-1">
            {otrasReservas.map((r) => (
              <li key={`${r.tipo}:${r.id}`}>
                <Link href={r.ruta} className="underline underline-offset-4">
                  {r.etiqueta}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {sinEnergia && (
        <div className="mt-6 rounded-2xl border border-arena bg-panal p-6 text-center">
          <p className="text-[15px] font-medium">Este sillón está sin conexión</p>
          <p className="mt-2 text-sm text-tinta-suave">
            Puede ser un corte de luz en el local. No te lo cobramos hasta que
            podamos encenderlo.
          </p>
          <p className="mt-3 text-xs text-arena">
            Esta pantalla se actualiza sola cuando vuelve
          </p>
        </div>
      )}

      {sePuedePagarAca && (
        <>
          {pendientePropia && (
            <div className="mt-6 rounded-xl bg-panal px-4 py-3.5 text-center text-[13px] text-tinta-suave">
              Tenés un pago sin terminar en este sillón. Podés volver a pagarlo
              acá: el sillón sigue guardado para vos.
            </div>
          )}
          <SelectorOpcion
            opciones={estado.opciones}
            seleccionada={opcion}
            onCambiar={setOpcionElegida}
            deshabilitado={pagando}
          />
          <TurnstileWidget onToken={setTurnstileToken} />
          <button
            onClick={pagar}
            disabled={pagando || (TURNSTILE_REQUERIDO && !turnstileToken)}
            className="mt-4 w-full rounded-xl bg-brand-strong py-4 text-[15px] font-medium text-white transition hover:bg-brand-hover disabled:bg-brand-muted"
          >
            {pagando ? "Conectando con Mercado Pago…" : `Pagar${montoElegido} y empezar`}
          </button>
          {errorPago && (
            <p className="mt-3 text-center text-sm text-brand-ink">
              {errorPago}
            </p>
          )}
          <p className="mt-3 text-center text-xs text-tinta-muted">
            Pago seguro con Mercado Pago
          </p>
          <p className="mt-1.5 text-center text-xs text-arena">
            El sillón se enciende solo al confirmarse el pago
          </p>
        </>
      )}

      {/* Quien mira un sillón ocupado ve un solo reloj: lo que falta para que
          quede libre (masaje + pausa + retorno). Si viera el reloj del masaje,
          llegaría a 0 y volvería a arrancar con la salida. */}
      {estado.estado === "EN_USO" && !sinEnergia && (
        <>
          <div className="mt-6 rounded-2xl border border-borde bg-marfil p-7 text-center">
            <p className="text-[13px] text-tinta-muted">Se libera en</p>
            <p className="mt-2 text-[52px] font-medium leading-none tabular-nums">
              {formatearTimer(segundosParaLiberar)}
            </p>
            <p className="mt-3 text-sm text-tinta-muted">
              {estado.fase === "PAUSA" || estado.fase === "RETORNO"
                ? "El masaje terminó y la persona se está bajando"
                : "Hay alguien usando este sillón"}
            </p>
          </div>
          <div className="mt-4 rounded-xl bg-panal px-4 py-3.5 text-center text-[13px] text-tinta-suave">
            Se libera automáticamente al terminar
          </div>
        </>
      )}

      {(estado.estado === "PAGO_PENDIENTE" || estado.estado === "RESERVADA") &&
        !sinEnergia &&
        !sePuedePagarAca && (
          <div className="mt-6 rounded-2xl border border-borde bg-marfil p-6 text-center">
            <p className="text-[15px] font-medium">Este sillón está reservado</p>
            <p className="mt-2 text-sm text-tinta-muted">
              Alguien está por usarlo. Si no se confirma en unos minutos, vuelve
              a quedar libre.
            </p>
          </div>
        )}

      {mostrarCola && (
        <>
          <div className="mt-4 rounded-2xl border border-borde bg-marfil p-6 text-center">
            <p className="text-[15px] font-medium">
              {cola && cola.sillasLibres > 0
                ? "Hay otro sillón libre"
                : "Pagá y esperá tu turno"}
            </p>
            <p className="mt-2 text-sm text-tinta-muted">
              {cola
                ? cola.enCola > 0
                  ? `${cola.enCola} persona(s) esperando · ${cola.sillasLibres} de ${cola.sillasTotal} sillón(es) libre(s)`
                  : `${cola.sillasLibres} de ${cola.sillasTotal} sillón(es) libre(s)`
                : "Te anotamos y te avisamos apenas se libere un sillón."}
            </p>
          </div>
          <SelectorOpcion
            opciones={estado.opciones}
            seleccionada={opcion}
            onCambiar={setOpcionElegida}
            deshabilitado={uniendose}
          />
          <TurnstileWidget onToken={setTurnstileToken} />
          <button
            onClick={unirmeACola}
            disabled={uniendose || (TURNSTILE_REQUERIDO && !turnstileToken)}
            className="mt-4 w-full rounded-xl bg-brand-strong py-4 text-[15px] font-medium text-white transition hover:bg-brand-hover disabled:bg-brand-muted"
          >
            {uniendose
              ? "Conectando con Mercado Pago…"
              : `Pagar${montoElegido} y esperar mi turno`}
          </button>
          {errorCola && (
            <p className="mt-3 text-center text-sm text-brand-ink">{errorCola}</p>
          )}
          <p className="mt-3 text-center text-xs text-tinta-muted">
            Te asignamos el primer sillón que se libere, no necesariamente este
          </p>
        </>
      )}

      {estado.estado === "FUERA_DE_SERVICIO" && (
        <div className="mt-6 rounded-2xl border border-borde bg-marfil p-6 text-center">
          <p className="text-[15px] font-medium">Sillón en mantenimiento</p>
          <p className="mt-2 text-sm text-tinta-muted">
            Disculpá las molestias, pronto vuelve a estar disponible.
          </p>
        </div>
      )}

      <FormCodigoCredito />
    </main>
  );
}
