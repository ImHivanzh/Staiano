/**
 * Benchmark dei percorsi flessibili: `npm run bench:routes [file.hvacproj ...]`.
 * Senza argomenti usa i progetti in tmp/. Ogni giro si aggiunge a
 * tmp/route-bench-history.jsonl e si confronta col precedente; esce con 1 se
 * collisioni o percorsi mancanti aumentano.
 */
import { execSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { ductScenePaths, findDuctCollisions } from "@/domain/ducted/collisions";
import { importProjectFile } from "@/services/import/project-file";

type Row = {
  flessibili: number;
  collisioni: number;
  mancanti: number;
  metri: number;
  curve: number;
  secondi: number;
};

const HISTORY = "tmp/route-bench-history.jsonl";
const files = process.argv.length > 2
  ? process.argv.slice(2)
  : readdirSync("tmp")
      .filter((name) => name.endsWith(".hvacproj"))
      .map((name) => `tmp/${name}`);

// Stessa strada dell'apertura nell'app: migrazione, congelamento e riparazione.
async function measure(file: string): Promise<Row | null> {
  const started = performance.now();
  const project = await importProjectFile(
    new File([readFileSync(file)], basename(file)),
  );
  const ducts = (project.ducts ?? []).filter(
    (duct) => duct.kind === "flexible" && duct.terminalId,
  );
  if (!ducts.length) return null;
  const paths = ductScenePaths(project);
  const collisions = findDuctCollisions(project, paths);
  let metri = 0,
    curve = 0;
  const drawn = new Set<string>();
  for (const path of paths) {
    const points = path.points;
    if (!path.flexible || points.length < 2) continue;
    if (path.duct) drawn.add(path.duct.id);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      metri += Math.hypot(b.x - a.x, b.y - a.y, b.elevationM - a.elevationM);
      const c = points[i + 1];
      if (!c) continue;
      const turn =
        Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
      curve +=
        (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 180) / Math.PI;
    }
  }
  return {
    flessibili: ducts.length,
    collisioni: collisions.size,
    mancanti: ducts.filter((duct) => !drawn.has(duct.id)).length,
    metri: +metri.toFixed(2),
    curve: Math.round(curve),
    secondi: +((performance.now() - started) / 1000).toFixed(1),
  };
}

const previous: Record<string, Row> = existsSync(HISTORY)
  ? JSON.parse(readFileSync(HISTORY, "utf8").trim().split("\n").at(-1)!).rows
  : {};
const rows: Record<string, Row> = {};
let worse = false;
async function main() {
for (const file of files) {
  const name = basename(file, ".hvacproj");
  let row: Row | null;
  try {
    row = await measure(file);
  } catch (error) {
    console.log(`${name}: non leggibile (${(error as Error).message})`);
    continue;
  }
  if (!row) continue;
  rows[name] = row;
  const before = previous[name];
  const cell = (key: keyof Row) => {
    const delta = before ? +(row[key] - before[key]).toFixed(2) : 0;
    return `${key} ${row[key]}${delta ? ` (${delta > 0 ? "+" : ""}${delta})` : ""}`;
  };
  console.log(`${name}: ${(Object.keys(row) as (keyof Row)[]).map(cell).join(", ")}`);
  if (
    before &&
    (row.collisioni > before.collisioni || row.mancanti > before.mancanti)
  )
    worse = true;
}
appendFileSync(
  HISTORY,
  JSON.stringify({
    data: new Date().toISOString(),
    commit: execSync("git rev-parse --short HEAD").toString().trim(),
    modificato: !!execSync("git status --porcelain -- src").toString().trim(),
    rows,
  }) + "\n",
);
if (worse) {
  console.log("PEGGIORATO rispetto al giro precedente.");
  process.exitCode = 1;
}
}
void main();
