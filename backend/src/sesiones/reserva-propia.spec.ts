import { ConflictException } from '@nestjs/common';
import { SesionesService, TIMEOUT_PAGO_MIN } from './sesiones.service';

/**
 * Incidente 20/12 (siesta): el cliente abrió Mercado Pago en el Sillón 2 y
 * volvió sin pagar ni pasar por /fracaso. Su propia reserva dejó el sillón en
 * PAGO_PENDIENTE 3 minutos; al reescanear el QR la landing lo dio por ocupado,
 * pagó la cola y, cuando el sillón se liberó, el turno venció sin que se
 * enterara. Estos tests usan un fake con estado de silla/sesión para recorrer
 * el escenario completo.
 */

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

const SILLA_1 = { id: 'silla-1', nombre: 'Sillón 1', opcion1DuracionMin: 5, opcion1Precio: 4900, opcion2DuracionMin: 10, opcion2Precio: 6900 } as any;
const SILLA_2 = { id: 'silla-2', nombre: 'Sillón 2', opcion1DuracionMin: 5, opcion1Precio: 4900, opcion2DuracionMin: 10, opcion2Precio: 6900 } as any;

function crearEscenario() {
  const sillas = new Map<string, { id: string; estado: string }>([
    ['silla-1', { id: 'silla-1', estado: 'EN_USO' }],
    ['silla-2', { id: 'silla-2', estado: 'LIBRE' }],
  ]);
  const sesiones = new Map<string, any>();
  const cola = { enCola: 0 };
  let n = 0;

  const coincide = (fila: any, where: any) =>
    Object.entries(where).every(([k, v]) => fila[k] === v);

  const prisma: any = {
    turno: { count: jest.fn(async () => cola.enCola) },
    silla: {
      updateMany: jest.fn(async ({ where, data }: any) => {
        const s = sillas.get(where.id);
        if (!s || !coincide(s, where)) return { count: 0 };
        Object.assign(s, data);
        return { count: 1 };
      }),
    },
    sesion: {
      create: jest.fn(async ({ data }: any) => {
        const fila = { id: `sesion-${++n}`, estado: 'PENDIENTE', creadaEn: new Date(), ...data };
        sesiones.set(fila.id, fila);
        return fila;
      }),
      findUnique: jest.fn(async ({ where }: any) => sesiones.get(where.id) ?? null),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const s = sesiones.get(where.id);
        if (!s || !coincide(s, where)) return { count: 0 };
        Object.assign(s, data);
        return { count: 1 };
      }),
    },
  };
  const heartbeat: any = { estaOffline: jest.fn().mockReturnValue(false) };
  const servicio = new SesionesService(
    prisma,
    { setRele: jest.fn() } as any,
    heartbeat,
    { porSesion: jest.fn() } as any,
    { invalidarCache: jest.fn() } as any,
  );
  return { servicio, sillas, sesiones, cola };
}

