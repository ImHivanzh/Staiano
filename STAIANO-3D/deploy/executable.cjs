"use strict";
// This launcher is embedded in Node SEA. Runtime data contains production assets and bytecode only.
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const { zstdDecompressSync } = require("node:zlib");
const sea = require("node:sea");
const SERVER = "https://licenses.ivanbuonocore.dev";
const TASK = "Staiano HVAC";

function verifyManifest(
  token,
  publicKey,
  machineId,
  nonce,
  minimumSequence = 0,
  now = Date.now(),
) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (
    parts.length !== 2 ||
    !crypto.verify(
      null,
      Buffer.from(`staiano-update-v1.${parts[0]}`),
      publicKey,
      Buffer.from(parts[1], "base64url"),
    )
  )
    throw new Error("Firma aggiornamento non valida.");
  const value = JSON.parse(Buffer.from(parts[0], "base64url"));
  if (
    value.v !== 1 ||
    value.app !== "staiano-hvac" ||
    value.platform !== "win32-x64" ||
    value.machineId !== machineId ||
    value.nonce !== nonce ||
    !Number.isSafeInteger(value.sequence) ||
    value.sequence < minimumSequence ||
    !/^[a-f0-9]{40}$/.test(value.commit) ||
    !/^[a-f0-9]{64}$/.test(value.sha256) ||
    !Number.isSafeInteger(value.size) ||
    value.size < 1 ||
    value.size > 536870912 ||
    !Number.isSafeInteger(value.issuedAt) ||
    !Number.isSafeInteger(value.expiresAt) ||
    value.issuedAt > now / 1000 + 30 ||
    value.expiresAt <= now / 1000 ||
    value.expiresAt - value.issuedAt > 300 ||
    value.url !== `${SERVER}/updates/download`
  )
    throw new Error(
      "Autorizzazione aggiornamento non valida, scaduta o precedente alla versione installata.",
    );
  return value;
}

function fingerprint(preferred) {
  const guid = execFileSync(
    "reg.exe",
    ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"],
    { encoding: "utf8", windowsHide: true },
  ).match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{36})/)?.[1];
  if (!guid) throw new Error("Identità Windows non disponibile.");
  const parts = [
    `platform:${os.platform()}`,
    `host:${os.hostname()}`,
    `id:${guid}`,
  ];
  const macs = Object.values(os.networkInterfaces())
    .flatMap((x) => x || [])
    .filter(
      (x) =>
        !x.internal &&
        x.mac &&
        x.mac !== "00:00:00:00:00:00" &&
        !x.mac.startsWith("00:00:00"),
    )
    .map((x) => x.mac)
    .sort();
  const candidates = macs.length ? [...new Set(macs)].map((mac) => [...parts, `mac:${mac}`]) : [parts];
  const fingerprints = candidates.map((components) => `mch_${crypto.createHash("sha256").update(components.join("|")).digest("hex").slice(0, 32)}`);
  return fingerprints.includes(preferred) ? preferred : fingerprints[0];
}

function atomicJson(file, value) {
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, file);
}

/** Conserva la versione attiva, quella in esecuzione e il rollback dichiarato. */
function pruneVersions(install, keepSha) {
  const root = path.join(install, "versions"),
    running = path.basename(path.dirname(process.execPath));
  let names = [];
  let previous;
  try { previous = JSON.parse(fs.readFileSync(path.join(install, "active.json"), "utf8")).previousSha256; } catch { /* Prima installazione. */ }
  try {
    names = fs.readdirSync(root);
  } catch {
    return;
  }
  for (const name of names) {
    if (name === keepSha || name === running || name === previous) continue;
    try {
      fs.rmSync(path.join(root, name), {
        recursive: true,
        force: true,
        maxRetries: 3,
      });
    } catch {
      // Cartella ancora in uso: verra ritentata al prossimo avvio.
    }
  }
}

// SEC-EXE-3: nomi di dispositivo Windows e segmenti con punto/spazio finale
// (CON, NUL, COM1, "file.", "file ") non sono rappresentabili sul filesystem.
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function validateArchiveName(name) {
  if (
    typeof name !== "string" ||
    !name ||
    name.includes("\\") ||
    name.includes(":") ||
    name.includes("\0") ||
    name.startsWith("/") ||
    name
      .split("/")
      .some(
        (p) =>
          !p ||
          p === "." ||
          p === ".." ||
          /[.\s]$/.test(p) ||
          WINDOWS_RESERVED_NAME.test(p),
      )
  )
    throw new Error("Percorso del pacchetto non valido.");
}

function safeRuntimePath(root, name) {
  validateArchiveName(name);
  return path.join(root, ...name.split("/"));
}

const CATALOG_EXTENSIONS = [".pdf", ".html", ".json", ".xlsx", ".xls"];
const CATALOG_MANIFEST = "sources-manifest.json";

