import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { updateRoom } from "../project";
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

it("la macchina a soffitto con quota fissa segue il controsoffitto, quella a parete no", () => {
  let project = guidedProjectFixture();
  const room = project.rooms[0];
  project = updateRoom(project, room.id, {
    heightM: 3,
    ceilingHeightM: 2.8,
  });
  project = placeMachineOnPlan(
    project,
    project.hvacSystems[0].id,
    room.id,
    { x: 3, y: 3 },
  );
  project = {
    ...project,
    hvacSystems: project.hvacSystems.map((system) => ({
      ...system,
      indoorUnits: system.indoorUnits.map((unit) => ({
        ...unit,
        elevationOverrideM: 2.9,
      })),
    })),
  };
  project = updateRoom(project, room.id, {
    heightM: 3,
    ceilingHeightM: 2.4,
  });
  expect(
    project.hvacSystems[0].indoorUnits[0].elevationOverrideM,
  ).toBeCloseTo(2.5, 9);
  // Quota a parete: il controsoffitto non la governa.
  project = {
    ...project,
    hvacSystems: project.hvacSystems.map((system) => ({
      ...system,
      indoorUnits: system.indoorUnits.map((unit) => ({
        ...unit,
        mounting: "wall" as const,
      })),
    })),
  };
  project = updateRoom(project, room.id, {
    heightM: 3,
    ceilingHeightM: 2.1,
  });
  expect(
    project.hvacSystems[0].indoorUnits[0].elevationOverrideM,
  ).toBeCloseTo(2.5, 9);
});
