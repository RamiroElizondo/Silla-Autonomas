import { describe, expect, it } from "vitest";
import { limpiarCuerpo } from "./codigoVale";

describe("limpiarCuerpo — formulario de canje con prefijo VALE-", () => {
  it("deja solo el cuerpo cuando pegan el código nuevo entero", () => {
    expect(limpiarCuerpo("VALE-A2B4-9CDE")).toBe("A2B49CDE");
    expect(limpiarCuerpo("vale a2b4 9cde")).toBe("A2B49CDE");
  });

  it("también acepta un código viejo LUZ- pegado entero", () => {
    expect(limpiarCuerpo("LUZ-A2B4-9CDE")).toBe("A2B49CDE");
    expect(limpiarCuerpo("luz-4821")).toBe("4821");
  });

  it("si escriben solo el cuerpo, no lo toca (y corta en 8 caracteres)", () => {
    expect(limpiarCuerpo("a2b4-9cde")).toBe("A2B49CDE");
    expect(limpiarCuerpo("A2B49CDEXYZ")).toBe("A2B49CDE");
  });
});
