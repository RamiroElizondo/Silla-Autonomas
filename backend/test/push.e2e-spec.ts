import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import * as webpush from 'web-push';
import { AppModule } from '../src/app.module';
import { ColaService } from '../src/cola/cola.service';
import { PagosService } from '../src/pagos/pagos.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ShellyService } from '../src/shelly/shelly.service';

jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn().mockResolvedValue({ statusCode: 201 }),
}));

const SESION = '11111111-1111-4111-8111-111111111111';
const TURNO = '22222222-2222-4222-8222-222222222222';
const SILLA = '33333333-3333-4333-8333-333333333333';
const P256DH =
  'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';
const SUB = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc:APA91',
  expirationTime: null,
  keys: { p256dh: P256DH, auth: 'tBHItJI5svbpez7KI4CCXg' },
};

function crearPrismaMock() {
  return {
    sesion: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue({ estado: 'ACTIVA' }),
    },
    turno: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue({ estado: 'EN_COLA' }),
    },
    silla: { findMany: jest.fn().mockResolvedValue([]) },
    credito: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    pushSuscripcion: {
      create: jest.fn().mockResolvedValue({}),
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

describe('Notificaciones push (endpoints y checkout)', () => {
  let app: INestApplication;
  let prisma: ReturnType<typeof crearPrismaMock>;
  const pagos = {
    iniciarCheckout: jest.fn().mockResolvedValue({ sesionId: SESION, initPoint: 'https://mp.test/x' }),
  };
  const cola = {
    unirse: jest.fn().mockResolvedValue({ turnoId: TURNO, initPoint: 'https://mp.test/t' }),
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = 'test-secret-no-usado';
    process.env.MP_ACCESS_TOKEN = 'test';
    process.env.MP_WEBHOOK_SECRET = 'test';
    process.env.SHELLY_SERVER = 'https://example.invalid';
    process.env.SHELLY_AUTH_KEY = 'test';
    process.env.VAPID_PUBLIC_KEY = 'clave-publica-e2e';
    process.env.VAPID_PRIVATE_KEY = 'clave-privada-e2e';

    prisma = crearPrismaMock();
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(ShellyService)
      .useValue({ listarDispositivos: jest.fn().mockResolvedValue([]), setRele: jest.fn() })
      .overrideProvider(PagosService)
      .useValue(pagos)
      .overrideProvider(ColaService)
      .useValue(cola)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
  });

  beforeEach(() => {
    prisma.pushSuscripcion.create.mockClear();
    pagos.iniciarCheckout.mockClear();
    cola.unirse.mockClear();
  });

  it('GET /push/config devuelve la clave pública', async () => {
    const r = await request(app.getHttpServer()).get('/push/config');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ clavePublica: 'clave-publica-e2e' });
    expect(webpush.setVapidDetails).toHaveBeenCalled();
  });

  it('POST /sesiones/:id/push guarda la suscripción de una sesión viva', async () => {
    const r = await request(app.getHttpServer())
      .post(`/sesiones/${SESION}/push`)
      .send({ suscripcion: SUB });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ ok: true });
    expect(prisma.pushSuscripcion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ sesionId: SESION, endpoint: SUB.endpoint }),
    });
  });

  it('POST /cola/:id/push guarda la suscripción del turno', async () => {
    const r = await request(app.getHttpServer()).post(`/cola/${TURNO}/push`).send({ suscripcion: SUB });
    expect(r.body).toEqual({ ok: true });
    expect(prisma.pushSuscripcion.create.mock.calls[0][0].data.turnoId).toBe(TURNO);
  });

  it('sin suscripción en el body: 400', async () => {
    const r = await request(app.getHttpServer()).post(`/sesiones/${SESION}/push`).send({});
    expect(r.status).toBe(400);
  });

  it('id que no es UUID: 400', async () => {
    const r = await request(app.getHttpServer()).post('/sesiones/no-uuid/push').send({ suscripcion: SUB });
    expect(r.status).toBe(400);
  });

  it('endpoint interno (SSRF): ok false y no se guarda', async () => {
    const r = await request(app.getHttpServer())
      .post(`/sesiones/${SESION}/push`)
      .send({ suscripcion: { ...SUB, endpoint: 'https://169.254.169.254/latest/meta-data' } });
    expect(r.body).toEqual({ ok: false });
    expect(prisma.pushSuscripcion.create).not.toHaveBeenCalled();
  });

  it('checkout directo con pushSuscripcion: la guarda para la sesión creada y devuelve lo mismo', async () => {
    const r = await request(app.getHttpServer())
      .post(`/sillas/${SILLA}/checkout`)
      .send({ opcion: 2, pushSuscripcion: SUB });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ sesionId: SESION, initPoint: 'https://mp.test/x' });
    expect(prisma.pushSuscripcion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ sesionId: SESION, endpoint: SUB.endpoint }),
    });
  });

  it('checkout de la cola con pushSuscripcion: la guarda para el turno', async () => {
    const r = await request(app.getHttpServer()).post('/cola/checkout').send({ pushSuscripcion: SUB });
    expect(r.body.turnoId).toBe(TURNO);
    expect(prisma.pushSuscripcion.create.mock.calls[0][0].data.turnoId).toBe(TURNO);
  });

  it('checkout sin pushSuscripcion: igual que siempre, no toca push', async () => {
    const r = await request(app.getHttpServer()).post(`/sillas/${SILLA}/checkout`).send({ opcion: 1 });
    expect(r.status).toBe(201);
    expect(prisma.pushSuscripcion.create).not.toHaveBeenCalled();
  });

  it('checkout con una pushSuscripcion basura: el pago sigue igual', async () => {
    const r = await request(app.getHttpServer())
      .post(`/sillas/${SILLA}/checkout`)
      .send({ pushSuscripcion: { endpoint: 'http://x', keys: 'no' } });
    expect(r.status).toBe(201);
    expect(r.body.initPoint).toBe('https://mp.test/x');
    expect(prisma.pushSuscripcion.create).not.toHaveBeenCalled();
  });

  it('checkout con la base del push caída: el pago sigue igual', async () => {
    prisma.pushSuscripcion.create.mockRejectedValueOnce(new Error('db caída'));
    const r = await request(app.getHttpServer())
      .post(`/sillas/${SILLA}/checkout`)
      .send({ pushSuscripcion: SUB });
    expect(r.status).toBe(201);
    expect(r.body.sesionId).toBe(SESION);
  });
});
