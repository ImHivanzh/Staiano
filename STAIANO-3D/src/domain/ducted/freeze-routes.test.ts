import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import {
  connectPlenum,
  insertPlenum,
} from "./attached-plenums";
import { placeSupplyPlenum } from "./placement";
import { freezeComputedRoutes, ductsNeedingRoute } from "./freeze-routes";
import { clearManualRoutesForMovedMachines } from "./manual-routes";
import { ductRoute, generateDuctRoutes } from "./routes";

/** Macchina, bocchetta e i due plenum salvati: il canale nasce automatico. */
function fixture() {
  let p = guidedProjectFixture();
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 2000);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  return placeSupplyPlenum(p, p.hvacSystems[0].id);
}

const flexible = (project: Project) =>
  (project.ducts ?? []).filter((duct) => duct.kind === "flexible");

it("congela solo i percorsi validi e la seconda chiamata è un no-op", () => {
  const project = fixture();
  const frozen = freezeComputedRoutes(project);
  for (const duct of flexible(frozen)) {
    expect(duct.routing).toBe("manual");
    expect(duct.waypoints.length).toBeGreaterThan(0);
    expect(duct.decisionOrigin).toBe("calculated");
    // Il percorso memorizzato è quello calcolato: un punto per ogni punto.
    const points = ductRoute(
      project,
      project.ducts!.find((d) => d.id === duct.id)!,
    );
    expect(frozen.ducts!.find((d) => d.id === duct.id)!.waypoints).toEqual(
      points.slice(1, -1),
    );
  }
  expect(freezeComputedRoutes(frozen)).toBe(frozen);
});

it("rigenera i flessibili congelati preservando quelli manuali e bloccati", () => {
  const frozen = freezeComputedRoutes(fixture());
  const duct = flexible(frozen)[0];
  expect(duct.routing).toBe("manual");
  expect(duct.decisionOrigin).toBe("calculated");
  const generated = generateDuctRoutes(frozen, duct.systemId);
  const refreshed = generated.ducts!.find((item) => item.id === duct.id)!;
  expect(refreshed).toMatchObject({
    routing: "orthogonal",
    decisionOrigin: "suggested",
    waypoints: [],
  });

  for (const change of [
    { decisionOrigin: "manual" as const },
    { locked: true },
  ]) {
    const protectedDuct = { ...duct, ...change };
    const project = {
      ...frozen,
      ducts: frozen.ducts!.map((item) =>
        item.id === duct.id ? protectedDuct : item,
      ),
    };
    const next = generateDuctRoutes(project, duct.systemId);
    expect(next.ducts!.find((item) => item.id === duct.id)).toEqual(protectedDuct);
  }
});

it("un canale che tocca un corpo si congela lo stesso", () => {
  const locked = fixture();
  for (const duct of flexible(locked)) duct.locked = true;
  expect(freezeComputedRoutes(locked)).toBe(locked);

  const base = fixture();
  const rigid: Project = {
    ...base,
    ducts: base.ducts!.map((duct) => ({ ...duct, kind: "rigid" as const })),
  };
  expect(freezeComputedRoutes(rigid)).toBe(rigid);

  const blocked = fixture();
  const duct = flexible(blocked)[0];
  const route = ductRoute(blocked, duct);
  const middle = {
    x: (route[0].x + route.at(-1)!.x) / 2,
    y: (route[0].y + route.at(-1)!.y) / 2,
  };
  const project: Project = {
    ...blocked,
    pillars: [
      {
        id: "obstacle",
        floorId: blocked.rooms[0].floorId,
        position: middle,
        widthMm: 4000,
        depthMm: 4000,
        heightMm: 4000,
        rotation: 0,
        locked: false,
      },
    ],
  };
  // La collisione è materia della validazione: il percorso si memorizza comunque.
  for (const item of flexible(freezeComputedRoutes(project))) {
    expect(item.routing).toBe("manual");
    expect(item.waypoints.length).toBeGreaterThan(0);
    expect(item.decisionOrigin).toBe("calculated");
  }
});

it("ductsNeedingRoute elenca i soli flessibili senza percorso", () => {
  const project = fixture();
  expect(ductsNeedingRoute(project)).toEqual(
    flexible(project).map((duct) => duct.id),
  );
  expect(ductsNeedingRoute(freezeComputedRoutes(project))).toEqual([]);
  const locked = fixture();
  for (const duct of flexible(locked)) duct.locked = true;
  expect(ductsNeedingRoute(locked)).toEqual([]);
});

it("spostare la bocchetta riporta il canale del suo sistema ad automatico", () => {
  const before = freezeComputedRoutes(fixture());
  expect(flexible(before).every((duct) => duct.routing === "manual")).toBe(
    true,
  );
  const terminal = before.airTerminals[0];
  const after: Project = {
    ...before,
    airTerminals: before.airTerminals.map((item) =>
      item.id === terminal.id
        ? {
            ...item,
            position: { x: item.position.x + 0.5, y: item.position.y },
          }
        : item,
    ),
  };
  expect(
    flexible(clearManualRoutesForMovedMachines(before, after)).map((duct) => ({
      routing: duct.routing,
      waypoints: duct.waypoints,
    })),
  ).toEqual(
    flexible(before).map(() => ({ routing: "orthogonal", waypoints: [] })),
  );
});

it("spostare una bocchetta di un altro sistema non tocca i canali", () => {
  const before = freezeComputedRoutes(fixture());
  const other: Project = {
    ...before,
    airTerminals: [
      { ...before.airTerminals[0], id: "other", systemId: "other-system" },
    ],
  };
  const moved: Project = {
    ...before,
    airTerminals: [
      ...before.airTerminals,
      { ...other.airTerminals[0], position: { x: 10, y: 10 } },
    ],
  };
  expect(clearManualRoutesForMovedMachines(before, moved)).toBe(moved);
});
