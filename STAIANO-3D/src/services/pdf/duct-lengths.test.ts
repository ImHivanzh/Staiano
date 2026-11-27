import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import {
  connectPlenum,
  insertPlenum,
} from "@/domain/ducted/attached-plenums";
import { placeSupplyPlenum } from "@/domain/ducted/placement";
import { createDuctFromEndpoints } from "@/domain/ducted/routes";
import { flexibleDuctMetersByRoom } from "./duct-lengths";

it("somma i metri stimati di mandata e ripresa per ambiente", () => {
  let project = guidedProjectFixture();
  const systemId = project.hvacSystems[0].id;
  project = placeMachineOnPlan(
    project,
    systemId,
    project.rooms[0].id,
    { x: 3, y: 3 },
  );
  project = addGuidedTerminal(project, 1000);
  project = insertPlenum(
    project,
    project.rooms[0].id,
    project.airTerminals[0].position,
  );
  const plenumId = project.plenums.at(-1)!.id;
  project = connectPlenum(project, plenumId, project.airTerminals[0].id);
  project = placeSupplyPlenum(project, systemId);
  const created = createDuctFromEndpoints(project, plenumId, systemId);
  project = created.project;

  const rows = flexibleDuctMetersByRoom(project);
  expect(rows).toHaveLength(1);
  expect(rows[0].name).toBe(project.rooms[0].name);
  expect(rows[0].supplyM).toBeGreaterThan(0);
  expect(rows[0].returnM).toBe(0);
  expect(rows[0].supplyM + rows[0].returnM).toBeCloseTo(
    rows[0].supplyM,
    6,
  );
});
