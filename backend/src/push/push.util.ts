/**
 * Validación pura de una suscripción Web Push, sin Nest ni Prisma, para
 * testearla aparte.
 *
 * El backend le hace un POST al `endpoint` que manda el navegador, así que
 * ese endpoint NO puede ser cualquier URL: si lo fuera, alguien podría
 * hacer que el servidor le pegue a una dirección interna (SSRF). Solo se
 * aceptan los servicios de push de los navegadores reales, por HTTPS.
 */

/** Hosts de los servicios de push de Chrome/Android, Safari/iPhone, Firefox y Edge. */
const SUFIJOS_PUSH_PERMITIDOS = [
  'fcm.googleapis.com', // Chrome, Android, Samsung Internet, Opera, Brave
  'push.apple.com', // Safari en iPhone/iPad (web.push.apple.com) y Mac
  'push.services.mozilla.com', // Firefox
  'notify.windows.com', // Edge (WNS)
];

export const MAX_LARGO_ENDPOINT = 1024;
/** Clave pública P-256 sin comprimir en base64url: 87 caracteres (65 bytes). */
const PATRON_P256DH = /^[A-Za-z0-9_-]{80,100}={0,2}$/;
/** Secreto de autenticación de 16 bytes en base64url: 22 caracteres. */
const PATRON_AUTH = /^[A-Za-z0-9_-]{16,32}={0,2}$/;

export interface SuscripcionPush {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export function hostDePushPermitido(host: string): boolean {
  const h = host.toLowerCase();
  return SUFIJOS_PUSH_PERMITIDOS.some((sufijo) => h === sufijo || h.endsWith(`.${sufijo}`));
}

/**
 * Devuelve la suscripción normalizada si es válida, o null. Nunca tira: una
 * suscripción mala no puede romper el checkout que la trae.
 */
export function validarSuscripcion(entrada: unknown): SuscripcionPush | null {
  if (!entrada || typeof entrada !== 'object') return null;
  const { endpoint, keys } = entrada as { endpoint?: unknown; keys?: unknown };
  if (typeof endpoint !== 'string' || endpoint.length > MAX_LARGO_ENDPOINT) return null;
  if (!keys || typeof keys !== 'object') return null;
  const { p256dh, auth } = keys as { p256dh?: unknown; auth?: unknown };
  if (typeof p256dh !== 'string' || !PATRON_P256DH.test(p256dh)) return null;
  if (typeof auth !== 'string' || !PATRON_AUTH.test(auth)) return null;

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (!hostDePushPermitido(url.hostname)) return null;

  return { endpoint: url.toString(), keys: { p256dh, auth } };
}

/** Lo que el service worker del frontend recibe y muestra (ver public/sw.js). */
export interface MensajePush {
  titulo: string;
  cuerpo: string;
  /** Página que se abre al tocar la notificación. */
  url: string;
  /** Misma etiqueta = reemplaza a la anterior en vez de apilarse. */
  etiqueta: string;
}

export function mensajeFinSesion(params: {
  url: string;
  conRetorno: boolean;
  etiqueta: string;
}): MensajePush {
  return {
    titulo: 'Terminó tu masaje',
    cuerpo: params.conRetorno
      ? 'Quedate sentado: en unos segundos apretá START dos veces en el control para que el sillón se levante.'
      : 'Ya te podés levantar. ¡Gracias por venir!',
    url: params.url,
    etiqueta: params.etiqueta,
  };
}

export function mensajeTurnoAsignado(params: {
  url: string;
  sillaNombre: string;
  minutosParaConfirmar: number;
  etiqueta: string;
}): MensajePush {
  return {
    titulo: `¡Te toca el ${params.sillaNombre}!`,
    cuerpo: `Abrí la página y confirmá en los próximos ${params.minutosParaConfirmar} minutos, o pasás al siguiente.`,
    url: params.url,
    etiqueta: params.etiqueta,
  };
}
