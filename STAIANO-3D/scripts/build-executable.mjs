import { execFileSync } from "node:child_process";
import { createHash, createPublicKey } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  cp,
  mkdir,
  open,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";
import {
  constants,
  zstdCompress as zstdCompressAsync,
} from "node:zlib";
import bytenode from "bytenode";
import { executableIcon } from "./executable-icon.mjs";

if (
  process.platform !== "win32" ||
  process.arch !== "x64" ||
  process.version !== "v24.14.0"
)
  throw new Error(
    "La build richiede Node.js 24.14.0 su Windows x64 (anche un runner CI temporaneo).",
  );
const root = process.cwd(),
  dist = process.env.STAIANO_BUILD_DIR || ".next";
// `.next-demo` isola la demo su chiavetta dalla build che il server in esecuzione sta usando.
if (![".next", ".next-update", ".next-demo"].includes(dist))
  throw new Error("Directory di build non valida.");
// La build demo per la chiavetta non controlla licenza né aggiornamenti: esce in
// dist-demo e non viene pubblicata dal canale aggiornamenti.
const demo = process.argv.includes("--demo");
const output = path.join(root, demo ? "dist-demo" : "dist-exe"),
  stage = path.join(output, `stage-${Date.now()}`);
const runtime = path.join(stage, "runtime");
// Contenitore del runtime (formato 2): intestazione con l'indice e poi i file
// compressi singolarmente con zstd. Il lettore è `openArchive` in
// deploy/executable.cjs: i due file devono restare allineati.
const ARCHIVE_MAGIC = "STAIANO-ARCHIVE-2\n";
// Livello 12: sugli asset del progetto rende quanto il 19 ma trenta volte più
// veloce (misurato sui modelli 3D, sui listini e sui documenti del catalogo).
const ARCHIVE_LEVEL = 12;
await mkdir(output, { recursive: true });
const publicKey =
  process.env.LICENSE_PUBLIC_KEY ||
  (await readFile(
    process.env.LICENSE_PUBLIC_KEY_FILE ||
      path.join(root, "deploy", "license-public.pem"),
    "utf8",
  ));
if (createPublicKey(publicKey).asymmetricKeyType !== "ed25519")
  throw new Error("Chiave pubblica Ed25519 richiesta.");
const commit = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const dirty = Boolean(
  execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim(),
);
const generated = await readFile(path.join(root, "next-env.d.ts"));
try {
  if (!process.argv.includes("--skip-build")) {
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        path.join(root, "deploy", "build-dwg.ps1"),
      ],
      { cwd: root, stdio: "inherit" },
    );
    execFileSync(
      process.env.ComSpec || "cmd.exe",
      ["/d", "/s", "/c", "npm run build"],
      {
        cwd: root,
        stdio: "inherit",
        env: {
          ...process.env,
          STAIANO_BUILD_DIR: dist,
          STAIANO_PACKAGE: "1",
          // Anche se il proxy legge l'ambiente a runtime, la build demo lo fissa.
          STAIANO_DEMO: demo ? "1" : "",
          NODE_ENV: "production",
        },
      },
    );
  }
} finally {
  await writeFile(path.join(root, "next-env.d.ts"), generated);
}

async function files(directory, prefix = "") {
  const result = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    if (item.isSymbolicLink())
      throw new Error(
        `Collegamento inatteso nel pacchetto: ${prefix}${item.name}`,
      );
    const name = prefix + item.name;
    if (item.isDirectory())
      result.push(
        ...(await files(path.join(directory, item.name), `${name}/`)),
      );
    else result.push(name);
  }
  return result;
}

const zstdCompress = promisify(zstdCompressAsync);

/**
 * Contenitore binario: indice compresso e poi i file, ognuno compresso a parte.
 * OPT-BE-2: compressione asincrona a concorrenza 4, in chunk; ordine e offset
 * restano quelli di `entries` (i blob del chunk vengono scritti in ordine su
 * uno spool temporaneo e rilasciati: in memoria resta solo il chunk corrente).
 */
