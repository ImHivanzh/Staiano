import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import { ductedMachineElevationM } from "./machine";

it("la quota scelta sulla macchina vince su quella derivata", () => {
  let project = guidedProjectFixture();
  project = placeMachineOnPlan(
    project,
    project.hvacSystems[0].id,
    project.rooms[0].id,
    { x: 3, y: 3 },
  );
  const system = project.hvacSystems[0];
  const room = project.rooms.find((r) => r.id === system.indoorUnits[0].roomId)!;
  const unit = system.indoorUnits[0];
  expect(ductedMachineElevationM(project, system, unit)).toBeCloseTo(
    room.heightM - unit.heightMm / 2000 - 0.05,
    9,
  );

  const lifted = { ...unit, elevationOverrideM: 3.4 };
  const next = {
    ...project,
    hvacSystems: [{ ...system, indoorUnits: [lifted] }],
  };
  expect(
    ductedMachineElevationM(next, next.hvacSystems[0], lifted),
  ).toBeCloseTo(3.4, 9);
});
