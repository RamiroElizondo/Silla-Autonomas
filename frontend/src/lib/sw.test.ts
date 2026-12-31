import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Prueba public/sw.js tal cual se sirve: se evalúa con un `self` falso y se
 * le disparan los eventos que mandaría el navegador.
 */
const codigo = readFileSync(path.resolve(import.meta.dirname, "../../public/sw.js"), "utf8");

type Oyente = (evento: unknown) => void;

function cargarSW(ventanas: { url: string; focus: () => Promise<unknown> }[] = []) {
  const oyentes: Record<string, Oyente> = {};
  const self = {
    location: { origin: "https://relaja.com.ar" },
    addEventListener: (tipo: string, fn: Oyente) => {
      oyentes[tipo] = fn;
    },
    skipWaiting: vi.fn(),
    registration: { showNotification: vi.fn().mockResolvedValue(undefined) },
    clients: {
      claim: vi.fn().mockResolvedValue(undefined),
      matchAll: vi.fn().mockResolvedValue(ventanas),
      openWindow: vi.fn().mockResolvedValue(undefined),
    },
  };
  new Function("self", codigo)(self);
  return { self, oyentes };
}

function eventoPush(datos: unknown) {
  let promesa: Promise<unknown> | undefined;
  return {
    evento: {
      data: datos === undefined ? null : { json: () => (typeof datos === "string" ? JSON.parse(datos) : datos) },
      waitUntil: (p: Promise<unknown>) => {
        promesa = p;
      },
    },
    esperar: () => promesa,
  };
}

function eventoClick(url: string) {
  let promesa: Promise<unknown> | undefined;
  const cerrar = vi.fn();
  return {
    evento: {
      notification: { close: cerrar, data: { url } },
      waitUntil: (p: Promise<unknown>) => {
        promesa = p;
      },
    },
    cerrar,
    esperar: () => promesa,
  };
}

describe("sw.js — push", () => {
  let sw: ReturnType<typeof cargarSW>;
  beforeEach(() => {
    sw = cargarSW();
  });

  it("muestra la notificación del backend, que vibra y no se va sola", async () => {
    const { evento, esperar } = eventoPush({
      titulo: "Terminó tu masaje",
      cuerpo: "Apretá START dos veces",
      url: "/cola/t1",
      etiqueta: "fin-s1",
    });
    sw.oyentes.push(evento);
    await esperar();
    expect(sw.self.registration.showNotification).toHaveBeenCalledWith(
      "Terminó tu masaje",
      expect.objectContaining({
        body: "Apretá START dos veces",
        tag: "fin-s1",
        requireInteraction: true,
        vibrate: [400, 200, 400, 200, 400],
        data: { url: "/cola/t1" },
      }),
    );
  });

  it("mensaje roto o vacío: igual muestra algo (Chrome lo exige)", async () => {
    for (const datos of [undefined, "{no es json"]) {
      const s = cargarSW();
      const { evento, esperar } = eventoPush(datos);
      s.oyentes.push(evento);
      await esperar();
      expect(s.self.registration.showNotification).toHaveBeenCalledWith("Relajá", expect.any(Object));
    }
  });

  it("una URL de afuera en el mensaje no se usa: abre la home", async () => {
    for (const url of ["https://evil.com/x", "//evil.com/x", "javascript:alert(1)"]) {
      const s = cargarSW();
      const { evento, esperar } = eventoPush({ titulo: "x", url });
      s.oyentes.push(evento);
      await esperar();
      expect(s.self.registration.showNotification.mock.calls[0][1].data.url).toBe("/");
    }
  });
});

describe("sw.js — tocar la notificación", () => {
  it("si la página del turno ya está abierta, la trae al frente", async () => {
    const focus = vi.fn().mockResolvedValue(undefined);
    const sw = cargarSW([{ url: "https://relaja.com.ar/cola/t1", focus }]);
    const { evento, cerrar, esperar } = eventoClick("/cola/t1");
    sw.oyentes.notificationclick(evento);
    await esperar();
    expect(cerrar).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
    expect(sw.self.clients.openWindow).not.toHaveBeenCalled();
  });

  it("si no está abierta, la abre", async () => {
    const sw = cargarSW([{ url: "https://relaja.com.ar/silla/x", focus: vi.fn() }]);
    const { evento, esperar } = eventoClick("/silla/s1/exito?sesion=abc");
    sw.oyentes.notificationclick(evento);
    await esperar();
    expect(sw.self.clients.openWindow).toHaveBeenCalledWith(
      "https://relaja.com.ar/silla/s1/exito?sesion=abc",
    );
  });
});
