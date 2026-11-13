import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { addRectangle } from "../project";
import { snapTerminalPose } from "./terminal-snap";

const snap = { enabled: true, grid: false, orthogonal: false, angle45: false, parallel: false, stepM: 0.1, toleranceM: 0.15 };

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
