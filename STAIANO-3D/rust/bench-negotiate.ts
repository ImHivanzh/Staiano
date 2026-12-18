// Router negoziato in Rust, giudicato dai controlli TypeScript esistenti.
import { readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { ductScenePaths, findDuctCollisions } from "@/domain/ducted/collisions";
import { importProjectFile } from "@/services/import/project-file";
import { loadProjectCatalogs } from "@/services/project/catalogs";
import { decodeProjectBufferWithVersion } from "@/services/project/parse";
import type { Project } from "@/schemas/project";
import { negotiate } from "@/domain/ducted/negotiate";
import { wasm } from "./wasm";

/** RAW=1: solo decodifica e cataloghi, senza il ricalcolo dei percorsi in TypeScript. Solo per prove. */
async function load(file: string): Promise<Project> {
  const buffer = readFileSync(file);
  if (!process.env.RAW) return importProjectFile(new File([buffer], basename(file)));
  const { project } = decodeProjectBufferWithVersion(new Uint8Array(buffer).slice().buffer);
  await loadProjectCatalogs(project);
  return project;
}

async function main() {
  const files = process.argv.length > 2
    ? process.argv.slice(2)
    : readdirSync("tmp").filter((n) => n.endsWith(".hvacproj")).map((n) => `tmp/${n}`);
  for (const file of files) {
    const name = basename(file, ".hvacproj");
    try {
      const opening = performance.now();
      const project = await load(file);
      const opened = (performance.now() - opening) / 1000;
      if (!(project.ducts ?? []).some((d) => d.kind === "flexible" && d.terminalId)) continue;
      const started = performance.now();
      const { project: routed, warnings } = await negotiate(project, wasm);
      const routing = (performance.now() - started) / 1000;
      const checking = performance.now();
      const paths = ductScenePaths(routed);
      const collisions = findDuctCollisions(routed, paths);
      let metres = 0;
      const drawn = new Set<string>();
      for (const path of paths) {
        if (!path.flexible || path.points.length < 2) continue;
        if (path.duct) drawn.add(path.duct.id);
        for (let i = 1; i < path.points.length; i++) {
          const a = path.points[i - 1], b = path.points[i];
          metres += Math.hypot(b.x - a.x, b.y - a.y, b.elevationM - a.elevationM);
        }
      }
      const ducts = routed.ducts!.filter((d) => d.kind === "flexible" && d.terminalId);
      console.log(`${name}: collisioni ${collisions.size}, mancanti ${ducts.filter((d) => !drawn.has(d.id)).length}, metri ${metres.toFixed(1)}, router ${routing.toFixed(1)} s, apertura ${opened.toFixed(1)} s, controllo ${((performance.now() - checking) / 1000).toFixed(1)} s`);
      for (const warning of warnings) console.log(`  ${warning}`);
      if (process.env.DETAILS)
        for (const [id, c] of collisions) console.log(`  ${id}: ${c.message}`);
    } catch (error) {
      console.log(`${name}: ${(error as Error).stack}`);
    }
  }
}
void main();
