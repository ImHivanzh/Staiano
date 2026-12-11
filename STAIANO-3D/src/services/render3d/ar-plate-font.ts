/**
 * Font della targhetta col nome stanza nell'export AR: parte da 118 px e si
 * riduce finché il testo entra nella larghezza utile del canvas (1024 px con
 * 52 px di margine per lato = 920 px utili). Floor leggibile 28 px: se il
 * nome non entra neanche lì, si tronca con «…» solo come ultima istanza.
 * Puro: la misura del testo arriva dal chiamante (canvas del browser).
 */
export const PLATE_MAX_WIDTH_PX = 920;
export const PLATE_BASE_PX = 118;
export const PLATE_MIN_PX = 28;

export function plateFont(
  text: string,
  measure: (text: string, px: number) => number,
  maxWidth = PLATE_MAX_WIDTH_PX,
  basePx = PLATE_BASE_PX,
  minPx = PLATE_MIN_PX,
): { px: number; label: string } {
  const name = text.trim() || "Stanza";
  const atBase = measure(name, basePx);
  if (atBase <= maxWidth) return { px: basePx, label: name };
  // Scala lineare come primo giro, poi cala di 1 px finché entra davvero
  // (i font proporzionali non scalano in modo perfettamente lineare).
  let px = Math.max(minPx, Math.floor((basePx * maxWidth) / atBase));
  while (px > minPx && measure(name, px) > maxWidth) px -= 1;
  if (measure(name, px) <= maxWidth) return { px, label: name };
  let label = name;
  while (label.length > 1 && measure(`${label}…`, minPx) > maxWidth)
    label = label.slice(0, -1);
  return { px: minPx, label: `${label}…` };
}
