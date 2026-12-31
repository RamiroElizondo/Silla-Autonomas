import * as webpush from 'web-push';
import { MAX_SUSCRIPCIONES_POR_DESTINO, PushService, VIDA_MAXIMA_SUSCRIPCION_MS } from './push.service';

jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn(),
}));

const enviar = webpush.sendNotification as jest.Mock;
const setVapid = webpush.setVapidDetails as jest.Mock;

const P256DH =
  'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';
const AUTH = 'tBHItJI5svbpez7KI4CCXg';
const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: P256DH, auth: AUTH } };

const ENV_ORIGINAL = { ...process.env };

function crear(conClaves = true) {
  if (conClaves) {
    process.env.VAPID_PUBLIC_KEY = 'clave-publica';
    process.env.VAPID_PRIVATE_KEY = 'clave-privada';
  } else {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
  }
  const prisma: any = {
    pushSuscripcion: {
      create: jest.fn().mockResolvedValue({}),
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    sesion: { findUnique: jest.fn().mockResolvedValue({ estado: 'ACTIVA' }) },
    turno: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  return { servicio: new PushService(prisma), prisma };
}

function fila(id: string) {
  return { id, endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: P256DH, auth: AUTH };
}

beforeEach(() => {
  enviar.mockReset().mockResolvedValue({ statusCode: 201 });
  setVapid.mockReset();
});

afterAll(() => {
  process.env = ENV_ORIGINAL;
});

describe('configuración', () => {
  it('sin claves VAPID: deshabilitado, sin clave pública y no guarda ni envía nada', async () => {
    const { servicio, prisma } = crear(false);
    expect(servicio.habilitado).toBe(false);
    expect(servicio.clavePublica()).toBeNull();
    expect(await servicio.guardar({ sesionId: 's1' }, SUB)).toBe(false);
    await servicio.avisarFinSesion({ sesionId: 's1', sillaId: 'x', conRetorno: true });
    expect(prisma.pushSuscripcion.create).not.toHaveBeenCalled();
    expect(enviar).not.toHaveBeenCalled();
  });

  it('claves que web-push rechaza: deshabilitado, sin tirar al arrancar', () => {
    setVapid.mockImplementation(() => {
      throw new Error('Vapid public key should be 65 bytes long');
    });
    const { servicio } = crear();
    expect(servicio.habilitado).toBe(false);
  });

  it('con claves: habilitado y expone la pública', () => {
    const { servicio } = crear();
    expect(servicio.habilitado).toBe(true);
    expect(servicio.clavePublica()).toBe('clave-publica');
  });
});

describe('guardar', () => {
  it('suscripción válida para una sesión viva: la guarda', async () => {
    const { servicio, prisma } = crear();
    expect(await servicio.guardar({ sesionId: 's1' }, SUB)).toBe(true);
    expect(prisma.pushSuscripcion.create).toHaveBeenCalledWith({
      data: { sesionId: 's1', endpoint: SUB.endpoint, p256dh: P256DH, auth: AUTH },
    });
  });

  it('el mismo teléfono otra vez: reemplaza la anterior en vez de duplicarla', async () => {
    const { servicio, prisma } = crear();
    await servicio.guardar({ sesionId: 's1' }, SUB);
    expect(prisma.pushSuscripcion.deleteMany).toHaveBeenCalledWith({
      where: { sesionId: 's1', endpoint: SUB.endpoint },
    });
  });

  it('turno de la cola vivo: la guarda con turnoId', async () => {
    const { servicio, prisma } = crear();
    prisma.turno.findUnique.mockResolvedValue({ estado: 'EN_COLA' });
    expect(await servicio.guardar({ turnoId: 't1' }, SUB)).toBe(true);
    expect(prisma.pushSuscripcion.create.mock.calls[0][0].data.turnoId).toBe('t1');
  });

  it('sesión terminada, cancelada o inexistente: no la guarda', async () => {
    const { servicio, prisma } = crear();
    for (const valor of [{ estado: 'COMPLETADA' }, { estado: 'CANCELADA' }, { estado: 'SALIDA' }, null]) {
      prisma.sesion.findUnique.mockResolvedValue(valor);
      expect(await servicio.guardar({ sesionId: 's1' }, SUB)).toBe(false);
    }
    expect(prisma.pushSuscripcion.create).not.toHaveBeenCalled();
  });

  it('turno cancelado o completado: no la guarda', async () => {
    const { servicio, prisma } = crear();
    for (const estado of ['CANCELADA', 'COMPLETADA']) {
      prisma.turno.findUnique.mockResolvedValue({ estado });
      expect(await servicio.guardar({ turnoId: 't1' }, SUB)).toBe(false);
    }
  });

  it('suscripción inválida (endpoint interno): no la guarda ni consulta la base', async () => {
    const { servicio, prisma } = crear();
    const mala = { ...SUB, endpoint: 'https://169.254.169.254/latest' };
    expect(await servicio.guardar({ sesionId: 's1' }, mala)).toBe(false);
    expect(prisma.sesion.findUnique).not.toHaveBeenCalled();
  });

  it('tope de suscripciones por turno: no guarda más', async () => {
    const { servicio, prisma } = crear();
    prisma.pushSuscripcion.count.mockResolvedValue(MAX_SUSCRIPCIONES_POR_DESTINO);
    expect(await servicio.guardar({ sesionId: 's1' }, SUB)).toBe(false);
    expect(prisma.pushSuscripcion.create).not.toHaveBeenCalled();
  });

  it('error de base: devuelve false sin tirar (no puede romper el checkout)', async () => {
    const { servicio, prisma } = crear();
    prisma.pushSuscripcion.create.mockRejectedValue(new Error('db caída'));
    await expect(servicio.guardar({ sesionId: 's1' }, SUB)).resolves.toBe(false);
  });
});

describe('avisarFinSesion', () => {
  it('pago directo: envía a la suscripción de la sesión, con link a su página, y la borra', async () => {
    const { servicio, prisma } = crear();
    prisma.pushSuscripcion.findMany.mockResolvedValue([fila('a')]);
    await servicio.avisarFinSesion({ sesionId: 's1', sillaId: 'silla-1', conRetorno: true });

    expect(prisma.pushSuscripcion.findMany).toHaveBeenCalledWith({
      where: { OR: [{ sesionId: 's1' }] },
    });
    expect(enviar).toHaveBeenCalledTimes(1);
    const [sub, cuerpo, opciones] = enviar.mock.calls[0];
    expect(sub.endpoint).toBe(fila('a').endpoint);
    const mensaje = JSON.parse(cuerpo);
    expect(mensaje.url).toBe('/silla/silla-1/exito?sesion=s1');
    expect(mensaje.cuerpo).toContain('START dos veces');
    expect(opciones).toMatchObject({ urgency: 'high', TTL: 120 });
    expect(prisma.pushSuscripcion.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['a'] } } });
  });

  it('vino por la cola: también llega a la suscripción del turno y el link va a /cola', async () => {
    const { servicio, prisma } = crear();
    prisma.turno.findUnique.mockResolvedValue({ id: 't1' });
    prisma.pushSuscripcion.findMany.mockResolvedValue([fila('b')]);
    await servicio.avisarFinSesion({ sesionId: 's1', sillaId: 'silla-1', conRetorno: true });

    expect(prisma.pushSuscripcion.findMany).toHaveBeenCalledWith({
      where: { OR: [{ sesionId: 's1' }, { turnoId: 't1' }] },
    });
    expect(JSON.parse(enviar.mock.calls[0][1]).url).toBe('/cola/t1');
  });

  it('sin suscripciones: no envía nada', async () => {
    const { servicio } = crear();
    await servicio.avisarFinSesion({ sesionId: 's1', sillaId: 'x', conRetorno: true });
    expect(enviar).not.toHaveBeenCalled();
  });

  it('410 del servicio de push: borra esa suscripción; las demás se envían igual', async () => {
    const { servicio, prisma } = crear();
    prisma.pushSuscripcion.findMany.mockResolvedValue([fila('a'), fila('b')]);
    enviar.mockImplementation((sub: { endpoint: string }) =>
      sub.endpoint.endsWith('/a')
        ? Promise.reject(Object.assign(new Error('Gone'), { statusCode: 410 }))
        : Promise.resolve({ statusCode: 201 }),
    );
    await servicio.avisarFinSesion({ sesionId: 's1', sillaId: 'x', conRetorno: true });
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(prisma.pushSuscripcion.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['a'] } } });
  });

  it('el servicio de push no responde: no tira', async () => {
    const { servicio, prisma } = crear();
    prisma.pushSuscripcion.findMany.mockResolvedValue([fila('a')]);
    enviar.mockRejectedValue(new Error('timeout'));
    await expect(
      servicio.avisarFinSesion({ sesionId: 's1', sillaId: 'x', conRetorno: true }),
    ).resolves.toBeUndefined();
  });

  it('la base falla: no tira', async () => {
    const { servicio, prisma } = crear();
    prisma.turno.findUnique.mockRejectedValue(new Error('db caída'));
    await expect(
      servicio.avisarFinSesion({ sesionId: 's1', sillaId: 'x', conRetorno: false }),
    ).resolves.toBeUndefined();
  });
});

