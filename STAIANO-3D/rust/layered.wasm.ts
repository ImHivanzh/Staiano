// Stessa firma di searchLayered (grid-router.ts): qui si preparano griglia e
// quote del vuoto, la ricerca gira in Rust.
import type { LayeredRouteOptions, PlanGrid } from "@/domain/geometry/grid-router";
import type { Point } from "@/schemas/project";
import { callbacks, send, wasm } from "./wasm";

type End = Point & { elevationM?: number };
type Window = { fromX: number; toX: number; fromY: number; toY: number };

export function searchLayered(options: LayeredRouteOptions, grid: PlanGrid, window: Window, start: End, end: End) {
  const size = grid.cols * grid.rows;
  // Float32 come nell'originale: le quote candidate nascono da questi valori.
  const lows = new Float32Array(size).fill(Infinity),
    highs = new Float32Array(size).fill(-Infinity);
  for (let iy = window.fromY; iy <= window.toY; iy++)
    for (let ix = window.fromX; ix <= window.toX; ix++) {
      const index = iy * grid.cols + ix;
      if (!grid.free[index]) continue;
      const [low, high] = options.spanAt({
        x: grid.minX + (ix + 0.5) * grid.cell,
        y: grid.minY + (iy + 0.5) * grid.cell,
      });
      if (!(high > low + 1e-3)) continue;
      lows[index] = low;
      highs[index] = high;
    }
  const data = [grid.cell, grid.minX, grid.minY, grid.cols, grid.rows,
    window.fromX, window.toX, window.fromY, window.toY, options.radius,
    start.x, start.y, start.elevationM ?? NaN, end.x, end.y, end.elevationM ?? NaN];
  for (let i = 0; i < size; i++) data.push(grid.free[i]);
  for (let i = 0; i < size; i++) data.push(lows[i]);
  for (let i = 0; i < size; i++) data.push(highs[i]);
  data.push(options.obstacles.length);
  for (const o of options.obstacles)
    data.push(o.minX, o.minY, o.minZ, o.maxX, o.maxY, o.maxZ,
      o.deviceId && options.startIds?.includes(o.deviceId) ? 1 : 0,
      o.deviceId && options.endIds?.includes(o.deviceId) ? 1 : 0);
  const tubes = options.tubes ?? [];
  data.push(tubes.reduce((n, tube) => n + tube.points.length, 0));
  for (const tube of tubes) for (const p of tube.points) data.push(p.x, p.y, p.z, tube.radius);
  send(data);
  callbacks.lowCost = options.lowCost ?? (() => 0);
  const out = wasm.layered_search(options.lowCost ? 1 : 0);
  if (!out) return null;
  const count = new Float64Array(wasm.memory.buffer, out, 1)[0];
  const values = new Float64Array(wasm.memory.buffer, out + 8, count * 3);
  const points = Array.from({ length: count }, (_, i) => ({
    x: values[i * 3], y: values[i * 3 + 1], elevationM: values[i * 3 + 2],
  }));
  // I due estremi conservano gli altri campi del collare, come nell'originale.
  points[0] = { ...start, ...points[0] };
  if (count > 1) points[count - 1] = { ...end, ...points[count - 1] };
  return points;
}
