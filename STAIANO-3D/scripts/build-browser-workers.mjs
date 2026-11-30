import { copyFile, mkdir, stat, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { buildCatalogHistory } from "./build-catalog-history.mjs";

await buildCatalogHistory();

const model = await stat("public/models/floorplan-unet.onnx").catch(() => null);
if (!model || model.size < 90_000_000)
  throw new Error(
    "Modello di segmentazione mancante: public/models/floorplan-unet.onnx",
  );
await mkdir("public/workers", { recursive: true });
for (const file of [
  "ort-wasm-simd-threaded.asyncify.wasm",
  "ort-wasm-simd-threaded.asyncify.mjs",
])
  await copyFile(
    `node_modules/onnxruntime-web/dist/${file}`,
    `public/workers/${file}`,
  );
const result = await build({
  entryPoints: {
    "plan.worker": "src/workers/plan.worker.ts",
    "project.worker": "src/workers/project.worker.ts",
    "size.worker": "src/domain/radiators/size.worker.ts",
  },
  bundle: true,
  minify: true,
  sourcemap: false,
  platform: "browser",
  target: "es2022",
  outdir: "public/workers",
  metafile: true,
});
const projectWorker =
  result.metafile.outputs["public/workers/project.worker.js"];
// I cataloghi correnti servono al calcolo dei percorsi dentro il worker; gli
// storici (oltre 150 MB) restano caricati a richiesta, mai incorporati.
const archived = Object.keys(projectWorker.inputs).filter((file) =>
  /catalog-data\/generated\/[^/]*-history\.json$/.test(file),
);
if (archived.length)
  throw new Error(
    `Il worker di importazione non deve incorporare gli storici dei cataloghi: ${archived.join(", ")}`,
  );
await mkdir(".cache", { recursive: true });
await writeFile(
  ".cache/browser-workers-meta.json",
  JSON.stringify(result.metafile),
);