/** Scansione unica: conteggio per estensione e impronta della cartella. */
function catalogScan(root) {
  const found = { total: 0, byExtension: {}, bytes: 0, newest: 0 };
  let names;
  try {
    names = fs.readdirSync(root, { recursive: true });
  } catch {
    return found;
  }
  for (const name of names) {
    const extension = path.extname(String(name)).toLowerCase();
    if (!CATALOG_EXTENSIONS.includes(extension)) continue;
    let stat;
    try {
      stat = fs.statSync(path.join(root, String(name)));
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    found.total += 1;
    found.byExtension[extension] = (found.byExtension[extension] || 0) + 1;
    found.bytes += stat.size;
    found.newest = Math.max(found.newest, stat.mtimeMs);
  }
  return found;
}

/** Documents the catalog can cite, wherever they sit under the sources folder. */
function catalogDocuments(root) {
  const { total, byExtension } = catalogScan(root);
  return { total, byExtension };
}

/** Documenti citati dal catalogo, elencati nel manifest versionato. */
function catalogManifest(dataRoot) {
  try {
    const value = JSON.parse(
      fs.readFileSync(
        path.join(dataRoot, "catalog-data", CATALOG_MANIFEST),
        "utf8",
      ),
    );
    return Array.isArray(value.documents)
      ? value.documents.filter((item) => item && item.sha256 && item.sourceUrl)
      : [];
  } catch {
    return [];
  }
}

/** Numero di documenti che il catalogo cita. */
function catalogExpected(dataRoot) {
  return catalogManifest(dataRoot).length;
}

/** Documenti del manifest che non sono presenti nella cartella, per SHA-256. */
async function catalogMissing(directory, manifest) {
  const present = new Set();
  let names = [];
  try {
    names = await fsp.readdir(directory, { recursive: true });
  } catch {
    return [...manifest];
  }
  for (const name of names) {
    if (!CATALOG_EXTENSIONS.includes(path.extname(String(name)).toLowerCase()))
      continue;
    let content;
    try {
      content = await fsp.readFile(path.join(directory, String(name)));
    } catch {
      continue;
    }
    present.add(
      crypto.createHash("sha256").update(content).digest("hex").toLowerCase(),
    );
  }
  return manifest.filter(
    (document) => !present.has(document.sha256.toLowerCase()),
  );
}

function catalogStatus(dataRoot) {
  try {
    return JSON.parse(
      fs.readFileSync(
        path.join(dataRoot, ".cache", "catalog-documents.json"),
        "utf8",
      ),
    );
  } catch {
    return null;
  }
}

function catalogInstructions(dataRoot, report) {
  const { scan, manifest, missing, sourceHint, checkedAt } = report;
  const directory = path.join(dataRoot, "catalog-data", "sources");
  const manifestFile = path.join(dataRoot, "catalog-data", CATALOG_MANIFEST);
  const origin =
    sourceHint || "<PERCORSO DELLA COPIA DI SVILUPPO>\\catalog-data\\sources";
  const copy = `robocopy "${origin}" "${directory}" *.pdf *.html *.json *.xlsx *.xls /S /NFL /NDL /NJH /NJS /NP`;
  const verify = [
    `$attesi = (Get-Content "${manifestFile}" -Raw | ConvertFrom-Json).documents`,
    `$presenti = Get-ChildItem "${directory}" -Recurse -File | Where-Object { $_.Extension -in '.pdf','.html','.json','.xlsx','.xls' } | Get-FileHash -Algorithm SHA256 | ForEach-Object { $_.Hash.ToLower() }`,
    `$attesi | Where-Object { $_.sha256 -notin $presenti } | Select-Object manufacturer, sourceUrl, sha256`,
  ];
  const shown = missing.slice(0, 60);
  return [
    "DOCUMENTI TECNICI MANCANTI — ISTRUZIONI PER RIPRISTINARLI",
    "=========================================================",
    "",
    "Stato: la cartella dei documenti originali è incompleta.",
    `        Cartella attesa:   ${directory}`,
    `        File presenti:     ${scan.total}`,
    `        Documenti attesi:  ${manifest.length || "?"}${missing.length ? ` (mancanti: ${missing.length})` : ""}`,
    `        Elenco esatto:     ${manifestFile}`,
    `        Controllo del:     ${checkedAt}`,
    "",
    ...(shown.length
      ? [
          `Documenti mancanti (${missing.length}${missing.length > shown.length ? `, primi ${shown.length} elencati` : ""})`,
          "-".repeat(20),
          ...shown.map(
            (document) =>
              `  ${document.manufacturer}: ${document.sourceUrl}  [${document.sha256.slice(0, 8)}]`,
          ),
          "",
        ]
      : []),
    "Cosa manca, in pratica",
    "----------------------",
    "Il programma funziona regolarmente: si progettano e si calcolano gli impianti.",
    "Manca solo l'archiviazione delle schede tecniche: scaricando le schede di un",
    "progetto, l'archivio esce senza i PDF originali e l'indice elenca i documenti",
    'mancanti sotto "DOCUMENTI NON DISPONIBILI", con la fonte di ciascuno.',
    "",
    "Cosa copiare",
    "------------",
    "I documenti originali dei produttori citati dal catalogo: PDF, pagine HTML,",
    "listini XLSX/XLS. Devono restare identici all'originale: il programma li",
    "riconosce dal loro SHA-256 e scarta quelli modificati. Le sottocartelle non",
    "contano, l'archivio li cerca per contenuto in tutta la cartella.",
    "",
    "Elenco esatto dei documenti attesi",
    "----------------------------------",
    `Il file ${manifestFile} elenca ogni documento citato dal catalogo`,
    "con produttore, indirizzo di origine (sourceUrl) e SHA-256 atteso: è la",
    "ricetta completa e verificabile di questa cartella.",
    "",
    "Procedura esatta",
    "----------------",
    "1) Con la copia di sviluppo del progetto a disposizione, da PowerShell:",
    "",
    `   ${copy}`,
    "",
    `   <ORIGINE> attuale: ${sourceHint || "non indicata"}`,
    "",
    "2) Senza la copia di sviluppo, i documenti si riscaricano dagli indirizzi",
    "   del manifest. Nella copia di sviluppo del progetto:",
    "",
    "      npm run catalog:sources:missing     elenca i documenti assenti",
    "      npm run catalog:sources:fetch       li scarica e verifica lo SHA-256",
    "",
    "   In alternativa, apri un progetto nell'app e scarica le schede tecniche:",
    "   INDICE-schede-tecniche.txt nell'archivio riporta, per ogni documento",
    "   mancante, la Fonte (URL) e lo SHA-256 atteso.",
    "",
    "Verifica",
    "--------",
    "Questo comando confronta i documenti presenti con l'elenco atteso e mostra",
    "solo quelli che mancano (nessuna riga = cartella completa):",
    "",
    ...verify.map((line) => `   ${line}`),
    "",
    "Al primo avvio successivo il programma riconosce i documenti completi e",
    "cancella questo file.",
    "",
    "Note",
    "----",
    "- Gli aggiornamenti del programma non toccano questa cartella: i documenti",
    "  restano al loro posto. Non copiarli sotto versions\\, che è dei pacchetti.",
    "- Non serve copiare tutto: bastano i documenti dei modelli usati; il file",
    "  resta finché la cartella non risulta completa.",
    "- Per rendere l'origine permanente, aggiungi a",
    `  ${path.join(dataRoot, ".env.local")} la riga:`,
    "      STAIANO_CATALOG_SOURCE=<percorso origine>",
    "",
  ].join("\r\n");
}

/** Scrive (o cancella) le istruzioni e lo stato della cartella documenti. */
function catalogReport(dataRoot, report) {
  const instructions = path.join(
    dataRoot,
    "catalog-data",
    "ISTRUZIONI-DOCUMENTI.txt",
  );
  const incomplete = report.missing.length > 0 || report.scan.total === 0;
  if (incomplete) {
    fs.mkdirSync(path.dirname(instructions), { recursive: true });
    fs.writeFileSync(
      instructions,
      catalogInstructions(dataRoot, report),
      "utf8",
    );
    console.warn(
      report.missing.length
        ? `Documenti tecnici incompleti: mancano ${report.missing.length} dei ${report.manifest.length} citati dal catalogo. Istruzioni per recuperarli: ${instructions}`
        : `Documenti tecnici assenti: la cartella ${path.join(dataRoot, "catalog-data", "sources")} è vuota. Istruzioni per ricrearli: ${instructions}`,
    );
  } else if (fs.existsSync(instructions)) {
    fs.unlinkSync(instructions);
    console.log(
      "Documenti tecnici completi: cartella dei documenti verificata.",
    );
  }
  fs.mkdirSync(path.join(dataRoot, ".cache"), { recursive: true });
  atomicJson(path.join(dataRoot, ".cache", "catalog-documents.json"), {
    directory: path.join(dataRoot, "catalog-data", "sources"),
    documents: report.scan.total,
    expected: report.manifest.length,
    missing: report.missing,
    byExtension: report.scan.byExtension,
    sourceHint: report.sourceHint || null,
    instructions: incomplete ? instructions : null,
    fingerprint: report.fingerprint,
    checkedAt: report.checkedAt,
  });
}

function catalogState(dataRoot) {
  const directory = path.join(dataRoot, "catalog-data", "sources");
  const manifest = catalogManifest(dataRoot);
  const scan = catalogScan(directory);
  return {
    directory,
    manifest,
    scan,
    sourceHint: process.env.STAIANO_CATALOG_SOURCE || "",
    checkedAt: new Date().toISOString(),
    fingerprint: `sha256-casefold-v2:${scan.total}:${scan.bytes}:${Math.round(scan.newest)}`,
  };
}

/** Verifica esatta, per SHA-256, dei documenti citati dal catalogo. */
async function verifyCatalogDocuments(dataRoot) {
  const state = catalogState(dataRoot);
  const missing = await catalogMissing(state.directory, state.manifest);
  catalogReport(dataRoot, { ...state, missing });
  return {
    total: state.scan.total,
    byExtension: state.scan.byExtension,
    missing,
  };
}

/**
 * Avvisa con istruzioni esatte se i documenti tecnici mancano. Il controllo
 * esatto (SHA-256 di ogni file) avviene solo quando la cartella cambia e non
 * ritarda l'avvio del server.
 */
function ensureCatalogDocuments(dataRoot) {
  const state = catalogState(dataRoot);
  const found = {
    total: state.scan.total,
    byExtension: state.scan.byExtension,
  };
  if (state.scan.total === 0) {
    catalogReport(dataRoot, { ...state, missing: state.manifest });
    return found;
  }
  const cached = catalogStatus(dataRoot);
  if (
    cached &&
    cached.fingerprint === state.fingerprint &&
    cached.expected === state.manifest.length &&
    Array.isArray(cached.missing)
  ) {
    catalogReport(dataRoot, { ...state, missing: cached.missing });
    return found;
  }
  verifyCatalogDocuments(dataRoot).catch((error) =>
    console.error(
      `Verifica dei documenti tecnici non riuscita: ${error.message}`,
    ),
  );
  return found;
}

// Contenitore del runtime (formato 2), scritto da scripts/build-executable.mjs:
// intestazione "STAIANO-ARCHIVE-2\n", lunghezza dell'indice (uint32 BE), indice
// compresso con zstd ([[nome, posizione, lunghezza], ...]) e poi i file.
const ARCHIVE_MAGIC = "STAIANO-ARCHIVE-2\n";
// SEC-EXE-3 (hardening): il file più grande atteso nel pacchetto è ~100 MB
// (modello ONNX da 93 MB), quindi 1 GiB per file lascia ~10x di margine e
// limita una singola decompressione; il budget totale copre l'intero runtime
// reale (poche centinaia di MB non compressi) con ampio margine.
const MAX_DECOMPRESSED_FILE_BYTES = 1024 * 1024 * 1024;
const MAX_DECOMPRESSED_TOTAL_BYTES = 4 * 1024 * 1024 * 1024;
const MAX_ARCHIVE_INDEX_BYTES = 64 * 1024 * 1024;

function openArchive(buffer) {
  const magic = Buffer.byteLength(ARCHIVE_MAGIC);
  if (buffer.length < magic + 4 || buffer.toString("latin1", 0, magic) !== ARCHIVE_MAGIC)
    throw new Error("Pacchetto non riconosciuto: formato del runtime inatteso.");
  const length = buffer.readUInt32BE(magic),
    start = magic + 4 + length;
  if (start > buffer.length)
    throw new Error("Pacchetto incompleto: indice del runtime troncato.");
  const indexBytes = buffer.subarray(magic + 4, start);
  let index;
  try {
    index = JSON.parse(
      zstdDecompressSync(indexBytes, {
        maxOutputLength: MAX_ARCHIVE_INDEX_BYTES,
      }).toString("utf8"),
    );
  } catch {
    throw new Error("Pacchetto incompleto: indice del runtime illeggibile.");
  }
  if (!Array.isArray(index))
    throw new Error("Pacchetto incompleto: indice del runtime non valido.");
  // SEC-EXE-3: indice ostile = nomi duplicati (anche solo per caso, su
  // filesystem case-insensitive), intervalli [offset, offset+len) sovrapposti
  // o fuori contenitore, nomi non rappresentabili su Windows. Falla chiusa.
  const seen = new Set();
  const ranges = [];
  const files = [];
  for (const entry of index) {
    if (
      !Array.isArray(entry) ||
      typeof entry[0] !== "string" ||
      !Number.isSafeInteger(entry[1]) ||
      !Number.isSafeInteger(entry[2]) ||
      entry[1] < 0 ||
      entry[2] < 0
    )
      throw new Error("Pacchetto incompleto: indice del runtime non valido.");
    validateArchiveName(entry[0]);
    const key = entry[0].toLowerCase();
    if (seen.has(key))
      throw new Error(`Pacchetto non valido: nome duplicato nell'indice (${entry[0]}).`);
    seen.add(key);
    if (start + entry[1] + entry[2] > buffer.length)
      throw new Error("Pacchetto incompleto: contenuto del runtime troncato.");
    ranges.push([entry[1], entry[1] + entry[2]]);
    files.push([entry[0], entry[1], entry[2]]);
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (let i = 1; i < ranges.length; i++)
    if (ranges[i][0] < ranges[i - 1][1])
      throw new Error("Pacchetto non valido: intervalli sovrapposti nell'indice del runtime.");
  return {
    buffer,
    start,
    files,
    indexSha256: crypto.createHash("sha256").update(indexBytes).digest("hex"),
  };
}

/** Rifiuta symlink/junction in qualunque componente già esistente del percorso. */
function assertNoLinkComponents(root, target) {
  const relative = path.relative(root, target);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`)) return;
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch {
      return; // Componente assente: i successivi non esistono ancora.
    }
    if (stat.isSymbolicLink())
      throw new Error("Percorso del runtime collegato (symlink/junction): scrittura rifiutata.");
  }
}

// OPT-BE-7: stamp post-unpack con SHA-256 per file dei contenuti decompressi.
// Il fast-path rilegge e ri-hasha i file esistenti (niente decompressione) e
// li confronta con lo stamp e con l'hash dell'indice: una corruzione a parità
// di dimensione viene rilevata e forza l'unpack completo. Garanzia contro la
// corruzione, non contro uno scrittore privilegiato della stessa cartella:
// lo stamp non è firmato, chi può scrivere in runtime/ può rigenerarlo.
const UNPACK_STAMP = ".unpack-stamp.json";

function readUnpackStamp(runtime) {
  try {
    const stamp = JSON.parse(fs.readFileSync(path.join(runtime, UNPACK_STAMP), "utf8"));
    if (
      typeof stamp?.indexSha256 === "string" &&
      stamp.files &&
      typeof stamp.files === "object" &&
      !Array.isArray(stamp.files)
    )
      return stamp;
  } catch {
    /* Nessuno stamp valido: percorso completo. */
  }
  return null;
}

function stampHash(stamp, name) {
  const value = stamp?.hashes?.[name];
  return typeof value === "string" && /^[0-9a-f]{64}$/i.test(value)
    ? value.toLowerCase()
    : null;
}

/**
 * SEC-AU-1: dopo loadEnvFile il launcher fissa le finestre di licenza.
 * Valore operatore (env) lecito tenuto, al più al tetto 1440 (e al pin da
 * build se la build ne dichiara uno); env assente o non numerico -> pin
 * (1440 per la tolleranza, 30 per il controllo).
 */
function pinnedMinutes(name, configValue, defaultPin) {
  const hasPin = typeof configValue === "number" && Number.isFinite(configValue);
  const pin = hasPin ? Math.min(Math.max(configValue, 0), 1440) : defaultPin;
  const cap = hasPin ? pin : 1440;
  const raw = process.env[name];
  const parsed = raw !== undefined && raw.trim() !== "" ? Number(raw) : NaN;
  if (!Number.isFinite(parsed) || parsed < 0) return pin;
  return Math.min(parsed, cap);
}

function pinLicenseEnvironment(config) {
  process.env.LICENSE_TOLERANCE_MINUTES = String(
    pinnedMinutes("LICENSE_TOLERANCE_MINUTES", config?.licenseToleranceMinutes, 1440),
  );
  process.env.LICENSE_CHECK_MINUTES = String(
    pinnedMinutes("LICENSE_CHECK_MINUTES", config?.licenseCheckMinutes, 30),
  );
}

function unpack(dataRoot, config) {
  const runtime = path.join(path.dirname(process.execPath), "runtime");
  const archive = openArchive(Buffer.from(sea.getAsset("runtime")));
  fs.mkdirSync(runtime, { recursive: true });
  if (fs.lstatSync(runtime).isSymbolicLink())
    throw new Error("Cartella runtime collegata (symlink/junction): avvio rifiutato.");
  const stamp = readUnpackStamp(runtime);
  const stampUsable = stamp !== null && stamp.indexSha256 === archive.indexSha256;
  const writtenSizes = Object.create(null);
  const writtenHashes = Object.create(null);
  let totalBytes = 0;
  for (const [name, offset, length] of archive.files) {
    const target = safeRuntimePath(runtime, name);
    if (offset < 0 || length < 0 || archive.start + offset + length > archive.buffer.length)
      throw new Error("Pacchetto incompleto: contenuto del runtime troncato.");
    assertNoLinkComponents(runtime, target);
    // OPT-BE-7 fast-path: stamp valido per questo indice, size esistente
    // uguale a quella scritta e SHA-256 del contenuto esistente uguale a
    // quello salvato -> niente decompressione. Hash mancante o diverso:
    // unpack completo qui sotto (stamp vecchi senza hash non bastano più).
    const stampedSize = stampUsable ? stamp.files[name] : undefined;
    const stampedHash = stampUsable ? stampHash(stamp, name) : null;
    if (
      stampedHash &&
      Number.isSafeInteger(stampedSize) &&
      stampedSize >= 0
    ) {
      let stat = null;
      try {
        stat = fs.lstatSync(target);
      } catch {
        stat = null;
      }
      if (stat?.isFile() && stat.size === stampedSize) {
        const existingHash = crypto
          .createHash("sha256")
          .update(fs.readFileSync(target))
          .digest();
        if (
          crypto.timingSafeEqual(
            existingHash,
            Buffer.from(stampedHash, "hex"),
          )
        ) {
          totalBytes += stampedSize;
          if (totalBytes > MAX_DECOMPRESSED_TOTAL_BYTES)
            throw new Error("Pacchetto non valido: budget totale di decompressione superato.");
          writtenSizes[name] = stampedSize;
          writtenHashes[name] = stampedHash;
          continue;
        }
      }
    }
    const content = zstdDecompressSync(
      archive.buffer.subarray(archive.start + offset, archive.start + offset + length),
      { maxOutputLength: MAX_DECOMPRESSED_FILE_BYTES },
    );
    totalBytes += content.length;
    if (totalBytes > MAX_DECOMPRESSED_TOTAL_BYTES)
      throw new Error("Pacchetto non valido: budget totale di decompressione superato.");
    const contentHash = crypto
      .createHash("sha256")
      .update(content)
      .digest();
    const existing = fs.existsSync(target) ? fs.readFileSync(target) : null;
    if (
      !existing ||
      existing.length !== content.length ||
      !crypto.timingSafeEqual(
        crypto.createHash("sha256").update(existing).digest(),
        contentHash,
      )
    ) {
      assertNoLinkComponents(runtime, target);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      assertNoLinkComponents(runtime, target);
      fs.writeFileSync(target, content);
    }
    writtenSizes[name] = content.length;
    writtenHashes[name] = contentHash.toString("hex");
  }
  try {
    atomicJson(path.join(runtime, UNPACK_STAMP), {
      indexSha256: archive.indexSha256,
      files: writtenSizes,
      hashes: writtenHashes,
    });
  } catch (error) {
    // Lo stamp è solo un fast-path: perderlo costa tempo al prossimo avvio, non la correttezza.
    console.warn(`Stamp di unpack non scritto: ${error.message}`);
  }
  const cache = path.join(runtime, ".cache");
  if (!fs.existsSync(cache))
    fs.symlinkSync(path.join(dataRoot, ".cache"), cache, "junction");
  process.chdir(runtime);
  process.loadEnvFile(path.join(dataRoot, ".env.local"));
  pinLicenseEnvironment(config);
  process.env.LICENSE_SERVER_URL = SERVER;
  // La build demo per la chiavetta gira su PC non licenziati: niente licenza né aggiornamento.
  const demo = config.demo === true;
  process.env.LICENSE_ENFORCE = demo ? "0" : "1";
  process.env.STAIANO_DEMO = demo ? "1" : "";
  process.env.LICENSE_PUBLIC_KEY = config.publicKey;
  process.env.LICENSE_FILE = path.join(dataRoot, ".cache", "license.json");
  process.env.AUTH_FILE = path.join(dataRoot, ".cache", "app-auth.json");
  process.env.HOST_REQUEST_FILE = path.join(
    dataRoot,
    ".cache",
    "host-request.json",
  );
  process.env.STAIANO_PACKAGED = "1";
  process.env.STAIANO_CATALOG_SOURCES = path.join(
    dataRoot,
    "catalog-data",
    "sources",
  );
  ensureCatalogDocuments(dataRoot);
  process.env.HOSTNAME = "127.0.0.1";
  process.env.PORT = String(process.env.STAIANO_EXE_TEST_PORT || "3015");
  process.env.NODE_ENV = "production";
  process.env.STAIANO_RELEASE_ID = config.buildId;
  process.env.LICENSE_APP_VERSION = config.commit;
  const runtimeRequire = createRequire(path.join(runtime, "server.js"));
  runtimeRequire(path.join(runtime, "server.js"));
}

async function authorization(dataRoot, config, sequence, versionOnly = false) {
  const state = versionOnly
    ? null
    : JSON.parse(
        fs.readFileSync(path.join(dataRoot, ".cache", "license.json"), "utf8"),
      );
  const machineId = fingerprint(state?.machineId);
  if (state && state.machineId !== machineId)
    throw new Error("Licenza appartenente a un'altra postazione.");
  const nonce = crypto.randomBytes(32).toString("hex");
  const response = await fetch(
    `${SERVER}/updates/${versionOnly ? "version" : "check"}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(state ? { licenseKey: state.key } : {}),
        machineId,
        nonce,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok)
    throw new Error(
      `Aggiornamento non autorizzato o server indisponibile (${response.status}).`,
    );
  const body = await response.json();
  if (body.status === "current" && body.release === null) return null;
  return verifyManifest(
    body.manifest,
    config.publicKey,
    machineId,
    nonce,
    sequence,
  );
}

async function requireCurrentVersion(dataRoot, config) {
  const release = await authorization(dataRoot, config, 0, true);
  if (!release || release.commit !== config.commit)
    throw new Error(
      "Aggiornamento obbligatorio: questa versione non è l'ultima pubblicata. Eseguire l'aggiornamento della postazione prima di avviare Staiano HVAC.",
    );
}

async function download(release, file, credentials) {
  const response = await fetch(release.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...credentials, sequence: release.sequence }),
    redirect: "error",
    signal: AbortSignal.timeout(300000),
  });
  if (!response.ok || !response.body)
    throw new Error("Download del pacchetto non riuscito.");
  const handle = fs.openSync(file, "wx");
  const hash = crypto.createHash("sha256");
  let size = 0;
  try {
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > release.size)
        throw new Error("Dimensione del pacchetto non valida.");
      hash.update(chunk);
      let written = 0;
      while (written < chunk.length)
        written += fs.writeSync(handle, chunk, written, chunk.length - written);
    }
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  if (size !== release.size || hash.digest("hex") !== release.sha256)
    throw new Error(
      "Pacchetto alterato o incompleto. Installazione annullata.",
    );
}

