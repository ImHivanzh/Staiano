import { mkdir, writeFile } from "node:fs/promises";
import { encodeProject } from "../../src/services/project/format";
import { validateProject } from "../../src/domain/validation";
import { stressOfficeProject } from "../../tests/stress-office-project";

const index = process.argv.indexOf("--rooms");
const rooms = index > 0 ? Number(process.argv[index + 1]) : 20;
const started = Date.now();
const project = stressOfficeProject({ rooms });
const flexible = (project.ducts ?? []).filter(
  (duct) => duct.kind === "flexible",
);
const text = encodeProject(project);
await mkdir("tmp/stress", { recursive: true });
await writeFile("tmp/stress/ufficio.hvacproj", text);
console.log(
  JSON.stringify(
    {
      rooms: project.rooms.length,
      systems: project.hvacSystems.filter((s) => s.type === "ducted").length,
      machines: project.hvacSystems.flatMap((s) => s.indoorUnits).length,
      plenums: project.plenums.length,
      terminals: project.airTerminals.length,
      rigid: (project.ducts ?? []).filter((d) => d.kind === "rigid").length,
      flexible: flexible.length,
      frozen: flexible.filter((d) => d.routing === "manual").length,
      emptyRoutes: flexible.filter((d) => d.waypoints.length === 0).length,
      warnings: validateProject(project).length,
      fileKb: Math.round(Buffer.byteLength(text) / 1024),
      seconds: Math.round((Date.now() - started) / 100) / 10,
    },
    null,
    1,
  ),
);
