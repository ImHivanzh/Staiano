// `node rust/parity-geometry.mjs [file.hvacproj]`
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { rustSwap } from "./swap.mjs";

const file = process.argv[2] ?? "tmp/celentano-live.hvacproj";
const results = {};
for (const [name, plugins] of [["typescript", []], ["rust", [rustSwap]]]) {
  const outfile = `tmp/parity-geometry-${name}.cjs`;
  await build({ entryPoints: ["rust/parity-geometry.ts"], bundle: true, platform: "node", packages: "external", logLevel: "warning", outfile, plugins });
  execFileSync(process.execPath, [outfile, file, `tmp/parity-${name}.json`], { stdio: "inherit" });
  results[name] = JSON.parse(readFileSync(`tmp/parity-${name}.json`, "utf8"));
}
const { typescript: a, rust: b } = results;
let failed = false;
for (const key of ["segments", "routes"]) {
  const different = a[key].filter((value, i) => JSON.stringify(value) !== JSON.stringify(b[key][i])).length;
  const positive = a[key].filter(Boolean).length;
  console.log(`${key}: casi ${a[key].length}, positivi ${positive}, differenti ${different}`);
  failed ||= different > 0 || a[key].length !== b[key].length;
}
for (const key of ["segmentMs", "routeMs"])
  console.log(`${key}: TypeScript ${a[key].toFixed(0)}, Rust ${b[key].toFixed(0)}, ${(a[key] / b[key]).toFixed(1)}x`);
if (failed) process.exitCode = 1;
