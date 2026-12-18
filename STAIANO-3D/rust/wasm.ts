// Modulo WASM condiviso dagli adattatori.
import { readFileSync } from "node:fs";

type Exports = {
  memory: WebAssembly.Memory;
  reserve(len: number): number;
  flexible_duct_curve(points: number, diameterMm: number, minimum: number, outer: number): number;
  floor_add(): number;
  negotiate_routes(): number;
  buffer_len(): number;
  floors_clear(): void;
  segment_inside_floor(floor: number, ax: number, ay: number, bx: number, by: number): number;
  layered_search(hasLowCost: number): number;
};

export const callbacks = { lowCost: (_elevationM: number) => 0 };

export const wasm = new WebAssembly.Instance(
  new WebAssembly.Module(readFileSync("rust/target/wasm32-unknown-unknown/release/staiano_geometry.wasm")),
  { env: { low_cost: (z: number) => callbacks.lowCost(z) } },
).exports as unknown as Exports;

export function send(values: number[]) {
  const at = wasm.reserve(values.length);
  new Float64Array(wasm.memory.buffer, at, values.length).set(values);
}
