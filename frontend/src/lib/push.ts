/**
 * Notificaciones push del aviso de fin de sesión (Etapa 2).
 *
 * Es un extra sobre la Etapa 1 (Wake Lock + sonido + cartel): avisa aunque
 * el teléfono esté bloqueado o el cliente esté en otra app. Nada de acá
 * tira hacia afuera: si algo falla, el cliente sigue con el sonido y la TV.
 *
 * Cuándo se puede:
 *  - Android (Chrome, Samsung, etc.): directo, con el permiso.
 *  - iPhone: SOLO si agregó la página a la pantalla de inicio y la abrió
 *    desde ahí (Safari 16.4+). En Safari común no existe `PushManager`.
 *
 * El permiso se pide desde un toque ("Avisame cuando termine"): los
 * navegadores lo exigen, y la gente acepta más cuando entiende para qué es.
 */
import { obtenerConfigPush, suscribirPushSesion, suscribirPushTurno } from "./api";

export type EstadoPush =
  /** Se puede activar con un toque. */
  | "disponible"
  /** Ya tiene permiso y suscripción en este navegador. */
  | "activo"
  /** iPhone en Safari común: hay que agregar a inicio para tener push. */
  | "ios-sin-instalar"
  /** Bloqueó las notificaciones de este sitio: solo se destraba desde ajustes. */
  | "bloqueado"
  /** Navegador sin push, o el backend tiene el push apagado (sin claves VAPID). */
  | "no-disponible";

/** Lógica pura de qué mostrar, separada de las APIs del navegador para testearla. */
export function decidirEstadoPush(p: {
  soportaPush: boolean;
  esIOS: boolean;
  enModoApp: boolean;
  permiso: NotificationPermission | null;
  hayClave: boolean;
  haySuscripcion: boolean;
}): EstadoPush {
  if (p.esIOS && !p.enModoApp) return p.hayClave ? "ios-sin-instalar" : "no-disponible";
  if (!p.soportaPush || !p.hayClave) return "no-disponible";
  if (p.permiso === "denied") return "bloqueado";
  if (p.permiso === "granted" && p.haySuscripcion) return "activo";
  return "disponible";
}

/** La clave VAPID viene en base64url; `subscribe` la quiere en bytes. */
export function base64UrlABytes(base64Url: string): Uint8Array {
  const relleno = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + relleno).replace(/-/g, "+").replace(/_/g, "/");
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

/** iPhone o iPad (el iPad moderno se presenta como Mac con pantalla táctil). */
export function esIOS(ua: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && maxTouchPoints > 1;
}

function soportaPush(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function enModoApp(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches;
}

let clavePromesa: Promise<string | null> | null = null;

/** Clave pública VAPID del backend (null = push apagado). Se pide una sola vez. */
function obtenerClave(): Promise<string | null> {
  if (!clavePromesa) {
    clavePromesa = obtenerConfigPush()
      .then((r) => r.clavePublica ?? null)
      .catch(() => {
        clavePromesa = null; // reintentar la próxima vez
        return null;
      });
  }
  return clavePromesa;
}

let registroPromesa: Promise<ServiceWorkerRegistration | null> | null = null;

function registrarSW(): Promise<ServiceWorkerRegistration | null> {
  if (!soportaPush()) return Promise.resolve(null);
  if (!registroPromesa) {
    registroPromesa = navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(() => navigator.serviceWorker.ready)
      .catch(() => {
        registroPromesa = null;
        return null;
      });
  }
  return registroPromesa;
}

/**
 * Deja todo listo (service worker registrado, clave pedida) para que el
 * toque del botón vaya directo al permiso, y dice qué mostrar.
 */
export async function prepararPush(): Promise<EstadoPush> {
  try {
    const ios = typeof navigator !== "undefined" && esIOS(navigator.userAgent, navigator.maxTouchPoints ?? 0);
    const soporta = soportaPush();
    const [clave, registro] = await Promise.all([obtenerClave(), soporta ? registrarSW() : null]);
    const sub = registro ? await registro.pushManager.getSubscription() : null;
    return decidirEstadoPush({
      soportaPush: soporta && !!registro,
      esIOS: ios,
      enModoApp: enModoApp(),
      permiso: soporta ? Notification.permission : null,
      hayClave: !!clave,
      haySuscripcion: !!sub,
    });
  } catch {
    return "no-disponible";
  }
}

/**
 * Pide el permiso y suscribe. Llamar desde el handler de un toque: el
 * permiso se pide ANTES de cualquier otra espera, porque Safari solo lo
 * acepta como respuesta directa a un gesto. Devuelve la suscripción lista
 * para mandar al backend, o null si no se pudo (dijo que no, sin soporte).
 */
export async function activarPush(): Promise<PushSubscriptionJSON | null> {
  if (!soportaPush()) return null;
  try {
    const permiso = await Notification.requestPermission();
    if (permiso !== "granted") return null;
    const [clave, registro] = await Promise.all([obtenerClave(), registrarSW()]);
    if (!clave || !registro) return null;
    const existente = await registro.pushManager.getSubscription();
    const sub =
      existente ??
      (await registro.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlABytes(clave) as BufferSource,
      }));
    return sub.toJSON();
  } catch {
    return null;
  }
}

/**
 * Suscripción que ya tiene este navegador (si dio permiso antes), sin
 * pedir nada. Para mandarla con el checkout: nunca tarda más de `maxMs`,
 * así no demora el pago.
 */
export async function suscripcionActual(maxMs = 1500): Promise<PushSubscriptionJSON | null> {
  if (!soportaPush() || Notification.permission !== "granted") return null;
  const buscar = (async () => {
    try {
      const registro = await registrarSW();
      const sub = registro ? await registro.pushManager.getSubscription() : null;
      return sub ? sub.toJSON() : null;
    } catch {
      return null;
    }
  })();
  const limite = new Promise<null>((resolver) => setTimeout(() => resolver(null), maxMs));
  return Promise.race([buscar, limite]);
}

/** Destino de la suscripción en el backend: la sesión del pago directo o el turno de la cola. */
export type DestinoPush = { sesionId: string } | { turnoId: string };

/** Asocia la suscripción a la sesión o al turno. Best effort: true si el backend la guardó. */
export async function enviarSuscripcion(
  destino: DestinoPush,
  suscripcion: PushSubscriptionJSON,
): Promise<boolean> {
  try {
    const r =
      "sesionId" in destino
        ? await suscribirPushSesion(destino.sesionId, suscripcion)
        : await suscribirPushTurno(destino.turnoId, suscripcion);
    return !!r?.ok;
  } catch {
    return false;
  }
}
