"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AvisoCorte } from "@/components/AvisoCorte";
import { AvisoFaseSilla } from "@/components/AvisoFaseSilla";
import { CartelFinSesion } from "@/components/CartelFinSesion";
import { SesionEnCurso } from "@/components/SesionEnCurso";
import { TarjetaCredito } from "@/components/TarjetaCredito";
import { formatearTimer, useEstadoSilla } from "@/hooks/useEstadoSilla";
import { formatearDevuelto, useEstadoSesion } from "@/hooks/useEstadoSesion";
import { useAudioDesbloqueado, useAvisoFinSesion } from "@/hooks/useAvisoFinSesion";
import { useWakeLock } from "@/hooks/useWakeLock";
import { confirmarPagoRetorno, confirmarSesion } from "@/lib/api";
import { desbloquearAudio } from "@/lib/audioAviso";
import { mantenerPantallaEncendida } from "@/lib/avisoFin";
import { olvidarSesionActiva, recordarSesionActiva } from "@/lib/sesionActiva";

/** Cuánto se ve el encabezado de "pago confirmado / encendido" una vez que arrancó. */
const SEGUNDOS_ENCABEZADO = 5;

export default function Exito({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const [errorConfirmacion, setErrorConfirmacion] = useState<string | null>(null);
  const [sesionId, setSesionId] = useState<string | null>(null);

  // El id de la sesión lo guardó la landing antes de mandarnos a Mercado
  // Pago. Es lo que nos deja seguir ESTA sesión y no el estado general de la
  // silla — que después de un corte puede estar libre para otra persona.
  useEffect(() => {
    const sid =
      new URLSearchParams(window.location.search).get("sesion") ??
      sessionStorage.getItem(`sesionPendiente:${id}`);
    setSesionId(sid);
    // Mercado Pago puede devolvernos en otra pestaña: la guardamos acá
    // también, así si vuelve a la landing lo traemos de nuevo a esta vista.
    if (sid) recordarSesionActiva(id, sid);
  }, [id]);

  const { sesion, segundos, segundosVentana, segundosSalida, refrescar } = useEstadoSesion(
    sesionId,
    3000,
  );
  // Pantalla encendida mientras el sillón está encendido para este cliente,
  // y aviso (sonido + vibración + cartel) cuando termina el masaje.
  useWakeLock(mantenerPantallaEncendida(sesion?.estado));
  const { cartelVisible, cerrarCartel } = useAvisoFinSesion(sesion);
  const sonidoHabilitado = useAudioDesbloqueado();
  const [confirmando, setConfirmando] = useState(false);
  const [errorSentarse, setErrorSentarse] = useState<string | null>(null);
  // Respaldo para cuando no tenemos el id (ej. el cliente abrió el link de
  // vuelta en otro navegador): al menos mostramos el estado de la silla.
  const {
    estado: silla,
    segundos: segundosSilla,
    segundosSalida: segundosSalidaSilla,
  } = useEstadoSilla(id, 3000);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const paymentId = query.get("payment_id") ?? query.get("collection_id");
    if (!paymentId) {
      // Sin payment_id pero con la sesión: llegó redirigido desde la landing
      // (volvió atrás o reescaneó el QR), no desde Mercado Pago. No hay nada
      // que confirmar, solo seguir la sesión.
      if (query.get("sesion")) return;
      setErrorConfirmacion("Mercado Pago no devolvió el identificador del pago.");
      return;
    }

    let vigente = true;
    confirmarPagoRetorno(id, paymentId)
      .then((r) => {
        // Pago tardío con el sillón ocupado: quedó en la cola.
        if (vigente && r.turnoId) router.replace(`/cola/${r.turnoId}`);
      })
      .catch((error) => {
        if (vigente) {
          setErrorConfirmacion(
            error instanceof Error ? error.message : "No se pudo verificar el pago.",
          );
        }
      });
    return () => {
      vigente = false;
    };
  }, [id, router]);

  // Mercado Pago confirmó tarde y el sillón estaba ocupado: el cliente
  // quedó anotado en la cola. Lo mandamos a seguir su turno.
  useEffect(() => {
    if (sesion?.turnoPagoTardioId) router.replace(`/cola/${sesion.turnoPagoTardioId}`);
  }, [sesion?.turnoPagoTardioId, router]);

  // La sesión terminó: dejamos de arrastrar su id para el próximo escaneo.
  useEffect(() => {
    if (sesion?.estado === "COMPLETADA" || sesion?.estado === "CANCELADA") {
      sessionStorage.removeItem(`sesionPendiente:${id}`);
      olvidarSesionActiva(sesion.id);
    }
  }, [sesion?.estado, sesion?.id, id]);

  async function confirmar() {
    if (!sesionId) return;
    setConfirmando(true);
    setErrorSentarse(null);
    try {
      await confirmarSesion(sesionId);
      await refrescar();
    } catch (e) {
      setErrorSentarse(
        e instanceof Error ? e.message : "No se pudo confirmar, avisá al encargado",
      );
    } finally {
      setConfirmando(false);
    }
  }

  const esperandoConfirmacion = sesion?.estado === "ESPERANDO_CONFIRMACION";
  const enCurso = sesion?.estado === "ACTIVA" && !sesion.interrumpida;
  const interrumpida = sesion?.estado === "ACTIVA" && sesion.interrumpida;
  const esperandoEnergia = sesion?.estado === "ESPERANDO_ENERGIA";
  // Fase SALIDA: terminó el tiempo y la silla hace el pulso de retorno.
  const enSalida = sesion?.estado === "SALIDA";
  const activaSinSesion = !sesion && silla?.estado === "EN_USO";
  const faseSilla = activaSinSesion ? (silla?.fase ?? null) : null;
  const salidaSinSesion = faseSilla === "PAUSA" || faseSilla === "RETORNO";
  // Sesión cancelada SIN vale (con vale se muestra la tarjeta de crédito).
  // Ej.: parada de emergencia del encargado, o el pago nunca llegó.
  const cancelada = sesion?.estado === "CANCELADA" && !sesion.credito;
  const detenidaPorEncargado = cancelada && sesion?.motivoCierre === "parada_de_emergencia";

  const titulo = (() => {
    if (esperandoConfirmacion) return "¡Pago confirmado!";
    if (esperandoEnergia) return "Pago confirmado";
    if (interrumpida) return "Tu masaje está en pausa";
    // Con vale no hay título: la tarjeta del vale ya lo dice todo.
    if (sesion?.credito) return null;
    if (sesion?.estado === "COMPLETADA" || enSalida || salidaSinSesion) return "Terminó tu masaje";
    if (detenidaPorEncargado) return "Se detuvo tu masaje";
    if (cancelada) return "Se canceló tu sesión";
    if (enCurso || activaSinSesion) return "¡Pago confirmado!";
    if (errorConfirmacion) return "No pudimos confirmar el pago";
    return "Confirmando tu pago…";
  })();

  // Mientras está usando el sillón no le ofrecemos irse: que disfrute. El
  // link aparece cuando terminó, se canceló o algo falló.
  const enTurno =
    esperandoConfirmacion ||
    enCurso ||
    interrumpida ||
    esperandoEnergia ||
    enSalida ||
    activaSinSesion;
  const cargandoSesion = Boolean(sesionId) && !sesion && !errorConfirmacion;

  // Con el masaje en curso, el encabezado ("¡Pago confirmado!" y "Tu sillón
  // está encendido. Disfrutá.") se ve unos segundos y se oculta: así el reloj,
  // "Reservar otro turno" y "Avisame cuando termine" quedan a la vista sin
  // scrollear. Si después termina o se corta, el título vuelve a aparecer.
  const [encabezadoVencido, setEncabezadoVencido] = useState(false);
  useEffect(() => {
    if (!enCurso) return;
    const t = setTimeout(() => setEncabezadoVencido(true), SEGUNDOS_ENCABEZADO * 1000);
    return () => clearTimeout(t);
  }, [enCurso]);
  const mostrarEncabezado = !(enCurso && encabezadoVencido);
  const mostrarVolver = !enTurno && !cargandoSesion;

  const timer = sesion ? segundos : segundosSilla;
  const total = (sesion?.duracionMin ?? silla?.duracionMin ?? 0) * 60;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 py-10 text-center">
      {mostrarEncabezado && (
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-salvia-claro">
          {cancelada ? (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M9 6v12M15 6v12"
                stroke="#46543C"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M5 13l4 4L19 7"
                stroke="#46543C"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </div>
      )}
      {mostrarEncabezado && titulo && <h1 className="mt-5 text-2xl font-medium">{titulo}</h1>}

      {esperandoConfirmacion && (
        <>
          <div className="mt-6 w-full rounded-2xl border border-brand bg-brand-soft p-6">
            <p className="text-[15px] font-medium text-brand-ink">
              Sentate en {sesion?.sillaNombre ?? "tu sillón"} y confirmá
            </p>
            <p className="mt-2 text-sm text-brand-ink">
              Lo encendemos cuando toques el botón. Si no confirmás a tiempo, el
              sillón se libera.
            </p>
            <p className="mt-3 text-[44px] font-medium leading-none tabular-nums text-brand-ink">
              {formatearTimer(segundosVentana)}
            </p>
          </div>
          <button
            onClick={confirmar}
            disabled={confirmando}
            className="mt-4 w-full rounded-xl bg-brand-strong py-4 text-[15px] font-medium text-white transition hover:bg-brand-hover disabled:bg-brand-muted"
          >
            {confirmando ? "Confirmando…" : "Ya estoy, confirmar"}
          </button>
          {errorSentarse && (
            <p className="mt-3 text-center text-sm text-brand-ink">{errorSentarse}</p>
          )}
        </>
      )}

      {(enSalida || salidaSinSesion) && (
        <AvisoFaseSilla
          fase={enSalida ? sesion?.fase : faseSilla}
          segundosSalida={enSalida ? segundosSalida : segundosSalidaSilla}
        />
      )}

      {(enCurso || (activaSinSesion && !salidaSinSesion)) && (
        <SesionEnCurso
          sillaNombre={sesion?.sillaNombre ?? silla?.nombre}
          segundos={timer}
          totalSegundos={total}
          fase={sesion ? sesion.fase : faseSilla}
          hrefOtroTurno={`/silla/${id}?nuevo=1`}
          mostrarEncendido={mostrarEncabezado}
          accion={
            // Quien no pasó por "Ya estoy, confirmar" en esta pestaña (recargó,
            // o Mercado Pago lo devolvió a otra) todavía no habilitó el sonido.
            enCurso && (
              <div className="mt-3 w-full">
                {sonidoHabilitado ? (
                  <p className="rounded-xl bg-panal px-4 py-3.5 text-center text-[13px] text-tinta-suave">
                    Te avisamos con un sonido cuando termine. Dejá esta página abierta.
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={desbloquearAudio}
                    className="w-full rounded-xl bg-brand-strong py-3.5 text-[15px] font-medium text-white transition hover:bg-brand-hover"
                  >
                    Avisame cuando termine
                  </button>
                )}
              </div>
            )
          }
          nota={
            sesion && sesion.segundosCompensados > 0
              ? `Hubo ${sesion.cortes === 1 ? "un corte de luz" : `${sesion.cortes} cortes de luz`}: te devolvimos ${formatearDevuelto(sesion.segundosCompensados)}`
              : undefined
          }
        />
      )}

      {cartelVisible && enSalida && (
        <CartelFinSesion
          fase={sesion?.fase}
          segundosSalida={segundosSalida}
          onCerrar={cerrarCartel}
        />
      )}

      {interrumpida && (
        <AvisoCorte
          compensados={
            sesion && sesion.segundosCompensados > 0
              ? formatearDevuelto(sesion.segundosCompensados)
              : undefined
          }
        />
      )}

      {esperandoEnergia && (
        <div className="mt-6 w-full rounded-2xl border border-arena bg-panal p-6">
          <p className="text-[15px] font-medium">El sillón está sin luz</p>
          <p className="mt-2 text-sm text-tinta-suave">
            Tu pago entró bien y el sillón te está reservado. Lo encendemos automáticamente
            apenas vuelva la energía — no hace falta que hagas nada.
          </p>
          <p className="mt-3 text-xs text-arena">
            Si no vuelve en unos minutos te dejamos un vale para usar cuando quieras
          </p>
        </div>
      )}

      {sesion?.credito && (
        <TarjetaCredito
          credito={sesion.credito}
          titulo={
            sesion.motivoCierre === "sin_energia_al_pagar"
              ? "No pudimos encender el sillón"
              : "Se cortó la luz"
          }
          detalle={`No perdés tu turno. Te queda un vale por ${sesion.credito.duracionMin} minutos.`}
        />
      )}

      {sesion?.estado === "COMPLETADA" && (
        <p className="mt-4 text-sm text-tinta-suave">
          ¡Gracias por venir!
          {sesion.segundosCompensados > 0 &&
            ` Por los cortes te sumamos ${formatearDevuelto(sesion.segundosCompensados)}.`}
        </p>
      )}

      {detenidaPorEncargado && (
        <p className="mt-2 text-sm text-tinta-suave">
          El encargado detuvo el sillón antes de que se cumpliera tu tiempo.
          Avisale para que lo resuelvan con vos.
        </p>
      )}

      {cancelada && !detenidaPorEncargado && (
        <p className="mt-2 text-sm text-tinta-suave">
          {sesion?.motivoCierre === "pago_no_recibido"
            ? "No llegamos a recibir tu pago y el sillón quedó libre. Si pagaste, avisale al encargado y no vuelvas a pagar."
            : sesion?.motivoCierre === "no_confirmo_a_tiempo"
              ? "No llegaste a confirmar a tiempo y el sillón quedó libre. Si ya pagaste, avisale al encargado."
              : "La sesión se cerró antes de tiempo. Avisale al encargado."}
        </p>
      )}

      {!sesion && !activaSinSesion && (
        <p className="mt-2 text-sm text-tinta-suave">
          {errorConfirmacion
            ? `${errorConfirmacion} Avisá al encargado y no vuelvas a pagar.`
            : "Estamos verificando el pago y encendiendo tu sillón…"}
        </p>
      )}

      {enTurno && !(enCurso || (activaSinSesion && !salidaSinSesion)) && (
        <Link
          href={`/silla/${id}?nuevo=1`}
          className="mt-8 text-sm text-tinta-muted underline underline-offset-4"
        >
          ¿Venís acompañado? Reservar otro turno
        </Link>
      )}

      {mostrarVolver && (
        <Link
          href={`/silla/${id}`}
          className="mt-8 text-sm text-tinta-muted underline underline-offset-4"
        >
          Ver estado del sillón
        </Link>
      )}
    </main>
  );
}
