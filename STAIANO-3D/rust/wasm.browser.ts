// Come wasm.ts, per i worker dell'app: il modulo è incorporato nel bundle,
// così gli adattatori restano sincroni.
import bytes from "../public/wasm/staiano_geometry.wasm";

type Wasm = typeof import("./wasm");

export const callbacks: Wasm["callbacks"] = { lowCost: () => 0 };

export const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes as BufferSource), {
  env: { low_cost: (z: number) => callbacks.lowCost(z) },
}).exports as unknown as Wasm["wasm"];

export function send(values: number[]) {
  const at = wasm.reserve(values.length);
  new Float64Array(wasm.memory.buffer, at, values.length).set(values);
}
