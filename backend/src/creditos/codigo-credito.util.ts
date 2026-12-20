import { randomInt } from 'node:crypto';

/**
 * Alfabeto sin caracteres ambiguos al leerlos en voz alta o escritos a mano:
 * sin 0/O, sin 1/I/L. 31 símbolos (8 dígitos + 23 letras).
 */
export const ALFABETO_CODIGO_CREDITO = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Caracteres del cuerpo del código (sin contar el prefijo ni los guiones). */
const LONGITUD_CUERPO = 8;

/**
 * Prefijo de los vales nuevos. Es neutro a propósito: un vale puede salir de
 * un corte de luz o de un turno que se venció sin confirmar, y el motivo ya
 * se guarda aparte (`Credito.motivo`). Los vales viejos "LUZ-…" siguen
 * siendo canjeables (ver `codigosCandidatos`).
 */
export const PREFIJO_CREDITO = 'VALE';
const PREFIJO_VIEJO = 'LUZ';

/**
 * Código de crédito: "VALE-XXXX-XXXX", con el cuerpo generado con
 * `crypto.randomInt` (no `Math.random`, que no es apto para nada que haya
 * que hacer difícil de adivinar). 31^8 ≈ 8.5×10^11 combinaciones.
 */
export function generarCodigoCredito(): string {
  let cuerpo = '';
  for (let i = 0; i < LONGITUD_CUERPO; i++) {
    cuerpo += ALFABETO_CODIGO_CREDITO[randomInt(ALFABETO_CODIGO_CREDITO.length)];
  }
  return `${PREFIJO_CREDITO}-${cuerpo.slice(0, 4)}-${cuerpo.slice(4)}`;
}

function conGuiones(prefijo: string, cuerpo: string): string {
  return cuerpo.length === LONGITUD_CUERPO
    ? `${prefijo}-${cuerpo.slice(0, 4)}-${cuerpo.slice(4)}`
    : `${prefijo}-${cuerpo}`;
}

/**
 * Códigos guardados que pueden corresponder a lo que tipeó el cliente:
 * mayúsculas, sin espacios ni guiones, con o sin prefijo. Como el formulario
 * muestra el prefijo fijo y el cliente escribe solo el cuerpo, un cuerpo se
 * busca con los dos prefijos ("VALE-" de ahora y "LUZ-" de los vales
 * emitidos antes). Acepta cuerpos de 8 caracteres y los de 4 dígitos de los
 * vales más viejos ("LUZ-4821"). Sacar el prefijo es seguro: el alfabeto no
 * tiene la L, así que ningún cuerpo empieza con "VALE" ni con "LUZ".
 */
export function codigosCandidatos(entrada: string): string[] {
  let limpio = entrada.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (limpio.startsWith(PREFIJO_CREDITO)) limpio = limpio.slice(PREFIJO_CREDITO.length);
  else if (limpio.startsWith(PREFIJO_VIEJO)) limpio = limpio.slice(PREFIJO_VIEJO.length);
  if (limpio.length !== LONGITUD_CUERPO && limpio.length !== 4) return [limpio];
  return [conGuiones(PREFIJO_CREDITO, limpio), conGuiones(PREFIJO_VIEJO, limpio)];
}

/**
 * Normaliza lo que el cliente tipea al formato guardado con el prefijo que
 * traía ("luz-a2b4-9cde" → "LUZ-A2B4-9CDE", "vale a2b4 9cde" →
 * "VALE-A2B4-9CDE"). Para buscar un vale usar `codigosCandidatos`, que
 * también resuelve un cuerpo sin prefijo.
 */
export function normalizarCodigo(entrada: string): string {
  const limpio = entrada.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const prefijo = limpio.startsWith(PREFIJO_CREDITO)
    ? PREFIJO_CREDITO
    : limpio.startsWith(PREFIJO_VIEJO)
      ? PREFIJO_VIEJO
      : null;
  if (!prefijo) return limpio;
  const cuerpo = limpio.slice(prefijo.length);
  if (cuerpo.length !== LONGITUD_CUERPO && cuerpo.length !== 4) return limpio;
  return conGuiones(prefijo, cuerpo);
}
