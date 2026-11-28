/**
 * Radiografia dell'impianto: valori puri della transizione. Il controller
 * (XrayController) applica questi numeri ai materiali della scena.
 */

export const XRAY_TAG = "staianoXray";

export type XrayKind = "wall" | "ceiling" | "system";

export const XRAY_TARGET: Record<
  XrayKind,
  { opacity: number; depthWrite: boolean; castShadow: boolean }
> = {
  wall: { opacity: 0.14, depthWrite: false, castShadow: false },
  ceiling: { opacity: 0.08, depthWrite: false, castShadow: false },
  system: { opacity: 0.95, depthWrite: true, castShadow: true },
};

/** Passo della cascata fra il primo e l'ultimo elemento. */
export const XRAY_STEP_MS = 160;
/** Durata della singola dissolvenza. */
export const XRAY_DURATION_MS = 420;
/** Uscita unica, senza cascata. */
export const XRAY_EXIT_MS = 260;

export function easeOutCubic(t: number): number {
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  return 1 - (1 - clamped) ** 3;
}

export function xrayStageProgress(
  elapsedMs: number,
  delayMs: number,
  durationMs: number,
): number {
  if (!(durationMs > 0)) return elapsedMs >= delayMs ? 1 : 0;
  const progress = (elapsedMs - delayMs) / durationMs;
  return progress < 0 ? 0 : progress > 1 ? 1 : progress;
}

export function staggerDelayMs(
  kind: XrayKind,
  order: number,
  total: number,
): number {
  // I controsoffitti non aspettano: la cascata parte da muri e impianto.
  if (kind === "ceiling") return 0;
  if (!(total > 0) || !(order > 0)) return 0;
  const share = order / total;
  return (share > 1 ? 1 : share) * XRAY_STEP_MS;
}

export function xrayOpacity(
  base: number,
  target: number,
  progress: number,
): number {
  const clamped = progress < 0 ? 0 : progress > 1 ? 1 : progress;
  return base + (target - base) * clamped;
}
