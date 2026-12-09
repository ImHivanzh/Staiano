import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const historyFiles = {
  radiators: "radiator-history.json",
  airTerminals: "ecoclima-history.json",
  hvac: "hvac-history.json",
  fanCoils: "fan-coils-history.json",
  heatPumps: "heat-pumps-history.json",
  splits: "splits-history.json",
  vrv: "vrv-history.json",
};

function referencedFiles(index) {
  const files = new Set();
  for (const entries of Object.values(index?.catalogs ?? {}))
    for (const entry of Object.values(entries ?? {}))
      if (typeof entry?.file === "string") files.add(entry.file);
  return files;
}

async function readIndex(file) {
  try {
    const text = await readFile(file, "utf8");
    return { text, files: referencedFiles(JSON.parse(text)) };
  } catch {
    return { text: null, files: new Set() };
  }
}

export async function buildCatalogHistory(root = process.cwd()) {
  const generated = path.join(root, "catalog-data/generated");
  const output = path.join(root, "public/catalog-history");
  const indexFile = path.join(generated, "catalog-history-index.json");
  // Rotazione degli indici precedenti su disco: prev1 = indice servito prima
  // del corrente, prev2 = quello prima ancora. Servono due generazioni: se la
  // build N+1 scrive il suo indice ma fallisce prima di entrare in servizio,
  // la N+2 troverebbe N come prev2 e non deve cancellarne gli asset (ancora
  // serviti da N). Gli indici vanno letti prima di sovrascrivere il corrente.
  const prev1File = path.join(generated, "catalog-history-index.prev1.json");
  const prev2File = path.join(generated, "catalog-history-index.prev2.json");
  const previous = await readIndex(indexFile);
  const previous2 = await readIndex(prev1File);
  await mkdir(output, { recursive: true });
  const catalogs = {};
  for (const [kind, file] of Object.entries(historyFiles)) {
    const archive = JSON.parse(
      await readFile(path.join(generated, file), "utf8"),
    );
    const entries = Object.create(null);
    for (const [version, value] of Object.entries(archive)) {
      // Una revisione storica deve contenere la propria versione: altrimenti un
      // progetto salvato non può ricaricarla ("revisione non coerente").
      if (value?.version !== version)
        throw new Error(
          `${file}: la revisione ${version} contiene la versione ${value?.version}`,
        );
      const text = JSON.stringify(value);
      const sha256 = createHash("sha256").update(text).digest("hex");
      const name = `${sha256}.json`;
      const target = path.join(output, name);
      if ((await readFile(target, "utf8").catch(() => null)) !== text)
        await writeFile(target, text);
      entries[version] = { file: name, sha256 };
    }
    catalogs[kind] = entries;
  }
  // Keep immutable older assets available to the server still serving the previous build.
  const index = { files: historyFiles, catalogs };
  await writeFile(indexFile, JSON.stringify(index, null, 2) + "\n");
  // Ruota prev2 <- prev1, prev1 <- indice appena sostituito (assente: rimuovi).
  if (previous2.text !== null) await writeFile(prev2File, previous2.text);
  else await rm(prev2File, { force: true });
  if (previous.text !== null) await writeFile(prev1File, previous.text);
  else await rm(prev1File, { force: true });
  // OPT-BE-8/BD-1: prima che gli asset finiscano nell'archivio EXE, tieni gli
  // hash referenziati dall'indice corrente o dai due precedenti (unione: le
  // build non ancora sostituite in servizio continuano a trovare i loro file).
  const keep = new Set([
    ...previous.files,
    ...previous2.files,
    ...referencedFiles(index),
  ]);
  for (const name of await readdir(output))
    if (!keep.has(name))
      await rm(path.join(output, name), { recursive: true, force: true });
  return index;
}
