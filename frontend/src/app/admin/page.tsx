"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EstadoBadge } from "@/components/EstadoBadge";
import { Desplegable } from "@/components/Desplegable";
import { FormSilla } from "@/components/FormSilla";
import { SelectorPeriodo } from "@/components/SelectorPeriodo";
import {
  activarManual,
  anularCredito,
  cerrarSesion,
  login,
  obtenerColaAdmin,
  obtenerCreditos,
  obtenerHistorial,
  obtenerMetricas,
  obtenerPagosRevision,
  obtenerSillasAdmin,
  pararEmergencia,
  probarSilla,
  resolverPago,
  verificarSesion,
} from "@/lib/api";
import type { MetricasAdmin } from "@/lib/api";
import type {
  CreditoAdmin,
  FiltroOperaciones,
  PagoRevision,
  ResolverPagoPayload,
  ResultadoPrueba,
  SesionAdmin,
  SillaAdmin,
  TurnoColaAdmin,
  UsuarioAdmin,
} from "@/lib/tipos";

export default function Admin() {
  const [sesion, setSesion] = useState<UsuarioAdmin | null>(null);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    // La sesión vive en una cookie httpOnly (Bloque A del hardening): acá
    // no hay ningún token que leer, solo preguntarle al backend si la
    // cookie que mandó el navegador sigue siendo válida.
    verificarSesion()
      .then(setSesion)
      .finally(() => setListo(true));
  }, []);

  if (!listo) return null;

  return sesion ? (
    <Dashboard
      onCerrarSesion={async () => {
        try {
          await cerrarSesion();
        } finally {
          setSesion(null);
        }
      }}
    />
  ) : (
    <Login onLogin={() => verificarSesion().then(setSesion)} />
  );
}

/* ---------- Login ---------- */