function powershell(script, args = []) {
  return execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script, ...args],
    { encoding: "utf8", windowsHide: true, timeout: 90000 },
  );
}

function runHostAction(action) {
  if (action === "anydesk")
    powershell("Restart-Service -Name AnyDesk -Force -ErrorAction Stop");
  else
    execFileSync(
      "shutdown.exe",
      ["/r", "/t", "30", "/c", "Riavvio richiesto dal pannello Staiano HVAC"],
      { windowsHide: true, timeout: 30000 },
    );
}

// SEC-EXE-1/API-6: il segreto HMAC vive in <data>/.cache/host-maintenance.key,
// creato dal writer (src/server/host-maintenance.ts) alla prima richiesta.
// Qui si legge soltanto: senza segreto nessuna richiesta locale è verificabile.
function hostMaintenanceSecret(dataRoot) {
  try {
    const secret = fs
      .readFileSync(path.join(dataRoot, ".cache", "host-maintenance.key"), "utf8")
      .trim();
    if (!secret) return null;
    return /^[0-9a-f]{64}$/i.test(secret) ? secret.toLowerCase() : secret;
  } catch {
    return null;
  }
}

function hmacKeyBytes(secret) {
  return /^[0-9a-f]{64}$/i.test(secret)
    ? Buffer.from(secret, "hex")
    : Buffer.from(secret, "utf8");
}

