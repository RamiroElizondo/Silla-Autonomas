/** Caracteres del cuerpo del código (lo que va después de "VALE-"). */
export const LARGO_CUERPO = 8;

/**
 * Deja solo el cuerpo del código: mayúsculas, sin espacios ni guiones, y sin
 * el prefijo si el cliente pegó el código entero ("VALE-…", o un "LUZ-…" de
 * los vales de antes). Es seguro sacarlo: el alfabeto de los códigos no tiene
 * la L, así que ningún cuerpo empieza con "VALE" ni con "LUZ". El backend
 * busca el cuerpo con los dos prefijos.
 */
export function limpiarCuerpo(entrada: string): string {
  let limpio = entrada.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (limpio.startsWith("VALE")) limpio = limpio.slice(4);
  else if (limpio.startsWith("LUZ")) limpio = limpio.slice(3);
  return limpio.slice(0, LARGO_CUERPO);
}
