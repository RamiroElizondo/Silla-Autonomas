import { describe, expect, it } from "vitest";
import { base64UrlABytes, decidirEstadoPush, esIOS } from "./push";

const base = {
  soportaPush: true,
  esIOS: false,
  enModoApp: false,
  permiso: "default" as NotificationPermission,
  hayClave: true,
  haySuscripcion: false,
};

describe("decidirEstadoPush", () => {
  it("Android con permiso sin pedir: disponible (se ofrece el botón)", () => {
    expect(decidirEstadoPush(base)).toBe("disponible");
  });

  it("con permiso y suscripción: activo", () => {
    expect(decidirEstadoPush({ ...base, permiso: "granted", haySuscripcion: true })).toBe("activo");
  });

  it("con permiso pero sin suscripción (se borró): disponible otra vez", () => {
    expect(decidirEstadoPush({ ...base, permiso: "granted" })).toBe("disponible");
  });

  it("bloqueó las notificaciones: bloqueado (no se vuelve a pedir)", () => {
    expect(decidirEstadoPush({ ...base, permiso: "denied" })).toBe("bloqueado");
  });

  it("iPhone en Safari común: hay que agregar a inicio", () => {
    expect(decidirEstadoPush({ ...base, esIOS: true, soportaPush: false })).toBe("ios-sin-instalar");
  });

  it("iPhone abierto desde la pantalla de inicio: se comporta como Android", () => {
    expect(decidirEstadoPush({ ...base, esIOS: true, enModoApp: true })).toBe("disponible");
  });

  it("backend sin claves VAPID: no-disponible, también en iPhone (no tiene sentido explicar cómo instalar)", () => {
    expect(decidirEstadoPush({ ...base, hayClave: false })).toBe("no-disponible");
    expect(decidirEstadoPush({ ...base, esIOS: true, hayClave: false })).toBe("no-disponible");
  });

  it("navegador sin push: no-disponible", () => {
    expect(decidirEstadoPush({ ...base, soportaPush: false })).toBe("no-disponible");
  });
});

describe("base64UrlABytes", () => {
  it("decodifica base64url sin relleno (formato de la clave VAPID)", () => {
    // "hola?>" en base64 es "aG9sYT8+" → base64url "aG9sYT8-"
    expect(Array.from(base64UrlABytes("aG9sYT8-"))).toEqual(Array.from(new TextEncoder().encode("hola?>")));
    // Sin relleno: "ab" → "YWI"
    expect(Array.from(base64UrlABytes("YWI"))).toEqual([97, 98]);
  });

  it("una clave pública VAPID real da 65 bytes (P-256 sin comprimir)", () => {
    const clave =
      "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";
    const bytes = base64UrlABytes(clave);
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(4);
  });
});

describe("esIOS", () => {
  it("iPhone y iPad viejos por user agent", () => {
    expect(esIOS("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)", 5)).toBe(true);
    expect(esIOS("Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)", 5)).toBe(true);
  });

  it("iPad moderno (se presenta como Mac, pero es táctil)", () => {
    expect(esIOS("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
  });

  it("Mac de escritorio y Android: no", () => {
    expect(esIOS("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
    expect(esIOS("Mozilla/5.0 (Linux; Android 14; SM-A546E)", 5)).toBe(false);
  });
});