async function buildArchive(entries, destination) {
  const started = Date.now();
  const names = [...entries.keys()];
  const index = [];
  let payload = 0;
  const spool = `${destination}.parts-${process.pid}.tmp`;
  const spoolHandle = await open(spool, "w");
  try {
    for (let at = 0; at < names.length; at += 4) {
      const chunk = names.slice(at, at + 4);
      const blobs = await Promise.all(
        chunk.map(async (name) =>
          zstdCompress(await readFile(entries.get(name)), {
            params: { [constants.ZSTD_c_compressionLevel]: ARCHIVE_LEVEL },
          }),
        ),
      );
      for (let i = 0; i < chunk.length; i++) {
        index.push([chunk[i], payload, blobs[i].length]);
        payload += blobs[i].length;
        await spoolHandle.write(blobs[i]);
      }
    }
  } catch (error) {
    await spoolHandle.close().catch(() => {});
    await rm(spool, { force: true });
    throw error;
  }
  await spoolHandle.close();
  try {
    const header = await zstdCompress(Buffer.from(JSON.stringify(index)), {
      params: { [constants.ZSTD_c_compressionLevel]: ARCHIVE_LEVEL },
    });
    const prefix = Buffer.alloc(ARCHIVE_MAGIC.length + 4);
    prefix.write(ARCHIVE_MAGIC, 0, "latin1");
    prefix.writeUInt32BE(header.length, ARCHIVE_MAGIC.length);
    const destinationHandle = await open(destination, "w");
    try {
      await destinationHandle.write(prefix);
      await destinationHandle.write(header);
      for await (const part of createReadStream(spool))
        await destinationHandle.write(part);
    } finally {
      await destinationHandle.close();
    }
  } finally {
    await rm(spool, { force: true });
  }
  console.log(
    `Runtime in archivio: ${names.length} file, ${(payload / 1048576).toFixed(1)} MB compressi in ${((Date.now() - started) / 1000).toFixed(1)} s.`,
  );
}

