import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { addPillarFromSegment, structuralSnapSegments } from "./pillars";
import { snapTerminalPose } from "./terminal-snap";

const snap = { enabled: true, grid: false, orthogonal: false, angle45: false, parallel: false, stepM: 0.1, toleranceM: 0.15 };

it("la trave disegnata da un segmento ha lunghezza e sezione del segmento", () => {
  const project = guidedProjectFixture();
  const next = addPillarFromSegment(
    project,
    project.floors[0].id,
    "beam",
    { x: 3, y: 2 },
    { x: 5, y: 2 },
    300,
  );
  const beam = next.pillars!.at(-1)!;
  expect(beam).toMatchObject({
    kind: "beam",
    widthMm: 2000,
    depthMm: 300,
    position: { x: 4, y: 2 },
    rotation: 0,
  });
  // Quattro facce + l'asse della trave (estremi e linea d'asse attirano come un muro).
  const segments = structuralSnapSegments(next, project.floors[0].id);
  expect(segments).toHaveLength(5);
  expect(segments[4]).toMatchObject({
    start: { x: 3, y: 2 },
    end: { x: 5, y: 2 },
    thickness: 0.3,
  });
  expect(() =>
    addPillarFromSegment(project, project.floors[0].id, "beam", { x: 0, y: 0 }, { x: 11, y: 0 }, 300),
  ).toThrow();
});

it("la bocchetta a parete fa snap sulla faccia della trave come su un muro", () => {
  let project = addGuidedTerminal(guidedProjectFixture(), 500, "EDLS", "wall");
  project = addPillarFromSegment(
    project,
    project.floors[0].id,
    "beam",
    { x: 3, y: 2 },
    { x: 5, y: 2 },
    300,
  );
  const terminal = project.airTerminals.at(-1)!;
  const pose = snapTerminalPose(project, terminal.id, { x: 4, y: 2.5 }, snap);
  // Faccia sud della trave a y = 2,15: la bocchetta sta fuori dal volume.
  expect(pose.label).toContain("Trave");
  expect(pose.position.y).toBeGreaterThan(2.15);
  expect(pose.position.y).toBeLessThan(2.5);
  expect(pose.position.x).toBeCloseTo(4, 1);
  expect(pose.wallId).toBeNull();
});
