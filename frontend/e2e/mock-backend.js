// Backend simulado para probar el frontend en un navegador real.
// Estado controlable con POST /__control { sesion?, fase?, turno?, turnoFase?, clave? }.
const http = require("http");

const SILLA = "33333333-3333-4333-8333-333333333333";
const SES = "11111111-1111-4111-8111-111111111111";
const TURNO = "22222222-2222-4222-8222-222222222222";
const CLAVE = "BKQ_z-PinPoP2SuxM5BAGjZicXPaYJI1XAOjXabgPmhbaBhyWIWSPBaXmtbh16yd6hWtX589h9UQXYeXrPE_enI";

const estado = { sesion: "ESPERANDO_CONFIRMACION", fase: null, turno: "ASIGNADO", turnoFase: null, clave: CLAVE };
const registro = []; // pedidos recibidos

const opciones = [
  { opcion: 1, duracionMin: 5, precio: 4900 },
  { opcion: 2, duracionMin: 10, precio: 6900 },
];

function sesion() {
  const e = estado.sesion;
  return {
    id: SES,
    estado: e,
    sillaId: SILLA,
    sillaNombre: "Sillón 1",
    duracionMin: 10,
    segundosRestantes: e === "ACTIVA" ? 300 : null,
    fase: e === "ACTIVA" ? estado.fase || "MASAJE" : e === "SALIDA" ? estado.fase || "PAUSA" : null,
    segundosSalida: e === "SALIDA" ? 9 : null,
    segundosVentana: e === "ESPERANDO_CONFIRMACION" ? 110 : null,
    interrumpida: false,
    cortes: 0,
    segundosCompensados: 0,
    motivoCierre: null,
    credito: null,
  };
}

function turno() {
  const e = estado.turno;
  return {
    id: TURNO,
    codigo: "ABC-1234",
    estado: e,
    posicion: e === "EN_COLA" ? 1 : null,
    sillasLibres: 0,
    sillaAsignada: e === "EN_COLA" ? null : { id: SILLA, nombre: "Sillón 1" },
    segundosVentana: e === "ASIGNADO" ? 100 : null,
    segundosRestantesSesion: e === "EN_USO" ? 300 : null,
    fase: e === "EN_USO" ? estado.turnoFase || "MASAJE" : null,
    segundosSalida: estado.turnoFase === "PAUSA" ? 9 : null,
    segundosProximaSilla: e === "EN_COLA" ? 200 : null,
    duracionMin: 10,
    sesionEstado:
      e === "EN_USO" ? (estado.turnoFase === "PAUSA" || estado.turnoFase === "RETORNO" ? "SALIDA" : "ACTIVA") : null,
    interrumpida: false,
    motivoCierre: null,
    credito: null,
  };
}

function json(res, code, body) {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

http
  .createServer((req, res) => {
    let cuerpo = "";
    req.on("data", (c) => (cuerpo += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      const p = url.pathname;
      let body = null;
      try {
        body = cuerpo ? JSON.parse(cuerpo) : null;
      } catch {}
      if (p !== "/__registro") registro.push({ metodo: req.method, p, body });

      if (p === "/__control") {
        Object.assign(estado, body || {});
        return json(res, 200, estado);
      }
      if (p === "/__registro") {
        const salida = registro.splice(0);
        return json(res, 200, salida);
      }
      if (p === "/push/config") return json(res, 200, { clavePublica: estado.clave });
      if (p === `/sillas/${SILLA}/estado`)
        return json(res, 200, {
          id: SILLA,
          nombre: "Sillón 1",
          estado: "LIBRE",
          opciones,
          opcionPorDefecto: 2,
          duracionMin: 10,
          segundosRestantes: null,
          sinEnergia: false,
        });
      if (p === "/sillas/estado") return json(res, 200, []);
      if (p === "/cola/estado")
        return json(res, 200, { enCola: 0, sillasLibres: 1, sillasTotal: 2, sillaLibre: null });
      if (p === `/sillas/${SILLA}/checkout`)
        return json(res, 201, {
          sesionId: SES,
          initPoint: `http://localhost:3003/silla/${SILLA}/exito?sesion=${SES}`,
        });
      if (p === "/cola/checkout")
        return json(res, 201, { turnoId: TURNO, initPoint: `http://localhost:3003/cola/${TURNO}` });
      if (p === `/sesiones/${SES}/estado`) return json(res, 200, sesion());
      if (p === `/sesiones/${SES}/confirmar`) {
        estado.sesion = "ACTIVA";
        return json(res, 201, { ok: true, sillaId: SILLA });
      }
      if (p === `/sesiones/${SES}/push` || p === `/cola/${TURNO}/push`) return json(res, 201, { ok: true });
      if (p === `/cola/${TURNO}/estado`) return json(res, 200, turno());
      if (p === `/cola/${TURNO}/confirmar`) {
        estado.turno = "EN_USO";
        return json(res, 201, { ok: true });
      }
      return json(res, 404, { message: `mock: ${req.method} ${p}` });
    });
  })
  .listen(3002, () => console.log("mock en 3002"));
