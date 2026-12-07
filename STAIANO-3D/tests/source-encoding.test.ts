import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/**
 * UTF-8 letto come Windows-1252 e risalvato lascia sequenze tipo `â†’` o `Ãˆ`.
 * Un editor con la codifica sbagliata le reintroduce: questo test le blocca.
 */
const broken = /â†|â€|Ã[\u0080-\u00BF]|\uFEFF/;
const roots = ["src", "tests"];

function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx|json)$/.test(entry) ? [path] : [];
  });
}

it("nessun sorgente contiene caratteri UTF-8 decodificati come Windows-1252", () => {
  const failures = roots
    .flatMap(sources)
    // Il file contiene i pattern da cercare: si esclude da sé.
    .filter((path) => !path.endsWith("source-encoding.test.ts"))
    .filter((path) => {
      const content = readFileSync(path, "utf8");
      // Il BOM in testa è innocuo solo se tutto il repository lo usa: qui no.
      return broken.test(content);
    });
  expect(failures).toEqual([]);
});
