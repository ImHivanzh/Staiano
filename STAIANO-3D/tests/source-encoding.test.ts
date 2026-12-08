import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/**
 * Un salvataggio con la codifica sbagliata lascia sequenze tipo `â†’`, `Ãˆ` o un
 * carattere di sostituzione (`�`). Un editor distratto le reintroduce: questo
 * test le blocca su tutto il codice, script di build compresi.
 */
const broken = /â†|â€|Ã[\u0080-\u00BF]|\uFEFF|\uFFFD/;
const roots = ["src", "tests", "scripts", "deploy"];
const sources = /\.(ts|tsx|mjs|cjs|js|json|ps1)$/;

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return files(path);
    return sources.test(entry) ? [path] : [];
  });
}

it("nessun sorgente contiene caratteri UTF-8 decodificati come Windows-1252", () => {
  const failures = roots
    .flatMap(files)
    // Il file contiene i pattern da cercare: si esclude da sé.
    .filter((path) => !path.endsWith("source-encoding.test.ts"))
    .filter((path) => broken.test(readFileSync(path, "utf8")));
  expect(failures).toEqual([]);
});
