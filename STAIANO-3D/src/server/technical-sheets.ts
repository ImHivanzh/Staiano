import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import type { Project } from "@/schemas/project";
import { installedTechnicalSheets } from "@/services/export/technical-sheets";
import { zipFiles, zipFilesStream } from "./zip";

const REINDEX_AFTER_MS = 60_000;
type IndexedSource = { path: string; size: number; mtimeMs: number };
let sourceIndex: Promise<Map<string, IndexedSource>> | undefined;
let indexedAt = 0;
async function archivedSources(rebuild = false) {
  // Reindicizzare costa l'hash di oltre 1 GB: solo su richiesta e al massimo una volta al minuto.
  if (rebuild && Date.now() - indexedAt < REINDEX_AFTER_MS) rebuild = false;
  if (rebuild) sourceIndex = undefined;
  sourceIndex ??= (async () => {
    const root = resolve(
      /* turbopackIgnore: true */ process.env.STAIANO_CATALOG_SOURCES ||
        resolve(process.cwd(), "catalog-data/sources"),
    );
    const index = new Map<string, IndexedSource>();
    indexedAt = Date.now();
    let entries: string[];
    try {
      entries = await readdir(root, { recursive: true });
    } catch (error) {
      // Cartella documenti assente (postazione senza archivio): ogni scheda risulta "non archiviata".
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return index;
      throw error;
    }
    for (const name of entries) {
      if (!/\.(pdf|html|xlsx|xls)$/i.test(name)) continue;
      const path = resolve(root, name);
      const data = await readFile(path);
      const hash = createHash("sha256").update(data).digest("hex");
      const info = await stat(path).catch(() => null);
      index.set(hash, {
        path,
        // size dai byte effettivamente hashati, mtime per la validazione:
        // i documenti scelti non vanno riletti+rihashati a ogni download.
        size: data.length,
        mtimeMs: info?.mtimeMs ?? 0,
      });
    }
    return index;
  })().catch((error) => {
    sourceIndex = undefined;
    throw error;
  });
  return sourceIndex;
}

export class TechnicalSheetsError extends Error {}

/**
 * Valida un documento scelto contro l'indice: se size+mtime coincidono non
 * si rilegge nulla. Se divergono si ricalcola SOLO questo file e lo si
 * verifica contro l'hash atteso (stesso errore di prima se è cambiato).
 */
async function verifyIndexedSource(
  sha256: string,
  indexed: IndexedSource,
): Promise<void> {
  const info = await stat(indexed.path).catch(() => null);
  if (
    info &&
    info.size === indexed.size &&
    (!indexed.mtimeMs || info.mtimeMs === indexed.mtimeMs)
  )
    return;
  const data = await readFile(indexed.path);
  if (createHash("sha256").update(data).digest("hex") !== sha256)
    throw new TechnicalSheetsError(
      "Originale modificato: aggiornare il catalogo prima del download.",
    );
  indexed.size = data.length;
  indexed.mtimeMs =
    (await stat(indexed.path).catch(() => null))?.mtimeMs ??
    info?.mtimeMs ??
    indexed.mtimeMs;
}

async function prepareTechnicalSheets(
  project: Project,
  scenarioId?: string | null,
) {
  const { documents, missing } = installedTechnicalSheets(project, scenarioId);
  let sources = await archivedSources();
  if (documents.some((sheet) => !sources.has(sheet.source.sha256)))
    sources = await archivedSources(true);
  const entries: { name: string; path: string }[] = [];
  const index = [
    `Schede tecniche · ${project.name}`,
    "",
    "Documenti originali del produttore, nella versione usata dal catalogo.",
    "Un documento condiviso tra modelli compare una sola volta; le pagine indicano dove trovare i dati.",
    "",
  ];
  for (const sheet of documents) {
    const indexed = sources.get(sheet.source.sha256);
    if (!indexed) {
      missing.push(
        `${sheet.devices.join("; ")}: originale non archiviato. Fonte: ${sheet.source.sourceUrl}`,
      );
      continue;
    }
    await verifyIndexedSource(sheet.source.sha256, indexed);
    const path = indexed.path;
    const stem = basename(path, extname(path))
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 100);
    const name = `${sheet.source.manufacturer.replace(/[^a-zA-Z0-9_-]/g, "_")}-${stem}-${sheet.source.sha256.slice(0, 8)}${extname(path)}`;
    entries.push({ name, path });
    index.push(
      name,
      `Apparati: ${sheet.devices.join("; ")}`,
      `Pagine: ${sheet.pages.sort((a, b) => a - b).join(", ") || "vedere documento"}`,
      `Fonte: ${sheet.source.sourceUrl}`,
      `SHA256: ${sheet.source.sha256}`,
      "",
    );
  }
  index.push(
    "DOCUMENTI NON DISPONIBILI",
    ...(missing.length ? missing : ["Nessuno."]),
  );
  return {
    indexData: Buffer.from(index.join("\r\n"), "utf8"),
    entries,
    count: entries.length,
    missing: missing.length,
  };
}

export async function technicalSheetsArchive(
  project: Project,
  scenarioId?: string | null,
) {
  const prepared = await prepareTechnicalSheets(project, scenarioId);
  const files: { name: string; data: Buffer }[] = [
    {
      name: "INDICE-schede-tecniche.txt",
      data: prepared.indexData,
    },
  ];
  for (const entry of prepared.entries)
    files.push({ name: entry.name, data: await readFile(entry.path) });
  return {
    archive: zipFiles(files),
    count: prepared.count,
    missing: prepared.missing,
  };
}

/** Come sopra, ma lo ZIP scorre in streaming: nessun Buffer concatenato. */
export async function technicalSheetsArchiveStream(
  project: Project,
  scenarioId?: string | null,
) {
  const prepared = await prepareTechnicalSheets(project, scenarioId);
  return {
    stream: zipFilesStream([
      { name: "INDICE-schede-tecniche.txt", data: prepared.indexData },
      ...prepared.entries.map((entry) => ({
        name: entry.name,
        path: entry.path,
      })),
    ]),
    count: prepared.count,
    missing: prepared.missing,
  };
}
