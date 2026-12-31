"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { AvisoCorte } from "@/components/AvisoCorte";
import { AvisoFaseSilla } from "@/components/AvisoFaseSilla";
import { AvisoSonidoFin } from "@/components/AvisoSonidoFin";
import { CartelFinSesion } from "@/components/CartelFinSesion";
import { SesionEnCurso } from "@/components/SesionEnCurso";
import { TarjetaCredito } from "@/components/TarjetaCredito";
import { confirmarTurno, obtenerEstadoSillas } from "@/lib/api";
import { textoVale } from "@/lib/reservas";
import { olvidarTurno, recordarTurno, sillaOrigenDeTurno } from "@/lib/sesionActiva";
import { formatearTimer } from "@/hooks/useEstadoSilla";
import { useEstadoTurno } from "@/hooks/useEstadoTurno";
import { useAvisoFinSesion } from "@/hooks/useAvisoFinSesion";
import { useWakeLock } from "@/hooks/useWakeLock";
import { desbloquearAudio } from "@/lib/audioAviso";
import { mantenerPantallaEncendidaTurno } from "@/lib/avisoFin";

function formatearVentana(segundos: number | null): string {
  if (segundos === null) return "--:--";
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function EstadoTurno({
  params,
}: {
  params: Promise<{ turnoId: string }>;
}) {
  const { turnoId } = use(params);
  const { turno, segundosVentana, segundosSesion, segundosProximaSilla, segundosSalida, error } =
    useEstadoTurno(turnoId, 3000);
  // Pantalla encendida mientras espera, confirma y usa el sillón; y el mismo
  // aviso de fin (sonido + vibración + cartel) que el pago directo, a partir
  // del estado de la sesión que el turno trae en `sesionEstado`.
  useWakeLock(mantenerPantallaEncendidaTurno(turno?.estado));
  const { cartelVisible, cerrarCartel } = useAvisoFinSesion(
    turno ? { id: turno.id, estado: turno.sesionEstado } : null,
  );
  const [confirmando, setConfirmando] = useState(false);
  const [errorConfirmar, setErrorConfirmar] = useState<string | null>(null);

  // Mientras el turno sigue en pie lo recordamos (Mercado Pago puede devolver
  // en otra pestaña); una vez que termina, lo olvidamos para que no figure
  // como "turno en curso" cuando el cliente vuelva a escanear un QR.
  const estadoTurno = turno?.estado;
  useEffect(() => {
    if (!estadoTurno) return;
    if (estadoTurno === "COMPLETADA" || estadoTurno === "CANCELADA") olvidarTurno(turnoId);
    else if (estadoTurno !== "ESPERANDO_PAGO") recordarTurno(turnoId);
  }, [estadoTurno, turnoId]);

  // Le tocó un sillón: tiene 2 minutos para confirmar. Vibra y cambia el
  // título de la pestaña para que lo note aunque no esté mirando la pantalla.
  useEffect(() => {
    if (estadoTurno !== "ASIGNADO") return;
    try {
      navigator.vibrate?.([300, 150, 300, 150, 300]);
    } catch {
      // sin vibración (iPhone, escritorio): queda el aviso en pantalla
    }
    const tituloAnterior = document.title;
    document.title = "¡Te toca! Confirmá tu sillón";
    return () => {
      document.title = tituloAnterior;
    };
  }, [estadoTurno]);

  const [hrefReintento, setHrefReintento] = useState("/");
  useEffect(() => {
    const sillaOrigen =
      sessionStorage.getItem(`sillaOrigen:${turnoId}`) ?? sillaOrigenDeTurno(turnoId);
    if (sillaOrigen) {
      setHrefReintento(`/silla/${sillaOrigen}`);
      return;
    }
    // Turno anotado sin sillón de origen conocido (otra pestaña, storage
    // limpio, vale): cualquier sillón sirve para pagar otro turno, así que
    // tomamos uno del local en vez de mandar a la home, que no tiene qué pagar.
    let vigente = true;
    obtenerEstadoSillas()
      .then((sillas) => {
        if (vigente && sillas[0]) setHrefReintento(`/silla/${sillas[0].id}`);
      })
      .catch(() => {});
    return () => {
      vigente = false;
    };
  }, [turnoId]);

  // Al terminar, el link vuelve al sillón que usó (donde puede pagar otro
  // turno); si no lo sabemos, al sillón donde entró a la cola.
  const hrefSillon = turno?.sillaAsignada
    ? `/silla/${turno.sillaAsignada.id}`
    : hrefReintento;

  // Mismo criterio que el bloque <SesionEnCurso>, que ya trae su botón.
  const mostrandoSesion =
    turno?.estado === "EN_USO" &&
    !turno.interrumpida &&
    turno.sesionEstado !== "ESPERANDO_ENERGIA" &&
    turno.fase !== "PAUSA" &&
    turno.fase !== "RETORNO";

  async function confirmar() {
    // Antes de cualquier await, para que Safari lo cuente como gesto (ver
    // lib/audioAviso.ts): así el sonido de fin ya queda habilitado.
    desbloquearAudio();
    setConfirmando(true);
    setErrorConfirmar(null);
    try {
      await confirmarTurno(turnoId);
    } catch (e) {
      setErrorConfirmar(
        e instanceof Error ? e.message : "No se pudo confirmar, avisá al encargado",
      );
      setConfirmando(false);
    }
  }

  if (error && !turno) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
        <p className="text-lg font-medium">No pudimos conectar</p>
        <p className="mt-2 text-sm text-tinta-muted">
          Revisá tu conexión e intentá de nuevo en unos segundos.
        </p>
      </main>
    );
  }

  if (!turno) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md items-center justify-center px-6">
        <p className="animate-pulse text-sm text-tinta-muted">Cargando…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <p className="text-xs uppercase tracking-[0.12em] text-tinta-muted">Tu turno</p>
      {turno.codigo && (
        <p className="mt-1.5 text-4xl font-medium tabular-nums">{turno.codigo}</p>
      )}

      {turno.estado === "ESPERANDO_PAGO" && (
        <p className="mt-6 animate-pulse text-sm text-tinta-suave">
          Confirmando tu pago…
        </p>
      )}

      {turno.estado === "EN_COLA" && turno.sinEnergia && (
        <>
          <div className="mt-6 w-full rounded-2xl border border-arena bg-panal p-6">
            <p className="text-[15px] font-medium">El local está sin luz</p>
            <p className="mt-2 text-sm text-tinta-suave">
              Tu turno no se pierde: apenas vuelva la energía te asignamos un sillón.
            </p>
          </div>
          <p className="mt-4 text-sm text-tinta-suave">
            Dejá esta pantalla abierta — te avisamos acá apenas te toque.
          </p>
        </>
      )}

      {turno.estado === "EN_COLA" && !turno.sinEnergia && (
        <>
          {turno.posicion === 0 ? (
            <div className="mt-6 w-full rounded-2xl border border-borde bg-marfil p-6">
              <p className="text-xl font-medium">¡Sos el siguiente!</p>
              <p className="mt-2 text-sm text-tinta-suave">
                {turno.sillasLibres === 0
                  ? "Apenas se libere un sillón, te toca a vos."
                  : "Ya hay un sillón libre, te lo estamos asignando."}
              </p>
            </div>
          ) : (
            <div className="mt-6 w-full rounded-2xl border border-borde bg-marfil p-6">
              <p className="text-[13px] text-tinta-muted">
                {turno.posicion === 1 ? "Hay una persona antes que vos" : "Personas antes que vos"}
              </p>
              {turno.posicion !== 1 && (
                <p className="mt-1.5 text-[40px] font-medium leading-none tabular-nums">
                  {turno.posicion ?? "–"}
                </p>
              )}
              <p className="mt-2 text-sm text-tinta-suave">
                {turno.sillasLibres === 0
                  ? "Todos los sillones están ocupados"
                  : `${turno.sillasLibres} sillón(es) libre(s) ahora`}
              </p>
            </div>
          )}
          {turno.sillasLibres === 0 && segundosProximaSilla !== null && (
            <div className="mt-4 w-full rounded-2xl border border-borde bg-marfil p-5">
              {/* Masaje + pausa + retorno del sillón que se libera primero:
                  baja de corrido, sin llegar a 0 y volver a arrancar. */}
              <p className="text-[13px] text-tinta-muted">Se libera un sillón en</p>
              <p className="mt-1.5 text-[36px] font-medium leading-none tabular-nums">
                {formatearTimer(segundosProximaSilla)}
              </p>
            </div>
          )}
          <p className="mt-4 text-sm text-tinta-suave">
            Dejá esta pantalla abierta — te avisamos acá apenas te toque.
          </p>
        </>
      )}

      {turno.estado === "ASIGNADO" && (
        <>
          <div className="mt-6 rounded-2xl border border-brand bg-brand-soft p-6">
            <p className="text-[15px] font-medium text-brand-ink">
              ¡Te toca {turno.sillaAsignada?.nombre ?? "tu sillón"}!
            </p>
            <p className="mt-2 text-sm text-brand-ink">
              Confirmá antes de que se acabe el tiempo, o pasás al siguiente.
            </p>
            <p className="mt-3 text-[44px] font-medium leading-none tabular-nums text-brand-ink">
              {formatearVentana(segundosVentana)}
            </p>
          </div>
          <button
            onClick={confirmar}
            disabled={confirmando}
            className="mt-4 w-full rounded-xl bg-brand-strong py-4 text-[15px] font-medium text-white transition hover:bg-brand-hover disabled:bg-brand-muted"
          >
            {confirmando ? "Confirmando…" : "Ya estoy, confirmar"}
          </button>
          {errorConfirmar && (
            <p className="mt-3 text-center text-sm text-brand-ink">{errorConfirmar}</p>
          )}
        </>
      )}

      {turno.estado === "EN_USO" && turno.interrumpida && <AvisoCorte />}

      {turno.estado === "EN_USO" && turno.sesionEstado === "ESPERANDO_ENERGIA" && (
        <div className="mt-6 w-full rounded-2xl border border-arena bg-panal p-6">
          <p className="text-[15px] font-medium">El sillón está sin luz</p>
          <p className="mt-2 text-sm text-tinta-suave">
            Tu turno sigue siendo tuyo. Lo encendemos automáticamente apenas vuelva la
            energía.
          </p>
        </div>
      )}

      {turno.estado === "EN_USO" &&
        !turno.interrumpida &&
        (turno.fase === "PAUSA" || turno.fase === "RETORNO") && (
          <>
            <p className="mt-2 text-sm text-tinta-suave">Terminó tu masaje</p>
            <AvisoFaseSilla fase={turno.fase} segundosSalida={segundosSalida} />
          </>
        )}

      {turno.estado === "EN_USO" &&
        !turno.interrumpida &&
        turno.sesionEstado !== "ESPERANDO_ENERGIA" &&
        turno.fase !== "PAUSA" &&
        turno.fase !== "RETORNO" && (
        <SesionEnCurso
          sillaNombre={turno.sillaAsignada?.nombre}
          segundos={segundosSesion}
          totalSegundos={turno.duracionMin * 60}
          fase={turno.fase}
          hrefOtroTurno={`${hrefSillon}?nuevo=1`}
          accion={<AvisoSonidoFin destino={{ turnoId }} />}
        />
      )}

      {cartelVisible &&
        turno.estado === "EN_USO" &&
        (turno.fase === "PAUSA" || turno.fase === "RETORNO") && (
          <CartelFinSesion
            fase={turno.fase}
            segundosSalida={segundosSalida}
            onCerrar={cerrarCartel}
          />
        )}

      {(turno.estado === "EN_COLA" ||
        turno.estado === "ASIGNADO" ||
        (turno.estado === "EN_USO" && !mostrandoSesion)) && (
        <Link
          href={`${hrefSillon}?nuevo=1`}
          className="mt-8 text-sm text-tinta-muted underline underline-offset-4"
        >
          ¿Venís acompañado? Reservar otro turno
        </Link>
      )}

      {turno.estado === "COMPLETADA" && (
        <>
          <p className="mt-6 text-sm text-tinta-suave">
            Terminó tu sesión. ¡Gracias por venir!
          </p>
          <Link
            href={hrefSillon}
            className="mt-8 text-sm text-tinta-muted underline underline-offset-4"
          >
            Ver estado del sillón
          </Link>
        </>
      )}

      {turno.estado === "CANCELADA" && turno.credito && (
        <>
          <TarjetaCredito
            credito={turno.credito}
            {...textoVale(turno.credito)}
          />
          <Link
            href={hrefSillon}
            className="mt-8 text-sm text-tinta-muted underline underline-offset-4"
          >
            Ver estado del sillón
          </Link>
        </>
      )}

      {turno.estado === "CANCELADA" && !turno.credito && (
        <>
          <p className="mt-6 text-sm text-tinta-suave">
            Tu turno se canceló (no llegaste a confirmar a tiempo, o venció la
            espera del pago).
          </p>
          <Link
            href={hrefReintento}
            className="mt-6 text-sm text-tinta-muted underline underline-offset-4"
          >
            Volver a empezar
          </Link>
        </>
      )}
    </main>
  );
}
