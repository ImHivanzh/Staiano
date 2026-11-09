import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import type { Project } from "@/schemas/project";
import { installedTechnicalSheets } from "@/services/export/technical-sheets";
import { zipFiles } from "./zip";

const REINDEX_AFTER_MS = 60_000;
let sourceIndex: Promise<Map<string, string>> | undefined;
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
    const index = new Map<string, string>();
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
      const hash = createHash("sha256")
        .update(await readFile(path))
        .digest("hex");
      index.set(hash, path);
    }
    return index;
  })().catch((error) => {
    sourceIndex = undefined;
    throw error;
  });
  return sourceIndex;
}

export class TechnicalSheetsError extends Error {}

export async function technicalSheetsArchive(project: Project) {
  const { documents, missing } = installedTechnicalSheets(project);
  let sources = await archivedSources();
  if (documents.some((sheet) => !sources.has(sheet.source.sha256)))
    sources = await archivedSources(true);
  const files: { name: string; data: Buffer }[] = [];
  const index = [
    `Schede tecniche · ${project.name}`,
    "",
    "Documenti originali del produttore, nella versione usata dal catalogo.",
    "Un documento condiviso tra modelli compare una sola volta; le pagine indicano dove trovare i dati.",
    "",
  ];
  for (const sheet of documents) {
    const path = sources.get(sheet.source.sha256);
    if (!path) {
      missing.push(
        `${sheet.devices.join("; ")}: originale non archiviato. Fonte: ${sheet.source.sourceUrl}`,
      );
      continue;
    }
    const stem = basename(path, extname(path))
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 100);
    const name = `${sheet.source.manufacturer.replace(/[^a-zA-Z0-9_-]/g, "_")}-${stem}-${sheet.source.sha256.slice(0, 8)}${extname(path)}`;
    const data = await readFile(path);
    if (createHash("sha256").update(data).digest("hex") !== sheet.source.sha256)
      throw new TechnicalSheetsError(
        "Originale modificato: aggiornare il catalogo prima del download.",
      );
    files.push({ name, data });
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
  files.unshift({
    name: "INDICE-schede-tecniche.txt",
    data: Buffer.from(index.join("\r\n"), "utf8"),
  });
  return {
    archive: zipFiles(files),
    count: files.length - 1,
    missing: missing.length,
  };
}