function verifyHostSignature(request, secret) {
  if (
    !secret ||
    typeof request?.action !== "string" ||
    typeof request?.requestedAt !== "string" ||
    typeof request?.by !== "string" ||
    typeof request?.signature !== "string" ||
    !/^[0-9a-f]{64}$/i.test(request.signature)
  )
    throw new Error("Firma della richiesta host non valida.");
  const expected = crypto
    .createHmac("sha256", hmacKeyBytes(secret))
    .update(`${request.action}|${request.requestedAt}|${request.by}`)
    .digest();
  const provided = Buffer.from(request.signature, "hex");
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected))
    throw new Error("Firma della richiesta host non valida.");
}

// Richiesta scritta dal pannello admin (src/server/host-maintenance.ts); l'app
// ha permessi limitati, questo processo (task Update) è elevato.
// shortcut: AnyDesk riavviato solo se installato come servizio Windows «AnyDesk»; il riavvio può interrompere un altro aggiornamento in corso.
function hostRequest(dataRoot, run = runHostAction) {
  const file = path.join(dataRoot, ".cache", "host-request.json");
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  const result = { at: new Date().toISOString() };
  let request = null;
  let verified = false;
  try {
    request = JSON.parse(raw);
    if (typeof request?.action === "string") result.action = request.action;
    // Firma prima di cancellare o eseguire: senza HMAC valido (o segreto
    // assente) la richiesta è rifiutata e resta solo il result di log.
    verifyHostSignature(request, hostMaintenanceSecret(dataRoot));
    const age = Date.now() - Date.parse(request.requestedAt);
    if (!["anydesk", "reboot"].includes(request.action) || !(age >= 0 && age < 15 * 60 * 1000))
      throw new Error("Richiesta scaduta o non valida.");
    verified = true;
  } catch (error) {
    result.ok = false;
    result.error = error.message;
  }
  // Rimossa dopo la verifica (riusa dello stesso file = replay): anche le
  // richieste rifiutate vengono cancellate per non restare in attesa.
  try {
    fs.rmSync(file, { force: true });
  } catch {
    /* Il prossimo ciclo riproverà; il result resta la traccia. */
  }
  if (verified) {
    try {
      run(request.action);
      result.ok = true;
    } catch (error) {
      result.ok = false;
      result.error = error.message;
    }
  }
  atomicJson(path.join(dataRoot, ".cache", "host-request-result.json"), result);
  return result;
}

