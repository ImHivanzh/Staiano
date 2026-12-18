// Solo nel bundle: le funzioni originali vengono rinominate e al loro posto
// entrano gli adattatori Rust. I sorgenti su disco non cambiano.
import { readFileSync } from "node:fs";
import path from "node:path";

const replace = (b, filter, name, declaration, adapter) =>
  b.onLoad({ filter }, ({ path: source }) => {
    const before = readFileSync(source, "utf8");
    const after = before.replace(`${declaration} ${name}(`, `function ${name}Ts(`);
    if (after === before) throw new Error(`${source}: ${name} non trovata`);
    const from = JSON.stringify(path.resolve("rust", adapter));
    const exported = declaration.startsWith("export") ? `\nexport { ${name} };` : "";
    return { contents: `${after}\nimport { ${name} } from ${from};${exported}`, loader: "ts" };
  });

export const rustSwap = {
  name: "rust",
  setup(b) {
    b.onResolve({ filter: /(^|\/)flexible-curve$/ }, () => ({ path: path.resolve("rust/flexible-curve.wasm.ts") }));
    replace(b, /geometry[\\/]indoor-route\.ts$/, "segmentInsideFloor", "export function", "floor.wasm.ts");
    replace(b, /geometry[\\/]grid-router\.ts$/, "searchLayered", "function", "layered.wasm.ts");
  },
};
