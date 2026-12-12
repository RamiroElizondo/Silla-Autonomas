import { describe, expect, it } from "vitest";
import { celdasDelMes, hoyEnLocal, sumarMeses, textoRango, tituloMes } from "./fechas";

describe("celdasDelMes", () => {
  it("diciembre 2026 empieza martes: un hueco antes del 1", () => {
    const c = celdasDelMes(2026, 11);
    expect(c[0]).toBeNull();
    expect(c[1]).toBe("2026-12-01");
    expect(c.filter(Boolean)).toHaveLength(31);
    expect(c.length % 7).toBe(0);
  });

  it("febrero 2027 empieza lunes y no tiene huecos al principio", () => {
    const c = celdasDelMes(2027, 1);
    expect(c[0]).toBe("2027-02-01");
    expect(c.filter(Boolean)).toHaveLength(28);
  });

  it("mes que empieza domingo: seis huecos", () => {
    const c = celdasDelMes(2026, 10); // noviembre 2026 empieza domingo
    expect(c.slice(0, 6).every((x) => x === null)).toBe(true);
    expect(c[6]).toBe("2026-11-01");
  });
});

describe("sumarMeses", () => {
  it("cruza de año para los dos lados", () => {
    expect(sumarMeses(2026, 11, 1)).toEqual({ anio: 2027, mes0: 0 });
    expect(sumarMeses(2026, 0, -1)).toEqual({ anio: 2025, mes0: 11 });
  });
});

describe("hoyEnLocal", () => {
  it("usa la hora de Argentina, no la del navegador", () => {
    // 01:30 UTC del 13 = 22:30 del 12 en Argentina
    expect(hoyEnLocal(new Date("2026-12-13T01:30:00Z"))).toBe("2026-12-12");
  });
});

describe("textos", () => {
  it("título del mes en castellano", () => {
    expect(tituloMes(2026, 11)).toBe("Diciembre 2026");
  });

  it("rango, un solo día, puntas sueltas y otro año", () => {
    expect(textoRango("2026-12-01", "2026-12-05", 2026)).toBe("1 dic – 5 dic");
    expect(textoRango("2026-12-05", "2026-12-05", 2026)).toBe("5 dic");
    expect(textoRango("2026-12-01", undefined, 2026)).toBe("Desde el 1 dic");
    expect(textoRango("2025-11-28", "2026-01-03", 2026)).toBe("28 nov 2025 – 3 ene");
    expect(textoRango(undefined, undefined, 2026)).toBeNull();
  });
});
