// `npm`-free: esbuild rust/parity.ts --bundle --platform=node --packages=external --outfile=tmp/parity.cjs && node tmp/parity.cjs
// Stessi percorsi casuali (seme fisso) a TypeScript e Rust: esito, raggio e punti devono coincidere.
import { flexibleDuctCurve as original } from "@/domain/ducted/flexible-curve";
import { flexibleDuctProducts } from "@/domain/catalogs/flexible-ducts";
import { flexibleDuctCurve as rust } from "./flexible-curve.wasm";

let seed = 1;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const cases = Array.from({ length: 4000 }, () => {
  let x = 0, y = 0, elevationM = 2.7;
  const points = Array.from({ length: 2 + Math.floor(random() * 7) }, () => {
    if (random() < 0.5) x += (random() - 0.5) * 4;
    else y += (random() - 0.5) * 4;
    if (random() < 0.2) elevationM += (random() - 0.5) * 0.4;
    return { x, y, elevationM };
  });
  const product = random() < 0.5 ? flexibleDuctProducts[Math.floor(random() * flexibleDuctProducts.length)] : null;
  return [points, [125, 160, 200, 250][Math.floor(random() * 4)], product?.id] as const;
});
const time = (fn: typeof original) => {
  const started = performance.now();
  const results = cases.map((c) => fn(...c));
  return { results, ms: performance.now() - started };
};
time(original); time(rust); // riscaldamento JIT
const a = time(original), b = time(rust);
let different = 0, valid = 0;
a.results.forEach((x, i) => {
  const y = b.results[i];
  if (!x || !y) { if (!x !== !y) different++; return; }
  valid++;
  const p = x.curve.getSpacedPoints(50), q = y.curve.getSpacedPoints(50);
  if (Math.abs(x.minimumRadiusM - y.minimumRadiusM) > 1e-9 || p.some((v, k) => v.distanceTo(q[k]) > 1e-9)) different++;
});
console.log(`casi ${cases.length}, realizzabili ${valid}, differenti ${different}`);
console.log(`TypeScript ${a.ms.toFixed(0)} ms, Rust ${b.ms.toFixed(0)} ms, ${(a.ms / b.ms).toFixed(1)}x`);
if (different) process.exitCode = 1;
