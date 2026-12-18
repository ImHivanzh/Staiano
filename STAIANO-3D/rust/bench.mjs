// `node rust/bench.mjs [file.hvacproj]`: benchmark rotte con TypeScript originale,
// TypeScript con il solo spreco tolto dal ciclo, e Rust. I sorgenti non cambiano.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { rustSwap } from "./swap.mjs";

const file = process.argv[2] ?? "tmp/celentano-live.hvacproj";
const history = "tmp/route-bench-history.jsonl";
const swap = (name, plugin) => ({ name, setup: plugin });
// Secondo argomento: varianti separate da virgola, es. typescript,rust.
const variants = {
  typescript: [],
  "typescript-senza-spreco": [
    swap("hoist", (b) =>
      b.onLoad({ filter: /ducted[\\/]flexible-curve\.ts$/ }, ({ path: source }) => {
        const before = readFileSync(source, "utf8");
        const after = before
          .replace("flexibleDuctOuterRadiusM(diameterMm, productId) * 2, tolerance", "outerDiameter, tolerance")
          .replace(/  for \(let i = 0; i < segments\.length; i\+\+\) \{/, "  const outerDiameter = flexibleDuctOuterRadiusM(diameterMm, productId) * 2;\n$&");
        if (after === before) throw new Error("flexible-curve.ts è cambiato");
        return { contents: after, loader: "ts" };
      }),
    ),
  ],
  rust: [rustSwap],
};
if (existsSync(history)) copyFileSync(history, `${history}.bak`);
try {
  for (const name of process.argv[3]?.split(",") ?? Object.keys(variants)) {
    const plugins = variants[name];
    const outfile = `tmp/route-bench-${name}.cjs`;
    await build({ entryPoints: ["scripts/verification/route-bench.ts"], bundle: true, platform: "node", packages: "external", logLevel: "warning", outfile, plugins });
    console.log(`== ${name}`);
    try {
      execFileSync(process.execPath, [outfile, file], { stdio: "inherit" });
    } catch {
      // route-bench esce con 1 se il giro peggiora rispetto al precedente.
    }
  }
} finally {
  if (existsSync(`${history}.bak`)) copyFileSync(`${history}.bak`, history);
}
