import { describe, expect, it } from "vitest";
import {
  MAX_RESERVAS_GUARDADAS,
  agregarReserva,
  clasificarParaSilla,
  debeIrAVistaDelTurno,
  decidirPago,
  puedePagarSilla,
  sesionesGuardadasDeSilla,
  textoVale,
  sillaDeOrigen,
  evaluarSesion,
  evaluarTurno,
  parsearGuardadas,
  quitarReserva,
  type ReservaGuardada,
  type ReservaViva,
} from "./reservas";

const sesion = (id: string, sillaId: string): ReservaGuardada => ({ tipo: "sesion", id, sillaId });
const turno = (id: string): ReservaGuardada => ({ tipo: "turno", id });

describe("parsearGuardadas", () => {
  it("devuelve [] sin dato o con JSON roto", () => {
    expect(parsearGuardadas(null)).toEqual([]);
    expect(parsearGuardadas("{no es json")).toEqual([]);
  });

  it("lee una lista y descarta entradas inválidas", () => {
    const crudo = JSON.stringify([sesion("s1", "a"), { tipo: "turno" }, { tipo: "sesion", id: "x" }, turno("t1"), 7]);
    expect(parsearGuardadas(crudo)).toEqual([sesion("s1", "a"), turno("t1")]);
  });

  it("migra el formato viejo de una sola sesión", () => {
    expect(parsearGuardadas(JSON.stringify({ sillaId: "a", sesionId: "s1" }))).toEqual([sesion("s1", "a")]);
  });

  it("ignora objetos que no son ni lista ni formato viejo", () => {
    expect(parsearGuardadas(JSON.stringify({ foo: 1 }))).toEqual([]);
    expect(parsearGuardadas("null")).toEqual([]);
  });
});

describe("agregarReserva / quitarReserva", () => {
  it("permite varias sesiones a la vez (la pareja con un teléfono)", () => {
    const lista = agregarReserva(agregarReserva([], sesion("s1", "a")), sesion("s2", "b"));
    expect(lista).toEqual([sesion("s1", "a"), sesion("s2", "b")]);
  });

  it("no duplica: volver a agregar la misma la mueve al final", () => {
    const lista = agregarReserva([sesion("s1", "a"), turno("t1")], sesion("s1", "a"));
    expect(lista).toEqual([turno("t1"), sesion("s1", "a")]);
  });

  it("una sesión y un turno con el mismo id son cosas distintas", () => {
    expect(agregarReserva([sesion("x", "a")], turno("x"))).toHaveLength(2);
  });

  it("conserva solo las últimas MAX_RESERVAS_GUARDADAS", () => {
    let lista: ReservaGuardada[] = [];
    for (let i = 0; i < MAX_RESERVAS_GUARDADAS + 3; i++) lista = agregarReserva(lista, turno(`t${i}`));
    expect(lista).toHaveLength(MAX_RESERVAS_GUARDADAS);
    expect(lista[0]).toEqual(turno("t3"));
  });

  it("quitar saca solo la reserva indicada", () => {
    const lista = [sesion("s1", "a"), sesion("s2", "b"), turno("s1")];
    expect(quitarReserva(lista, "sesion", "s1")).toEqual([sesion("s2", "b"), turno("s1")]);
  });
});

describe("evaluarSesion", () => {
  const g = { tipo: "sesion" as const, id: "s1", sillaId: "a" };

  it.each(["ESPERANDO_CONFIRMACION", "ESPERANDO_ENERGIA", "ACTIVA", "SALIDA"] as const)(
    "%s: sigue viva, ligada a su sillón",
    (estado) => {
      const r = evaluarSesion(g, { estado, sillaNombre: "Sillón 1" });
      expect(r.olvidar).toBe(false);
      expect(r.viva).toMatchObject({
        tipo: "sesion",
        sillaId: "a",
        conSillon: true,
        etiqueta: "Tu turno en Sillón 1",
        ruta: "/silla/a/exito?sesion=s1",
      });
    },
  );

  it("PENDIENTE: no se muestra pero se conserva (puede volver de Mercado Pago)", () => {
    expect(evaluarSesion(g, { estado: "PENDIENTE", sillaNombre: "S" })).toEqual({ viva: null, olvidar: false });
  });

  it.each(["COMPLETADA", "CANCELADA"] as const)("%s: se olvida", (estado) => {
    expect(evaluarSesion(g, { estado, sillaNombre: "S" })).toEqual({ viva: null, olvidar: true });
  });
});

