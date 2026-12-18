/**
 * Porte e finestre riconosciute da una piccola rete convoluzionale addestrata
 * sulle planimetrie sintetiche (`scripts/verification/train_openings.py`).
 */
import weights from "./opening-model.json";
import type { Point } from "@/schemas/project";

export type OpeningKind = "door" | "window" | null;
export const OPENING_KINDS: OpeningKind[] = [null, "door", "window"];

/**
 * Il varco visto nelle coordinate del muro, con la sua larghezza come unità:
 * un riquadro ampio per battenti e ante, uno stretto per le linee nello spessore.
 */
export function openingFeatures(
  map: { dark: Uint8Array; width: number; height: number },
  /** Capo del muro e versore lungo il muro. */
  start: Point,
  ux: number,
  uy: number,
  from: number,
  to: number,
  thickness: number,
  typical: number,
  meter: number,
) {
  const { dark, width, height } = map;
  const span = to - from;
  const out = new Float32Array(32 * 32 + 32 * 16 + 3);
  let n = 0;
  const patch = (
    rows: number,
    before: number,
    along: number,
    side: number,
    sub: number,
  ) => {
    const du = (span * along) / 32 / sub,
      dv = (side * 2) / rows / sub,
      first = from - span * before;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < 32; i++) {
        let max = 0;
        for (let a = 0; a < sub; a++) {
          const t = first + du * (i * sub + a + 0.5);
          for (let b = 0; b < sub; b++) {
            const s = -side + dv * (j * sub + b + 0.5);
            const x = Math.round(start.x + ux * t - uy * s),
              y = Math.round(start.y + uy * t + ux * s);
            if (x >= 0 && y >= 0 && x < width && y < height) {
              const value = dark[y * width + x];
              if (value > max) max = value;
            }
          }
        }
        out[n++] = max / 255;
      }
  };
  patch(32, 0.3, 1.6, span * 1.2, 4);
  patch(16, 0.15, 1.3, thickness, 2);
  out[n++] = span / meter / 2;
  out[n++] = thickness / typical;
  out[n++] = span / thickness / 10;
  return out;
}

type Packed = { shape: number[]; scale: number; w: string; b: number[] };
type Layer = { shape: number[]; w: Float32Array; b: number[] };
type Model = { wide: Layer[]; narrow: Layer[]; head: Layer[] };
let model: Model | null | undefined;

const unpack = (layers: Packed[]): Layer[] =>
  layers.map((layer) => ({
    shape: layer.shape,
    w: Float32Array.from(
      atob(layer.w),
      (c) => ((c.charCodeAt(0) << 24) >> 24) * layer.scale,
    ),
    b: layer.b,
  }));

function load() {
  if (model !== undefined) return model;
  const packed = weights as unknown as Partial<Record<keyof Model, Packed[]>>;
  return (model = packed.head
    ? {
        wide: unpack(packed.wide!),
        narrow: unpack(packed.narrow!),
        head: unpack(packed.head),
      }
    : null);
}

/** Convoluzione 3×3 con bordo a zero, ReLU e riduzione 2×2. */
function convolve(x: Float32Array, rows: number, cols: number, layer: Layer) {
  const [out, channels] = layer.shape,
    size = rows * cols,
    sum = new Float32Array(out * size);
  for (let o = 0; o < out; o++)
    for (let c = 0; c < channels; c++)
      for (let dy = 0; dy < 3; dy++)
        for (let dx = 0; dx < 3; dx++) {
          const k = layer.w[((o * channels + c) * 3 + dy) * 3 + dx];
          for (
            let y = Math.max(0, 1 - dy);
            y < Math.min(rows, rows + 1 - dy);
            y++
          ) {
            const to = o * size + y * cols,
              from = c * size + (y + dy - 1) * cols + dx - 1;
            for (
              let i = Math.max(0, 1 - dx);
              i < Math.min(cols, cols + 1 - dx);
              i++
            )
              sum[to + i] += k * x[from + i];
          }
        }
  const pooled = new Float32Array((out * size) / 4);
  let n = 0;
  for (let o = 0; o < out; o++)
    for (let y = 0; y < rows; y += 2)
      for (let i = o * size + y * cols, end = i + cols; i < end; i += 2)
        pooled[n++] = Math.max(
          0,
          layer.b[o] +
            Math.max(sum[i], sum[i + 1], sum[i + cols], sum[i + cols + 1]),
        );
  return pooled;
}

/** Probabilità di [niente, porta, finestra]; `null` se la rete non è presente. */
export function openingScores(features: Float32Array): number[] | null {
  const net = load();
  if (!net) return null;
  const branch = (from: number, rows: number, layers: Layer[]) => {
    let x = features.subarray(from, from + rows * 32),
      height = rows,
      width = 32;
    for (const layer of layers) {
      x = convolve(x, height, width, layer);
      height /= 2;
      width /= 2;
    }
    return x;
  };
  let x: ArrayLike<number> = [
    ...branch(0, 32, net.wide),
    ...branch(1024, 16, net.narrow),
    ...features.subarray(1536),
  ];
  for (const [index, layer] of net.head.entries()) {
    const [out, inputs] = layer.shape;
    const next = new Array<number>(out);
    for (let j = 0; j < out; j++) {
      let v = layer.b[j];
      for (let i = 0; i < inputs; i++) v += layer.w[j * inputs + i] * x[i];
      next[j] = index < net.head.length - 1 ? Math.max(0, v) : v;
    }
    x = next;
  }
  const top = Math.max(...Array.from(x));
  const exp = Array.from(x, (v) => Math.exp(v - top));
  const sum = exp.reduce((a, b) => a + b, 0);
  return exp.map((v) => v / sum);
}