describe('Reserva propia abandonada (incidente 20/12)', () => {
  it('reproduce el bug: sin reemplazo, la reserva abandonada del mismo cliente le bloquea el sillón libre', async () => {
    const { servicio, sillas } = crearEscenario();
    await servicio.crearSesionPendiente(SILLA_2, 'ext-a', 'hash-cliente', 1);
    expect(sillas.get('silla-2')!.estado).toBe('PAGO_PENDIENTE');

    // Vuelve de Mercado Pago sin pagar e intenta de nuevo sin decir que es él.
    await expect(
      servicio.crearSesionPendiente(SILLA_2, 'ext-b', 'hash-cliente', 1),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('con reemplazarSesionId libera su reserva y le reserva el sillón de nuevo, sin pasar por la cola', async () => {
    const { servicio, sillas, sesiones } = crearEscenario();
    const primera = await servicio.crearSesionPendiente(SILLA_2, 'ext-a', 'hash-cliente', 1);

    const segunda = await servicio.crearSesionPendiente(
      SILLA_2,
      'ext-b',
      'hash-cliente',
      1,
      primera.id,
    );

    expect(sesiones.get(primera.id)).toMatchObject({
      estado: 'CANCELADA',
      motivoCierre: 'pago_no_recibido', // si ese pago se aprueba tarde, lo toma el flujo de pago tardío
    });
    expect(sesiones.get(segunda.id)!.estado).toBe('PENDIENTE');
    expect(sillas.get('silla-2')!.estado).toBe('PAGO_PENDIENTE');
  });

  it('el timer de la reserva reemplazada no libera el sillón que ahora tiene la nueva', async () => {
    const { servicio, sillas, sesiones } = crearEscenario();
    const primera = await servicio.crearSesionPendiente(SILLA_2, 'ext-a', 'hash-cliente', 1);
    await jest.advanceTimersByTimeAsync(60_000);
    const segunda = await servicio.crearSesionPendiente(SILLA_2, 'ext-b', 'hash-cliente', 1, primera.id);

    // Pasan los 3 min de la PRIMERA reserva: la segunda sigue en pie.
    await jest.advanceTimersByTimeAsync((TIMEOUT_PAGO_MIN - 1) * 60_000 + 1_000);
    expect(sesiones.get(segunda.id)!.estado).toBe('PENDIENTE');
    expect(sillas.get('silla-2')!.estado).toBe('PAGO_PENDIENTE');
  });

  it('no deja liberar la reserva PENDIENTE de otra persona en ese sillón', async () => {
    const { servicio, sillas, sesiones } = crearEscenario();
    const ajena = await servicio.crearSesionPendiente(SILLA_2, 'ext-a', 'hash-otro', 1);

    await expect(
      servicio.crearSesionPendiente(SILLA_2, 'ext-b', 'hash-cliente', 1, 'sesion-inventada'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(sesiones.get(ajena.id)!.estado).toBe('PENDIENTE');
    expect(sillas.get('silla-2')!.estado).toBe('PAGO_PENDIENTE');
  });

  it('no libera una reserva de OTRO sillón aunque el id sea del mismo cliente', async () => {
    const { servicio, sillas, sesiones } = crearEscenario();
    sillas.get('silla-1')!.estado = 'LIBRE';
    const enSilla1 = await servicio.crearSesionPendiente(SILLA_1, 'ext-a', 'hash-cliente', 1);
    await servicio.crearSesionPendiente(SILLA_2, 'ext-b', 'hash-cliente', 1, enSilla1.id);

    // La del Sillón 1 sigue en pie (una pareja paga los dos).
    expect(sesiones.get(enSilla1.id)!.estado).toBe('PENDIENTE');
    expect(sillas.get('silla-1')!.estado).toBe('PAGO_PENDIENTE');
    expect(sillas.get('silla-2')!.estado).toBe('PAGO_PENDIENTE');
  });

  it('una reserva ya pagada (no PENDIENTE) nunca se cancela por un reemplazo', async () => {
    const { servicio, sesiones } = crearEscenario();
    const primera = await servicio.crearSesionPendiente(SILLA_2, 'ext-a', 'hash-cliente', 1);
    sesiones.get(primera.id)!.estado = 'ACTIVA';

    await expect(
      servicio.crearSesionPendiente(SILLA_2, 'ext-b', 'hash-cliente', 1, primera.id),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(sesiones.get(primera.id)!.estado).toBe('ACTIVA');
  });
});

describe('Pago directo con gente en la cola (análisis 27/12)', () => {
  it('rechaza el sillón recién liberado si hay alguien esperando, sin reservar ni cobrar', async () => {
    const { servicio, sillas, sesiones, cola } = crearEscenario();
    cola.enCola = 1;

    await expect(
      servicio.crearSesionPendiente(SILLA_2, 'ext-a', 'hash-recien-llegado', 1),
    ).rejects.toThrow(/gente esperando/);
    expect(sillas.get('silla-2')!.estado).toBe('LIBRE');
    expect(sesiones.size).toBe(0);
  });

  it('quien ya tenía ese sillón reservado puede reintentar el pago aunque se haya armado fila', async () => {
    const { servicio, sillas, cola } = crearEscenario();
    const primera = await servicio.crearSesionPendiente(SILLA_2, 'ext-a', 'hash-cliente', 1);
    cola.enCola = 2;

    await servicio.crearSesionPendiente(SILLA_2, 'ext-b', 'hash-cliente', 1, primera.id);
    expect(sillas.get('silla-2')!.estado).toBe('PAGO_PENDIENTE');
  });

  it('un reemplazarSesionId inventado no sirve para saltearse la fila', async () => {
    const { servicio, cola } = crearEscenario();
    cola.enCola = 1;
    await expect(
      servicio.crearSesionPendiente(SILLA_2, 'ext-b', 'hash-x', 1, 'sesion-inventada'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