function verifyHostCommand(token, publicKey, machineId, nonce, now = Date.now()) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (
    parts.length !== 2 ||
    !crypto.verify(
      null,
      Buffer.from(`staiano-host-v1.${parts[0]}`),
      publicKey,
      Buffer.from(parts[1], "base64url"),
    )
  )
    throw new Error("Firma del comando non valida.");
  const value = JSON.parse(Buffer.from(parts[0], "base64url"));
  if (
    value.v !== 1 ||
    value.app !== "staiano-hvac" ||
    value.machineId !== machineId ||
    value.nonce !== nonce ||
    !["anydesk", "reboot"].includes(value.action) ||
    typeof value.id !== "string" ||
    !Number.isSafeInteger(value.issuedAt) ||
    !Number.isSafeInteger(value.expiresAt) ||
    value.issuedAt > now / 1000 + 30 ||
    value.expiresAt <= now / 1000 ||
    value.expiresAt - value.issuedAt > 300
  )
    throw new Error("Comando non valido o scaduto.");
  return value;
}

// Comando richiesto dal pannello licenze: l'attività Update (elevata) lo chiede
// al Worker ogni 5 minuti; nessuna porta aperta sul server. Non deve mai far
// fallire l'aggiornamento.
async function remoteHostCommand(dataRoot, config, run = runHostAction) {
  const resultFile = path.join(dataRoot, ".cache", "host-request-result.json");
  let value;
  try {
    const state = JSON.parse(
      fs.readFileSync(path.join(dataRoot, ".cache", "license.json"), "utf8"),
    );
    const machineId = fingerprint(state.machineId);
    if (state.machineId !== machineId) return null;
    const nonce = crypto.randomBytes(32).toString("hex");
    const response = await fetch(`${SERVER}/updates/host`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ licenseKey: state.key, machineId, nonce }),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return null;
    const body = await response.json();
    if (body.status !== "command") return null;
    value = verifyHostCommand(body.command, config.publicKey, machineId, nonce);
    run(value.action);
    const result = { action: value.action, remote: true, ok: true, at: new Date().toISOString() };
    atomicJson(resultFile, result);
    return result;
  } catch (error) {
    if (!value) return null;
    const result = { action: value.action, remote: true, ok: false, error: error.message, at: new Date().toISOString() };
    atomicJson(resultFile, result);
    return result;
  }
}

