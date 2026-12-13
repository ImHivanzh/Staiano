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
import { drywallGeometries } from "../geometry/drywall";
import { pointInPolygon } from "../geometry/primitives";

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

it("ridimensionare il plenum riapre il percorso congelato", () => {
  const project = frozenProject();
  const plenumId = frozen(project).plenumId;
  const next = thawStaleRoutes(project, {
    ...project,
    plenums: project.plenums.map((plenum) =>
      plenum.id === plenumId
        ? { ...plenum, widthMm: plenum.widthMm + 50 }
        : plenum,
    ),
  });
  expect(next.ducts![0].routing).toBe("orthogonal");
});

it("riordinare gli stacchi del plenum riapre il percorso congelato", () => {
  const project = frozenProject();
  const plenumId = frozen(project).plenumId;
  const next = thawStaleRoutes(project, {
    ...project,
    plenums: project.plenums.map((plenum) =>
      plenum.id === plenumId ? { ...plenum, portOrder: ["terminale"] } : plenum,
    ),
  });
  expect(next.ducts![0].routing).toBe("orthogonal");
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

/** Controparete orizzontale centrata nel punto dato. */
const drywallAt = (
  project: ReturnType<typeof frozenProject>,
  middle: { x: number; y: number },
  withDrywall = true,
) => ({
  id: "wall-added",
  floorId: project.floors[0].id,
  start: { x: middle.x - 1, y: middle.y },
  end: { x: middle.x + 1, y: middle.y },
  thickness: 0.2,
  type: "INTERNO" as const,
  height: null,
  locked: false,
  ...(withDrywall
    ? { drywall: { roomId: project.rooms[0].id, offsetM: 0.6 } }
    : {}),
});

it("una controparete nuova sul tracciato riapre il percorso congelato", () => {
  const project = frozenProject();
  const next = thawStaleRoutes(project, {
    ...project,
    walls: [...project.walls, drywallAt(project, routeMiddle(project))],
  });
  expect(next.ducts![0].routing).toBe("orthogonal");
});

it("una controparete lontana dal tracciato non riapre il percorso", () => {
  const project = frozenProject();
  const changed = {
    ...project,
    walls: [...project.walls, drywallAt(project, { x: 80, y: 80 })],
  };
  const next = thawStaleRoutes(project, changed);
  expect(next).toBe(changed);
  expect(next.ducts![0].routing).toBe("manual");
});

it("aggiungere la controparete a un muro sul tracciato riapre il percorso", () => {
  const project = frozenProject();
  const plain = drywallAt(project, routeMiddle(project), false);
  const withWall = { ...project, walls: [...project.walls, plain] };
  const changed = {
    ...withWall,
    walls: withWall.walls.map((wall) =>
      wall.id === plain.id
        ? { ...wall, drywall: { roomId: project.rooms[0].id, offsetM: 0.6 } }
        : wall,
    ),
  };
  const next = thawStaleRoutes(withWall, changed);
  expect(next.ducts![0].routing).toBe("orthogonal");
});

it("ridurre la controparete riapre il percorso profondo oltre il rettangolo del muro", () => {
  const project = frozenProject();
  const room = project.rooms[0];
  // Muro reale della stanza (bordo orizzontale del rettangolo): solo i muri
  // agganciati al contorno producono una cavità via drywallGeometry.
  const wall = project.walls.find(
    (item) =>
      room.wallIds.includes(item.id) &&
      Math.abs(item.start.y - item.end.y) < 1e-9 &&
      Math.abs(item.end.x - item.start.x) > 4,
  )!;
  expect(wall, "muro orizzontale della stanza").toBeDefined();
  const withOffset = (offsetM: number) => ({
    ...project,
    walls: project.walls.map((item) =>
      item.id === wall.id
        ? { ...item, drywall: { roomId: room.id, offsetM } }
        : item,
    ),
  });
  const before0 = withOffset(0.8);
  const beforeWall = before0.walls.find((item) => item.id === wall.id)!;
  const cavity = drywallGeometries(before0, beforeWall)[0];
  expect(cavity, "cavità del muro orizzontale").toBeDefined();
  // Centro della cavità: profondo 0,4 m dal filo del muro, oltre il
  // rettangolo (metà spessore) più il raggio del tubo.
  const center = cavity.polygon.reduce(
    (sum, point) => ({ x: sum.x + point.x / 4, y: sum.y + point.y / 4 }),
    { x: 0, y: 0 },
  );
  const along = {
    x: (wall.end.x - wall.start.x) / Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y),
    y: (wall.end.y - wall.start.y) / Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y),
  };
  const depth =
    Math.abs(
      (center.x - wall.start.x) * along.y - (center.y - wall.start.y) * along.x,
    );
  expect(depth).toBeGreaterThan(wall.thickness / 2 + 0.15);
  const waypoints = [-1, 1].map((step) => ({
    x: center.x + along.x * step,
    y: center.y + along.y * step,
    elevationM: 2.5,
  }));
  for (const point of waypoints)
    expect(pointInPolygon(point, cavity.polygon)).toBe(true);
  // Senza bocchette ductRoute è vuota e il piano del thaw sono i waypoint.
  const withPlan = (offsetM: number) => ({
    ...withOffset(offsetM),
    airTerminals: [],
    ducts: project.ducts!.map((duct) => ({ ...duct, waypoints })),
  });
  const next = thawStaleRoutes(withPlan(0.8), withPlan(0.1));
  expect(next.ducts![0].routing).toBe("orthogonal");
});

it("spostare un muro via dal tracciato riapre il percorso (vecchia impronta)", () => {
  const project = frozenProject();
  const plain = drywallAt(project, routeMiddle(project), false);
  const withWall = { ...project, walls: [...project.walls, plain] };
  const movedWall = {
    ...plain,
    start: { x: plain.start.x + 20, y: plain.start.y + 20 },
    end: { x: plain.end.x + 20, y: plain.end.y + 20 },
  };
  const changed = {
    ...withWall,
    walls: withWall.walls.map((item) =>
      item.id === plain.id ? movedWall : item,
    ),
  };
  const next = thawStaleRoutes(withWall, changed);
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
