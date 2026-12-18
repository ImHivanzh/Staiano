// Un modulo Rust per worker: riceve un ingresso completo del router e restituisce l'uscita.
// Niente import da negotiate.ts: porterebbe nel bundle cataloghi e collisioni (15 MB).
type Router = { memory: WebAssembly.Memory; reserve(len: number): number; negotiate_routes(): number; buffer_len(): number };

const ready = WebAssembly.instantiateStreaming(fetch("/wasm/staiano_geometry.wasm"), { env: { low_cost: () => 0 } }).then(
  ({ instance }) => instance.exports as unknown as Router,
);

self.onmessage = async (event: MessageEvent<{ id: number; data: Float64Array }>) => {
  const wasm = await ready;
  const { data } = event.data;
  const at = wasm.reserve(data.length);
  new Float64Array(wasm.memory.buffer, at, data.length).set(data);
  const result = wasm.negotiate_routes();
  const out = new Float64Array(wasm.memory.buffer, result, wasm.buffer_len()).slice();
  self.postMessage({ id: event.data.id, out }, { transfer: [out.buffer] });
};
