import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { connectPlenum, insertPlenum } from "@/domain/ducted/attached-plenums";
import { placeSupplyPlenum } from "@/domain/ducted/placement";
import { freezeComputedRoutes } from "@/domain/ducted/freeze-routes";
import { decodeProject, encodeProject } from "./format";

/** Due flessibili: uno congelato dal calcolo, uno tracciato dall'operatore. */
function fixture(): Project {
  let p = guidedProjectFixture();
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 2000);
  p = addGuidedTerminal(p, 2000);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = insertPlenum(p, p.rooms[0].id, { x: 6, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  p = connectPlenum(p, p.plenums[1].id, p.airTerminals[1].id);
  p = freezeComputedRoutes(placeSupplyPlenum(p, p.hvacSystems[0].id));
  const operator = p.ducts!.at(-1)!;
  return {
    ...p,
    ducts: p.ducts!.map((duct) =>
      duct.id === operator.id
        ? {
            ...duct,
            decisionOrigin: "manual" as const,
            waypoints: [
              { x: 4, y: 3.5, elevationM: 2.4 },
              { x: 5, y: 3.2, elevationM: 2.4 },
            ],
          }
        : duct,
    ),
  };
}

it("esportazione e riapertura restituiscono gli stessi percorsi", () => {
  const project = fixture();
  const calculated = project.ducts!.filter(
    (duct) => duct.decisionOrigin === "calculated",
  );
  const operator = project.ducts!.filter(
    (duct) => duct.decisionOrigin === "manual",
  );
  expect(calculated.length).toBeGreaterThan(0);
  expect(operator.length).toBeGreaterThan(0);
  const routes = (p: Project) =>
    (p.ducts ?? []).map(({ id, routing, decisionOrigin, waypoints }) => ({
      id,
      routing,
      decisionOrigin,
      waypoints,
    }));
  expect(
    JSON.parse(JSON.stringify(routes(decodeProject(encodeProject(project))))),
  ).toEqual(JSON.parse(JSON.stringify(routes(project))));
});