describe("evaluarTurno", () => {
  const g = { tipo: "turno" as const, id: "t1" };

  it("EN_COLA: viva pero sin sillón, con su código", () => {
    const r = evaluarTurno(g, { estado: "EN_COLA", codigo: "A12", sillaAsignada: null });
    expect(r.viva).toMatchObject({
      sillaId: null,
      conSillon: false,
      ruta: "/cola/t1",
      etiqueta: "Tu turno en la cola (A12)",
    });
  });

  it("EN_COLA sin código: etiqueta genérica", () => {
    const r = evaluarTurno(g, { estado: "EN_COLA", codigo: null, sillaAsignada: null });
    expect(r.viva?.etiqueta).toBe("Tu turno en la cola");
  });

  it.each(["ASIGNADO", "EN_USO"] as const)("%s: ligado al sillón asignado", (estado) => {
    const r = evaluarTurno(g, { estado, codigo: "A1", sillaAsignada: { id: "b", nombre: "Sillón 2" } });
    expect(r.viva).toMatchObject({ sillaId: "b", conSillon: true, etiqueta: "Tu turno en Sillón 2" });
  });

  it("ESPERANDO_PAGO: no se muestra pero se conserva", () => {
    expect(evaluarTurno(g, { estado: "ESPERANDO_PAGO", codigo: null, sillaAsignada: null })).toEqual({
      viva: null,
      olvidar: false,
    });
  });

  it.each(["COMPLETADA", "CANCELADA"] as const)("%s: se olvida", (estado) => {
    expect(evaluarTurno(g, { estado, codigo: null, sillaAsignada: null })).toEqual({ viva: null, olvidar: true });
  });
});

describe("clasificarParaSilla", () => {
  const viva = (p: Partial<ReservaViva>): ReservaViva => ({
    tipo: "sesion",
    id: "x",
    ruta: "/r",
    etiqueta: "e",
    sillaId: null,
    conSillon: false,
    ...p,
  });

  it("sin reservas: nada que hacer", () => {
    expect(clasificarParaSilla([], "a")).toEqual({ redirigir: null, otras: [] });
  });

  it("redirige solo si la reserva es de ESTE sillón", () => {
    const enA = viva({ id: "1", sillaId: "a", conSillon: true });
    expect(clasificarParaSilla([enA], "a")).toEqual({ redirigir: enA, otras: [] });
  });

  it("pareja: pagó el sillón A, al abrir el B no lo redirige y ofrece el atajo", () => {
    const enA = viva({ id: "1", sillaId: "a", conSillon: true });
    const r = clasificarParaSilla([enA], "b");
    expect(r.redirigir).toBeNull();
    expect(r.otras).toEqual([enA]);
  });

  it("un turno en cola no redirige en ningún sillón: se ofrece como atajo", () => {
    const enCola = viva({ tipo: "turno", id: "t", conSillon: false });
    expect(clasificarParaSilla([enCola], "a")).toEqual({ redirigir: null, otras: [enCola] });
  });

  it("con varias reservas, redirige a la del sillón y deja las demás como atajos", () => {
    const enA = viva({ id: "1", sillaId: "a", conSillon: true });
    const enB = viva({ id: "2", sillaId: "b", conSillon: true });
    const enCola = viva({ tipo: "turno", id: "t" });
    expect(clasificarParaSilla([enA, enB, enCola], "b")).toEqual({ redirigir: enB, otras: [enA, enCola] });
  });
});

