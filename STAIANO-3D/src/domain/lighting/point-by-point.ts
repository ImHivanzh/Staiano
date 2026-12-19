import { bounds, pointInPolygon } from "@/domain/geometry/primitives";
import type { Point } from "@/schemas/project";
import { DEFAULT_MAINTENANCE_FACTOR, WORK_PLANE_M } from "./lumen-method";
import { GENERIC_BEAM_DEG, intensityCd } from "./photometry";

/** Riflettanze di default: soffitto 0,7, pareti 0,5, pavimento 0,2. */
const CEILING_RHO = 0.7;
const WALL_RHO = 0.5;
const FLOOR_RHO = 0.2;
/** Fascia vicino ai muri esclusa da minimo e uniformità (area di lavoro, EN 12464-1). */
const BORDER_M = 0.5;
const MAX_CELLS = 40_000;

export type IsoluxFixture = {
  x: number;
  y: number;
  elevationM: number;
  lumens: number;
  beamDeg?: number;
};

export type IsoluxInput = {
  polygon: Point[];
  ceilingM: number;
  areaM2: number;
  perimeterM: number;
  fixtures: readonly IsoluxFixture[];
  workPlaneM?: number;
  maintenanceFactor?: number;
  stepM?: number;
  /** false: solo luce diretta (utile per verificare la fotometria). */
  interreflections?: boolean;
};

export type IsoluxField = {
  minX: number;
  minY: number;
  stepM: number;
  cols: number;
  rows: number;
  /** Lux per cella, riga per riga dall'alto (y crescente); NaN fuori dal locale. */
  values: Float32Array;
  meanLux: number;
  minLux: number;
  maxLux: number;
  /** Emin/Ēm nell'area di lavoro (fascia di 0,5 m dai muri esclusa). */
  uniformity: number;
};

function edgeDistance(point: Point, polygon: Point[]) {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    const t = length2
      ? Math.min(
          1,
          Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2),
        )
      : 0;
    best = Math.min(
      best,
      Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)),
    );
  }
  return best;
}

/**
 * Illuminamento orizzontale sul piano di lavoro punto per punto: luce diretta
 * di ogni apparecchio (E = I(γ)·cos γ / d²) più una componente indiretta
 * uniforme E_ind = Φ·ρ_m / (A_tot·(1−ρ_m)). Valori mantenuti (× fattore di
 * manutenzione). Non considera mobili, finestre né ostacoli.
 */
export function computeIsolux(input: IsoluxInput): IsoluxField {
  const plane = input.workPlaneM ?? WORK_PLANE_M;
  const mf = input.maintenanceFactor ?? DEFAULT_MAINTENANCE_FACTOR;
  const box = bounds(input.polygon);
  const width = box.maxX - box.minX;
  const height = box.maxY - box.minY;
  const stepM = Math.max(
    input.stepM ?? 0.25,
    Math.sqrt((width * height) / MAX_CELLS),
  );
  const cols = Math.max(1, Math.ceil(width / stepM));
  const rows = Math.max(1, Math.ceil(height / stepM));
  const totalLumens = input.fixtures.reduce((sum, f) => sum + f.lumens, 0) * mf;
  let indirect = 0;
  if (input.interreflections !== false) {
    const wallArea = input.perimeterM * input.ceilingM;
    const surface = 2 * input.areaM2 + wallArea;
    const rho =
      (input.areaM2 * (CEILING_RHO + FLOOR_RHO) + wallArea * WALL_RHO) /
      surface;
    indirect = (totalLumens * rho) / (surface * (1 - rho));
  }
  const values = new Float32Array(cols * rows).fill(NaN);
  const work: number[] = [];
  const all: number[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const point = {
        x: box.minX + (col + 0.5) * stepM,
        y: box.minY + (row + 0.5) * stepM,
      };
      if (!pointInPolygon(point, input.polygon)) continue;
      let lux = indirect;
      for (const fixture of input.fixtures) {
        const h = Math.max(0.05, fixture.elevationM - plane);
        const horizontal = Math.hypot(point.x - fixture.x, point.y - fixture.y);
        const distance = Math.hypot(horizontal, h);
        const gamma = Math.atan2(horizontal, h);
        lux +=
          (intensityCd(
            fixture.lumens * mf,
            fixture.beamDeg ?? GENERIC_BEAM_DEG,
            gamma,
          ) *
            Math.cos(gamma)) /
          (distance * distance);
      }
      values[row * cols + col] = lux;
      all.push(lux);
      if (edgeDistance(point, input.polygon) >= BORDER_M) work.push(lux);
    }
  const sample = work.length ? work : all;
  const mean = sample.reduce((sum, v) => sum + v, 0) / (sample.length || 1);
  const min = sample.length ? Math.min(...sample) : 0;
  return {
    minX: box.minX,
    minY: box.minY,
    stepM,
    cols,
    rows,
    values,
    meanLux: mean,
    minLux: min,
    maxLux: all.length ? Math.max(...all) : 0,
    uniformity: mean > 0 ? min / mean : 0,
  };
}

/** Scala a falsi colori: blu scuro (<50% del target), verde sul target, rosso (≥200%). */
const STOPS: readonly (readonly [number, number, number, number])[] = [
  [0, 30, 40, 120],
  [0.5, 40, 130, 200],
  [0.8, 60, 190, 140],
  [1, 130, 210, 80],
  [1.3, 240, 210, 60],
  [2, 220, 60, 50],
];

export function isoluxColor(ratio: number): [number, number, number] {
  const t = Math.max(0, ratio);
  for (let i = 1; i < STOPS.length; i++) {
    if (t <= STOPS[i][0]) {
      const [t0, r0, g0, b0] = STOPS[i - 1];
      const [t1, r1, g1, b1] = STOPS[i];
      const k = (t - t0) / (t1 - t0);
      return [r0 + (r1 - r0) * k, g0 + (g1 - g0) * k, b0 + (b1 - b0) * k];
    }
  }
  const last = STOPS[STOPS.length - 1];
  return [last[1], last[2], last[3]];
}

/** Pixel RGBA della mappa (alfa 0 fuori dal locale), una cella per pixel. */
export function isoluxRgba(field: IsoluxField, targetLux: number, alpha = 235) {
  const data = new Uint8ClampedArray(field.cols * field.rows * 4);
  field.values.forEach((lux, index) => {
    if (Number.isNaN(lux)) return;
    const [r, g, b] = isoluxColor(lux / targetLux);
    data.set([r, g, b, alpha], index * 4);
  });
  return data;
}
