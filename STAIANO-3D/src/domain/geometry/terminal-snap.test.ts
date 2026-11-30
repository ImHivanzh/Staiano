import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { addRectangle } from "../project";
import { snapTerminalPose } from "./terminal-snap";
import { movePlacedDevice } from "./move-device";
import {
  addTerminalPlenum,
  syncAttachedPlenums,
} from "../ducted/attached-plenums";

const snap = { enabled: true, grid: false, orthogonal: false, angle45: false, parallel: false, stepM: 0.1, toleranceM: 0.15 };

it("lo snap a parete non rigira la bocchetta a soffitto né gli stacchi del plenum", () => {
  let project = addGuidedTerminal(
    guidedProjectFixture(),
    1000,
    "EDLS",
    "ceiling",
  );
  project = addTerminalPlenum(project, project.airTerminals[0].id);
  // Rotazione scelta dall'operatore, diversa da quella della parete.
  const turned = {
    ...project,
    airTerminals: project.airTerminals.map((t) => ({ ...t, rotation: 0.35 })),
  };
  const pose = snapTerminalPose(turned, turned.airTerminals[0].id, {
    x: 8.25,
    y: 3.15,
  }, snap);
  expect(pose.rotation).toBeCloseTo(0.35, 9);
  // Corpo obliquo rispetto al muro: lo snap resta fuori dalla parete con
  // l'ingombro proiettato, senza rigirare la bocchetta.
  const crossed = {
    ...turned,
    airTerminals: turned.airTerminals.map((t) => ({ ...t, rotation: 0 })),
  };
  const posed = snapTerminalPose(
    crossed,
    crossed.airTerminals[0].id,
    { x: 8.25, y: 3.15 },
    snap,
  );
  expect(posed.rotation).toBeCloseTo(0, 9);
  // Metà della faccia lunga (1000 mm) dal filo interno 8,15, non metà spessore.
  expect(posed.position.x).toBeCloseTo(8.15 - 0.5 - 0.02, 2);
  const moved = syncAttachedPlenums(
    movePlacedDevice(turned, turned.airTerminals[0].id, { x: 8.25, y: 3.15 }, snap),
    turned,
  );
  expect(moved.airTerminals[0].rotation).toBeCloseTo(0.35, 9);
  expect(moved.plenums[0].rotation).toBeCloseTo(0.35, 9);
});

it("la bocchetta a parete resta nella stanza di partenza vicino al muro condiviso", () => {
  let project = addGuidedTerminal(guidedProjectFixture(), 500, "EDLS", "wall");
  project = addRectangle(project, project.floors[0].id, {
    width: 5,
    length: 6,
    height: 2.7,
    name: "Camera",
    origin: { x: 8.6, y: 0 },
  });
  const [living, bedroom] = project.rooms;
  const terminal = project.airTerminals.at(-1)!;
  expect(terminal.roomId).toBe(living.id);
  // Cursore fuori dalle stanze, più vicino alla faccia della Camera (x=8,75).
  for (const x of [8.5, 8.6, 8.7]) {
    const pose = snapTerminalPose(project, terminal.id, { x, y: 3 }, snap);
    expect(pose.roomId).toBe(living.id);
    expect(pose.roomId).not.toBe(bedroom.id);
    expect(pose.position.x).toBeLessThan(8.15);
  }
});