describe("sillón de origen de un turno", () => {
  it("guarda y recupera el sillón desde el que se anotó", () => {
    const lista = agregarReserva([], { tipo: "turno", id: "t1", sillaId: "a" });
    expect(sillaDeOrigen(lista, "t1")).toBe("a");
  });

  it("volver a anotar el turno sin sillón no pierde el origen", () => {
    let lista = agregarReserva([], { tipo: "turno", id: "t1", sillaId: "a" });
    lista = agregarReserva(lista, turno("t1"));
    expect(lista).toEqual([{ tipo: "turno", id: "t1", sillaId: "a" }]);
  });

  it("sin origen propio, usa el sillón de la sesión más reciente", () => {
    const lista = [sesion("s1", "a"), sesion("s2", "b"), turno("t1")];
    expect(sillaDeOrigen(lista, "t1")).toBe("b");
  });

  it("sin nada que sirva devuelve null", () => {
    expect(sillaDeOrigen([turno("t1")], "t1")).toBeNull();
  });

  it("parsea turnos con y sin sillaId", () => {
    const crudo = JSON.stringify([{ tipo: "turno", id: "t1", sillaId: "a" }, turno("t2"), { tipo: "turno", id: "t3", sillaId: 5 }]);
    expect(parsearGuardadas(crudo)).toEqual([{ tipo: "turno", id: "t1", sillaId: "a" }, turno("t2")]);
  });
});

/**
 * Incidente 20/12 (siesta): Sillón 1 ocupado, Sillón 2 en PAGO_PENDIENTE por
 * un intento abandonado del mismo cliente. La landing lo mandó a la cola, el
 * turno se le asignó al Sillón 2 y venció mientras él miraba la pantalla de
 * "ya estás anotado".
 */
describe("incidente 20/12 — reserva propia y vista del turno", () => {
  it("encuentra las reservas guardadas de ESE sillón, la más reciente primero", () => {
    const lista = [sesion("s-vieja", "silla-2"), sesion("s-otra", "silla-1"), turno("t1"), sesion("s-nueva", "silla-2")];
    expect(sesionesGuardadasDeSilla(lista, "silla-2")).toEqual(["s-nueva", "s-vieja"]);
    expect(sesionesGuardadasDeSilla(lista, "silla-3")).toEqual([]);
  });

  it("su propia reserva pendiente no lo manda a la cola: puede volver a pagar el sillón", () => {
    expect(
      puedePagarSilla({ estado: "PAGO_PENDIENTE", sinEnergia: false, reservaPendientePropia: "s-nueva" }),
    ).toBe(true);
  });

  it("la reserva pendiente de OTRA persona sí cuenta como ocupado", () => {
    expect(
      puedePagarSilla({ estado: "PAGO_PENDIENTE", sinEnergia: false, reservaPendientePropia: null }),
    ).toBe(false);
  });

  it("libre se paga; en uso, reservado para la cola o sin luz, no", () => {
    const base = { sinEnergia: false, reservaPendientePropia: null };
    expect(puedePagarSilla({ ...base, estado: "LIBRE" })).toBe(true);
    expect(puedePagarSilla({ ...base, estado: "EN_USO" })).toBe(false);
    expect(puedePagarSilla({ ...base, estado: "RESERVADA", reservaPendientePropia: "s1" })).toBe(false);
    expect(puedePagarSilla({ estado: "LIBRE", sinEnergia: true, reservaPendientePropia: null })).toBe(false);
    expect(puedePagarSilla({ estado: "PAGO_PENDIENTE", sinEnergia: true, reservaPendientePropia: "s1" })).toBe(false);
    expect(puedePagarSilla({ ...base, estado: undefined })).toBe(false);
  });

  it("al volver de Mercado Pago, con el pago acreditado va a la vista del turno (ahí ve la asignación y confirma)", () => {
    expect(debeIrAVistaDelTurno("EN_COLA")).toBe(true);
    expect(debeIrAVistaDelTurno("ASIGNADO")).toBe(true);
    expect(debeIrAVistaDelTurno("EN_USO")).toBe(true);
  });

  it("mientras el pago no entró se queda en la pantalla de confirmación de pago", () => {
    expect(debeIrAVistaDelTurno(undefined)).toBe(false);
    expect(debeIrAVistaDelTurno("ESPERANDO_PAGO")).toBe(false);
    expect(debeIrAVistaDelTurno("CANCELADA")).toBe(false);
  });
});

