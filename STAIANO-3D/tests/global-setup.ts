import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { FullConfig } from "@playwright/test";
import { buildGuidedUiFixtures } from "../scripts/verification/guided-ui";

// .cache/guided-ui-fixtures.json è gitignored: in CI pulita non esiste.
// Gli spec lo leggono dentro i test/helper (mai a livello modulo: la
// collection gira PRIMA di questo setup e crasherebbe); se manca,
// rigeneralo qui importando il builder esportato dallo script di
// generazione (niente processo figlio: Playwright trasforma già la TS).
export default function globalSetup(config: FullConfig) {
  // rootDir è testDir (./tests): la radice progetto è dove sta il config.
  const root = config.configFile
    ? path.dirname(config.configFile)
    : process.cwd();
  const fixture = path.join(root, ".cache", "guided-ui-fixtures.json");
  if (existsSync(fixture)) return;
  mkdirSync(path.dirname(fixture), { recursive: true });
  writeFileSync(fixture, JSON.stringify(buildGuidedUiFixtures()));
}
