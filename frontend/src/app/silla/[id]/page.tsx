"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EstadoBadge } from "@/components/EstadoBadge";
import { FormCodigoCredito } from "@/components/FormCodigoCredito";
import { SelectorOpcion } from "@/components/SelectorOpcion";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { formatearTimer, useEstadoSilla } from "@/hooks/useEstadoSilla";
import { iniciarCheckout, obtenerResumenCola, unirseCola } from "@/lib/api";
import { debeSondearAhora } from "@/lib/polling";
import {
  decidirPago,
  type PendienteEnOtroSillon,
  type ReservaViva,
} from "@/lib/reservas";
import {
  recordarSesionActiva,
  recordarTurno,
  reservaPendienteEnOtroSillon,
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
  const [colaConsultada, setColaConsultada] = useState(false);
  const [pendienteEnOtro, setPendienteEnOtro] = useState<PendienteEnOtroSillon | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  // Cada token de Turnstile sirve una sola vez: tras un intento rechazado se
  // vuelve a montar el widget para pedir otro.
  const [intento, setIntento] = useState(0);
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
  const pago = decidirPago({
    sillaId: id,
    estado: estadoSilla,
    sinEnergia,
    reservaPendientePropia: pendientePropia,
    pendienteEnOtro,
    cola,
    colaConsultada,
  });
  const otroSillon = pago.modo === "otro" ? pago.sillon : null;
  const opciones = otroSillon?.opciones ?? estado?.opciones ?? [];
  const opcion: NumeroOpcion = opcionElegida ?? estado?.opcionPorDefecto ?? 2;
  const elegida = opciones.find((o) => o.opcion === opcion) ?? null;
  const montoElegido = elegida ? ` $${elegida.precio.toLocaleString("es-AR")}` : "";

  // Cómo están los demás sillones y la fila: con eso se decide si, estando
  // este ocupado, hay otro para asignarle directo o le toca esperar.
  const consultarCola = useCallback(async () => {
    try {
      const [resumen, pendiente] = await Promise.all([
        obtenerResumenCola(),
        reservaPendienteEnOtroSillon(id),
      ]);
      setCola(resumen);
      setPendienteEnOtro(pendiente);
      return resumen;
    } catch {
      return null; // silencioso: no bloquea la vista principal
    } finally {
      setColaConsultada(true);
    }
  }, [id]);

  useEffect(() => {
    function cargar() {
      // Mismo criterio de pausa-en-oculto que los hooks de useEstado* (ver
      // su comentario): no tiene sentido sondear la cola si nadie está
      // mirando esta pestaña en este momento.
      const oculto = document.visibilityState === "hidden";
      if (debeSondearAhora({ oculto, pausarEnOculto: true })) consultarCola();
    }

    cargar();
    const intervalo = setInterval(cargar, 5000);
    document.addEventListener("visibilitychange", cargar);
    return () => {
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", cargar);
    };
  }, [consultarCola]);

  function intentoFallido(mensaje: string) {
    setErrorPago(mensaje);
    setPagando(false);
    setTurnstileToken(null);
    setIntento((n) => n + 1);
  }

  async function pagar() {
    if (pago.modo !== "este" && pago.modo !== "otro" && pago.modo !== "cola") return;
    setPagando(true);
    setErrorPago(null);
    try {
      if (pago.modo === "cola") {
        // Pudo liberarse un sillón desde el último sondeo: mejor ofrecérselo
        // que cobrarle un lugar en la fila.
        const resumen = await consultarCola();
        if (resumen?.sillaLibre) {
          setErrorPago(`Se liberó el ${resumen.sillaLibre.nombre}: ya podés pagarlo sin esperar.`);
          setPagando(false);
          return;
        }
        const { turnoId, initPoint } = await unirseCola(turnstileToken, opcion, id);
        recordarTurno(turnoId, id);
        // Recordamos desde qué silla (QR) arrancó, para que si se arrepiente en
        // Mercado Pago el "Volver a empezar" lo traiga de vuelta acá.
        sessionStorage.setItem(`sillaOrigen:${turnoId}`, id);
        window.location.href = initPoint;
        return;
      }

      // El sillón que se paga puede no ser el del QR (modo "otro"): de acá en
      // más la sesión es de ESE sillón, y Mercado Pago vuelve a su página.
      const destino = pago.modo === "otro" ? pago.sillon.id : id;
      const { sesionId, initPoint } = await iniciarCheckout(
        destino,
        turnstileToken,
        opcion,
        pago.reemplazar,
      );
      // Lo guardamos para que /fracaso pueda liberar la silla al toque si
      // el cliente cancela, y para que /exito pueda seguir ESTA sesión
      // (cortes de luz, vales) y no el estado general de la silla.
      sessionStorage.setItem(`sesionPendiente:${destino}`, sesionId);
      recordarSesionActiva(destino, sesionId);
      window.location.href = initPoint;
    } catch (e) {
      intentoFallido(e instanceof Error ? e.message : "No se pudo iniciar el pago");
      // Alguien se adelantó, o hay fila: la pantalla pasa sola a lo que
      // corresponda (otro sillón o la cola) y él decide si paga.
      consultarCola();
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

      {otroSillon && (
        <div className="mt-6 rounded-2xl border border-brand bg-brand-soft p-6 text-center">
          <p className="text-xl font-medium text-brand-ink">Te toca el {otroSillon.nombre}</p>
          <p className="mt-2 text-sm text-brand-ink">
            {estado.nombre} no está disponible, pero el {otroSillon.nombre} está libre.
            Al pagar se enciende ese.
          </p>
        </div>
      )}

      {/* Quien mira un sillón ocupado ve un solo reloj: lo que falta para que
          quede libre (masaje + pausa + retorno). Si viera el reloj del masaje,
          llegaría a 0 y volvería a arrancar con la salida. */}
      {estado.estado === "EN_USO" && !sinEnergia && !otroSillon && pago.modo !== "este" && (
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
        pago.modo === "cola" && (
          <div className="mt-6 rounded-2xl border border-borde bg-marfil p-6 text-center">
            <p className="text-[15px] font-medium">Este sillón está reservado</p>
            <p className="mt-2 text-sm text-tinta-muted">
              Alguien está por usarlo. Si no se confirma en unos minutos, vuelve
              a quedar libre.
            </p>
          </div>
        )}

      {pago.modo === "cola" && (
        <div className="mt-4 rounded-2xl border border-borde bg-marfil p-6 text-center">
          <p className="text-[15px] font-medium">Pagá y esperá tu turno</p>
          <p className="mt-2 text-sm text-tinta-muted">
            {!cola
              ? "Te anotamos y te avisamos apenas se libere un sillón."
              : cola.enCola === 0
                ? "No hay nadie esperando: sos el próximo."
                : cola.enCola === 1
                  ? "Hay 1 persona esperando antes que vos."
                  : `Hay ${cola.enCola} personas esperando antes que vos.`}
          </p>
        </div>
      )}

      {(pago.modo === "este" || pago.modo === "otro" || pago.modo === "cola") && (
        <>
          {(pago.modo === "este" || pago.modo === "otro") && pago.reemplazar && (
            <div className="mt-6 rounded-xl bg-panal px-4 py-3.5 text-center text-[13px] text-tinta-suave">
              Tenés un pago sin terminar en {otroSillon ? `el ${otroSillon.nombre}` : "este sillón"}.
              Podés volver a pagarlo acá: el sillón sigue guardado para vos.
            </div>
          )}
          <SelectorOpcion
            opciones={opciones}
            seleccionada={opcion}
            onCambiar={setOpcionElegida}
            deshabilitado={pagando}
          />
          <TurnstileWidget key={intento} onToken={setTurnstileToken} />
          <button
            onClick={pagar}
            disabled={pagando || (TURNSTILE_REQUERIDO && !turnstileToken)}
            className="mt-4 w-full rounded-xl bg-brand-strong py-4 text-[15px] font-medium text-white transition hover:bg-brand-hover disabled:bg-brand-muted"
          >
            {pagando
              ? "Conectando con Mercado Pago…"
              : pago.modo === "cola"
                ? `Pagar${montoElegido} y esperar mi turno`
                : otroSillon
                  ? `Pagar${montoElegido} y usar el ${otroSillon.nombre}`
                  : `Pagar${montoElegido} y empezar`}
          </button>
          {errorPago && (
            <p className="mt-3 text-center text-sm text-brand-ink">{errorPago}</p>
          )}
          <p className="mt-3 text-center text-xs text-tinta-muted">
            {pago.modo === "cola"
              ? "Te asignamos el primer sillón que se libere, no necesariamente este"
              : "Pago seguro con Mercado Pago"}
          </p>
          {pago.modo !== "cola" && (
            <p className="mt-1.5 text-center text-xs text-arena">
              El sillón se enciende solo al confirmarse el pago
            </p>
          )}
          <div className="mt-5 flex items-center gap-3 rounded-xl bg-panal px-4 py-3.5 text-[13px] text-tinta-suave">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
              <path
                d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20.5a2 2 0 0 0 4 0"
                stroke="#6E6759"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Dejá esta página abierta: te avisamos cuando termine</span>
          </div>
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
