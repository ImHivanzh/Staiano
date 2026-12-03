/**
 * Rapporto fra i pixel tracciati dal path tracer e quelli del canvas.
 *
 * La fotografia deve essere tracciata alla risoluzione che l'operatore vede: a
 * ogni ingrandimento successivo i bordi si stemperano e l'immagine sembra
 * sfocata, qualunque denoise si applichi dopo. Il tetto serve solo a non far
 * esplodere il costo per campione su schermi molto grandi o con scala HiDPI.
 */
export const TRACE_PIXELS = 4_000_000;

/** Limite inferiore: oltre, il degrado dei bordi supera il risparmio di tempo. */
export const MIN_TRACE_SCALE = 0.5;

export function traceScale(width: number, height: number) {
  const pixels = Math.max(1, Math.round(width) * Math.round(height));
  return Math.min(
    1,
    Math.max(MIN_TRACE_SCALE, Math.sqrt(TRACE_PIXELS / pixels)),
  );
}
