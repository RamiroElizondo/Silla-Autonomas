import { hostDePushPermitido, mensajeFinSesion, validarSuscripcion } from './push.util';

const P256DH =
  'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';
const AUTH = 'tBHItJI5svbpez7KI4CCXg';

function sub(endpoint: string, keys: Record<string, unknown> = { p256dh: P256DH, auth: AUTH }) {
  return { endpoint, keys };
}

describe('hostDePushPermitido', () => {
  it('acepta los servicios de push de los navegadores', () => {
    for (const host of [
      'fcm.googleapis.com',
      'web.push.apple.com',
      'updates.push.services.mozilla.com',
      'wns2-par02p.notify.windows.com',
    ]) {
      expect(hostDePushPermitido(host)).toBe(true);
    }
  });

  it('rechaza cualquier otro host, incluso uno que solo termina parecido', () => {
    for (const host of [
      'localhost',
      '127.0.0.1',
      '169.254.169.254',
      'evilfcm.googleapis.com.attacker.com',
      'notpush.apple.com', // no es subdominio de push.apple.com
      'relaja.com.ar',
    ]) {
      expect(hostDePushPermitido(host)).toBe(false);
    }
  });
});

describe('validarSuscripcion', () => {
  it('Chrome/Android: válida', () => {
    const r = validarSuscripcion(sub('https://fcm.googleapis.com/fcm/send/abc:APA91b'));
    expect(r).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc:APA91b',
      keys: { p256dh: P256DH, auth: AUTH },
    });
  });

  it('Safari/iPhone: válida', () => {
    expect(validarSuscripcion(sub('https://web.push.apple.com/QGuQyavXutnMH'))).not.toBeNull();
  });

  it('endpoint interno o arbitrario (SSRF): rechazado', () => {
    for (const endpoint of [
      'http://fcm.googleapis.com/fcm/send/x', // sin https
      'https://localhost/push',
      'https://169.254.169.254/latest/meta-data',
      'https://fcm.googleapis.com:8443/fcm/send/x', // puerto raro
      'https://user:pass@fcm.googleapis.com/fcm/send/x',
      'https://backend:3000/admin',
      'no es una url',
    ]) {
      expect(validarSuscripcion(sub(endpoint))).toBeNull();
    }
  });

  it('endpoint demasiado largo: rechazado', () => {
    expect(
      validarSuscripcion(sub(`https://fcm.googleapis.com/fcm/send/${'a'.repeat(1100)}`)),
    ).toBeNull();
  });

  it('claves faltantes o con caracteres raros: rechazada', () => {
    const url = 'https://fcm.googleapis.com/fcm/send/x';
    expect(validarSuscripcion(sub(url, {}))).toBeNull();
    expect(validarSuscripcion(sub(url, { p256dh: P256DH }))).toBeNull();
    expect(validarSuscripcion(sub(url, { p256dh: 'corta', auth: AUTH }))).toBeNull();
    expect(validarSuscripcion(sub(url, { p256dh: P256DH, auth: 'con espacios y $' }))).toBeNull();
    expect(validarSuscripcion({ endpoint: url })).toBeNull();
  });

  it('cualquier cosa que no sea un objeto: rechazada sin tirar', () => {
    for (const valor of [null, undefined, 'texto', 42, []]) {
      expect(validarSuscripcion(valor)).toBeNull();
    }
  });
});

describe('mensajeFinSesion', () => {
  it('con retorno, le dice que apriete START dos veces', () => {
    const m = mensajeFinSesion({ url: '/cola/t1', conRetorno: true, etiqueta: 'fin-s1' });
    expect(m.titulo).toBe('Terminó tu masaje');
    expect(m.cuerpo).toContain('START dos veces');
    expect(m.url).toBe('/cola/t1');
  });

  it('sin retorno, solo que ya se puede levantar', () => {
    const m = mensajeFinSesion({ url: '/x', conRetorno: false, etiqueta: 'fin-s1' });
    expect(m.cuerpo).not.toContain('START');
  });
});
