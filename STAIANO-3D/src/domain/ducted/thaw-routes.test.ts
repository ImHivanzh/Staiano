import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { addTerminalPlenum } from "./attached-plenums";
import { frozenDuct } from "./freeze-routes";
import { placeMachineOnPlan } from "./graphic-installation";
import { placeSupplyPlenum } from "./placement";
import { createDuctFromEndpoints, ductRoute } from "./routes";
import { thawStaleRoutes } from "./thaw-routes";

/** Progetto con un flessibile già calcolato e congelato come fa il worker. */
function frozenProject() {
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
  const auto = {
    ...p,
    ducts: p.ducts!.map((duct) => ({
      ...duct,
      routing: "orthogonal" as const,
      waypoints: [],
    })),
  };
  const project = {
    ...auto,
    ducts: auto.ducts!.map((duct) => frozenDuct(auto, duct)),
  };
  expect(project.ducts![0].waypoints.length).toBeGreaterThan(0);
  return project;
}

const frozen = (project: ReturnType<typeof frozenProject>) => {
  const duct = project.ducts![0];
  expect(duct.routing).toBe("manual");
  expect(duct.decisionOrigin).toBe("calculated");
  return duct;
};

it("cambiare il tubo riapre il percorso congelato", () => {
  const project = frozenProject();
  const diameterMm = (frozen(project).diameterMm ?? 100) + 50;
  const next = thawStaleRoutes(project, {
    ...project,
    ducts: project.ducts!.map((duct) => ({ ...duct, diameterMm })),
  });
  expect(next.ducts![0].routing).toBe("orthogonal");
  expect(next.ducts![0].waypoints).toEqual([]);
  expect(next.ducts![0].diameterMm).toBe(diameterMm);
});

it("cambiare la quota del controsoffitto riapre il percorso congelato", () => {
  const project = frozenProject();
  const next = thawStaleRoutes(project, {
    ...project,
    rooms: project.rooms.map((room) => ({ ...room, ceilingHeightM: 2.6 })),
  });
  expect(next.ducts![0].routing).toBe("orthogonal");
});

/** Pilastro alto a metà del tratto più lungo del percorso congelato. */
function routeMiddle(project: ReturnType<typeof frozenProject>) {
  const route = ductRoute(project, frozen(project));
  // Metà del tratto più lungo: lontano dai collari.
  const [a, b] = route
    .slice(1)
    .map((point, i) => [route[i], point] as const)
    .sort(
      ([p1, p2], [p3, p4]) =>
        Math.hypot(p4.x - p3.x, p4.y - p3.y) -
        Math.hypot(p2.x - p1.x, p2.y - p1.y),
    )[0];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

const pillarAt = (
  project: ReturnType<typeof frozenProject>,
  position: { x: number; y: number },
  floorId = project.floors[0].id,
) => ({
  id: "pil1",
  floorId,
  position,
  widthMm: 300,
  depthMm: 300,
  heightMm: 4000,
  rotation: 0,
  locked: false,
});

it("un pilastro nuovo sul tracciato riapre il percorso congelato", () => {
  const project = frozenProject();
  const next = thawStaleRoutes(project, {
    ...project,
    pillars: [pillarAt(project, routeMiddle(project))],
  });
  expect(next.ducts![0].routing).toBe("orthogonal");
});

it("un pilastro tolto dal tracciato riapre il percorso congelato", () => {
  const project = frozenProject();
  const withPillar = {
    ...project,
    pillars: [pillarAt(project, routeMiddle(project))],
  };
  const next = thawStaleRoutes(withPillar, { ...withPillar, pillars: [] });
  expect(next.ducts![0].routing).toBe("orthogonal");
});

it("un pilastro su un altro piano o basso non riapre il percorso", () => {
  const project = frozenProject();
  const changed = {
    ...project,
    pillars: [
      pillarAt(project, routeMiddle(project), "altro-piano"),
      { ...pillarAt(project, routeMiddle(project)), heightMm: 800 },
    ],
  };
  const next = thawStaleRoutes(project, changed);
  expect(next).toBe(changed);
  expect(next.ducts![0].routing).toBe("manual");
});

it("una modifica che non tocca tubo, quote o pilastri lascia il percorso com'è", () => {
  const project = frozenProject();
  const changed = {
    ...project,
    name: "Altro nome",
    pillars: [
      {
        id: "lontano",
        floorId: project.floors[0].id,
        position: { x: 80, y: 80 },
        widthMm: 300,
        depthMm: 300,
        heightMm: 4000,
        rotation: 0,
        locked: false,
      },
    ],
  };
  const next = thawStaleRoutes(project, changed);
  expect(next).toBe(changed);
  expect(next.ducts![0].routing).toBe("manual");
});

it("il percorso tracciato dall'operatore non si riapre mai", () => {
  const project = frozenProject();
  const manual = {
    ...project,
    ducts: project.ducts!.map((duct) => ({
      ...duct,
      decisionOrigin: "manual" as const,
    })),
  };
  const changed = {
    ...manual,
    ducts: manual.ducts!.map((duct) => ({
      ...duct,
      diameterMm: (duct.diameterMm ?? 100) + 50,
    })),
  };
  const next = thawStaleRoutes(manual, changed);
  expect(next).toBe(changed);
});

it("un canale bloccato o rigido non si riapre", () => {
  const project = frozenProject();
  const locked = {
    ...project,
    ducts: project.ducts!.map((duct) => ({
      ...duct,
      locked: true,
      diameterMm: (duct.diameterMm ?? 100) + 50,
    })),
  };
  expect(thawStaleRoutes(project, locked)).toBe(locked);
  const rigid = {
    ...project,
    ducts: project.ducts!.map((duct) => ({
      ...duct,
      kind: "rigid" as const,
      diameterMm: (duct.diameterMm ?? 100) + 50,
    })),
  };
  expect(thawStaleRoutes(project, rigid)).toBe(rigid);
});
