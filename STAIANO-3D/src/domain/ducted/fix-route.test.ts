import { expect, it } from "vitest";
import { validateProject } from "../validation";
import { addTerminalPlenum } from "./attached-plenums";
import { ductScenePaths } from "./collisions";
import { fixDuctRoute } from "./fix-route";
import { placeMachineOnPlan } from "./graphic-installation";
import { placeSupplyPlenum } from "./placement";
import { createDuctFromEndpoints } from "./routes";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";

/** Canale flessibile con un pilastro alto proprio a metà percorso. */
function blockedProject() {
  let p = guidedProjectFixture();
  p.rooms[0].heightM = 4;
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = createDuctFromEndpoints(
    p,
    p.airTerminals[0].id,
    p.hvacSystems[0].id,
  ).project;
  // Il percorso automatico è quello che fixDuctRoute prova a correggere: il
  // pilastro va messo sul suo tratto più lungo, non sul percorso manuale salvato.
  p = {
    ...p,
    ducts: p.ducts!.map((duct) => ({
      ...duct,
      routing: "orthogonal" as const,
      waypoints: [],
    })),
  };
  const path = ductScenePaths(p).find((item) => item.flexible)!;
  // Metà del tratto più lungo, lontano dagli attacchi.
  const [a, b] = path.points
    .slice(1)
    .map((point, i) => [path.points[i], point] as const)
    .sort(
      ([p1, p2], [p3, p4]) =>
        Math.hypot(p4.x - p3.x, p4.y - p3.y) -
        Math.hypot(p2.x - p1.x, p2.y - p1.y),
    )[0];
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  p.pillars = [
    {
      id: "obstacle",
      floorId: path.floorId,
      position: middle,
      widthMm: 300,
      depthMm: 300,
      heightMm: 4000,
      rotation: 0,
      locked: false,
    },
  ];
  return { project: p, ductId: path.id };
}

/** Stessa metrica geometrica di fix-route: niente velocità/portata. */
const GEOMETRIC_CODES = new Set([
  "ductBendRadius",
  "ductCollision",
  "ductConnection",
  "ductEnvelope",
]);

const count = (
  project: ReturnType<typeof blockedProject>["project"],
  id: string,
) =>
  validateProject(project).filter(
    (check) =>
      check.status !== "valid" &&
      check.entityId === id &&
      GEOMETRIC_CODES.has(check.code),
  ).length;

it("fixDuctRoute non peggiora mai e conta i problemi prima e dopo", () => {
  const { project, ductId } = blockedProject();
  expect(count(project, ductId)).toBeGreaterThan(0);
  const fix = fixDuctRoute(project, ductId);
  expect(fix.before).toBe(count(project, ductId));
  expect(fix.after).toBeLessThanOrEqual(fix.before);
  expect(count(fix.project, ductId)).toBe(fix.after);
});

it("la metrica di fixDuctRoute esclude velocità e portata", () => {
  const { project, ductId } = blockedProject();
  project.airTerminals[0].requiredAirflowM3h = 2500;
  project.ducts = project.ducts!.map((duct) =>
    duct.id === ductId
      ? { ...duct, diameterMm: 160, flexibleProductId: "ecoclima-etf10" }
      : duct,
  );
  const checks = validateProject(project);
  expect(
    checks.some(
      (check) =>
        check.code === "ductAirVelocity" &&
        check.entityId === ductId &&
        check.status !== "valid",
    ),
  ).toBe(true);
  const total = checks.filter(
    (check) => check.status !== "valid" && check.entityId === ductId,
  ).length;
  const fix = fixDuctRoute(project, ductId);
  expect(fix.before).toBe(count(project, ductId));
  expect(fix.before).toBeLessThan(total);
});

it("fixDuctRoute rifiuta un canale bloccato", () => {
  const { project, ductId } = blockedProject();
  const locked = {
    ...project,
    ducts: project.ducts!.map((d) =>
      d.id === ductId ? { ...d, locked: true } : d,
    ),
  };
  expect(() => fixDuctRoute(locked, ductId)).toThrow(/Sblocca/);
});