try {
  const standalone = path.join(root, dist, "standalone");
  console.log(`Copia dei file di ${dist} nella cartella di lavoro...`);
  await cp(standalone, runtime, {
    recursive: true,
    dereference: true,
    filter: (source) => {
      const name = path.relative(standalone, source).replaceAll("\\", "/");
      return (
        (!name ||
          [dist, "node_modules", "package.json", "server.js"].includes(
            name.split("/")[0],
          )) &&
        !/(^|\/)\.env[^/]*$|\.map$|\.tsx?$|\.pdb$/i.test(name)
      );
    },
  });
  await cp(
    path.join(root, dist, "static"),
    path.join(runtime, dist, "static"),
    { recursive: true, filter: (source) => !source.endsWith(".map") },
  );
  await cp(
    path.join(root, "native/runtime"),
    path.join(runtime, "native/runtime"),
    {
      recursive: true,
      filter: (source) =>
        !source.endsWith(".pdb") && path.basename(source) !== "plan-ai.json",
    },
  );
  await cp(
    path.join(root, "native/PlanRecognizer"),
    path.join(runtime, "native/PlanRecognizer"),
    { recursive: true },
  );
  await mkdir(path.join(runtime, "deploy"), { recursive: true });
  await cp(
    path.join(root, "deploy/setup-plan-recognizer.ps1"),
    path.join(runtime, "deploy/setup-plan-recognizer.ps1"),
  );
  const scanner = path.join(runtime, "native/pantum/scansione.pyc");
  await mkdir(path.dirname(scanner), { recursive: true });
  execFileSync(
    process.env.STAIANO_SCANNER_PYTHON || "python",
    [
      "-c",
      "import py_compile,sys; py_compile.compile(sys.argv[1],cfile=sys.argv[2],dfile='StaianoScanner',doraise=True)",
      path.join(root, "native/pantum/scansione.py"),
      scanner,
    ],
    { stdio: "inherit" },
  );
  // Sorgente di riserva: il .pyc funziona solo con la stessa versione di Python.
  await cp(
    path.join(root, "native/pantum/scansione.py"),
    path.join(runtime, "native/pantum/scansione.py"),
  );
  let compiled = 0;
  const serverFiles = (await files(path.join(runtime, dist, "server"))).filter(
    (name) => name.endsWith(".js") && !path.basename(name).includes("manifest"),
  );
  console.log(`Compilazione in bytecode di ${serverFiles.length} moduli...`);
  // OPT-BE-3: compilazione a chunk Promise.all da 8 (file distinti, indipendenti).
  for (let at = 0; at < serverFiles.length; at += 8) {
    const chunk = serverFiles.slice(at, at + 8);
    await Promise.all(
      chunk.map(async (name) => {
        // Next evaluates these data records in a VM without CommonJS module/require.
        const source = path.join(runtime, dist, "server", name);
        // Il bytecode resta non compresso: il brotli di bytenode costava minuti sui
        // 182 moduli, mentre lo comprime già il contenitore zstd.
        await bytenode.compileFile({
          filename: source,
          output: `${source}c`,
          compileAsModule: true,
          compress: false,
        });
        await writeFile(
          source,
          `module.exports = require(${JSON.stringify(`./${path.basename(name)}c`)});\n`,
        );
      }),
    );
    compiled += chunk.length;
    console.log(`  ${compiled}/${serverFiles.length} moduli`);
  }
  // Indice dei file del pacchetto. `public/` non viene copiata nella cartella
  // temporanea: si legge direttamente dal repository, come il resto dei file.
  // Production dependencies are required for Next; no project TS/TSX, maps, credentials or repository metadata may ship.
  // Il bridge del riconoscitore di planimetrie parte come sorgente con il Python 3.12 del server.
  // Anche lo scanner Pantum: il .pyc vale solo per la versione di Python della build, il sorgente è il ripiego.
  const shippedPython = /^native\/(PlanRecognizer|pantum)\/[^/]+\.py$/i;
  const entries = new Map();
  for (const name of await files(runtime))
    entries.set(name, path.join(runtime, name));
  for (const name of await files(path.join(root, "public")))
    entries.set(`public/${name}`, path.join(root, "public", name));
  const names = [...entries.keys()];
  for (const name of names) {
    if (
      !shippedPython.test(name) &&
      /(^|\/)(\.env[^/]*|\.git)(\/|$)|\.map$|\.tsx?$|\.py$|license-private|license\.json|app-auth\.json/i.test(
        name,
      )
    )
      throw new Error(`File vietato nel pacchetto: ${name}`);
  }
  await buildArchive(entries, path.join(stage, "runtime.bin"));
  const buildId = (
    await readFile(path.join(root, dist, "BUILD_ID"), "utf8")
  ).trim();
  const config = {
    buildId,
    commit,
    dirty,
    publicKey,
    demo,
    node: process.version,
    python: execFileSync(
      process.env.STAIANO_SCANNER_PYTHON || "python",
      ["--version"],
      { encoding: "utf8" },
    ).trim(),
  };
  await writeFile(path.join(stage, "config.json"), JSON.stringify(config));
  await bytenode.compileFile({
    filename: path.join(root, "deploy/executable.cjs"),
    output: path.join(stage, "launcher.jsc"),
    compileAsModule: true,
    compress: true,
  });
  const require = createRequire(import.meta.url);
  const library = await readFile(require.resolve("bytenode"), "utf8");
  const loader = `const _runtime={exports:{}}; (function(module,exports){\n${library}\n})(_runtime,_runtime.exports);\nconst _start=_runtime.exports.runBytecode(Buffer.from(require('node:sea').getAsset('launcher')));\n_start(exports,require,module,process.execPath,require('node:path').dirname(process.execPath));\n`;
  await writeFile(path.join(stage, "loader.cjs"), loader);
  const seaConfig = path.join(stage, "sea.json");
  const blob = path.join(stage, "sea.blob");
  await writeFile(
    seaConfig,
    JSON.stringify({
      main: path.join(stage, "loader.cjs"),
      output: blob,
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
      execArgvExtension: "none",
      assets: {
        runtime: path.join(stage, "runtime.bin"),
        config: path.join(stage, "config.json"),
        launcher: path.join(stage, "launcher.jsc"),
      },
    }),
  );
  execFileSync(process.execPath, ["--experimental-sea-config", seaConfig], {
    stdio: "inherit",
  });
  const exe = path.join(
    output,
    demo ? "StaianoHVAC-demo.exe" : "StaianoHVAC.exe",
  );
  await cp(process.execPath, exe);
  await executableIcon(exe, path.join(root, "deploy", "staiano.ico"));
  execFileSync(
    process.execPath,
    [
      require.resolve("postject/dist/cli.js"),
      exe,
      "NODE_SEA_BLOB",
      blob,
      "--sentinel-fuse",
      "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
    ],
    { stdio: "inherit" },
  );
  const sha256 = createHash("sha256")
    .update(await readFile(exe))
    .digest("hex");
  await writeFile(
    path.join(output, "release.json"),
    JSON.stringify(
      {
        ...config,
        sha256,
        size: (await stat(exe)).size,
        compiledModules: compiled,
        runtimeFiles: names.length,
        archiveFormat: 2,
        archiveCodec: `zstd-${ARCHIVE_LEVEL}`,
      },
      null,
      2,
    ),
  );
  console.log(
    `EXE pronto: ${exe} (${compiled} moduli in bytecode). SHA-256: ${sha256}`,
  );
} finally {
  const resolved = path.resolve(stage);
  if (!resolved.startsWith(`${path.resolve(output)}${path.sep}`))
    throw new Error("Directory temporanea fuori dal workspace.");
  await rm(resolved, { recursive: true, force: true });
}