async function update(dataRoot, config) {
  const install = path.dirname(dataRoot),
    activeFile = path.join(install, "active.json");
  const previousActiveText = fs.readFileSync(activeFile, "utf8");
  const current = JSON.parse(previousActiveText);
  pruneVersions(install, current.sha256);
  const release = await authorization(dataRoot, config, current.sequence || 0);
  if (!release || release.commit === current.commit) {
    console.log("Nessun aggiornamento disponibile.");
    return;
  }
  if (release.sequence <= (current.sequence || 0))
    throw new Error("Rifiutato aggiornamento precedente.");
  const directory = path.join(install, "versions", release.sha256);
  fs.mkdirSync(directory, { recursive: true });
  const temporary = path.join(directory, `download-${process.pid}.tmp`),
    target = path.join(directory, "StaianoHVAC.exe");
  try {
    const state = JSON.parse(
      fs.readFileSync(path.join(dataRoot, ".cache", "license.json"), "utf8"),
    );
    await download(release, temporary, {
      licenseKey: state.key,
      machineId: release.machineId,
      nonce: release.nonce,
    });
    const approval = await authorization(dataRoot, config, release.sequence);
    if (!approval || approval.sha256 !== release.sha256)
      throw new Error("Il pacchetto non è più autorizzato. Riprovare.");
    // Keep serving while the new package is downloaded, checked and moved into place.
    fs.renameSync(temporary, target);
    const switchScript = `& { param($exe, $data)
    $ErrorActionPreference='Stop'
    if ((Get-ScheduledTask -TaskName '${TASK}').State -eq 'Running') {
      try { Stop-ScheduledTask -TaskName '${TASK}' -ErrorAction Stop } catch {
        if ((Get-ScheduledTask -TaskName '${TASK}').State -ne 'Ready') { throw }
      }
    }
    $deadline=(Get-Date).AddSeconds(30)
    while ((Get-ScheduledTask -TaskName '${TASK}').State -ne 'Ready') { if ((Get-Date) -gt $deadline) { throw 'Attivita non arrestata.' }; Start-Sleep -Milliseconds 250 }
    $action=New-ScheduledTaskAction -Execute $exe -Argument ('--serve --data-dir "'+$data+'"') -WorkingDirectory (Split-Path $exe)
    Set-ScheduledTask -TaskName '${TASK}' -Action $action | Out-Null
    try { Set-ScheduledTask -TaskName '${TASK} Update' -Action (New-ScheduledTaskAction -Execute $exe -Argument ('--update --data-dir "'+$data+'"') -WorkingDirectory (Split-Path $exe)) | Out-Null } catch { }
    $last=(Get-ScheduledTaskInfo -TaskName '${TASK}').LastRunTime
    schtasks /Run /TN '${TASK}' | Out-Null
    Start-Sleep -Seconds 2
    if ((Get-ScheduledTaskInfo -TaskName '${TASK}').LastRunTime -le $last) { Start-ScheduledTask -TaskName '${TASK}' }
  }`;
    const switchTo = (exe) => powershell(switchScript, [exe, dataRoot]);
    try {
      // active.json nuovo PRIMA dello switch: il nuovo EXE in --serve
      // verifica il proprio SHA-256 contro active.json all'avvio; con lo
      // SHA vecchio verrebbe rifiutato prima dell'unpack (rollback certo).
      // previousSha256 conserva la versione da ripristinare in caso di errore.
      atomicJson(activeFile, {
        executable: target,
        sequence: release.sequence,
        commit: release.commit,
        sha256: release.sha256,
        previousSha256: current.sha256,
      });
      switchTo(target);
      let healthy = false;
      // Il primo avvio dopo lo switch fa l'unpack completo dell'archivio e
      // su dischi lenti/antivirus può superare i 90s; rollback allo scadere.
      for (let attempt = 0; attempt < 300; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        try {
          const response = await fetch("http://127.0.0.1:3015/accedi", {
            signal: AbortSignal.timeout(2000),
            redirect: "manual",
          });
          const processInfo = JSON.parse(
            fs.readFileSync(
              path.join(dataRoot, ".cache", "production-server.json"),
              "utf8",
            ),
          );
          if (
            response.status === 200 &&
            response.headers.get("x-staiano-build") === processInfo.buildId &&
            processInfo.commit === release.commit &&
            processInfo.executable === target &&
            (await response.text()).includes("<title>Accesso")
          ) {
            healthy = true;
            break;
          }
        } catch {
          /* New process is still starting. */
        }
      }
      if (!healthy)
        throw new Error(
          "Nuovo EXE non risponde. Ripristino della versione precedente.",
        );
      console.log(`Aggiornamento installato: ${release.commit}`);
    } catch (error) {
      // Ripristina il precedente active.json esatto PRIMA di riavviare il
      // vecchio EXE: alla sua partenza verificherà active.json.
      try {
        const restoreTemp = `${activeFile}.${process.pid}.tmp`;
        fs.writeFileSync(restoreTemp, previousActiveText);
        fs.renameSync(restoreTemp, activeFile);
      } catch (restoreError) {
        throw new Error(
          `${error.message} Ripristino di active.json non riuscito: ${restoreError.message}`,
          { cause: error },
        );
      }
      try {
        switchTo(current.executable);
      } catch (rollbackError) {
        throw new Error(
          `${error.message} Ripristino dell'attività non riuscito: ${rollbackError.message}`,
          { cause: error },
        );
      }
      throw error;
    }
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

function sha256File(file) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(file, "r");
  try {
    const chunk = Buffer.alloc(1024 * 1024);
    let read;
    while ((read = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0)
      hash.update(chunk.subarray(0, read));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

// SEC-EXE-2: in --serve, se esiste active.json, l'EXE in esecuzione deve
// avere lo SHA-256 dichiarato, prima di qualunque unpack. Fail-closed;
// unica eccezione la build demo (config.demo), che gira senza installazione.
function verifyInstalledExecutable(dataRoot, config, executable = process.execPath) {
  if (config?.demo === true) return;
  const activeFile = path.join(path.dirname(dataRoot), "active.json");
  if (!fs.existsSync(activeFile)) return;
  let active;
  try {
    active = JSON.parse(fs.readFileSync(activeFile, "utf8"));
  } catch {
    throw new Error("active.json illeggibile: avvio rifiutato.");
  }
  if (typeof active?.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(active.sha256))
    throw new Error("active.json senza SHA-256 valido: avvio rifiutato.");
  const exeHash = sha256File(executable).toLowerCase();
  if (exeHash !== active.sha256.toLowerCase()) {
    // Adozione per upgrade avviato dal vecchio updater, che non riscriveva
    // active.json prima dello switch: senza, il nuovo EXE si auto-rifiutava,
    // l'health-check falliva e ogni poll ripeteva download + rollback. È
    // sicuro perché versions/<sha> è creata solo dopo verifica della firma
    // del manifest e dello SHA-256 del download; un binario sostituito
    // dentro versions/<vecchio-hash> ha un hash di contenuto diverso dal
    // nome della cartella e non combacia qui.
    const expectedDirectory = path.resolve(
      path.join(path.dirname(dataRoot), "versions", exeHash),
    );
    if (
      path.resolve(path.dirname(executable)).toLowerCase() !==
      expectedDirectory.toLowerCase()
    )
      throw new Error(
        "EXE in esecuzione diverso da active.json (SHA-256): avvio rifiutato prima dell'unpack.",
      );
    console.error(
      `Adozione EXE aggiornato (upgrade da versione precedente): active.json aggiornato da ${active.sha256} a ${exeHash}.`,
    );
    atomicJson(activeFile, {
      executable: path.resolve(executable),
      sha256: exeHash,
      commit: config?.commit ?? active.commit,
      sequence:
        typeof config?.sequence === "number" ? config.sequence : active.sequence,
      previousSha256: active.sha256,
    });
  }
}

async function main() {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw new Error("Richiesto Windows a 64 bit.");
  const args = process.argv.slice(2),
    dataOption = args.indexOf("--data-dir");
  if (dataOption < 0 || !path.isAbsolute(args[dataOption + 1] || ""))
    throw new Error("Indicare --data-dir con un percorso assoluto.");
  const dataRoot = path.resolve(args[dataOption + 1]);
  const config = JSON.parse(sea.getAsset("config", "utf8"));
  if (args.includes("--version")) {
    console.log(config.buildId);
    return;
  }
  // Nella demo gli script di manutenzione chiamano ancora --check-update:
  // escono subito senza rete né errori.
  if (config.demo === true && (args.includes("--check-update") || args.includes("--update")))
    return;
  if (config.demo !== true && (args.includes("--check-update") || args.includes("--update"))) {
    const lock = path.join(dataRoot, ".cache", "update.lock");
    let fd;
    try {
      fd = fs.openSync(lock, "wx");
    } catch {
      throw new Error(
        "Controllo aggiornamenti già in corso. Verificare update.lock se il precedente processo è terminato.",
      );
    }
    try {
      if (args.includes("--check-update"))
        console.log(JSON.stringify(await authorization(dataRoot, config, 0)));
      else await update(dataRoot, config);
    } finally {
      try {
        fs.closeSync(fd);
      } finally {
        fs.unlinkSync(lock);
        // Dopo l'aggiornamento, così un riavvio non lo interrompe a metà.
        if (args.includes("--update")) {
          hostRequest(dataRoot);
          await remoteHostCommand(dataRoot, config);
        }
      }
    }
    return;
  }
  if (!args.includes("--serve"))
    throw new Error("Usare --serve oppure --update.");
  // La build demo non interroga il server versioni: deve avviarsi anche senza rete.
  if (config.demo !== true) await requireCurrentVersion(dataRoot, config);
  // SEC-EXE-2: confronto con active.json prima di prune e unpack (skip solo demo).
  verifyInstalledExecutable(dataRoot, config);
  try {
    const active = JSON.parse(
      fs.readFileSync(path.join(path.dirname(dataRoot), "active.json"), "utf8"),
    );
    if (active.sha256) pruneVersions(path.dirname(dataRoot), active.sha256);
  } catch {
    // Installazione senza active.json (copia di sviluppo): nulla da pulire.
  }
  unpack(dataRoot, config);
  const record = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    buildId: config.buildId,
    buildDirectory: ".next",
    commit: config.commit,
    executable: process.execPath,
  };
  if (
    !process.env.STAIANO_EXE_TEST_PORT ||
    process.env.STAIANO_EXE_TEST_PORT === "3015"
  )
    atomicJson(path.join(dataRoot, ".cache", "production-server.json"), record);
}

module.exports = {
  verifyManifest,
  safeRuntimePath,
  openArchive,
  download,
  fingerprint,
  pruneVersions,
  catalogDocuments,
  catalogExpected,
  verifyCatalogDocuments,
  ensureCatalogDocuments,
  requireCurrentVersion,
  hostRequest,
  verifyHostCommand,
  remoteHostCommand,
  pinLicenseEnvironment,
  verifyInstalledExecutable,
  hostMaintenanceSecret,
  validateArchiveName,
};
if (sea.isSea())
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
