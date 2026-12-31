// Pruebas del aviso de fin de sesión (sonido, vibración, cartel, Wake Lock y
// push) en Chromium real, contra el frontend compilado y un backend simulado.
//
// Cómo correrlas (desde frontend/):
//   npm run build
//   node e2e/mock-backend.js &
//   BACKEND_INTERNAL_URL=http://localhost:3002 npx next start -p 3003 &
//   npx -y playwright@1 install chromium   # solo la primera vez
//   node e2e/aviso-fin.e2e.js /tmp          # carpeta para las capturas
//
// Chromium sin pantalla no da permiso de notificaciones ni llega a los
// servidores de push de Google: el permiso y PushManager.subscribe se
// simulan (ver ESPIAS). Lo demás es el navegador de verdad, con la misma
// política de audio que un celular (solo suena después de un toque).
const { chromium, devices } = require("playwright");
const assert = require("assert");

const BASE = "http://localhost:3003";
const MOCK = "http://localhost:3002";
const SILLA = "33333333-3333-4333-8333-333333333333";
const SES = "11111111-1111-4111-8111-111111111111";
const TURNO = "22222222-2222-4222-8222-222222222222";
const SHOTS = process.argv[2] || ".";

async function control(e) {
  await fetch(`${MOCK}/__control`, { method: "POST", body: JSON.stringify(e) });
}
async function registro() {
  return (await fetch(`${MOCK}/__registro`)).json();
}

// Espías: Wake Lock, vibración, audio y PushManager (la suscripción real
// necesita los servidores de Google, que no se alcanzan desde acá).
const ESPIAS = `
  window.__log = { wake: [], wakeRelease: 0, vibrate: [], sonidos: [], pitidos: 0, subscribe: 0, permiso: [] };
  const fakeSentinel = () => ({ released: false, release() { this.released = true; window.__log.wakeRelease++; return Promise.resolve(); }, addEventListener() {} });
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: (t) => { window.__log.wake.push(t); return Promise.resolve(fakeSentinel()); } } });
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (p) => { window.__log.vibrate.push(p); return true; } });
  const startOrig = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) {
    window.__log.sonidos.push({ dur: this.buffer ? this.buffer.duration : 0, len: this.buffer ? this.buffer.length : 0, estado: this.context.state });
    return startOrig.apply(this, a);
  };
  const oscOrig = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...a) { window.__log.pitidos++; return oscOrig.apply(this, a); };
  if (window.PushManager) {
    let sub = null;
    const crear = () => ({
      endpoint: 'https://fcm.googleapis.com/fcm/send/e2e-prueba:APA91',
      toJSON() { return { endpoint: this.endpoint, expirationTime: null, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } }; },
    });
    PushManager.prototype.subscribe = function (op) {
      window.__log.subscribe++;
      window.__log.claveLen = op && op.applicationServerKey ? op.applicationServerKey.byteLength : 0;
      sub = crear(); localStorage.setItem('__sub', '1'); return Promise.resolve(sub);
    };
    PushManager.prototype.getSubscription = function () {
      if (!sub && localStorage.getItem('__sub')) sub = crear();
      return Promise.resolve(sub);
    };
  }
  if (window.Notification) {
    // Chromium sin pantalla siempre informa 'denied': se simula un teléfono
    // que todavía no contestó ('default') y acepta al pedírselo.
    let permiso = localStorage.getItem('__perm') || 'default';
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => permiso });
    Notification.requestPermission = () => { window.__log.permiso.push(Date.now()); permiso = 'granted'; localStorage.setItem('__perm', 'granted'); return Promise.resolve('granted'); };
  }
`;

const resultados = [];
async function prueba(nombre, fn) {
  try {
    await fn();
    resultados.push(`OK   ${nombre}`);
  } catch (e) {
    resultados.push(`FALLA ${nombre}\n      ${e.message.split("\n").slice(0, 4).join("\n      ")}`);
  }
}

