import type { Point } from "@/schemas/project";
import type { PlanAnalysis, WallCandidate } from "./plan-analysis";

const DARK = 140;
const dark = (
  p: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
) => {
  const ix = Math.round(x),
    iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= w || iy >= h) return false;
  const i = (iy * w + ix) * 4;
  return (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000 < DARK;
};

/**
 * Spessore in pixel di un muro pieno: larghezza del tratto scuro attraversato
 * perpendicolarmente all'asse, mediana su più punti (varchi e incroci non
 * contano). Con muri a doppia linea il tratto è sottile: restituisce null e
 * resta la misura delle facce parallele.
 */
export function measureInkThickness(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  start: Point,
  end: Point,
): number | null {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length < 12) return null;
  const ux = (end.x - start.x) / length,
    uy = (end.y - start.y) / length,
    nx = -uy,
    ny = ux,
    maximum = Math.min(width, height) * 0.1,
    samples = Math.min(24, Math.floor(length / 3)),
    runs: number[] = [];
  for (let s = 0; s < samples; s++) {
    const along = length * (0.1 + (0.8 * (s + 0.5)) / samples),
      cx = start.x + ux * along,
      cy = start.y + uy * along;
    let seed: number | null = null;
    for (let d = 0; d <= 4 && seed === null; d++)
      for (const sign of d === 0 ? [1] : [1, -1])
        if (
          dark(pixels, width, height, cx + nx * d * sign, cy + ny * d * sign)
        ) {
          seed = d * sign;
          break;
        }
    if (seed === null) continue;
    let low = seed,
      high = seed;
    while (
      high - seed < maximum &&
      dark(pixels, width, height, cx + nx * (high + 1), cy + ny * (high + 1))
    )
      high++;
    while (
      seed - low < maximum &&
      dark(pixels, width, height, cx + nx * (low - 1), cy + ny * (low - 1))
    )
      low--;
    runs.push(high - low + 1);
  }
  if (runs.length < 4 || runs.length < samples * 0.4) return null;
  runs.sort((a, b) => a - b);
  const median = runs[Math.floor(runs.length / 2)];
  return median >= 3 && median <= maximum ? median : null;
}

/** Lo spessore dei muri ricostruiti dall'AI viene letto dall'immagine, se leggibile. */
export function withMeasuredThickness(
  analysis: PlanAnalysis,
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): PlanAnalysis {
  if (!analysis.reconstructed) return analysis;
  return {
    ...analysis,
    walls: analysis.walls.map((wall): WallCandidate => {
      if (wall.thicknessUnits !== null) return wall;
      const measured = measureInkThickness(
        pixels,
        width,
        height,
        wall.start,
        wall.end,
      );
      // A double-line wall reads as a 2-3 px stroke; that is the drawn line, not
      // the masonry thickness. Leave it to the operator/global setting.
      return measured === null || measured < 4
        ? wall
        : { ...wall, thicknessUnits: measured };
    }),
  };
}
