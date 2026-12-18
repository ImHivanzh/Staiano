import { expect, it } from "vitest";
import { createProject } from "@/domain/project";
import { applyPlanImport } from "./import-plan";

it("tiene l'apertura anche se il muro viene tagliato da un incrocio", () => {
  const project = createProject();
  const wall = (x1: number, y1: number, x2: number, y2: number) => ({
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    thickness: 0.1,
  });
  const result = applyPlanImport(project, project.floors[0].id, {
    walls: [wall(0, 0, 8, 0), wall(3, 0, 3, 4)],
    openings: [{ wallIndex: 0, type: "window", offsetM: 6, widthM: 1.2 }],
    background: null,
    thicknessM: 0.1,
    scaleVerified: true,
    source: {
      filename: "p.png",
      mimeType: "image/png",
      sizeBytes: 1,
      sourceType: "image",
    },
  } as unknown as Parameters<typeof applyPlanImport>[2]);
  expect(result.openings).toHaveLength(1);
  const [opening] = result.openings;
  const host = result.walls.find((w) => w.id === opening.wallId)!;
  expect(host.start.x + opening.offsetM).toBeCloseTo(6, 6);
});