async function nuevoContexto(browser, { permiso = "granted", ios = false } = {}) {
  const ctx = await browser.newContext({
    ...(ios ? devices["iPhone 13"] : devices["Pixel 7"]),
    ...(ios ? {} : { permissions: permiso === "granted" ? ["notifications"] : [] }),
  });
  await ctx.addInitScript(ESPIAS);
  if (ios) {
    // Safari común en iPhone: no existe PushManager.
    await ctx.addInitScript(`delete window.PushManager;`);
  }
  if (permiso === "denied") {
    await ctx.addInitScript(`Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'denied' }); Notification.requestPermission = () => Promise.resolve('denied');`);
  }
  return ctx;
}

const log = (page) => page.evaluate(() => window.__log);

(async () => {
  const browser = await chromium.launch({
    // Igual que un celular: el audio solo arranca después de un toque.
    args: ["--autoplay-policy=user-gesture-required"],
  });

  // ── 1. Landing → activar push → pagar → confirmar → fin con sonido ──
  await prueba("pago directo completo: push antes de pagar, sonido + vibración + cartel al terminar", async () => {
    await control({ sesion: "ESPERANDO_CONFIRMACION", fase: null });
    await registro();
    const ctx = await nuevoContexto(browser);
    const page = await ctx.newPage();
    const errores = [];
    page.on("pageerror", (e) => errores.push(e.message));
    page.on("console", (m) => m.type() === "error" && errores.push(m.text()));

    await page.goto(`${BASE}/silla/${SILLA}`);
    const botonPush = page.getByRole("button", { name: "Avisarme también con una notificación" });
    await botonPush.waitFor({ timeout: 10000 });
    await page.screenshot({ path: `${SHOTS}/1-landing.png`, fullPage: true });
    await botonPush.click();
    await page.getByText("Te avisamos con una notificación cuando termine").waitFor({ timeout: 5000 });
    let l = await log(page);
    assert.strictEqual(l.subscribe, 1, "subscribe una vez");
    assert.strictEqual(l.claveLen, 65, "clave VAPID de 65 bytes");
    const swOk = await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration("/")));
    assert.ok(swOk, "service worker registrado");
    await page.screenshot({ path: `${SHOTS}/2-landing-push-activo.png`, fullPage: true });

    await page.getByRole("button", { name: /Pagar .* y empezar/ }).click();
    await page.waitForURL(/\/exito\?sesion=/);
    const reg = await registro();
    const checkout = reg.find((r) => r.p === `/sillas/${SILLA}/checkout`);
    assert.ok(checkout, "hubo checkout");
    assert.strictEqual(
      checkout.body.pushSuscripcion?.endpoint,
      "https://fcm.googleapis.com/fcm/send/e2e-prueba:APA91",
      "la suscripción viajó con el checkout",
    );

    // Confirmar ("Ya estoy") → desbloquea el audio y arranca el masaje.
    await page.getByRole("button", { name: "Ya estoy, confirmar" }).click();
    await page.getByText("Te avisamos con un sonido y una notificación").waitFor({ timeout: 8000 });
    await page.screenshot({ path: `${SHOTS}/3-masaje-en-curso.png`, fullPage: true });
    l = await log(page);
    assert.ok(l.wake.includes("screen"), "pidió Wake Lock");
    const estadoAudio = await page.evaluate(() => "ok");
    const reg2 = await registro();
    assert.ok(reg2.some((r) => r.p === `/sesiones/${SES}/push`), "asoció la suscripción a la sesión");

    // Termina el masaje.
    await control({ sesion: "SALIDA", fase: "PAUSA" });
    await page.getByRole("heading", { name: "Apretá START dos veces" }).waitFor({ timeout: 8000 });
    await page.waitForTimeout(1500); // el mp3 se decodifica y se programan las 3 repeticiones
    l = await log(page);
    await page.screenshot({ path: `${SHOTS}/4-cartel-fin.png` });
    assert.deepStrictEqual(l.vibrate[0], [400, 200, 400, 200, 400], "vibró");
    assert.strictEqual(l.sonidos.filter((s) => s.len > 1).length, 3, `sonó 3 veces el mp3 (${JSON.stringify(l.sonidos)})`);
    assert.ok(l.sonidos.every((s) => s.estado === "running"), "AudioContext corriendo");
    assert.ok(l.sonidos.find((s) => s.len > 1).dur > 0.2, "el mp3 se decodificó");
    assert.strictEqual(l.pitidos, 0, "no hizo falta el pitido de respaldo");

    // Un sondeo más en SALIDA no lo repite.
    await page.waitForTimeout(3500);
    const l2 = await log(page);
    assert.strictEqual(l2.sonidos.filter((s) => s.len > 1).length, 3, "no repitió el sonido");
    assert.strictEqual(l2.vibrate.length, 1, "no repitió la vibración");

    await page.getByRole("button", { name: "Entendido" }).click();
    await page.getByRole("heading", { name: "Apretá START dos veces" }).waitFor({ state: "detached", timeout: 3000 });

    // Termina: se suelta el Wake Lock.
    await control({ sesion: "COMPLETADA", fase: null });
    await page.waitForTimeout(4000);
    assert.ok((await log(page)).wakeRelease >= 1, "soltó el Wake Lock");
    const relevantes = errores.filter((e) => !/turnstile|challenges\.cloudflare/i.test(e));
    assert.deepStrictEqual(relevantes, [], "sin errores en la consola");
    await ctx.close();
  });

  // ── 2. Volvió de Mercado Pago en otra pestaña: sin tocar nada no suena ──
  await prueba("sin ningún toque en la pestaña: no suena (bloqueo del navegador), pero vibra y muestra el cartel", async () => {
    await control({ sesion: "ACTIVA", fase: "MASAJE" });
    const ctx = await nuevoContexto(browser, { permiso: "default" });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/silla/${SILLA}/exito?sesion=${SES}`);
    await page.getByRole("button", { name: "Avisame cuando termine" }).waitFor({ timeout: 8000 });
    await control({ sesion: "SALIDA", fase: "PAUSA" });
    await page.getByRole("heading", { name: "Apretá START dos veces" }).waitFor({ timeout: 8000 });
    await page.waitForTimeout(800);
    const l = await log(page);
    assert.strictEqual(l.sonidos.length + l.pitidos, 0, "no sonó");
    assert.strictEqual(l.vibrate.length, 1, "vibró");
    await ctx.close();
  });

  // ── 3. Misma situación, pero toca "Avisame cuando termine" ──
  await prueba("tocando 'Avisame cuando termine': suena al terminar y pide el permiso de notificaciones en el mismo toque", async () => {
    await control({ sesion: "ACTIVA", fase: "MASAJE" });
    await registro();
    const ctx = await nuevoContexto(browser);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/silla/${SILLA}/exito?sesion=${SES}`);
    await page.getByRole("button", { name: "Avisame cuando termine" }).click({ timeout: 8000 });
    await page.getByText("Te avisamos con un sonido y una notificación").waitFor({ timeout: 5000 });
    let l = await log(page);
    assert.strictEqual(l.permiso.length, 1, "pidió el permiso");
    assert.strictEqual(l.subscribe, 1, "se suscribió");
    const reg = await registro();
    assert.ok(reg.some((r) => r.p === `/sesiones/${SES}/push`), "mandó la suscripción");
    await control({ sesion: "SALIDA", fase: "RETORNO" });
    await page.getByRole("heading", { name: "Apretá START dos veces" }).waitFor({ timeout: 8000 });
    await page.waitForTimeout(1500);
    l = await log(page);
    assert.strictEqual(l.sonidos.filter((s) => s.len > 1).length, 3, "sonó");
    await page.screenshot({ path: `${SHOTS}/5-cartel-retorno.png` });
    await ctx.close();
  });

  // ── 4. Recarga con la sesión ya en SALIDA: no suena de nuevo ──
  await prueba("abrir la página con la sesión ya en SALIDA: no suena ni vibra", async () => {
    await control({ sesion: "SALIDA", fase: "PAUSA" });
    const ctx = await nuevoContexto(browser);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/silla/${SILLA}/exito?sesion=${SES}`);
    await page.waitForTimeout(4000);
    const l = await log(page);
    assert.strictEqual(l.vibrate.length, 0);
    assert.strictEqual(l.sonidos.length, 0);
    await ctx.close();
  });

  // ── 5. Cola: espera, le toca, confirma, termina ──
  await prueba("cola: Wake Lock esperando, confirmar habilita el sonido, aviso al terminar", async () => {
    await control({ turno: "EN_COLA", turnoFase: null });
    await registro();
    const ctx = await nuevoContexto(browser);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/cola/${TURNO}`);
    await page.getByText("Hay una persona antes que vos").waitFor({ timeout: 8000 });
    await page.waitForTimeout(500);
    assert.ok((await log(page)).wake.includes("screen"), "Wake Lock esperando en la cola");

    await control({ turno: "ASIGNADO" });
    await page.getByRole("button", { name: "Ya estoy, confirmar" }).click({ timeout: 8000 });
    await page.getByText("Te avisamos con un sonido cuando termine").waitFor({ timeout: 8000 });
    // Permiso dado pero sin suscripción: ofrece sumarla.
    await page.getByRole("button", { name: "Avisarme también con una notificación" }).click();
    await page.getByText("Te avisamos con un sonido y una notificación").waitFor({ timeout: 5000 });
    const reg = await registro();
    assert.ok(reg.some((r) => r.p === `/cola/${TURNO}/push`), "mandó la suscripción del turno");
    await page.screenshot({ path: `${SHOTS}/6-cola-en-uso.png`, fullPage: true });

    await control({ turnoFase: "PAUSA" });
    await page.getByRole("heading", { name: "Apretá START dos veces" }).waitFor({ timeout: 8000 });
    await page.waitForTimeout(1500);
    const l = await log(page);
    assert.strictEqual(l.sonidos.filter((s) => s.len > 1).length, 3, "sonó");
    const fin = l.vibrate.filter((v) => JSON.stringify(v) === "[400,200,400,200,400]");
    assert.strictEqual(fin.length, 1, "vibró una vez por el fin (la otra es la de '¡Te toca!')");
    await ctx.close();
  });

  // ── 6. Notificaciones bloqueadas ──
  await prueba("notificaciones bloqueadas: no ofrece el botón, explica que avisa con sonido", async () => {
    const ctx = await nuevoContexto(browser, { permiso: "denied" });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/silla/${SILLA}`);
    await page.getByText("están bloqueadas en tu teléfono").waitFor({ timeout: 8000 });
    assert.strictEqual(await page.getByRole("button", { name: /notificación/ }).count(), 0);
    await ctx.close();
  });

  // ── 7. iPhone en Safari común ──
  await prueba("iPhone sin agregar a inicio: explica cómo agregarla, sin botón de push", async () => {
    const ctx = await nuevoContexto(browser, { ios: true });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/silla/${SILLA}`);
    await page.getByText("Agregar a inicio").waitFor({ timeout: 8000 });
    assert.strictEqual(await page.getByRole("button", { name: /notificación/ }).count(), 0);
    await page.screenshot({ path: `${SHOTS}/7-landing-iphone.png`, fullPage: true });
    await ctx.close();
  });

  // ── 8. Backend sin claves VAPID ──
  await prueba("push apagado en el backend: la landing queda como en la etapa 1", async () => {
    await control({ clave: null });
    const ctx = await nuevoContexto(browser);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/silla/${SILLA}`);
    await page.getByText("Dejá esta página abierta: te avisamos cuando termine").waitFor({ timeout: 8000 });
    await page.waitForTimeout(1000);
    assert.strictEqual(await page.getByRole("button", { name: /notificación/ }).count(), 0);
    await page.getByRole("button", { name: /Pagar .* y empezar/ }).click();
    await page.waitForURL(/\/exito/);
    await control({ clave: "BKQ_z-PinPoP2SuxM5BAGjZicXPaYJI1XAOjXabgPmhbaBhyWIWSPBaXmtbh16yd6hWtX589h9UQXYeXrPE_enI" });
    await ctx.close();
  });

  await browser.close();
  console.log(resultados.join("\n"));
  process.exit(resultados.some((r) => r.startsWith("FALLA")) ? 1 : 0);
})();
