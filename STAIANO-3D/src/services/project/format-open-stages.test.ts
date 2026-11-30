import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { connectPlenum, insertPlenum } from "@/domain/ducted/attached-plenums";
import { placeSupplyPlenum } from "@/domain/ducted/placement";
import { parseProject as parseProjectData } from "@/services/project/parse";
import {
  openProjectStaged,
  parseProject,
  type ProjectOpenPhase,
} from "./format";

/** Macchina, bocchetta e plenum: la catena di apertura ha qualcosa da rifare. */
function fixture() {
  let project = guidedProjectFixture();
  project.rooms[0].ceilingHeightM = 2.4;
  project = placeMachineOnPlan(
    project,
    project.hvacSystems[0].id,
    project.rooms[0].id,
    { x: 3, y: 3 },
  );
  project = addGuidedTerminal(project, 2000);
  project = insertPlenum(project, project.rooms[0].id, { x: 2, y: 2 });
  project = connectPlenum(
    project,
    project.plenums[0].id,
    project.airTerminals[0].id,
  );
  return placeSupplyPlenum(project, project.hvacSystems[0].id);
}

it("apertura a fasi produce lo stesso progetto di parseProject", async () => {
  const parsed = parseProjectData(fixture());
  const expected = parseProject(structuredClone(parsed));
  await expect(openProjectStaged(structuredClone(parsed))).resolves.toEqual(
    expected,
  );
});

it("le fasi arrivano nell'ordine della catena di apertura", async () => {
  const parsed = parseProjectData(fixture());
  const phases: ProjectOpenPhase[] = [];
  await openProjectStaged(structuredClone(parsed), (phase) =>
    phases.push(phase),
  );
  expect([...new Set(phases)]).toEqual([
    "muri",
    "macchine",
    "tubi",
    "bocchette",
  ]);
});
