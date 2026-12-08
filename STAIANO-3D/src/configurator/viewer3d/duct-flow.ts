/** Fase di una particella sul percorso (0..1). In ripresa il verso è bocchetta→macchina. */
export function flowPhase(
  elapsed: number,
  rate: number,
  index: number,
  count: number,
  reverse = false,
) {
  const phase = (elapsed * rate + index / count) % 1;
  return reverse ? 1 - phase : phase;
}
