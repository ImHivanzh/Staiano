import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { buildCatalogHistory, historyFiles } from "./build-catalog-history.mjs";
import path from "node:path";
import { rustSwap } from "../rust/swap.mjs";

// SC-6: SHA-256 documentato in public/models/README.md (riga 11).
const EXPECTED_MODEL_SHA256 =
  "a5994cc885834ff96f108d0811af6e46dafb0f8a3cfb300574648771d3bb0828";
const MODEL_FILE = "public/models/floorplan-unet.onnx";
const META_FILE = ".cache/browser-workers-meta.json";
const STAMP_FILE = ".cache/browser-workers-stamp.json";
const WORKER_SOURCES = [
  "src/workers/plan.worker.ts",
  "src/workers/project.worker.ts",
  "src/workers/router.worker.ts",
  "src/domain/radiators/size.worker.ts",
];
const WASM_FILES = [
  "ort-wasm-simd-threaded.asyncify.wasm",
  "ort-wasm-simd-threaded.asyncify.mjs",
];
const OUTPUTS = [
  "public/workers/plan.worker.js",
  "public/workers/project.worker.js",
  "public/workers/router.worker.js",
  "public/workers/size.worker.js",
  ...WASM_FILES.map((file) => `public/workers/${file}`),
];

async function sha256File(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * OPT-BE-4: stamp sugli input — sorgenti dei worker, questo script, gli input
 * dell'ultimo metafile esbuild (transitivi inclusi), i cataloghi storici
 * generati e il loro indice, i wasm in node_modules e il modello ONNX.
 */
async function computeStamp() {
  const inputs = new Set([
    "scripts/build-browser-workers.mjs",
    "scripts/build-catalog-history.mjs",
    "rust/swap.mjs",
    "public/wasm/staiano_geometry.wasm",
    ...WORKER_SOURCES,
    ...Object.values(historyFiles).map((file) => `catalog-data/generated/${file}`),
    "catalog-data/generated/catalog-history-index.json",
    ...WASM_FILES.map((file) => `node_modules/onnxruntime-web/dist/${file}`),
    MODEL_FILE,
    "public/models/plan-walls.onnx",
  ]);
  try {
    const metafile = JSON.parse(await readFile(META_FILE, "utf8"));
    for (const file of Object.keys(metafile.inputs ?? {}))
      inputs.add(file.replaceAll("\\", "/"));
  } catch {
    /* Prima build: bastano gli input espliciti. */
  }
  const sorted = [...inputs].sort();
  const hash = createHash("sha256");
  let modelHash = null;
  for (const file of sorted) {
    let digest = "missing";
    try {
      digest = await sha256File(file);
    } catch {
      digest = "missing";
    }
    if (file === MODEL_FILE) modelHash = digest;
    hash.update(`${file}\0${digest}\n`);
  }
  return { stamp: hash.digest("hex"), inputs: sorted, modelHash };
}

async function outputsExist() {
  for (const file of OUTPUTS) if (!(await exists(file))) return false;
  if (!(await exists(META_FILE))) return false;
  try {
    const index = JSON.parse(
      await readFile("catalog-data/generated/catalog-history-index.json", "utf8"),
    );
    for (const entries of Object.values(index.catalogs ?? {}))
      for (const entry of Object.values(entries ?? {}))
        if (!(await exists(`public/catalog-history/${entry.file}`))) return false;
  } catch {
    return false;
  }
  return true;
}

const model = await stat(MODEL_FILE).catch(() => null);
if (!model || model.size < 90_000_000)
  throw new Error(
    "Modello di segmentazione mancante: public/models/floorplan-unet.onnx",
  );

const before = await computeStamp();
// SC-6: fallisce anche quando lo stamp consentirebbe lo skip.
if (before.modelHash !== EXPECTED_MODEL_SHA256)
  throw new Error(
    `SHA-256 di ${MODEL_FILE} diverso da quello documentato in public/models/README.md: atteso ${EXPECTED_MODEL_SHA256}, trovato ${before.modelHash}.`,
  );

let storedStamp = null;
try {
  storedStamp = JSON.parse(await readFile(STAMP_FILE, "utf8")).sha256;
} catch {
  storedStamp = null;
}
if (storedStamp === before.stamp && (await outputsExist())) {
  console.log("Worker browser invariati (stamp combacia): build saltata.");
  process.exit(0);
}

await buildCatalogHistory();

await mkdir("public/workers", { recursive: true });
for (const file of WASM_FILES)
  await copyFile(
    `node_modules/onnxruntime-web/dist/${file}`,
    `public/workers/${file}`,
  );
const result = await build({
  entryPoints: {
    "plan.worker": "src/workers/plan.worker.ts",
    "project.worker": "src/workers/project.worker.ts",
    "router.worker": "src/workers/router.worker.ts",
    "size.worker": "src/domain/radiators/size.worker.ts",
  },
  bundle: true,
  minify: true,
  sourcemap: false,
  platform: "browser",
  target: "es2022",
  outdir: "public/workers",
  metafile: true,
  // Curva, pavimento e ricerca a strati girano in Rust: stessi risultati.
  loader: { ".wasm": "binary" },
  plugins: [
    rustSwap,
    {
      name: "wasm-nel-worker",
      setup(b) {
        b.onResolve({ filter: /^\.\/wasm$/ }, () => ({ path: path.resolve("rust/wasm.browser.ts") }));
      },
    },
  ],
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
await writeFile(META_FILE, JSON.stringify(result.metafile));
// Stamp aggiornato solo a build riuscita, ricalcolato sugli input finali.
const after = await computeStamp();
await writeFile(
  STAMP_FILE,
  JSON.stringify({ sha256: after.stamp, inputs: after.inputs }, null, 2) + "\n",
);