function Login({ onLogin }: { onLogin: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setCargando(true);
    setError(null);
    try {
      await login(email, password);
      onLogin();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar sesión");
      setCargando(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 sm:px-6">
      <p className="text-xs uppercase tracking-[0.12em] text-tinta-muted">
        Relajá
      </p>
      <h1 className="mt-1.5 text-2xl font-medium">Panel del local</h1>
      <form onSubmit={entrar} className="mt-8 flex flex-col gap-3">
        <input
          type="email"
          required
          placeholder="tu@email.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded-xl border border-borde bg-marfil px-4 py-3.5 text-base outline-none placeholder:text-arena focus:border-borde-fuerte"
        />
        <input
          type="password"
          required
          placeholder="Contraseña"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="rounded-xl border border-borde bg-marfil px-4 py-3.5 text-base outline-none placeholder:text-arena focus:border-borde-fuerte"
        />
        <button
          type="submit"
          disabled={cargando}
          className="mt-2 rounded-xl bg-brand-strong py-3.5 text-[15px] font-medium text-white transition hover:bg-brand-hover disabled:bg-brand-muted"
        >
          {cargando ? "Entrando…" : "Entrar"}
        </button>
        {error && (
          <p className="text-center text-sm text-brand-ink">{error}</p>
        )}
      </form>
    </main>
  );
}

/* ---------- Dashboard ---------- */

/** Filas por página en "Operaciones" y "Vales". */
const TAM_PAGINA = 10;

/** Índice (base 0) de la última página para `total` filas. */
function ultimaPagina(total: number) {
  return Math.max(0, Math.ceil(total / TAM_PAGINA) - 1);
}

/**
 * Botones del panel. Mobile primero: alto mínimo de 40 px para que se
 * toquen bien con el pulgar; en pantallas ≥ sm vuelven a su tamaño compacto.
 */
const BTN_BASE =
  "inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-[10px] border px-3.5 py-2 text-[13px] transition disabled:opacity-50 sm:min-h-0 sm:px-3";
const BTN = `${BTN_BASE} border-borde-fuerte text-tinta-suave hover:bg-panal`;
const BTN_PELIGRO = `${BTN_BASE} border-brand-borde text-brand-ink hover:bg-brand-soft`;
const BTN_SUAVE = `${BTN_BASE} border-transparent text-tinta-muted hover:bg-panal`;

/** Sillón de origen de un vale: el de la sesión cortada o el del turno que se venció. */
function sillonDelVale(c: CreditoAdmin): string {
  return c.sesionOrigen?.silla?.nombre ?? c.turnoOrigen?.silla?.nombre ?? "—";
}

function formatoFecha(iso: string) {
  // Siempre en hora del local, no del navegador de quien abre el panel.
  return new Date(iso).toLocaleString("es-AR", {
    timeZone: "America/Argentina/San_Juan",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Dashboard({
  onCerrarSesion,
}: {
  onCerrarSesion: () => void;
}) {
  const [sillas, setSillas] = useState<SillaAdmin[]>([]);
  /** Página visible de "Operaciones". */
  const [sesiones, setSesiones] = useState<SesionAdmin[]>([]);
  const [totalSesiones, setTotalSesiones] = useState(0);
  const [ingresosFiltro, setIngresosFiltro] = useState<number | null>(null);
  const [paginaOps, setPaginaOps] = useState(0);
  /** Lo que el dueño va tocando en la barra de filtros… */
  const [filtros, setFiltros] = useState<FiltroOperaciones>({});
  /** …y lo que efectivamente se le pide al backend (con un respiro al tipear). */
  const [filtrosAplicados, setFiltrosAplicados] = useState<FiltroOperaciones>({});
  const [valeAAnular, setValeAAnular] = useState<CreditoAdmin | null>(null);
  /** Operaciones recargándose por un cambio de filtro o de página (no por el refresco cada 5 s). */
  const [cargandoOps, setCargandoOps] = useState(true);
  /** Métricas de arriba (hoy / mes), calculadas en el backend. */
  const [metricas, setMetricas] = useState<MetricasAdmin | null>(null);
  /** Página visible de "Vales por cortes de energía". */
  const [creditos, setCreditos] = useState<CreditoAdmin[]>([]);
  const [totalCreditos, setTotalCreditos] = useState(0);
  const [paginaVales, setPaginaVales] = useState(0);
  const [pagosRevision, setPagosRevision] = useState<PagoRevision[]>([]);
  const [cola, setCola] = useState<TurnoColaAdmin[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [accionando, setAccionando] = useState<string | null>(null);
  /** null = cerrado, "nueva" = alta, SillaAdmin = edición */
  const [form, setForm] = useState<"nueva" | SillaAdmin | null>(null);
  const [pruebas, setPruebas] = useState<
    Record<string, ResultadoPrueba | "cargando" | { error: string }>
  >({});
  const [confirmarParar, setConfirmarParar] = useState<SillaAdmin | null>(null);
  const [resolviendo, setResolviendo] = useState<string | null>(null);
  /** Duración del vale (minutos) para pagos sin sesión/turno asociado. */
  const [duracionVale, setDuracionVale] = useState<Record<string, number>>({});
  /** Para descartar respuestas viejas si el usuario cambia de página mientras carga. */
  const ultimoPedido = useRef(0);
  const ultimoPedidoOps = useRef(0);

  const manejarError = useCallback(
    (e: unknown) => {
      const mensaje = e instanceof Error ? e.message : "Error de conexión";
      if (mensaje.includes("401")) onCerrarSesion();
      setError(mensaje);
    },
    [onCerrarSesion],
  );

  /**
   * "Operaciones" se pide aparte del resto del panel: al cambiar un filtro o
   * de página solo se espera este pedido, no los otros cinco.
   */
  const cargarOps = useCallback(async () => {
    const pedido = ++ultimoPedidoOps.current;
    try {
      const ops = await obtenerHistorial(TAM_PAGINA, paginaOps * TAM_PAGINA, filtrosAplicados);
      if (pedido !== ultimoPedidoOps.current) return;
      setSesiones(ops.items);
      setTotalSesiones(ops.total);
      setIngresosFiltro(ops.resumen?.ingresos ?? null);
      // Si la lista se achicó y la página actual ya no existe, volver a la última.
      setPaginaOps((p) => Math.min(p, ultimaPagina(ops.total)));
    } catch (e) {
      if (pedido !== ultimoPedidoOps.current) return;
      manejarError(e);
    } finally {
      if (pedido === ultimoPedidoOps.current) setCargandoOps(false);
    }
  }, [manejarError, paginaOps, filtrosAplicados]);

  const cargarResto = useCallback(async () => {
    const pedido = ++ultimoPedido.current;
    try {
      const [s, m, c, pr, co] = await Promise.all([
        obtenerSillasAdmin(),
        obtenerMetricas(),
        obtenerCreditos(TAM_PAGINA, paginaVales * TAM_PAGINA),
        obtenerPagosRevision(50),
        obtenerColaAdmin(),
      ]);
      if (pedido !== ultimoPedido.current) return;
      setSillas(s);
      setMetricas(m);
      setCreditos(c.items);
      setTotalCreditos(c.total);
      setPagosRevision(pr);
      setCola(co);
      setPaginaVales((p) => Math.min(p, ultimaPagina(c.total)));
      setError(null);
    } catch (e) {
      if (pedido !== ultimoPedido.current) return;
      manejarError(e);
    }
  }, [manejarError, paginaVales]);

  /** Todo el panel (después de una acción: activar, parar, resolver, anular). */
  const cargar = useCallback(async () => {
    await Promise.all([cargarResto(), cargarOps()]);
  }, [cargarResto, cargarOps]);

  function cambiarPaginaOps(pagina: number) {
    setCargandoOps(true);
    setPaginaOps(pagina);
  }

  // Los filtros se aplican un instante después del último cambio (si se
  // tocan varios seguidos, un solo pedido) y siempre vuelven a la página 1.
  // La tabla pasa a "cargando" en el momento del toque, no cuando sale el
  // pedido. Si la combinación es inválida (rango invertido) no se aplica: la
  // barra ya muestra el aviso.
  useEffect(() => {
    if (problemaFiltros(filtros)) return;
    setCargandoOps(true);
    const id = setTimeout(() => {
      setFiltrosAplicados(filtros);
      setPaginaOps(0);
    }, 120);
    return () => clearTimeout(id);
  }, [filtros]);

  useEffect(() => {
    cargarResto();
    const id = setInterval(cargarResto, 5000);
    return () => clearInterval(id);
  }, [cargarResto]);

  useEffect(() => {
    cargarOps();
    const id = setInterval(cargarOps, 5000);
    return () => clearInterval(id);
  }, [cargarOps]);

  async function probar(sillaId: string) {
    setPruebas((p) => ({ ...p, [sillaId]: "cargando" }));
    try {
      const r = await probarSilla(sillaId);
      setPruebas((p) => ({ ...p, [sillaId]: r }));
    } catch (e) {
      setPruebas((p) => ({
        ...p,
        [sillaId]: { error: e instanceof Error ? e.message : "Falló la prueba" },
      }));
    }
  }

  async function accion(
    sillaId: string,
    fn: (id: string) => Promise<unknown>,
  ) {
    setAccionando(sillaId);
    try {
      await fn(sillaId);
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "La acción falló");
    } finally {
      setAccionando(null);
    }
  }

  /**
   * Resuelve a mano un pago aprobado que no activó ningún servicio, o que se
   * marcó como reembolsado (Bloque B). Para 'emitir_vale' sin sesión ni
   * turno asociado, hace falta indicar la duración a mano (ver `duracionVale`).
   */
  async function resolver(pago: PagoRevision, accion: ResolverPagoPayload["accion"]) {
    setResolviendo(pago.id);
    try {
      const sinReferencia = !pago.sesion && !pago.turno;
      await resolverPago(pago.id, {
        accion,
        duracionMinVale:
          accion === "emitir_vale" && sinReferencia ? duracionVale[pago.id] : undefined,
      });
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo resolver el pago");
    } finally {
      setResolviendo(null);
    }
  }

  const pesos = (n: number | undefined) =>
    metricas ? `$${(n ?? 0).toLocaleString("es-AR")}` : "—";

  const shellyOk = sillas.every((s) => s.salud?.online !== false);

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-borde py-4 sm:py-5">
        <div className="flex items-baseline gap-2.5">
          <span className="text-lg font-medium">Relajá</span>
          <span className="text-xs text-tinta-muted">Panel</span>
        </div>
        <div className="flex items-center gap-4 text-[13px] text-tinta-suave">
          <span className="flex items-center gap-1.5">
            <span
              className={`h-1.5 w-1.5 rounded-full ${shellyOk ? "bg-salvia" : "bg-brand"}`}
            />
            {shellyOk ? "Shelly conectado" : "Shelly con problemas"}
          </span>
          <button
            onClick={onCerrarSesion}
            className="-my-2.5 px-1 py-2.5 underline underline-offset-4"
          >
            Salir
          </button>
        </div>
      </header>

      {error && (
        <p className="mt-4 rounded-xl bg-brand-soft px-4 py-3 text-sm text-brand-ink">
          {error}
        </p>
      )}

      <section className="mt-5 grid grid-cols-2 gap-2.5 sm:mt-6 sm:grid-cols-3">
        <Metrica etiqueta="Ingresos hoy" valor={pesos(metricas?.hoy.ingresos)} />
        <Metrica etiqueta="Sesiones hoy" valor={metricas ? String(metricas.hoy.sesiones) : "—"} />
        <Metrica
          etiqueta="Este mes"
          valor={pesos(metricas?.mes.ingresos)}
          className="col-span-2 sm:col-span-1"
        />
      </section>

      <div className="mt-8 flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-medium text-tinta-suave">Sillones</h2>
        {form === null && (
          <button onClick={() => setForm("nueva")} className={BTN}>
            + Agregar sillón
          </button>
        )}
      </div>
      <section className="mt-2.5 flex flex-col gap-2.5">
        {form !== null && (
          <FormSilla
            // La key remonta el formulario al pasar de un sillón a otro: así
            // se cargan los datos del nuevo y vuelve a hacer el scroll.
            key={form === "nueva" ? "nueva" : form.id}
            silla={form === "nueva" ? undefined : form}
            onListo={() => {
              setForm(null);
              cargar();
            }}
            onCancelar={() => setForm(null)}
          />
        )}
        {sillas.length === 0 && form === null && (
          <p className="rounded-xl border border-borde bg-marfil px-5 py-6 text-sm text-tinta-muted">
            Todavía no hay sillones dados de alta. Agregá el primero con el botón
            de arriba.
          </p>
        )}
        {sillas.map((silla) => (
          <article
            key={silla.id}
            className="relative flex flex-col gap-3.5 rounded-xl border border-borde bg-marfil p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5"
          >
            <div className="absolute right-3 top-3 sm:static sm:order-1 sm:ml-auto sm:shrink-0">
              <EstadoBadge
                estado={silla.estado}
                sinEnergia={silla.salud ? !silla.salud.online : false}
              />
            </div>
            <div className="flex min-w-0 items-start gap-3.5 pr-28 sm:items-center sm:pr-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <IconoSilla />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-medium">{silla.nombre}</p>
                <p className="mt-0.5 break-words text-[13px] text-tinta-muted">
                  {silla.opcion1DuracionMin} min ${silla.opcion1Precio.toLocaleString("es-AR")} ·{" "}
                  {silla.opcion2DuracionMin} min ${silla.opcion2Precio.toLocaleString("es-AR")}
                  {silla.modeloShelly && ` · ${silla.modeloShelly}`}
                  {silla.salud?.potenciaW != null &&
                    ` · consumo ${Math.round(silla.salud.potenciaW)} W`}
                  {silla.salud?.temperaturaC != null &&
                    ` · ${Math.round(silla.salud.temperaturaC)} °C`}
                </p>
                <ResultadoPruebaLinea resultado={pruebas[silla.id]} />
                {silla.salud?.alertas?.map((a) => (
                  <p key={a} className="mt-0.5 break-words text-[13px] text-brand-ink">
                    ⚠ {a}
                  </p>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:order-2 sm:shrink-0 sm:justify-end sm:gap-2.5">
              <button
                onClick={() => probar(silla.id)}
                disabled={pruebas[silla.id] === "cargando"}
                className={`${BTN} flex-1 sm:flex-none`}
              >
                {pruebas[silla.id] === "cargando" ? "Probando…" : "Probar"}
              </button>
              <button
                onClick={() => setForm(silla)}
                className={`${BTN} flex-1 sm:flex-none`}
              >
                Editar
              </button>
              {silla.estado === "LIBRE" && (
                <button
                  onClick={() => accion(silla.id, activarManual)}
                  disabled={accionando === silla.id}
                  className={`${BTN} flex-1 sm:flex-none`}
                >
                  Activar manual
                </button>
              )}
              {silla.estado === "EN_USO" && (
                <button
                  onClick={() => setConfirmarParar(silla)}
                  disabled={accionando === silla.id}
                  className={`${BTN_PELIGRO} flex-1 sm:flex-none`}
                >
                  Parar
                </button>
              )}
            </div>
          </article>
        ))}
      </section>

      {pagosRevision.length > 0 && (
        <>
          <h2 className="mt-8 text-[13px] font-medium text-tinta-suave">
            Pagos para revisar
          </h2>
          <section className="mt-2.5 flex flex-col gap-2.5">
            {pagosRevision.map((p) => {
              const sinReferencia = !p.sesion && !p.turno;
              return (
                <article
                  key={p.id}
                  className="flex flex-col gap-3 rounded-xl border border-brand-borde bg-brand-soft p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium">
                      ${p.monto.toLocaleString("es-AR")}
                      {p.sesion?.silla && ` · ${p.sesion.silla.nombre}`}
                      {sinReferencia && p.turno?.codigo && ` · Turno ${p.turno.codigo}`}
                    </p>
                    <p className="mt-0.5 text-[13px] text-brand-ink">
                      {MOTIVOS_REVISION[p.motivoRevision ?? ""] ??
                        p.motivoRevision ??
                        "Sin motivo registrado"}
                      {" · "}
                      {formatoFecha(p.recibidoEn)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {sinReferencia && (
                      <input
                        type="number"
                        min={1}
                        max={120}
                        placeholder="min"
                        aria-label="Duración del vale en minutos"
                        value={duracionVale[p.id] ?? ""}
                        onChange={(e) =>
                          setDuracionVale((d) => ({ ...d, [p.id]: Number(e.target.value) }))
                        }
                        className="min-h-10 w-20 rounded-[10px] border border-borde bg-marfil px-2 py-2 text-base outline-none focus:border-borde-fuerte sm:min-h-0 sm:text-[13px]"
                      />
                    )}
                    <button
                      onClick={() => resolver(p, "emitir_vale")}
                      disabled={
                        resolviendo === p.id || (sinReferencia && !duracionVale[p.id])
                      }
                      className={`${BTN} flex-1 sm:flex-none`}
                    >
                      Emitir vale
                    </button>
                    <button
                      onClick={() => resolver(p, "marcar_reembolsado")}
                      disabled={resolviendo === p.id}
                      className={`${BTN} flex-1 sm:flex-none`}
                    >
                      Ya reembolsé
                    </button>
                    <button
                      onClick={() => resolver(p, "ignorar")}
                      disabled={resolviendo === p.id}
                      className={`${BTN_SUAVE} flex-1 sm:flex-none`}
                    >
                      Ignorar
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
        </>
      )}

      {cola.length > 0 && (
        <>
          <h2 className="mt-8 text-[13px] font-medium text-tinta-suave">
            En cola ({cola.length})
          </h2>
          <section className="mt-2.5 overflow-hidden rounded-xl border border-borde bg-marfil">
            <ul className="divide-y divide-borde-suave text-[13px]">
              {cola.map((t, i) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <span className="text-sm font-medium">
                      {t.estado === "ASIGNADO"
                        ? `Sillón asignado: ${t.silla?.nombre ?? "—"}`
                        : `Turno ${i + 1} en la fila`}
                    </span>
                    <p className="mt-0.5 text-tinta-muted">
                      {t.codigo ? `${t.codigo} · ` : ""}
                      {t.duracionMin} min · $
                      {Number(t.monto).toLocaleString("es-AR")}
                      {t.pagadoEn ? ` · pagó ${formatoFecha(t.pagadoEn)}` : ""}
                    </p>
                  </div>
                  <span className="whitespace-nowrap rounded-full bg-panal px-2.5 py-1 text-xs text-tinta-suave">
                    {t.estado === "ASIGNADO" ? "Por confirmar" : "Esperando sillón"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <div className="mt-8 flex items-baseline justify-between gap-3">
        <h2 className="text-[13px] font-medium text-tinta-suave">Operaciones</h2>
        {metricas && (
          <p
            className={`text-xs text-tinta-muted tabular-nums transition-opacity ${
              cargandoOps ? "opacity-40" : ""
            }`}
          >
            {totalSesiones} {totalSesiones === 1 ? "operación" : "operaciones"}
            {ingresosFiltro !== null &&
              ` · $${ingresosFiltro.toLocaleString("es-AR")} cobrados`}
          </p>
        )}
      </div>
      <section className="mt-2.5 overflow-hidden rounded-xl border border-borde bg-marfil">
        <BarraFiltros filtros={filtros} sillas={sillas} onCambiar={setFiltros} />
        {cargandoOps ? (
          <OperacionesCargando filas={Math.min(TAM_PAGINA, sesiones.length || 4)} />
        ) : sesiones.length === 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-tinta-muted">
            {hayFiltros(filtrosAplicados)
              ? "Ninguna operación coincide con los filtros"
              : "Sin operaciones todavía"}
          </p>
        ) : (
          <>
            {/* Mobile: una tarjeta por operación */}
            <ul className="divide-y divide-borde-suave text-[13px] sm:hidden">
              {sesiones.map((s) => {
                const detalle = textoDetalleSesion(s);
                return (
                  <li key={s.id} className="px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium">{s.silla?.nombre ?? "—"}</span>
                      <span className="tabular-nums">
                        {s.esManual ? "Manual" : `$${Number(s.monto).toLocaleString("es-AR")}`}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-3">
                      <span className="text-tinta-suave">{formatoFecha(s.creadaEn)}</span>
                      <BadgeSesion estado={s.estado} />
                    </div>
                    {detalle && <p className="mt-1.5 text-tinta-muted">{detalle}</p>}
                  </li>
                );
              })}
            </ul>
            {/* Tablet / escritorio: tabla */}
            <table className="hidden w-full text-[13px] sm:table">
              <EncabezadoOperaciones />
              <tbody>
                {sesiones.map((s) => (
                  <tr key={s.id} className="border-t border-borde-suave">
                    <td className="px-4 py-2.5 text-tinta-suave">{formatoFecha(s.creadaEn)}</td>
                    <td className="px-2 py-2.5">{s.silla?.nombre ?? "—"}</td>
                    <td className="px-2 py-2.5">
                      {s.esManual ? "Manual" : `$${Number(s.monto).toLocaleString("es-AR")}`}
                    </td>
                    <td className="px-4 py-2.5">
                      <BadgeSesion estado={s.estado} />
                    </td>
                    <td className="px-4 py-2.5 text-tinta-muted">
                      {textoDetalleSesion(s) || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <Paginador pagina={paginaOps} total={totalSesiones} onCambiar={cambiarPaginaOps} />
      </section>

      <h2 className="mt-8 text-[13px] font-medium text-tinta-suave">
        Vales por cortes de energía
      </h2>
      <section className="mt-2.5 overflow-hidden rounded-xl border border-borde bg-marfil">
        {creditos.length === 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-tinta-muted">
            Ningún corte dejó vales pendientes
          </p>
        ) : (
          <>
            {/* Mobile: una tarjeta por vale */}
            <ul className="divide-y divide-borde-suave text-[13px] sm:hidden">
              {creditos.map((c) => (
                <li key={c.id} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium tabular-nums">{c.codigo}</span>
                    <BadgeCredito credito={c} />
                  </div>
                  <p className="mt-1.5 text-tinta-suave">
                    {sillonDelVale(c)} · {c.duracionMin} min
                    {c.motivo === "turno_no_confirmado" && " · turno no confirmado"}
                  </p>
                  <p className="mt-0.5 text-tinta-muted">
                    Emitido {formatoFecha(c.creadoEn)}
                  </p>
                  {c.estado === "ANULADO" && c.motivoAnulacion && (
                    <p className="mt-0.5 text-tinta-muted">Anulado: {c.motivoAnulacion}</p>
                  )}
                  {c.estado === "DISPONIBLE" && (
                    <button
                      type="button"
                      onClick={() => setValeAAnular(c)}
                      className={`${BTN_PELIGRO} mt-2.5 w-full`}
                    >
                      Anular vale
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {/* Tablet / escritorio: tabla */}
            <table className="hidden w-full text-[13px] sm:table">
              <thead>
                <tr className="text-left text-tinta-muted">
                  <th className="px-4 py-2.5 font-medium">Código</th>
                  <th className="px-2 py-2.5 font-medium">Sillón</th>
                  <th className="px-2 py-2.5 font-medium">Minutos</th>
                  <th className="px-2 py-2.5 font-medium">Emitido</th>
                  <th className="px-2 py-2.5 font-medium">Estado</th>
                  <th className="px-4 py-2.5">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {creditos.map((c) => (
                  <tr key={c.id} className="border-t border-borde-suave">
                    <td className="px-4 py-2.5 font-medium tabular-nums">{c.codigo}</td>
                    <td className="px-2 py-2.5">
                      {sillonDelVale(c)}
                      {c.motivo === "turno_no_confirmado" && (
                        <p className="mt-0.5 text-xs text-tinta-muted">Turno no confirmado</p>
                      )}
                    </td>
                    <td className="px-2 py-2.5 tabular-nums">{c.duracionMin}</td>
                    <td className="px-2 py-2.5 text-tinta-suave">{formatoFecha(c.creadoEn)}</td>
                    <td className="px-2 py-2.5">
                      <BadgeCredito credito={c} />
                      {c.estado === "ANULADO" && c.motivoAnulacion && (
                        <p className="mt-1 max-w-[16rem] text-xs text-tinta-muted">
                          {c.motivoAnulacion}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {c.estado === "DISPONIBLE" && (
                        <button
                          type="button"
                          onClick={() => setValeAAnular(c)}
                          className={BTN_SUAVE}
                        >
                          Anular
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <Paginador pagina={paginaVales} total={totalCreditos} onCambiar={setPaginaVales} />
      </section>

      {valeAAnular && (
        <ModalAnularVale
          vale={valeAAnular}
          onCancelar={() => setValeAAnular(null)}
          onConfirmar={async (motivo) => {
            await anularCredito(valeAAnular.id, motivo);
            setValeAAnular(null);
            await cargar();
          }}
        />
      )}

      {confirmarParar && (
        <ModalConfirmar
          titulo="Parada de emergencia"
          mensaje={`Se va a cortar la corriente de ${confirmarParar.nombre}. Si el tiempo de masaje todavía no terminó, la sesión queda cancelada y no cuenta. Si ya está en el retorno, el turno cuenta como completado (suma a ventas y sesiones).`}
          textoConfirmar="Sí, cortar"
          onConfirmar={() => {
            const silla = confirmarParar;
            setConfirmarParar(null);
            accion(silla.id, pararEmergencia);
          }}
          onCancelar={() => setConfirmarParar(null)}
        />
      )}
    </main>
  );
}

/* ---------- Carga de "Operaciones" ---------- */

function EncabezadoOperaciones() {
  return (
    <thead>
      <tr className="text-left text-tinta-muted">
        <th className="px-4 py-2.5 font-medium">Fecha</th>
        <th className="px-2 py-2.5 font-medium">Sillón</th>
        <th className="px-2 py-2.5 font-medium">Monto</th>
        <th className="px-4 py-2.5 font-medium">Estado</th>
        <th className="px-4 py-2.5 font-medium">Detalle</th>
      </tr>
    </thead>
  );
}

/** Bloque gris que late en lugar de un dato. */
function Bloque({ className }: { className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`animate-pulse bg-pista motion-reduce:animate-none ${
        className.includes("rounded-") ? "" : "rounded-md"
      } ${className}`}
    />
  );
}

// Anchos distintos por fila para que no parezca una grilla de barras iguales.
const ANCHOS_DETALLE = ["w-28", "w-40", "w-24", "w-36", "w-32"];
const ANCHOS_BADGE = ["w-20", "w-24", "w-[4.5rem]", "w-20", "w-[5.5rem]"];

/**
 * Skeleton de "Operaciones": las mismas tarjetas (celular) y la misma tabla
 * (escritorio) con bloques en lugar de los datos, para que al llegar la
 * respuesta no salte nada. Encabezados de la tabla, reales.
 */
function OperacionesCargando({ filas }: { filas: number }) {
  const indices = Array.from({ length: Math.max(1, filas) }, (_, i) => i);
  return (
    <div aria-busy="true">
      <span className="sr-only">Cargando operaciones…</span>
      <ul className="divide-y divide-borde-suave text-[13px] sm:hidden">
        {indices.map((i) => (
          <li key={i} className="px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <Bloque className="h-5 w-20" />
              <Bloque className="h-[1.1rem] w-14" />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-3">
              <Bloque className="h-[1.1rem] w-28" />
              <Bloque className={`h-6 rounded-full ${ANCHOS_BADGE[i % 5]}`} />
            </div>
            {/* La mayoría de las filas reales tienen una línea de detalle (motivo de cierre). */}
            {i % 4 !== 0 && (
              <p className="mt-1.5">
                <Bloque className={`inline-block h-[1.1rem] align-middle ${ANCHOS_DETALLE[i % 5]}`} />
              </p>
            )}
          </li>
        ))}
      </ul>
      <table className="hidden w-full text-[13px] sm:table">
        <EncabezadoOperaciones />
        <tbody>
          {indices.map((i) => (
            <tr key={i} className="border-t border-borde-suave">
              <td className="px-4 py-2.5">
                <Bloque className="inline-block h-[1.1rem] w-24 align-middle" />
              </td>
              <td className="px-2 py-2.5">
                <Bloque className="inline-block h-[1.1rem] w-14 align-middle" />
              </td>
              <td className="px-2 py-2.5">
                <Bloque className="inline-block h-[1.1rem] w-12 align-middle" />
              </td>
              <td className="px-4 py-2.5">
                <Bloque className={`inline-block h-5 rounded-full align-middle ${ANCHOS_BADGE[i % 5]}`} />
              </td>
              <td className="px-4 py-2.5">
                <Bloque className={`inline-block h-[1.1rem] align-middle ${ANCHOS_DETALLE[i % 5]}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- Filtros de "Operaciones" ---------- */

type PeriodoUI = NonNullable<FiltroOperaciones["periodo"]> | "todo";

const PERIODOS: { valor: PeriodoUI; texto: string }[] = [
  { valor: "todo", texto: "Todo" },
  { valor: "hoy", texto: "Hoy" },
  { valor: "semana", texto: "Semana" },
  { valor: "mes", texto: "Mes" },
  { valor: "rango", texto: "Período" },
];

const CLASE_INPUT =
  "w-full min-w-0 rounded-xl border border-borde bg-crema px-3 py-2 text-base outline-none sm:text-sm placeholder:text-arena focus:border-borde-fuerte";

function hayFiltros(f: FiltroOperaciones) {
  return Object.values(f).some((v) => v !== undefined && v !== "");
}

/**
 * Texto de cada opción de masaje en el filtro de monto: "$3.000 · 5 min" si
 * todos los sillones la tienen igual; si difieren entre sillones, solo
 * "Opción N" (el filtro es por la opción, no por el precio exacto).
 */
function textoOpcion(sillas: SillaAdmin[], n: 1 | 2): string {
  const valores = new Set(
    sillas.map((s) =>
      n === 1
        ? `${s.opcion1Precio}|${s.opcion1DuracionMin}`
        : `${s.opcion2Precio}|${s.opcion2DuracionMin}`,
    ),
  );
  if (valores.size !== 1) return `Opción ${n}`;
  const [precio, minutos] = [...valores][0].split("|").map(Number);
  return `$${precio.toLocaleString("es-AR")} · ${minutos} min`;
}

/** Combinaciones que el backend rechazaría: se avisan en la barra y no se aplican. */
function problemaFiltros(f: FiltroOperaciones): string | null {
  if (f.periodo === "rango" && f.desde && f.hasta && f.desde > f.hasta) {
    return "La fecha \"desde\" es posterior a \"hasta\"";
  }
  return null;
}

function BarraFiltros({
  filtros,
  sillas,
  onCambiar,
}: {
  filtros: FiltroOperaciones;
  sillas: SillaAdmin[];
  onCambiar: (f: FiltroOperaciones) => void;
}) {
  const periodo: PeriodoUI = filtros.periodo ?? "todo";
  const problema = problemaFiltros(filtros);

  return (
    <div className="space-y-3 border-b border-borde-suave px-4 py-3.5">
      <div
        role="group"
        aria-label="Período"
        className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]"
      >
        {PERIODOS.map((p) => {
          const activo = periodo === p.valor;
          return (
            <button
              key={p.valor}
              type="button"
              aria-pressed={activo}
              onClick={() =>
                onCambiar({
                  ...filtros,
                  periodo: p.valor === "todo" ? undefined : p.valor,
                  // Las fechas sueltas solo tienen sentido en "Período".
                  ...(p.valor === "rango" ? {} : { desde: undefined, hasta: undefined }),
                })
              }
              className={`min-h-9 shrink-0 rounded-full border px-3.5 text-[13px] transition sm:min-h-8 ${
                activo
                  ? "border-tinta bg-tinta text-marfil"
                  : "border-borde-fuerte text-tinta-suave hover:bg-panal"
              }`}
            >
              {p.texto}
            </button>
          );
        })}
      </div>

      {periodo === "rango" && (
        <SelectorPeriodo
          desde={filtros.desde}
          hasta={filtros.hasta}
          abiertoAlInicio={!filtros.desde && !filtros.hasta}
          onCambiar={(r) => onCambiar({ ...filtros, desde: r.desde, hasta: r.hasta })}
        />
      )}

      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Desplegable
          etiqueta="Monto"
          valor={filtros.opcion ?? ""}
          opciones={[
            { valor: "", texto: "Todos" },
            { valor: "1", texto: textoOpcion(sillas, 1) },
            { valor: "2", texto: textoOpcion(sillas, 2) },
            { valor: "manual", texto: "Manual (sin cobro)" },
          ]}
          onCambiar={(v) => onCambiar({ ...filtros, opcion: v || undefined })}
        />
        <Desplegable
          etiqueta="Estado"
          valor={filtros.estado ?? ""}
          opciones={[
            { valor: "", texto: "Todos" },
            { valor: "en_curso", texto: "En curso" },
            { valor: "completada", texto: "Completadas" },
            { valor: "cancelada", texto: "Canceladas" },
          ]}
          onCambiar={(v) => onCambiar({ ...filtros, estado: v || undefined })}
        />
        <button
          type="button"
          onClick={() => onCambiar({})}
          disabled={!hayFiltros(filtros)}
          className={`${BTN_SUAVE} col-span-2 sm:col-span-1`}
        >
          Limpiar
        </button>
      </div>

      {problema && (
        <p role="alert" className="text-[13px] text-brand-ink">
          {problema}
        </p>
      )}
    </div>
  );
}

/**
 * Confirmación para anular un vale. Pide el motivo (queda guardado junto al
 * vale) y avisa que no se puede deshacer.
 */
function ModalAnularVale({
  vale,
  onConfirmar,
  onCancelar,
}: {
  vale: CreditoAdmin;
  onConfirmar: (motivo: string) => Promise<void>;
  onCancelar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valido = motivo.trim().length >= 3;

  async function confirmar(e: React.FormEvent) {
    e.preventDefault();
    if (!valido || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await onConfirmar(motivo.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo anular el vale");
      setEnviando(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-tinta/25 px-4 backdrop-blur-[2px]"
      onClick={enviando ? undefined : onCancelar}
      role="dialog"
      aria-modal="true"
      aria-label="Anular vale"
    >
      <form
        onSubmit={confirmar}
        className="w-full max-w-sm rounded-2xl border border-borde bg-marfil p-5 shadow-xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-[17px] font-medium">Anular vale {vale.codigo}</h3>
        <p className="mt-2 text-sm leading-relaxed text-tinta-suave">
          El código deja de servir para pedir turno ({vale.duracionMin} min
          {vale.sesionOrigen?.silla?.nombre ? ` · ${vale.sesionOrigen.silla.nombre}` : ""}).
          No se puede deshacer.
        </p>
        <label className="mt-4 flex flex-col gap-1.5">
          <span className="text-xs text-tinta-muted">Motivo</span>
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={300}
            rows={2}
            autoFocus
            placeholder="Ej.: se le devolvió la plata por Mercado Pago"
            className={`${CLASE_INPUT} resize-none`}
          />
        </label>
        {error && <p className="mt-2 text-[13px] text-brand-ink">{error}</p>}
        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancelar} disabled={enviando} className={BTN}>
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!valido || enviando}
            className="inline-flex min-h-10 items-center justify-center rounded-[10px] bg-brand-strong px-4 py-2.5 text-[13px] font-medium text-white transition hover:bg-brand-hover disabled:opacity-50 sm:min-h-0"
          >
            {enviando ? "Anulando…" : "Anular vale"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ModalConfirmar({
  titulo,
  mensaje,
  textoConfirmar,
  onConfirmar,
  onCancelar,
}: {
  titulo: string;
  mensaje: string;
  textoConfirmar: string;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-tinta/25 px-4 backdrop-blur-[2px]"
      onClick={onCancelar}
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-borde bg-marfil p-5 shadow-xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-[17px] font-medium">{titulo}</h3>
        <p className="mt-2 text-sm leading-relaxed text-tinta-suave">{mensaje}</p>
        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button onClick={onCancelar} className={BTN}>
            Cancelar
          </button>
          <button
            onClick={onConfirmar}
            className="inline-flex min-h-10 items-center justify-center rounded-[10px] bg-brand-strong px-4 py-2.5 text-[13px] font-medium text-white transition hover:bg-brand-hover sm:min-h-0"
          >
            {textoConfirmar}
          </button>
        </div>
      </div>
    </div>
  );
}

function ResultadoPruebaLinea({
  resultado,
}: {
  resultado?: ResultadoPrueba | "cargando" | { error: string };
}) {
  if (!resultado || resultado === "cargando") return null;
  if ("error" in resultado) {
    return (
      <p className="mt-0.5 text-[13px] text-brand-ink">
        ✕ {resultado.error}
      </p>
    );
  }
  if (!resultado.online) {
    return (
      <p className="mt-0.5 text-[13px] text-brand-ink">
        ✕ Offline — revisar WiFi del local
      </p>
    );
  }
  return (
    <>
      <p className="mt-0.5 text-[13px] text-salvia-oscuro">
        ✓ Online · relé{" "}
        {resultado.releEncendido === true
          ? "encendido"
          : resultado.releEncendido === false
            ? "apagado"
            : "sin datos"}
        {resultado.potenciaW != null && ` · ${Math.round(resultado.potenciaW)} W`}
        {resultado.temperaturaC != null &&
          ` · ${Math.round(resultado.temperaturaC)} °C`}
        {resultado.initialState === "off" && " · al volver la luz queda apagado"}
      </p>
      {resultado.advertencia && (
        <p className="mt-0.5 text-[13px] text-brand-ink">
          ⚠ {resultado.advertencia}
        </p>
      )}
    </>
  );
}

function Metrica({
  etiqueta,
  valor,
  className = "",
}: {
  etiqueta: string;
  valor: string;
  className?: string;
}) {
  return (
    <div className={`rounded-xl border border-borde bg-marfil px-4 py-3.5 ${className}`}>
      <p className="text-xs text-tinta-muted">{etiqueta}</p>
      <p className="mt-1 break-words text-2xl font-medium tabular-nums">{valor}</p>
    </div>
  );
}

/**
 * Pie de tarjeta con Anterior / Siguiente. No se muestra si todo entra en
 * una sola página.
 */
function Paginador({
  pagina,
  total,
  onCambiar,
}: {
  pagina: number;
  total: number;
  onCambiar: (pagina: number) => void;
}) {
  if (total <= TAM_PAGINA) return null;
  const ultima = ultimaPagina(total);
  const desde = pagina * TAM_PAGINA + 1;
  const hasta = Math.min(total, (pagina + 1) * TAM_PAGINA);
  return (
    <nav
      aria-label="Paginación"
      className="flex items-center justify-between gap-2 border-t border-borde-suave px-3 py-2.5"
    >
      <button
        type="button"
        onClick={() => onCambiar(pagina - 1)}
        disabled={pagina <= 0}
        className={BTN}
      >
        ‹ Anterior
      </button>
      <p className="text-center text-xs leading-tight text-tinta-muted tabular-nums">
        <span className="block text-[13px] text-tinta-suave">
          Pág. {pagina + 1} de {ultima + 1}
        </span>
        {desde}–{hasta} de {total}
      </p>
      <button
        type="button"
        onClick={() => onCambiar(pagina + 1)}
        disabled={pagina >= ultima}
        className={BTN}
      >
        Siguiente ›
      </button>
    </nav>
  );
}

/** Motivos de revisión de pagos (Bloque B), en castellano para el dueño. */
const MOTIVOS_REVISION: Record<string, string> = {
  moneda_no_ars: "Pagó en otra moneda",
  monto_insuficiente: "Pagó de menos",
  sesion_no_pendiente: "La reserva ya había vencido cuando llegó el pago",
  turno_no_pendiente: "El turno ya había vencido cuando llegó el pago",
  external_reference_desconocido: "No se pudo identificar a qué correspondía",
  pago_refunded: "Mercado Pago lo marcó como reembolsado",
  pago_charged_back: "El banco hizo un contracargo",
  pago_cancelled: "Mercado Pago lo canceló",
};

/** Motivos de cierre en castellano, para no mostrarle snake_case al dueño. */
const MOTIVOS: Record<string, string> = {
  tiempo_cumplido: "Terminó normal",
  completada_tras_reinicio: "Cerrada al reiniciar",
  pago_no_recibido: "No pagó",
  parada_de_emergencia: "Parada de emergencia",
  retorno_cortado_manual: "Terminó (retorno cortado a mano)",
  corte_de_energia: "Corte de luz",
  corte_sobre_el_final: "Corte sobre el final",
  sin_energia_al_pagar: "Sin luz al momento del pago",
};

function textoDetalleSesion(sesion: SesionAdmin): string {
  const partes: string[] = [];
  if (sesion.motivoCierre) {
    partes.push(MOTIVOS[sesion.motivoCierre] ?? sesion.motivoCierre);
  }
  if (sesion.cortes > 0) {
    const min = Math.round(sesion.segundosCompensados / 60);
    partes.push(
      `${sesion.cortes} corte(s)` +
        (sesion.segundosCompensados > 0 ? ` · +${min || "<1"} min devueltos` : ""),
    );
  }
  return partes.join(" · ");
}

function BadgeCredito({ credito }: { credito: CreditoAdmin }) {
  const estilos: Record<CreditoAdmin["estado"], [string, string]> = {
    DISPONIBLE: ["bg-brand-soft text-brand-ink", "Sin usar"],
    CANJEADO: ["bg-salvia-claro text-salvia-oscuro", "Usado"],
    VENCIDO: ["bg-pista text-tinta-muted", "Vencido"],
    ANULADO: ["bg-pista text-tinta-muted line-through decoration-tinta-muted/50", "Anulado"],
  };
  const [clases, texto] = estilos[credito.estado];
  return (
    <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs ${clases}`}>{texto}</span>
  );
}

/** Clases y texto de cada estado de sesión (badge de la tabla). */
const ESTADOS_SESION: Record<SesionAdmin["estado"], [string, string]> = {
  ACTIVA: ["bg-brand-soft text-brand-ink", "Activa"],
  SALIDA: ["bg-brand-soft text-brand-ink", "Levantando sillón"],
  COMPLETADA: ["bg-salvia-claro text-salvia-oscuro", "Completada"],
  PENDIENTE: ["bg-panal text-tinta-suave", "Pendiente"],
  ESPERANDO_CONFIRMACION: ["bg-panal text-tinta-suave", "Esperando al cliente"],
  ESPERANDO_ENERGIA: ["bg-panal text-tinta-suave", "Esperando luz"],
  CANCELADA: ["bg-pista text-tinta-muted", "Cancelada"],
};

function BadgeSesion({ estado }: { estado: SesionAdmin["estado"] }) {
  const [clases, texto] = ESTADOS_SESION[estado];
  return (
    <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs ${clases}`}>{texto}</span>
  );
}

function IconoSilla() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 11V6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v5M5 11a2 2 0 1 0 0 4h14a2 2 0 1 0 0-4M5 11v0m14 0v0M6 15v4m12-4v4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
