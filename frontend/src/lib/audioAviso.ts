/**
 * Sonido del aviso de fin de sesión.
 *
 * Safari (y Chrome en Android, con menos rigor) no deja sonar audio que no
 * salió de un gesto del usuario. Por eso el AudioContext se crea y se
 * "desbloquea" reproduciendo un buffer mudo DENTRO del handler de un toque
 * (botón "Ya estoy, confirmar" o "Avisame cuando termine"). Una vez que el
 * contexto quedó corriendo, todo lo que se programe en él después suena
 * aunque no haya gesto, que es lo que necesitamos al pasar a SALIDA.
 *
 * El contexto vive en este módulo (uno por pestaña) y no en un hook: así
 * sobrevive a re-renders y lo comparten el botón que lo desbloquea y el hook
 * que hace sonar el aviso.
 *
 * Ojo: desbloquearlo en la landing antes de pagar no sirve, porque Mercado
 * Pago es otra página y al volver se carga un documento nuevo, con un
 * contexto nuevo y bloqueado.
 */
import { instantesRepeticion, REPETICIONES_SONIDO_FIN, SEPARACION_SONIDO_FIN_S } from "./avisoFin";

const URL_SONIDO = "/sonidos/fin-sesion.mp3";

let contexto: AudioContext | null = null;
let buffer: AudioBuffer | null = null;
let cargando: Promise<void> | null = null;
let desbloqueado = false;
const oyentes = new Set<() => void>();

type VentanaConWebkit = Window & { webkitAudioContext?: typeof AudioContext };
type NavegadorConSesionDeAudio = Navigator & { audioSession?: { type: string } };

function crearContexto(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Constructor = window.AudioContext ?? (window as VentanaConWebkit).webkitAudioContext;
  if (!Constructor) return null;
  try {
    return new Constructor();
  } catch {
    return null;
  }
}

/**
 * iOS: con la sesión de audio en "playback" el sonido sale aunque el
 * teléfono esté en silencio (Safari 16.4+; en otros navegadores no existe y
 * no pasa nada). Contra: al desbloquear se pausa la música que el cliente
 * tenga sonando en otra app. Se fija antes de crear el contexto.
 */
function usarSesionDeAudioDeReproduccion() {
  const nav = navigator as NavegadorConSesionDeAudio;
  if (!nav.audioSession) return;
  try {
    nav.audioSession.type = "playback";
  } catch {
    // navegador que expone la API pero no acepta el tipo: seguimos igual
  }
}

function notificar() {
  for (const oyente of oyentes) oyente();
}

/**
 * Llamar SINCRÓNICAMENTE desde el handler de un toque (antes de cualquier
 * `await`), si no Safari no lo cuenta como gesto. Se puede llamar varias
 * veces: cada toque vuelve a reanudar el contexto por si el sistema lo
 * suspendió (llamada entrante, otra app que tomó el audio).
 */
export function desbloquearAudio(): void {
  if (typeof window === "undefined") return;
  if (!contexto) {
    usarSesionDeAudioDeReproduccion();
    contexto = crearContexto();
  }
  if (!contexto) return;

  void contexto.resume().catch(() => {});
  try {
    const mudo = contexto.createBuffer(1, 1, 22050);
    const fuente = contexto.createBufferSource();
    fuente.buffer = mudo;
    fuente.connect(contexto.destination);
    fuente.start(0);
  } catch {
    return;
  }

  if (!desbloqueado) {
    desbloqueado = true;
    notificar();
  }
  void cargarSonido();
}

function decodificar(ctx: AudioContext, datos: ArrayBuffer): Promise<AudioBuffer> {
  // Forma con callbacks: Safari viejo no devuelve la promesa.
  return new Promise((resolver, rechazar) => {
    ctx.decodeAudioData(datos, resolver, rechazar);
  });
}

function cargarSonido(): Promise<void> {
  if (buffer) return Promise.resolve();
  if (cargando) return cargando;
  const ctx = contexto;
  if (!ctx) return Promise.resolve();
  cargando = fetch(URL_SONIDO)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.arrayBuffer();
    })
    .then((datos) => decodificar(ctx, datos))
    .then((b) => {
      buffer = b;
    })
    .catch(() => {
      // Sin archivo suena el pitido sintetizado; se reintenta en el próximo toque.
      cargando = null;
    });
  return cargando;
}

/** Pitido de respaldo por si el mp3 no cargó (sin red, 404). */
function pitido(ctx: AudioContext, inicio: number) {
  const osc = ctx.createOscillator();
  const ganancia = ctx.createGain();
  osc.type = "square";
  osc.frequency.setValueAtTime(880, inicio);
  osc.frequency.setValueAtTime(1320, inicio + 0.18);
  ganancia.gain.setValueAtTime(0.0001, inicio);
  ganancia.gain.exponentialRampToValueAtTime(0.4, inicio + 0.02);
  ganancia.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.5);
  osc.connect(ganancia).connect(ctx.destination);
  osc.start(inicio);
  osc.stop(inicio + 0.55);
}

/**
 * Hace sonar el aviso varias veces seguidas. Devuelve false si no pudo (el
 * cliente nunca tocó nada en esta página, o el sistema no deja reanudar el
 * audio): el cartel en pantalla y la vibración van igual.
 */
export async function reproducirAvisoFin(veces = REPETICIONES_SONIDO_FIN): Promise<boolean> {
  const ctx = contexto;
  if (!ctx) return false;
  if (ctx.state !== "running") {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  if (ctx.state !== "running") return false;
  if (!buffer) await cargarSonido();

  const duracion = buffer ? buffer.duration : 0.55;
  const instantes = instantesRepeticion({
    inicio: ctx.currentTime + 0.05,
    duracion,
    veces,
    separacion: SEPARACION_SONIDO_FIN_S,
  });
  for (const inicio of instantes) {
    if (buffer) {
      const fuente = ctx.createBufferSource();
      fuente.buffer = buffer;
      fuente.connect(ctx.destination);
      fuente.start(inicio);
    } else {
      pitido(ctx, inicio);
    }
  }
  return true;
}

/** Para `useSyncExternalStore`: si el cliente ya habilitó el sonido en esta pestaña. */
export function audioDesbloqueado(): boolean {
  return desbloqueado;
}

export function suscribirAudio(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}
