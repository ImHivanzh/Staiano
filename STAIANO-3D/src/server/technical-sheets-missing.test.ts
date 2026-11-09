import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { parseProject } from "@/services/project/format";

it("senza cartella dei documenti elenca tutto come non archiviato invece di fallire", async () => {
  vi.stubEnv("STAIANO_CATALOG_SOURCES", "C:/percorso/che/non/esiste/staiano");
  vi.resetModules();
  const { technicalSheetsArchive } = await import("./technical-sheets");
  const project = parseProject(
    JSON.parse(readFileSync("tests/fixtures/realistic-home.hvacproj", "utf8")),
  );
  const result = await technicalSheetsArchive(project);
  expect(result.count).toBe(0);
  expect(result.missing).toBeGreaterThan(0);
  expect(result.archive.length).toBeGreaterThan(0);
  vi.unstubAllEnvs();
});