describe('avisarTurnoAsignado', () => {
  it('avisa con el nombre del sillón y no borra la suscripción (falta el aviso de fin)', async () => {
    const { servicio, prisma } = crear();
    prisma.pushSuscripcion.findMany.mockResolvedValue([fila('a')]);
    await servicio.avisarTurnoAsignado({ turnoId: 't1', sillaNombre: 'Sillón 2', minutosParaConfirmar: 2 });
    const mensaje = JSON.parse(enviar.mock.calls[0][1]);
    expect(mensaje.titulo).toContain('Sillón 2');
    expect(mensaje.url).toBe('/cola/t1');
    expect(prisma.pushSuscripcion.deleteMany).not.toHaveBeenCalled();
  });
});

describe('limpiarViejas', () => {
  it('borra las suscripciones de más de 6 horas', async () => {
    const { servicio, prisma } = crear();
    const antes = Date.now();
    await servicio.limpiarViejas();
    const limite: Date = prisma.pushSuscripcion.deleteMany.mock.calls[0][0].where.creadaEn.lt;
    expect(antes - limite.getTime()).toBeGreaterThanOrEqual(VIDA_MAXIMA_SUSCRIPCION_MS - 50);
    expect(antes - limite.getTime()).toBeLessThan(VIDA_MAXIMA_SUSCRIPCION_MS + 1000);
  });
});
