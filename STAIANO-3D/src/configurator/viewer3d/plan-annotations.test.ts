import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { deviceCodes } from "@/services/export/device-codes";
import { planAnnotations } from "./plan-annotations";

function fixture() {
  const p = guidedProjectFixture();
  return addGuidedTerminal(
    placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 }),
    6000,
  );
}

it("riporta nel 3D quote dei muri, codici, stato e portate della pianta", () => {
  const project = fixture();
  const floorId = project.floors[0].id;
  const codes = deviceCodes(project);
  const items = planAnnotations(project, floorId, codes);
  const terminal = project.airTerminals[0];
  const machine = project.hvacSystems[0].indoorUnits[0];

  expect(items.filter((item) => item.kind === "wall")).toHaveLength(
    project.walls.filter((wall) => wall.floorId === floorId).length,
  );
  const placed = items.find((item) => item.id === terminal.id)!;
  expect(placed.at).toEqual([
    terminal.position.x,
    terminal.elevationM,
    terminal.position.y,
  ]);
  expect(placed.text).toContain(codes.get(terminal.id));
  const ducted = items.find((item) => item.id === machine.id)!;
  expect(ducted.lines).toHaveLength(4);
  expect(ducted.lines![0]).toMatch(/^Mandata: /);
  expect(ducted.lines![1]).toMatch(/^Da coprire: /);
  // Bocchette in eccesso: compare il pallino «da aggiornare».
  expect(placed.alert).toMatch(/Eccesso|Mancano/);
});

it("non riporta apparecchi di un altro piano", () => {
  const project = fixture();
  expect(planAnnotations(project, "altro-piano", deviceCodes(project))).toEqual(
    [],
  );
});
