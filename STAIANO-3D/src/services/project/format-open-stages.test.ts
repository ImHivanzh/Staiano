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

it("l'apertura scarta un percorso manuale stantio che collide", async () => {
  const project = fixture();
  const stale = {
    ...project.ducts![0],
    routing: "manual" as const,
    decisionOrigin: "manual" as const,
    // Waypoint fuori dalla stanza: il tubo attraversa il muro.
    waypoints: [{ x: -3, y: -3, elevationM: 2.6 }],
  };
  const input = parseProjectData({
    ...project,
    ducts: project.ducts!.map((duct) =>
      duct.id === stale.id ? stale : duct,
    ),
  });
  const opened = await openProjectStaged(structuredClone(input));
  const duct = opened.ducts!.find((item) => item.id === stale.id)!;
  expect(duct.routing).toBe("orthogonal");
  expect(duct.waypoints).toEqual([]);
  // Idempotente: una seconda apertura non cambia altro.
  const again = await openProjectStaged(structuredClone(opened));
  expect(again.ducts!.find((item) => item.id === stale.id)).toEqual(duct);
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
