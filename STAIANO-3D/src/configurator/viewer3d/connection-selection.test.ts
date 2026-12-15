import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  addGuidedTerminal,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { connectionSelection } from "./connection-selection";
import type { Project } from "@/schemas/project";

it("pairs a machine and terminal in either order and leaves incomplete selection alone", () => {
  const base = guidedProjectFixture();
  const placed = placeMachineOnPlan(
    base,
    base.hvacSystems[0].id,
    base.rooms[0].id,
    { x: 2, y: 4 },
  );
  const project = addGuidedTerminal(placed, 1000);
  const system = project.hvacSystems[0];
  const machineId = system.indoorUnits[0].id;
  const terminalId = project.airTerminals[0].id;
  const pair = { systemId: system.id, machineId, terminalId };
  expect(connectionSelection(project, machineId, terminalId)).toEqual(pair);
  expect(connectionSelection(project, terminalId, machineId)).toEqual(pair);
  expect(connectionSelection(project, undefined, terminalId)).toBeNull();
  expect(connectionSelection(project, machineId, machineId)).toBeNull();
  expect(connectionSelection(project, terminalId, "unknown")).toBeNull();
});

function withWallControl(project: Project, installationId = "inst-a"): Project {
  const room = project.rooms[0];
  return {
    ...project,
    wallControls: [
      {
        id: "wc-1",
        installationId,
        systemIds: [],
        roomId: room.id,
        floorId: room.floorId,
        wallId: null,
        position: { x: 1, y: 1 },
        rotation: 0,
        widthMm: 120,
        depthMm: 15,
        heightMm: 80,
        elevationM: 1.4,
        on: true,
        mode: "auto" as const,
        setpointC: 21,
        name: "",
        locked: false,
      },
    ],
  };
}

it("pairs wall control and ducted machine in either click order", () => {
  const base = guidedProjectFixture();
  const placed = placeMachineOnPlan(
    base,
    base.hvacSystems[0].id,
    base.rooms[0].id,
    { x: 2, y: 4 },
  );
  const project = withWallControl(placed);
  const system = project.hvacSystems[0];
  const machineId = system.indoorUnits[0].id;
  const expected = {
    systemId: system.id,
    machineId: system.id,
    terminalId: system.id,
    wallControlId: "wc-1",
    wallControlSystemId: system.id,
  };
  expect(connectionSelection(project, "wc-1", machineId)).toEqual(expected);
  expect(connectionSelection(project, machineId, "wc-1")).toEqual(expected);
  expect(connectionSelection(project, "wc-1", system.id)).toEqual(expected);
  expect(connectionSelection(project, "wc-1", "wc-1")).toBeNull();
});

it("wall control and machine of another installation → null", () => {
  const base = guidedProjectFixture();
  const placed = placeMachineOnPlan(
    base,
    base.hvacSystems[0].id,
    base.rooms[0].id,
    { x: 2, y: 4 },
  );
  const other = {
    ...placed.hvacSystems[0],
    id: "other-system",
    installationId: "inst-other",
    indoorUnits: placed.hvacSystems[0].indoorUnits.map((u) => ({
      ...u,
      id: `${u.id}-other`,
    })),
  };
  const project = withWallControl(
    { ...placed, hvacSystems: [...placed.hvacSystems, other] },
    "inst-a",
  );
  expect(
    connectionSelection(project, "wc-1", other.indoorUnits[0].id),
  ).toBeNull();
  expect(connectionSelection(project, "wc-1", "other-system")).toBeNull();
});

function outdoorUnit(id: string) {
  return {
    id,
    floorId: "",
    position: { x: 0, y: 0 },
    rotation: 0,
    widthMm: 800,
    heightMm: 600,
    depthMm: 300,
    elevationM: 0.5,
    locked: false,
  };
}

it("pairs wall control with hydronic system by id and outdoorUnit, either order", () => {
  const base = guidedProjectFixture();
  const hydronic = {
    id: "hydro-1",
    installationId: "inst-a",
    name: "Pompa di calore",
    productId: "pump-1",
    catalogVersion: "1",
    roomIds: [base.rooms[0].id],
    fanCoilIds: [],
    operatingPointIndex: 0,
    outdoorUnit: { ...outdoorUnit("hydro-out-1"), floorId: base.floors[0].id },
  } as unknown as NonNullable<Project["hydronicSystems"]>[number];
  const project = withWallControl(
    { ...base, hydronicSystems: [hydronic] },
    "inst-a",
  );
  const expected = {
    systemId: "hydro-1",
    machineId: "hydro-1",
    terminalId: "hydro-1",
    wallControlId: "wc-1",
    wallControlSystemId: "hydro-1",
  };
  expect(connectionSelection(project, "wc-1", "hydro-1")).toEqual(expected);
  expect(connectionSelection(project, "hydro-1", "wc-1")).toEqual(expected);
  expect(connectionSelection(project, "wc-1", "hydro-out-1")).toEqual(expected);
  expect(connectionSelection(project, "hydro-out-1", "wc-1")).toEqual(expected);
});

it("pairs wall control with HVAC outdoor unit", () => {
  const base = guidedProjectFixture();
  const withOutdoor = {
    ...base.hvacSystems[0],
    outdoorUnit: {
      ...outdoorUnit("hvac-out-1"),
      floorId: base.floors[0].id,
    },
  };
  const project = withWallControl({
    ...base,
    hvacSystems: [withOutdoor],
  });
  const expected = {
    systemId: withOutdoor.id,
    machineId: withOutdoor.id,
    terminalId: withOutdoor.id,
    wallControlId: "wc-1",
    wallControlSystemId: withOutdoor.id,
  };
  expect(connectionSelection(project, "wc-1", "hvac-out-1")).toEqual(expected);
  expect(connectionSelection(project, "hvac-out-1", "wc-1")).toEqual(expected);
});

it("pairs wall control with fan-coil of the ducted air system (not the fan-coil air branch)", () => {
  const base = guidedProjectFixture();
  const fanCoil = {
    ...base.hvacSystems[0].indoorUnits[0],
    id: "fc-1",
    mounting: "ceiling",
    elevationM: 2.4,
    operatingPointIndex: 0,
  } as unknown as NonNullable<Project["fanCoils"]>[number];
  const withFanCoil = { ...base.hvacSystems[0], fanCoilId: "fc-1" };
  const project = withWallControl({
    ...base,
    hvacSystems: [withFanCoil],
    fanCoils: [fanCoil],
  });
  const pair = connectionSelection(project, "wc-1", "fc-1");
  expect(pair).toEqual({
    systemId: withFanCoil.id,
    machineId: withFanCoil.id,
    terminalId: withFanCoil.id,
    wallControlId: "wc-1",
    wallControlSystemId: withFanCoil.id,
  });
  expect(pair).not.toHaveProperty("fanCoilId");
  expect(connectionSelection(project, "fc-1", "wc-1")).toEqual(pair);
});
