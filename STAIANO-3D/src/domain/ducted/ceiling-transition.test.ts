import { expect, it } from "vitest";
import { addAdjacentRoom } from "@/domain/project";
import { addGuidedTerminal, guidedProjectFixture } from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import { movePlacedDevice } from "../geometry/move-device";
import { placeSupplyPlenum } from "./placement";
import { addTerminalPlenum } from "./attached-plenums";
import { createDuctFromEndpoints } from "./routes";
import { ductScenePaths, findDuctCollisions } from "./collisions";

it("attraversa il muro sopra il controsoffitto più alto senza collisioni", () => {
  let project = guidedProjectFixture();
  project.rooms[0].heightM = 3;
  project.rooms[0].ceilingHeightM = 2.4;
  const east = project.walls.find(
    (wall) =>
      Math.abs(wall.start.x - 8.3) < 1e-6 &&
      Math.abs(wall.end.x - 8.3) < 1e-6,
  )!;
  project = addAdjacentRoom(project, east.id, 6, "Salone", 3.2);
  const salone = project.rooms.find((room) => room.name === "Salone")!;
  salone.ceilingHeightM = 2.7;
  project = placeMachineOnPlan(
    project,
    project.hvacSystems[0].id,
    project.rooms[0].id,
    { x: 3, y: 3 },
  );
  project = addGuidedTerminal(project, 1000);
  const terminal = project.airTerminals[0];
  project = movePlacedDevice(project, terminal.id, { x: 11, y: 3 });
  project = {
    ...project,
    airTerminals: project.airTerminals.map((item) =>
      item.id === terminal.id ? { ...item, roomId: salone.id } : item,
    ),
  };
  project = placeSupplyPlenum(project, project.hvacSystems[0].id);
  project = addTerminalPlenum(project, terminal.id);
  project = createDuctFromEndpoints(
    project,
    terminal.id,
    project.hvacSystems[0].id,
  ).project;
  const paths = ductScenePaths(project);
  expect(paths.filter((path) => path.flexible)).toHaveLength(1);
  expect(
    [...findDuctCollisions(project, paths).values()].map(
      (collision) => collision.message,
    ),
  ).toEqual([]);
});
