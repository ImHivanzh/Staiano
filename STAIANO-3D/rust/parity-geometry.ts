// Stessi casi casuali (seme fisso) sui piani di un progetto reale. `parity-geometry.mjs`
// lo compila due volte, TypeScript e Rust, e confronta i risultati scritti qui.
import { readFileSync, writeFileSync } from "node:fs";
import { layeredPath } from "@/domain/geometry/grid-router";
import { floorBounds, floorRoutingPolygons, segmentInsideFloor } from "@/domain/geometry/indoor-route";
import { importProjectFile } from "@/services/import/project-file";

async function main() {
  const project = await importProjectFile(new File([readFileSync(process.argv[2])], "p.hvacproj"));
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const segments: boolean[] = [];
  const routes: unknown[] = [];
  let segmentMs = 0, routeMs = 0;
  for (const floorId of new Set(project.rooms.map((r) => r.floorId))) {
    const polygons = floorRoutingPolygons(project, floorId);
    if (!polygons.length) continue;
    const boxes = [...floorBounds(polygons).values()];
    const min = { x: Math.min(...boxes.map((b) => b.minX)), y: Math.min(...boxes.map((b) => b.minY)) };
    const span = {
      x: Math.max(...boxes.map((b) => b.maxX)) - min.x,
      y: Math.max(...boxes.map((b) => b.maxY)) - min.y,
    };
    const point = () => ({ x: min.x + random() * span.x, y: min.y + random() * span.y });
    const pairs = Array.from({ length: 20000 }, () => {
      const a = point();
      // Metà passi corti, come quelli dell'A*.
      const b = random() < 0.5 ? { x: a.x + (random() - 0.5), y: a.y + (random() - 0.5) } : point();
      return [a, b] as const;
    });
    let started = performance.now();
    for (const [a, b] of pairs) segments.push(segmentInsideFloor(a, b, polygons));
    segmentMs += performance.now() - started;
    const cases = Array.from({ length: 60 }, () => {
      const obstacles = Array.from({ length: Math.floor(random() * 8) }, () => {
        const p = point(), z = 2.4 + random() * 0.5;
        return { deviceId: random() < 0.3 ? "a" : undefined, minX: p.x, minY: p.y, minZ: z, maxX: p.x + random(), maxY: p.y + random(), maxZ: z + 0.1 + random() * 0.2 };
      });
      const tubes = Array.from({ length: Math.floor(random() * 3) }, () => {
        const p = point();
        return { radius: 0.1, points: Array.from({ length: 30 }, (_, i) => ({ x: p.x + i * 0.05, y: 2.6, z: p.y })) };
      });
      const low = random() < 0.5;
      return {
        polygons,
        start: { ...point(), elevationM: 2.5 + random() * 0.4 },
        end: { ...point(), elevationM: random() < 0.2 ? undefined : 2.5 + random() * 0.4 },
        spanAt: (p: { x: number }) => [2.4, p.x < min.x + span.x / 2 ? 2.95 : 3.1] as [number, number],
        obstacles,
        tubes,
        radius: 0.1,
        startIds: ["a"],
        lowCost: low ? (z: number) => (z < 2.6 ? 0.5 : 0) : undefined,
      };
    });
    started = performance.now();
    for (const options of cases) routes.push(layeredPath(options));
    routeMs += performance.now() - started;
  }
  writeFileSync(process.argv[3], JSON.stringify({ segments, routes, segmentMs, routeMs }));
}
void main();
