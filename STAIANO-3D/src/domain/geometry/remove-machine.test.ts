import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { ensureInstallations } from "../installations";
import { placeMachineOnPlan } from "../ducted/graphic-installation";
import { removeSelection } from "./selection";
import { buildDossier } from "@/services/pdf/dossier";

it("eliminata la macchina canalizzata, l'impianto sparisce dalla distinta", () => {
  let project = ensureInstallations(guidedProjectFixture());
  const system = project.hvacSystems[0];
  project = placeMachineOnPlan(project, system.id, system.roomIds[0], {
    x: 2,
    y: 2,
  });
  const machine = project.hvacSystems[0].indoorUnits[0];
  const hvacRows = (p: typeof project) =>
    buildDossier(p).materials.filter((row) => row.mappingKey.includes(system.id));
  expect(hvacRows(project).length).toBeGreaterThan(0);
  const removed = removeSelection(project, [{ kind: "device", id: machine.id }]);
  expect(removed.hvacSystems).toHaveLength(0);
  expect(hvacRows(removed)).toHaveLength(0);
});