describe("textoVale — el vale explica por qué se emitió", () => {
  it("turno vencido sin confirmar: no habla de cortes de luz y avisa que vuelve a la fila", () => {
    const t = textoVale({ motivo: "turno_no_confirmado", duracionMin: 5 });
    expect(t.titulo).toBe("No llegaste a confirmar tu sillón");
    expect(t.detalle).toContain("5 minutos");
    expect(t.detalle).not.toMatch(/luz/i);
  });

  it("corte de luz (o vale sin motivo de versiones viejas): el texto de siempre", () => {
    expect(textoVale({ motivo: "corte_de_energia", duracionMin: 10 }).titulo).toBe("Se cortó la luz");
    expect(textoVale({ duracionMin: 10 }).titulo).toBe("Se cortó la luz");
  });
});

describe("decidirPago: qué sillón se le ofrece (análisis 27/12)", () => {
  const sillon2 = { id: "s2", nombre: "Sillón 2", opciones: [] };
  const cola = (enCola: number, libre = false) => ({
    enCola,
    sillasLibres: libre ? 1 : 0,
    sillasTotal: 2,
    sillaLibre: libre ? sillon2 : null,
  });
  const base = {
    sillaId: "s1",
    estado: "EN_USO",
    sinEnergia: false,
    reservaPendientePropia: null,
    pendienteEnOtro: null,
    cola: cola(0),
    colaConsultada: true,
  };

  it("caso 1: el sillón escaneado está libre → paga ese", () => {
    expect(decidirPago({ ...base, estado: "LIBRE", cola: cola(0, true) })).toEqual({
      modo: "este",
      reemplazar: null,
    });
  });

  it.each(["EN_USO", "PAGO_PENDIENTE", "RESERVADA"])(
    "caso 2: el escaneado está %s y el otro libre → el otro, sin cola",
    (estado) => {
      expect(decidirPago({ ...base, estado, cola: cola(0, true) })).toEqual({
        modo: "otro",
        sillon: sillon2,
        reemplazar: null,
      });
    },
  );

  it("caso 2: el escaneado está sin luz y el otro libre → el otro", () => {
    expect(
      decidirPago({ ...base, estado: "LIBRE", sinEnergia: true, cola: cola(0, true) }).modo,
    ).toBe("otro");
  });

  it("si el que se liberó es el mismo que escaneó, paga ese (no lo presenta como otro)", () => {
    expect(decidirPago({ ...base, sillaId: "s2", cola: cola(0, true) }).modo).toBe("este");
  });

  it("caso 3: ninguno libre → la cola", () => {
    expect(decidirPago(base)).toEqual({ modo: "cola" });
  });

  it("sillón recién liberado con gente esperando → la cola, no se saltea la fila", () => {
    expect(decidirPago({ ...base, estado: "LIBRE", cola: cola(1) })).toEqual({ modo: "cola" });
  });

  it("su propia reserva sin pagar la retoma aunque haya fila, en este sillón o en el otro", () => {
    expect(
      decidirPago({ ...base, estado: "PAGO_PENDIENTE", reservaPendientePropia: "x", cola: cola(3) }),
    ).toEqual({ modo: "este", reemplazar: "x" });
    expect(
      decidirPago({ ...base, pendienteEnOtro: { ...sillon2, sesionId: "y" }, cola: cola(3) }),
    ).toEqual({ modo: "otro", sillon: sillon2, reemplazar: "y" });
  });

  it("no ofrece la cola hasta saber si hay otro libre; si la consulta falla, sí", () => {
    expect(decidirPago({ ...base, cola: null, colaConsultada: false }).modo).toBe("cargando");
    expect(decidirPago({ ...base, cola: null }).modo).toBe("cola");
  });

  it("en mantenimiento no se paga", () => {
    expect(decidirPago({ ...base, estado: "FUERA_DE_SERVICIO" }).modo).toBe("ninguno");
  });
});
