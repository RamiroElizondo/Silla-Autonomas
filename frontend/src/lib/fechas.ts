/**
 * Fechas de calendario como "AAAA-MM-DD" (sin hora ni zona). Toda la
 * aritmética se hace en UTC para que el día no se corra según la zona
 * horaria del navegador; qué día es "hoy" lo decide `hoyEnLocal`.
 */

export const ZONA_LOCAL = "America/Argentina/San_Juan";

/** Hoy en el local, como AAAA-MM-DD. */
export function hoyEnLocal(ahora = new Date()): string {
  return ahora.toLocaleDateString("en-CA", { timeZone: ZONA_LOCAL });
}

export function aIso(anio: number, mes0: number, dia: number): string {
  return new Date(Date.UTC(anio, mes0, dia)).toISOString().slice(0, 10);
}

export function partes(iso: string): { anio: number; mes0: number; dia: number } {
  const [anio, mes, dia] = iso.split("-").map(Number);
  return { anio, mes0: mes - 1, dia };
}

/** Mes siguiente/anterior: { anio, mes0 } normalizado. */
export function sumarMeses(anio: number, mes0: number, delta: number) {
  const d = new Date(Date.UTC(anio, mes0 + delta, 1));
  return { anio: d.getUTCFullYear(), mes0: d.getUTCMonth() };
}

/**
 * Celdas de la grilla de un mes, semanas de lunes a domingo. `null` son los
 * huecos antes del día 1 y después del último (para completar la semana).
 */
export function celdasDelMes(anio: number, mes0: number): (string | null)[] {
  const primero = new Date(Date.UTC(anio, mes0, 1));
  const huecos = (primero.getUTCDay() + 6) % 7; // 0 = lunes
  const dias = new Date(Date.UTC(anio, mes0 + 1, 0)).getUTCDate();
  const celdas: (string | null)[] = Array(huecos).fill(null);
  for (let d = 1; d <= dias; d++) celdas.push(aIso(anio, mes0, d));
  while (celdas.length % 7 !== 0) celdas.push(null);
  return celdas;
}

const fmt = (iso: string, opciones: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-AR", { timeZone: "UTC", ...opciones });

/** "diciembre de 2026" → "Diciembre 2026" */
export function tituloMes(anio: number, mes0: number): string {
  const t = fmt(aIso(anio, mes0, 1), { month: "long", year: "numeric" }).replace(" de ", " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** "5 dic" (o "5 dic 2025" si no es del año de referencia). */
export function fechaCorta(iso: string, anioReferencia: number): string {
  const conAnio = partes(iso).anio !== anioReferencia;
  return fmt(iso, { day: "numeric", month: "short", ...(conAnio ? { year: "numeric" } : {}) })
    .replace(".", "")
    .replaceAll(" de ", " ");
}

/** "5 de diciembre de 2026", para lectores de pantalla. */
export function fechaLarga(iso: string): string {
  return fmt(iso, { day: "numeric", month: "long", year: "numeric" });
}

/** Texto del botón del selector de período. */
export function textoRango(
  desde: string | undefined,
  hasta: string | undefined,
  anioReferencia: number,
): string | null {
  if (desde && hasta) {
    if (desde === hasta) return fechaCorta(desde, anioReferencia);
    return `${fechaCorta(desde, anioReferencia)} – ${fechaCorta(hasta, anioReferencia)}`;
  }
  if (desde) return `Desde el ${fechaCorta(desde, anioReferencia)}`;
  if (hasta) return `Hasta el ${fechaCorta(hasta, anioReferencia)}`;
  return null;
}
