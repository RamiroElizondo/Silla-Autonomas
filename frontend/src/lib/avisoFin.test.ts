import { describe, expect, it } from "vitest";
import {
  debeAvisarFin,
  instantesRepeticion,
  mantenerPantallaEncendida,
  mantenerPantallaEncendidaTurno,
} from "./avisoFin";

describe("mantenerPantallaEncendida", () => {
  it("con el sillón encendido (ACTIVA: gracia o masaje) y en la salida: sí", () => {
    expect(mantenerPantallaEncendida("ACTIVA")).toBe(true);
    expect(mantenerPantallaEncendida("SALIDA")).toBe(true);
  });

  it("terminada, cancelada, o antes de confirmar: no", () => {
    for (const estado of [
      "PENDIENTE",
      "ESPERANDO_CONFIRMACION",
      "ESPERANDO_ENERGIA",
      "COMPLETADA",
      "CANCELADA",
    ] as const) {
      expect(mantenerPantallaEncendida(estado)).toBe(false);
    }
    expect(mantenerPantallaEncendida(null)).toBe(false);
    expect(mantenerPantallaEncendida(undefined)).toBe(false);
  });
});

describe("mantenerPantallaEncendidaTurno", () => {
  it("esperando en la cola, con el sillón asignado y usándolo: sí", () => {
    for (const estado of ["EN_COLA", "ASIGNADO", "EN_USO"] as const) {
      expect(mantenerPantallaEncendidaTurno(estado)).toBe(true);
    }
  });

  it("pagándose, terminado o cancelado: no", () => {
    for (const estado of ["ESPERANDO_PAGO", "COMPLETADA", "CANCELADA"] as const) {
      expect(mantenerPantallaEncendidaTurno(estado)).toBe(false);
    }
    expect(mantenerPantallaEncendidaTurno(null)).toBe(false);
    expect(mantenerPantallaEncendidaTurno(undefined)).toBe(false);
  });
});

describe("debeAvisarFin", () => {
  it("paso de ACTIVA a SALIDA: avisa", () => {
    expect(debeAvisarFin({ anterior: "ACTIVA", actual: "SALIDA", yaAvisada: false })).toBe(true);
  });

  it("si ya avisó en esta sesión, no vuelve a avisar", () => {
    expect(debeAvisarFin({ anterior: "ACTIVA", actual: "SALIDA", yaAvisada: true })).toBe(false);
  });

  it("sigue en SALIDA (otro sondeo, PAUSA → RETORNO): no repite", () => {
    expect(debeAvisarFin({ anterior: "SALIDA", actual: "SALIDA", yaAvisada: false })).toBe(false);
  });

  it("la página cargó con la sesión ya en SALIDA: no suena", () => {
    expect(debeAvisarFin({ anterior: null, actual: "SALIDA", yaAvisada: false })).toBe(false);
  });

  it("cualquier otro estado actual: no avisa", () => {
    for (const actual of ["ACTIVA", "COMPLETADA", "CANCELADA", "ESPERANDO_CONFIRMACION"] as const) {
      expect(debeAvisarFin({ anterior: "ACTIVA", actual, yaAvisada: false })).toBe(false);
    }
    expect(debeAvisarFin({ anterior: "ACTIVA", actual: null, yaAvisada: false })).toBe(false);
  });

  it("secuencia completa de una sesión: dispara exactamente una vez", () => {
    const estados = [
      "ESPERANDO_CONFIRMACION",
      "ACTIVA",
      "ACTIVA",
      "SALIDA",
      "SALIDA",
      "SALIDA",
      "COMPLETADA",
    ] as const;
    let anterior: (typeof estados)[number] | null = null;
    let yaAvisada = false;
    let disparos = 0;
    for (const actual of estados) {
      if (debeAvisarFin({ anterior, actual, yaAvisada })) {
        disparos++;
        yaAvisada = true;
      }
      anterior = actual;
    }
    expect(disparos).toBe(1);
  });

  it("el sondeo estuvo pausado (pestaña oculta) y vuelve directo en SALIDA: avisa", () => {
    // Antes de ocultarse vio ACTIVA; al volver visible, el primer sondeo trae SALIDA.
    expect(debeAvisarFin({ anterior: "ACTIVA", actual: "SALIDA", yaAvisada: false })).toBe(true);
  });
});

describe("instantesRepeticion", () => {
  it("encadena las repeticiones con la separación entre una y otra", () => {
    const instantes = instantesRepeticion({ inicio: 1, duracion: 0.8, veces: 3, separacion: 0.35 });
    expect(instantes).toHaveLength(3);
    [1, 2.15, 3.3].forEach((esperado, i) => expect(instantes[i]).toBeCloseTo(esperado, 6));
  });

  it("cero o negativo: ninguna", () => {
    expect(instantesRepeticion({ inicio: 0, duracion: 1, veces: 0, separacion: 0 })).toEqual([]);
    expect(instantesRepeticion({ inicio: 0, duracion: 1, veces: -2, separacion: 0 })).toEqual([]);
  });
});
