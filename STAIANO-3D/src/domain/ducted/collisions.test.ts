import { expect, it } from "vitest";
import { addRectangle, createProject } from "../project";
import {
  findDuctCollisions,
  findDuctSqueezes,
  ductScenePaths,
  type DuctScenePath,
} from "./collisions";
import type { Project } from "@/schemas/project";
import {
  addTerminalPlenum,
  insertPlenum,
  syncAttachedPlenums,
  trapezoidalNeckForTerminal,
} from "./attached-plenums";
import { validateProject } from "../validation";
import { placeMachineOnPlan } from "./graphic-installation";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { createDuctFromEndpoints, ductPathHits, ductRoute } from "./routes";
import { flexibleDuctCurve } from "./flexible-curve";
import { ceilingSurfaces, segmentHitsCeilingSurface } from "./ceiling-surfaces";
import { Vector3 } from "three";
import { placeSupplyPlenum } from "./placement";
import { drywallGeometry } from "../geometry/drywall";
import { ceilingBandPolygon, roofHeightAt } from "../geometry/ceilings";
import { roomWallSpan } from "../geometry/placement";
import { bodies, segmentBodyDistance } from "./duct-bodies";
import { flexibleDuctOuterRadiusM } from "@/domain/catalogs/flexible-ducts";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";

function fixture() {
  const p = createProject();
  const room = addRectangle(p, p.floors[0].id, {
    width: 12,
    length: 10,
    height: 4,
    name: "Locale",
  });
  // I test qui sotto descrivono un locale senza controsoffitto: il predefinito
  // del nuovo progetto (2,7 m) creerebbe una superficie in più.
  room.rooms[0].ceilingHeightM = null;
  return room;
}
const point = (x: number, y: number, elevationM = 2) => ({ x, y, elevationM });

it("places outdoor collision bodies around their saved centre elevation, like the 3D mesh", () => {
  const p = fixture();
  p.hvacSystems = [
    {
      id: "system",
      manufacturer: "Daikin",
      productId: "outdoor-test",
      roomIds: [],
      capacityW: null,
      airflowM3h: null,
      catalogVersion: "test",
      compatibilityStatus: "unverifiable",
      linearPlan: null,
      outdoorUnit: {
        id: "outdoor",
        floorId: p.floors[0].id,
        position: { x: -2, y: 3 },
        rotation: 0,
        widthMm: 1000,
        heightMm: 1200,
        depthMm: 400,
        elevationM: 2,
        mounting: "brackets",
        locked: false,
      },
      indoorUnits: [],
      type: "split",
    },
  ];
  const body = bodies(p, new Set([p.floors[0].id]), new Map()).find(
    (body) => body.deviceId === "outdoor",
  )!;
  expect(body.minZ).toBeCloseTo(1.4);
  expect(body.maxZ).toBeCloseTo(2.6);
  expect(body.center.y).toBe(2);
});
function hose(
  p: Project,
  id = "hose",
  points = [point(1, 2), point(9, 2)],
): DuctScenePath {
  return {
    id,
    entityId: id,
    floorId: p.floors[0].id,
    terminalId: null,
    points,
    flexible: true,
    diameterMm: 200,
    radiusM: 0.1,
    startIds: [],
    endIds: [],
  };
}

it("permette a un flessibile di passare sopra un altro tubo", () => {
  const p = fixture();
  const across = hose(p, "across", [point(1, 2, 2.5), point(9, 2, 2.5)]);
  // Stesso incrocio in pianta ma a 25 cm più in alto: i due assi non si
  // compenetrano (somma dei raggi 20 cm) e la collisione non esiste.
  const above = hose(p, "above", [point(5, 0.5, 2.75), point(5, 3.5, 2.75)]);
  expect(findDuctCollisions(p, [across, above]).size).toBe(0);
  const sameLevel = {
    ...above,
    points: above.points.map((item) => ({ ...item, elevationM: 2.5 })),
  };
  expect(findDuctCollisions(p, [across, sameLevel]).size).toBeGreaterThan(0);
});

it("il cavedio del finto pilastro apre il controsoffitto fino alla sua impronta", () => {
  const lower = fixture();
  lower.rooms[0].ceilingHeightM = 2.7;
  lower.pillars = [
    {
      id: "casing",
      floorId: lower.floors[0].id,
      kind: "drywall",
      position: { x: 6, y: 5 },
      rotation: 0,
      widthMm: 600,
      depthMm: 500,
      heightMm: 2700,
      locked: false,
    },
  ];
  const camera = (p: Project) =>
    ceilingSurfaces(p, p.floors[0].id).find(
      (surface) => surface.deviceId === `ceiling:${p.rooms[0].id}`,
    )!;
  // Il pannello non c'è più dentro il pilastro: il tubo può scendere dal vuoto.
  const through = new Vector3(6, 2.7, 5);
  const covers = (surface: ReturnType<typeof camera>, point: Vector3) =>
    surface.triangles.some((facet) => facet.triangle.containsPoint(point));
  expect(covers(camera(lower), through)).toBe(false);
  const inside = hose(lower, "inside", [point(6, 5, 3), point(6, 5, 1)]);
  expect(findDuctCollisions(lower, [inside]).size).toBe(0);
  // Pilastro che non arriva al controsoffitto: il pannello resta continuo.
  const short = {
    ...lower,
    pillars: lower.pillars.map((pillar) => ({ ...pillar, heightMm: 2000 })),
  };
  expect(covers(camera(short), through)).toBe(true);
  expect(findDuctCollisions(short, [inside]).get(inside.id)?.withIds).toContain(
    `ceiling:${short.rooms[0].id}`,
  );
});

/** Bocchetta a soffitto EGA6 1000×300 al centro della stanza fixture (6, 5). */
function ceilingTerminalAt(p: Project, elevationM: number) {
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EGA6")!
    .variants.find((v) => v.widthMm === 1000 && v.heightMm === 300)!;
  return {
    id: "ceiling-terminal",
    roomId: p.rooms[0].id,
    floorId: p.floors[0].id,
    family: "EGA6",
    catalogVersion: airTerminalCatalog.version,
    productId: variant.id,
    mounting: "ceiling",
    shape: "rectangle",
    elevationM,
    rotation: 0,
    position: { x: 6, y: 5 },
    widthMm: 1000,
    heightMm: 300,
    depthMm: null,
    legacyUnverified: false,
    operatingPointIndex: 0,
    pointIndex: 0,
    unitIndex: 0,
  } as unknown as Project["airTerminals"][number];
}

const surfaceCovers = (
  surface: ReturnType<typeof ceilingSurfaces>[number],
  point: Vector3,
) => surface.triangles.some((facet) => facet.triangle.containsPoint(point));

it("superficie senza misure: il foro terminale è scoperto e il flessibile passa nel foro", () => {
  const p = fixture();
  p.airTerminals = [ceilingTerminalAt(p, p.rooms[0].heightM)];
  const shell = ceilingSurfaces(p, p.floors[0].id).find(
    (surface) => surface.deviceId === `roof:${p.rooms[0].id}`,
  )!;
  // Centro del foro a quota solaio scoperto, piano fuori foro coperto.
  expect(surfaceCovers(shell, new Vector3(6, p.rooms[0].heightM, 5))).toBe(false);
  expect(surfaceCovers(shell, new Vector3(6, p.rooms[0].heightM, 2))).toBe(true);
  // Il segmento attraverso il foro non tocca la superficie (il controllo
  // punto-per-punto sul tetto in findDuctCollisions resta com'è: un punto
  // sopra il solaio a heightM è sempre segnalato, foro o no).
  expect(
    segmentHitsCeilingSurface(
      new Vector3(6, p.rooms[0].heightM + 0.5, 5),
      new Vector3(6, p.rooms[0].heightM - 0.5, 5),
      0.1,
      shell,
    ),
  ).toBe(false);
});

it("superficie misurata: il foro terminale è scoperto e il flessibile passa nel foro", () => {
  const p = fixture();
  p.rooms[0].ceilingHeightM = 2.7;
  p.airTerminals = [ceilingTerminalAt(p, 2.7)];
  const ceiling = ceilingSurfaces(p, p.floors[0].id).find(
    (surface) => surface.deviceId === `ceiling:${p.rooms[0].id}`,
  )!;
  expect(surfaceCovers(ceiling, new Vector3(6, 2.7, 5))).toBe(false);
  expect(surfaceCovers(ceiling, new Vector3(6, 2.7, 2))).toBe(true);
  const through = hose(p, "through-hole", [point(6, 5, 3.2), point(6, 5, 2.2)]);
  expect(findDuctCollisions(p, [through]).size).toBe(0);
});

it("l'hint sul cavedio usa il punto del pannello, non il primo corpo colpito ~1,3 m prima", () => {
  // Gemello del caso S.P.: il flessibile Ø248 colpisce prima un ostacolo a
  // nord-ovest, poi scende in diagonale e morde il pannello sud del cavedio.
  // value.point è il primo impatto; l'hint «allarga di X» deve venire dal
  // punto sul pannello (o essere generico), mai dalla distanza dall'ostacolo.
  let p = fixture();
  p.rooms[0].ceilingHeightM = 2.5;
  p.rooms[0].heightM = 3.5;
  p = insertPlenum(p, p.rooms[0].id, { x: 6, y: 5 });
  const plenum = p.plenums.at(-1)!;
  Object.assign(plenum, { elevationM: 0.2, status: "manual" as const });
  p.pillars = [
    {
      id: "obstacle",
      floorId: p.floors[0].id,
      kind: "pillar",
      position: { x: 4.3, y: 5.05 },
      rotation: 0,
      widthMm: 400,
      depthMm: 400,
      heightMm: 3500,
      locked: false,
    },
    {
      id: "casing",
      floorId: p.floors[0].id,
      kind: "drywall",
      position: { x: 6, y: 5 },
      rotation: 0,
      widthMm: 1153,
      depthMm: 450,
      heightMm: 2500,
      locked: false,
    },
  ];
  const path = hose(p, "hose", [
    point(3.2, 5.3, 2.67),
    point(5.6, 4.72, 2.67),
    point(5.9, 4.7, 2.35),
    point(6, 4.95, 1.6),
    point(6, 5, 0.8),
    point(6, 5, 0.46),
  ]);
  path.diameterMm = 248;
  path.radiusM = 0.149;
  path.endIds = [plenum.id];
  path.entityId = path.id;
  path.duct = {
    id: path.id,
    systemId: "system",
    plenumId: plenum.id,
    terminalId: null,
    branchId: `${plenum.id}:1`,
    kind: "flexible",
    shape: "circle",
    widthMm: null,
    heightMm: null,
    diameterMm: 248,
    routing: "manual",
    waypoints: [],
    decisionOrigin: "calculated",
    locked: false,
  };
  const collision = findDuctCollisions(p, [path]).get(path.id)!;
  expect(collision).toBeDefined();
  expect(collision.withIds).toContain("obstacle");
  expect(collision.withIds).toContain("casing");
  const widen = /allarga il finto pilastro di circa (\d+) mm/.exec(
    collision.message,
  );
  expect(widen !== null && Number(widen[1]) <= 300).toBe(true);
});

it("attraversamento lontano dall'impronta: hint generico, nessun millimetrico inventato", () => {
  // Gemello del caso sopra, ma la diagonale scende ~0,4 m a sud-ovest del
  // cavedio: il punto d'impatto col controsoffitto è lontano dal bordo del
  // foro, quindi l'avviso non quantifica un allargamento senza senso.
  let p = fixture();
  p.rooms[0].ceilingHeightM = 2.5;
  p.rooms[0].heightM = 3.5;
  p = insertPlenum(p, p.rooms[0].id, { x: 6, y: 5 });
  const plenum = p.plenums.at(-1)!;
  Object.assign(plenum, { elevationM: 0.2, status: "manual" as const });
  p.pillars = [
    {
      id: "obstacle",
      floorId: p.floors[0].id,
      kind: "pillar",
      position: { x: 4.3, y: 5.05 },
      rotation: 0,
      widthMm: 400,
      depthMm: 400,
      heightMm: 3500,
      locked: false,
    },
    {
      id: "casing",
      floorId: p.floors[0].id,
      kind: "drywall",
      position: { x: 6, y: 5 },
      rotation: 0,
      widthMm: 1153,
      depthMm: 450,
      heightMm: 2500,
      locked: false,
    },
  ];
  const path = hose(p, "hose", [
    point(3.2, 5.3, 2.67),
    point(5.6, 4.72, 2.67),
    point(4.9, 4.15, 1.9),
    point(4.9, 4, 0.46),
  ]);
  path.diameterMm = 248;
  path.radiusM = 0.149;
  path.endIds = [plenum.id];
  path.entityId = path.id;
  path.duct = {
    id: path.id,
    systemId: "system",
    plenumId: plenum.id,
    terminalId: null,
    branchId: `${plenum.id}:1`,
    kind: "flexible",
    shape: "circle",
    widthMm: null,
    heightMm: null,
    diameterMm: 248,
    routing: "manual",
    waypoints: [],
    decisionOrigin: "calculated",
    locked: false,
  };
  const collision = findDuctCollisions(p, [path]).get(path.id)!;
  expect(collision).toBeDefined();
  expect(collision.withIds).toContain("obstacle");
  expect(collision.message).toMatch(/sposta il percorso/i);
  expect(collision.message).not.toMatch(/allarga[^.]*\d+\s*mm/);
  expect(collision.message).not.toMatch(/circa \d+ mm verso/);
});

it("il flessibile attraversa il vuoto del finto pilastro ma non i suoi pannelli", () => {
  const p = fixture();
  p.pillars = [
    {
      id: "casing",
      floorId: p.floors[0].id,
      kind: "drywall",
      position: { x: 6, y: 5 },
      rotation: 0,
      widthMm: 600,
      depthMm: 600,
      heightMm: 2400,
      locked: false,
    },
  ];
  const through = hose(p, "through", [point(5, 5, 1.5), point(7, 5, 1.5)]);
  expect(findDuctCollisions(p, [through]).get(through.id)?.withIds).toContain(
    "casing",
  );
  const inside = hose(p, "inside", [point(5.9, 5, 1.5), point(6.1, 5, 1.5)]);
  expect(findDuctCollisions(p, [inside]).size).toBe(0);
});

it("il flessibile attraversa il cavo della falsa trave ma non i suoi pannelli", () => {
  const p = fixture();
  p.rooms[0].ceilingHeightM = 2.6;
  p.pillars = [
    {
      id: "hollow",
      floorId: p.floors[0].id,
      kind: "beam",
      hollow: true,
      position: { x: 6, y: 5 },
      rotation: 0,
      widthMm: 4000,
      depthMm: 300,
      heightMm: 300,
      locked: false,
    },
  ];
  // Sul soffitto la trave pende da 2,3 a 2,6 m: a mezza altezza il centro è vuoto.
  const along = hose(p, "along", [point(4.5, 5, 2.45), point(7.5, 5, 2.45)]);
  expect(findDuctCollisions(p, [along]).size).toBe(0);
  // Un fianco sì: il flessibile attraversa il pannello laterale.
  const side = hose(p, "side", [point(6, 4.5, 2.45), point(6, 5.5, 2.45)]);
  expect(findDuctCollisions(p, [side]).get(side.id)?.withIds).toContain(
    "hollow",
  );
  // Il fondo è aperto: da sotto si passa, senza toccare la trave.
  const below = hose(p, "below", [point(5.6, 5, 2.2), point(6.4, 5, 2.35)]);
  expect(findDuctCollisions(p, [below]).size).toBe(0);
});

it("keeps an unobstructed hose clear and checks its full radius against a thin rotated pillar", () => {
  const p = fixture(),
    path = hose(p);
  expect(findDuctCollisions(p, [path]).size).toBe(0);
  p.pillars = [
    {
      id: "pillar",
      floorId: p.floors[0].id,
      position: { x: 5.013, y: 2.07 },
      widthMm: 20,
      depthMm: 20,
      heightMm: 4000,
      rotation: Math.PI / 4,
      locked: false,
    },
  ];
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    "pillar",
  );
  p.pillars[0].position.y = 2.2;
  expect(findDuctCollisions(p, [path]).size).toBe(0);
  p.pillars[0].position.y = 2.07;
  p.pillars[0].heightMm = 1000;
  expect(findDuctCollisions(p, [path]).size).toBe(0);
  p.pillars[0].heightMm = 4000;
  p.pillars[0].floorId = "other-floor";
  expect(findDuctCollisions(p, [path]).size).toBe(0);
});

it("still checks obstacles along a flexible route whose bend radius is invalid", () => {
  const p = fixture(),
    path = hose(p, "tight-hose", [point(1, 2), point(1.1, 2), point(1.1, 2.1)]);
  p.pillars = [
    {
      id: "pillar",
      floorId: p.floors[0].id,
      position: { x: 1.1, y: 2.05 },
      widthMm: 100,
      depthMm: 100,
      heightMm: 4000,
      rotation: 0,
      locked: false,
    },
  ];
  expect(flexibleDuctCurve(path.points, path.diameterMm)).toBeNull();
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    "pillar",
  );
});

it("marks both crossing hoses, clears them after separation, and respects their vertical separation", () => {
  const p = fixture(),
    a = hose(p),
    b = hose(p, "other", [point(5, 1), point(5, 4)]);
  const collisions = findDuctCollisions(p, [a, b]);
  expect(collisions.get(a.id)?.withIds).toContain(b.id);
  expect(collisions.get(b.id)?.withIds).toContain(a.id);
  b.points = b.points.map((point) => ({ ...point, elevationM: 2.3 }));
  expect(findDuctCollisions(p, [a, b]).size).toBe(0);
  b.points = [point(10, 1), point(10, 4)];
  expect(findDuctCollisions(p, [a, b]).size).toBe(0);
});

it("flags a wall but permits a measured opening of adequate size", () => {
  const p = fixture(),
    path = hose(p);
  p.walls.push({
    ...p.walls[0],
    id: "middle-wall",
    start: { x: 5, y: 1 },
    end: { x: 5, y: 6 },
    thickness: 0.2,
    height: 4,
  });
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    "middle-wall",
  );
  p.openings.push({
    id: "door",
    floorId: p.floors[0].id,
    wallId: "middle-wall",
    type: "door",
    offsetM: 0.5,
    widthM: 1,
    heightM: 2.5,
    sillHeightM: null,
  });
  expect(findDuctCollisions(p, [path]).size).toBe(0);
  p.openings[0].heightM = 1.9;
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    "middle-wall",
  );
});

it("checks the real rectangular section of another duct rather than an oversized surrounding cylinder", () => {
  const p = fixture(),
    rigid = hose(p, "rigid", [point(3, 2), point(8, 2)]);
  rigid.flexible = false;
  rigid.duct = {
    id: rigid.id,
    systemId: "system",
    plenumId: "plenum",
    terminalId: null,
    branchId: null,
    kind: "rigid",
    shape: "rectangle",
    widthMm: 1000,
    heightMm: 200,
    diameterMm: null,
    routing: "manual",
    waypoints: [],
    decisionOrigin: "manual",
    locked: false,
  };
  const flexible = hose(p, "hose", [point(3, 2.3), point(8, 2.3)]);
  flexible.radiusM = 0.05;
  flexible.diameterMm = 100;
  expect(findDuctCollisions(p, [flexible, rigid]).size).toBe(0);
  flexible.points = [point(3, 2.13), point(8, 2.13)];
  expect(
    findDuctCollisions(p, [flexible, rigid]).get(flexible.id)?.withIds,
  ).toContain(rigid.id);
});

it("keeps a drywall cavity empty while flagging its actual outer skin", () => {
  const p = fixture(),
    wall = p.walls[0];
  wall.drywall = { roomId: p.rooms[0].id, offsetM: 0.4 };
  const cavity = drywallGeometry(p, wall)!;
  const start = {
    x: (cavity.front.start.x + cavity.back.start.x) / 2,
    y: (cavity.front.start.y + cavity.back.start.y) / 2,
  };
  const end = {
    x: (cavity.front.end.x + cavity.back.end.x) / 2,
    y: (cavity.front.end.y + cavity.back.end.y) / 2,
  };
  const at = (t: number) =>
    point(start.x + (end.x - start.x) * t, start.y + (end.y - start.y) * t);
  const path = hose(p, "hose", [at(0.2), at(0.8)]);
  path.radiusM = 0.05;
  path.diameterMm = 100;
  expect(findDuctCollisions(p, [path]).size).toBe(0);
  path.points = path.points.map((p) => ({
    ...p,
    x: p.x + cavity.normal.x * 0.19,
    y: p.y + cavity.normal.y * 0.19,
  }));
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    wall.id,
  );
});

it("ignores only contact at its own collar, while detecting later reentry into the attached plenum", () => {
  let p = fixture();
  p = insertPlenum(p, p.rooms[0].id, { x: 0.89, y: 2 });
  const plenum = p.plenums[0];
  Object.assign(plenum, {
    rotation: Math.PI / 2,
    heightMm: 1000,
    elevationM: 2,
  });
  const path = hose(p);
  path.startIds = [plenum.id];
  expect(findDuctCollisions(p, [path]).size).toBe(0);
  path.points = [
    point(1, 2),
    point(3, 2),
    point(3, 4),
    point(0.5, 4, 1.7),
    point(0.5, 2, 1.7),
    point(1.5, 2, 1.7),
  ];
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    plenum.id,
  );
});

it("permits hoses above a suspended ceiling but reports penetration of it and the roof", () => {
  const p = fixture();
  p.rooms[0].ceilingHeightM = 2.4;
  const path = hose(p, "hose", [point(1, 2, 3), point(9, 2, 3)]);
  expect(findDuctCollisions(p, [path]).size).toBe(0);
  path.points = path.points.map((point) => ({ ...point, elevationM: 2.45 }));
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    `ceiling:${p.rooms[0].id}`,
  );
  path.points = path.points.map((point) => ({ ...point, elevationM: 3.95 }));
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    `roof:${p.rooms[0].id}`,
  );
});

it("keeps a ceiling plenum above the grille in the void and connects it without collisions", () => {
  let p = guidedProjectFixture();
  p.rooms[0].heightM = 3;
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
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((pl) => pl.attachmentId === terminal.id)!;
  // Il plenum sta sopra la bocchetta (il collo la collega), non di fianco:
  // il corpo non si sovrappone alla bocchetta.
  expect(plenum.elevationM! - plenum.heightMm / 2000).toBeGreaterThanOrEqual(
    terminal.elevationM! + (terminal.depthMm ?? 0) / 1000,
  );
  expect(
    Math.hypot(
      plenum.position.x - terminal.position.x,
      plenum.position.y - terminal.position.y,
    ),
  ).toBeLessThan(0.05);
  expect(findDuctCollisions(p, ductScenePaths(p)).size).toBe(0);
});

it("reports a pillar that cannot clear the new insulated hose envelope", () => {
  let p = guidedProjectFixture();
  p.rooms[0].heightM = 4;
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p.pillars = [
    {
      id: "obstacle",
      floorId: p.floors[0].id,
      position: { x: 2.95, y: 3.95 },
      widthMm: 100,
      depthMm: 100,
      heightMm: 4000,
      rotation: 0,
      locked: false,
    },
  ];
  const paths = ductScenePaths(p);
  expect(paths).toHaveLength(1);
  // Il pilastro sfiora il tubo di poco: ovalizzandosi passa. Il plenum PL1
  // resta attraversato, quindi il percorso è comunque segnalato.
  expect(paths[0].radiusM).toBeCloseTo(paths[0].diameterMm / 2000 + 0.025);
  const hit = (project: Project) =>
    [...findDuctCollisions(project, ductScenePaths(project)).values()][0]
      ?.withIds ?? [];
  expect(hit(p)).not.toContain("obstacle");
  expect(findDuctSqueezes(p, paths).get(paths[0].id)!.length).toBeGreaterThan(0);
  // Oltre l'ovalizzazione ammessa il pilastro resta un ostacolo.
  expect(
    hit({ ...p, pillars: [{ ...p.pillars![0], widthMm: 200, depthMm: 200 }] }),
  ).toContain("obstacle");
});

it("keeps the ceiling terminal plenum in the void above a suspended ceiling", () => {
  let p = guidedProjectFixture();
  p.rooms[0].heightM = 3.2;
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((pl) => pl.attachmentId === terminal.id)!;
  // Con il controsoffitto il plenum sta sopra la faccia della bocchetta.
  // Forma = Rettangolare (default): il corpo dritto ha la bocca centrata.
  expect(plenum.shape).toBe("rectangular");
  expect(plenum.position.x).toBeCloseTo(terminal.position.x, 9);
  expect(plenum.position.y).toBeCloseTo(terminal.position.y, 9);
  expect(plenum.elevationM! - plenum.heightMm / 2000).toBeGreaterThanOrEqual(
    terminal.elevationM!,
  );
  // Con Forma = Trapezoidale la bocca è larga come il collo H di scheda e il
  // corpo (149) si sposta di (149 - H) / 2 verso il lato largo.
  const turned = {
    ...p,
    plenums: p.plenums.map((pl) => ({
      ...pl,
      shape: "trapezoidal" as const,
    })),
  };
  const synced = syncAttachedPlenums(turned, turned);
  const trapezoidal = synced.plenums.find(
    (pl) => pl.attachmentId === terminal.id,
  )!;
  const neck = trapezoidalNeckForTerminal(terminal);
  expect(neck).toBe(65);
  const shift = (149 - neck) / 2000;
  expect(trapezoidal.position.x).toBeCloseTo(
    terminal.position.x - Math.sin(terminal.rotation) * shift,
    9,
  );
  expect(trapezoidal.position.y).toBeCloseTo(
    terminal.position.y + Math.cos(terminal.rotation) * shift,
    9,
  );
  expect(
    trapezoidal.elevationM! - trapezoidal.heightMm / 2000,
  ).toBeGreaterThanOrEqual(terminal.elevationM!);
});

it("reports the same saved-duct collision in the project checks and the scene", () => {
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
  const paths = ductScenePaths(p),
    path = paths.find((path) => path.flexible)!;
  const point = path.points[Math.floor(path.points.length / 2)];
  p.pillars = [
    {
      id: "obstacle",
      floorId: path.floorId,
      position: point,
      widthMm: 600,
      depthMm: 600,
      heightMm: 4000,
      rotation: 0,
      locked: false,
    },
  ];
  expect(findDuctCollisions(p, paths).get(path.id)?.withIds).toContain(
    "obstacle",
  );
  expect(validateProject(p)).toContainEqual(
    expect.objectContaining({
      code: "ductCollision",
      status: "invalid",
      entityId: path.id,
    }),
  );
});

it("does not invent a second machine body for a fan-coil air-system binding", () => {
  let p = guidedProjectFixture();
  p.rooms[0].heightM = 4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  const path = hose(p, "hose", [point(2, 3, 3.8), point(4, 3, 3.8)]);
  const unit = p.hvacSystems[0].indoorUnits[0];
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    unit.id,
  );
  p.hvacSystems[0].fanCoilId = "fan-coil";
  expect(findDuctCollisions(p, [path]).size).toBe(0);
});

it("detects the finite radius against a lowered-band vertical front while keeping its technical void empty", () => {
  const p = fixture(),
    room = p.rooms[0],
    wall = p.walls.find((w) => w.id === room.wallIds[0])!;
  const band = {
    id: "fascia-front",
    name: "Fascia",
    wallId: wall.id,
    offsetM: 1,
    lengthM: 8,
    depthM: 1,
    elevationM: 2.4,
  };
  room.ceilingBands = [band];
  const polygon = ceilingBandPolygon(p, room, band),
    a = polygon[3],
    b = polygon[2];
  const span = roomWallSpan(room, wall)!,
    nx = -(span.end.y - span.start.y) / span.lengthM,
    ny = (span.end.x - span.start.x) / span.lengthM;
  const line = (offset: number) =>
    [0.2, 0.8].map((t) =>
      point(
        a.x + (b.x - a.x) * t + nx * offset,
        a.y + (b.y - a.y) * t + ny * offset,
        2.8,
      ),
    );
  const path = hose(p, "front", line(0.05));
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    band.id,
  );
  path.points = line(0.11);
  expect(findDuctCollisions(p, [path]).size).toBe(0);
  path.points = line(-0.3);
  expect(findDuctCollisions(p, [path]).size).toBe(0);
});

it("detects a narrow band between sampled tube centres and allows a measured gap", () => {
  const p = fixture(),
    room = p.rooms[0],
    wall = p.walls.find((w) => w.id === room.wallIds[0])!,
    span = roomWallSpan(room, wall)!;
  room.ceilingBands = [
    {
      id: "thin-band",
      name: "Fascia stretta",
      wallId: wall.id,
      offsetM: 1.001,
      lengthM: 0.001,
      depthM: 1,
      elevationM: 2.4,
    },
  ];
  const dx = (span.end.x - span.start.x) / span.lengthM,
    dy = (span.end.y - span.start.y) / span.lengthM;
  const path = hose(
    p,
    "narrow",
    [0.5, 3.5].map((offset) =>
      point(
        span.start.x + dx * offset - dy * 0.6,
        span.start.y + dy * offset + dx * 0.6,
        2.4,
      ),
    ),
  );
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    "thin-band",
  );
  path.points = path.points.map((p) => ({ ...p, elevationM: 2.29 }));
  expect(findDuctCollisions(p, [path]).size).toBe(0);
});

it("checks perpendicular clearance from a sloped roof rather than only vertical clearance", () => {
  const p = fixture(),
    room = p.rooms[0];
  room.roof = { ridgeWallId: room.wallIds[0], ridgeHeightM: 8 };
  const wall = p.walls.find((w) => w.id === room.wallIds[0])!,
    span = roomWallSpan(room, wall)!;
  const dx = (span.end.x - span.start.x) / span.lengthM,
    dy = (span.end.y - span.start.y) / span.lengthM;
  const path = hose(
    p,
    "sloped",
    [2, 8].map((offset) => {
      const at = {
        x: span.start.x + dx * offset - dy * 2,
        y: span.start.y + dy * offset + dx * 2,
      };
      return { ...at, elevationM: roofHeightAt(p, room, at) - 0.11 };
    }),
  );
  expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
    `roof:${room.id}`,
  );
  path.points = path.points.map((p) => ({
    ...p,
    elevationM: p.elevationM - 0.15,
  }));
  expect(findDuctCollisions(p, [path]).size).toBe(0);
});

it.each([2.4, 2.6])(
  "keeps the technical void continuous between adjacent bands with second underside %s",
  (secondHeight) => {
    const p = fixture(),
      room = p.rooms[0],
      wall = p.walls.find((w) => w.id === room.wallIds[0])!,
      span = roomWallSpan(room, wall)!;
    room.ceilingBands = [
      {
        id: "band-a",
        name: "Fascia A",
        wallId: wall.id,
        offsetM: 1,
        lengthM: 3,
        depthM: 1,
        elevationM: 2.4,
      },
      {
        id: "band-b",
        name: "Fascia B",
        wallId: wall.id,
        offsetM: 4,
        lengthM: 3,
        depthM: 0.6,
        elevationM: secondHeight,
      },
    ];
    const dx = (span.end.x - span.start.x) / span.lengthM,
      dy = (span.end.y - span.start.y) / span.lengthM;
    const line = (depth: number, height: number) =>
      [3.5, 4.5].map((offset) =>
        point(
          span.start.x + dx * offset - dy * depth,
          span.start.y + dy * offset + dx * depth,
          height,
        ),
      );
    const path = hose(p, "joined", line(0.3, 2.9));
    expect(findDuctCollisions(p, [path]).size).toBe(0);
    path.points = line(0.8, 2.9);
    expect(findDuctCollisions(p, [path]).get(path.id)?.withIds).toContain(
      "band-a",
    );
    if (secondHeight > 2.4) {
      path.points = line(0.3, 2.55);
      expect(findDuctCollisions(p, [path]).has(path.id)).toBe(true);
    }
  },
);

it("automatically chooses a clear bend around an obstacle without moving collars or rewriting an operator route", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const terminal = p.airTerminals[0];
  p.plenums = p.plenums.map((pl) => {
    const gap = (terminal.heightMm + pl.depthMm) / 2000;
    return {
      ...pl,
      status: "manual" as const,
      position: {
        x: terminal.position.x + Math.sin(terminal.rotation) * gap,
        y: terminal.position.y - Math.cos(terminal.rotation) * gap,
      },
      elevationM: p.rooms[0].heightM - pl.heightMm / 2000,
    };
  });
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const duct = p.ducts!.find((d) => d.terminalId)!,
    original = ductRoute(p, duct);
  const hit = flexibleDuctCurve(original, duct.diameterMm!)!.curve.getPointAt(
    0.5,
  );
  const obstacle = {
    id: "detour-pillar",
    floorId: p.floors[0].id,
    kind: "pillar" as const,
    position: { x: hit.x, y: hit.z },
    widthMm: 300,
    depthMm: 300,
    heightMm: 4000,
    rotation: 0,
    locked: false,
  };
  const rooms = p.rooms;
  const manual = {
    ...p,
    pillars: [obstacle],
    ducts: p.ducts!.map((d) =>
      d.id === duct.id
        ? { ...d, routing: "manual" as const, waypoints: original.slice(1, -1) }
        : d,
    ),
  };
  const saved = structuredClone(manual.ducts);
  expect(
    findDuctCollisions(
      manual,
      ductScenePaths(manual).filter((path) => path.id === duct.id),
    ).get(duct.id)?.withIds,
  ).toContain(obstacle.id);
  expect(manual.ducts).toEqual(saved);
  const automatic = { ...p, pillars: [obstacle], rooms },
    rerouted = ductRoute(automatic, duct);
  expect(rerouted.length).toBeGreaterThan(1);
  expect(flexibleDuctCurve(rerouted, duct.diameterMm!)).not.toBeNull();
  expect(rerouted).not.toEqual(original);
  expect(rerouted[0]).toEqual(original[0]);
  expect(rerouted.at(-1)).toEqual(original.at(-1));
  const autoCollisions = [
    ...findDuctCollisions(
      automatic,
      ductScenePaths(automatic).filter((path) => path.id === duct.id),
    ).values(),
  ];
  expect(autoCollisions.length).toBe(0);
});

it("aggira il pannello del finto pilastro che serve la bocchetta invece di morderne lo spigolo a metà tratta", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 1.5, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const terminal = p.airTerminals[0];
  p.plenums = p.plenums.map((pl) => {
    const gap = (terminal.heightMm + pl.depthMm) / 2000;
    return {
      ...pl,
      status: "manual" as const,
      position: {
        x: terminal.position.x + Math.sin(terminal.rotation) * gap,
        y: terminal.position.y - Math.cos(terminal.rotation) * gap,
      },
      elevationM: p.rooms[0].heightM - pl.heightMm / 2000,
    };
  });
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const duct = p.ducts!.find((d) => d.terminalId)!;
  // Senza finto pilastro il percorso passa radente allo spigolo sud-ovest dove
  // il pannello poi sta: è il morso che la generazione deve rifiutare.
  const baseRoute = ductRoute(p, duct);
  const withCasing: Project = {
    ...p,
    pillars: [
      {
        id: "casing",
        floorId: p.floors[0].id,
        kind: "drywall",
        position: { ...terminal.position },
        rotation: terminal.rotation,
        widthMm: 1200,
        depthMm: 500,
        heightMm: 2700,
        locked: false,
      },
    ],
  };
  expect(ductPathHits(withCasing, duct, baseRoute)).toBe(true);
  // Clearance fuori dalla zona del collare (stessa tolleranza del controllo
  // collisioni: raggio esterno + 0,25 m dalla bocca).
  const radius = flexibleDuctOuterRadiusM(duct.diameterMm!);
  const panels = bodies(
    withCasing,
    new Set([withCasing.floors[0].id]),
    new Map(),
  ).filter((body) => body.deviceId === "casing");
  const trimmedClearance = (route: ReturnType<typeof ductRoute>) => {
    const rounded = flexibleDuctCurve(route, duct.diameterMm!)!;
    const samples = rounded.curve.getSpacedPoints(
      Math.ceil(rounded.curve.getLength() / 0.01),
    );
    const total = rounded.curve.getLength();
    let arc = 0,
      best = Infinity;
    for (let i = 1; i < samples.length; i++) {
      arc += samples[i].distanceTo(samples[i - 1]);
      if (arc > total - radius - 0.25) break;
      for (const body of panels)
        best = Math.min(
          best,
          Math.sqrt(segmentBodyDistance(samples[i - 1], samples[i], body)),
        );
    }
    return best - radius;
  };
  const generated = ductRoute(withCasing, duct);
  expect(generated.length).toBeGreaterThan(1);
  expect(trimmedClearance(generated)).toBeGreaterThanOrEqual(0);
  expect(ductPathHits(withCasing, duct)).toBe(false);
});

it("uses finite concave ceiling faces and detects crossing in either direction", () => {
  const p = fixture();
  p.rooms[0].polygon = [
    { x: 0, y: 0 },
    { x: 5, y: 0 },
    { x: 5, y: 2 },
    { x: 2, y: 2 },
    { x: 2, y: 5 },
    { x: 0, y: 5 },
  ];
  const surface = ceilingSurfaces(p, p.floors[0].id).find(
    (surface) => surface.deviceId === `roof:${p.rooms[0].id}`,
  )!;
  expect(surface).toBeDefined();
  expect(
    segmentHitsCeilingSurface(
      new Vector3(3, 3.95, 3),
      new Vector3(4, 3.95, 3),
      0.1,
      surface,
    ),
  ).toBe(false);
  const a = new Vector3(1, 3, 1),
    b = new Vector3(1, 5, 1);
  expect(segmentHitsCeilingSurface(a, b, 0.1, surface)).toBe(true);
  expect(segmentHitsCeilingSurface(b, a, 0.1, surface)).toBe(true);
  expect(
    segmentHitsCeilingSurface(
      new Vector3(1, 3.89, 1),
      new Vector3(1.5, 3.89, 1),
      0.1,
      surface,
    ),
  ).toBe(false);
});

it("accepts soft hoses that touch with a few mm of squish, but flags overlapping surfaces", () => {
  const p = fixture(),
    a = hose(p),
    b = hose(p, "side", [point(1, 2.195), point(9, 2.195)]);
  expect(findDuctCollisions(p, [a, b]).size).toBe(0);
  b.points = [point(1, 2.15), point(9, 2.15)];
  expect(findDuctCollisions(p, [a, b]).get(a.id)?.withIds).toContain(b.id);
});

it("lascia schiacciare il flessibile di 1,5 cm contro la parete della propria bocchetta, non oltre", () => {
  const p = fixture(),
    wall = p.walls[0];
  wall.drywall = { roomId: p.rooms[0].id, offsetM: 0.3 };
  const cavity = drywallGeometry(p, wall)!;
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });
  const start = mid(cavity.front.start, cavity.back.start),
    end = mid(cavity.front.end, cavity.back.end);
  const hitAt = (shift: number, ownWall: boolean) => {
    const path = hose(p, "hose", [
      point(
        start.x + cavity.normal.x * shift + (end.x - start.x) * 0.2,
        start.y + cavity.normal.y * shift + (end.y - start.y) * 0.2,
        1.2,
      ),
      point(
        start.x + cavity.normal.x * shift + (end.x - start.x) * 0.8,
        start.y + cavity.normal.y * shift + (end.y - start.y) * 0.8,
        1.2,
      ),
    ]);
    path.radiusM = 0.05;
    path.diameterMm = 100;
    path.endIds = ownWall ? [wall.id] : [];
    return findDuctCollisions(p, [path]).size > 0;
  };
  let first = 0;
  while (!hitAt(first, false) && first < 0.4) first += 0.001;
  expect(first).toBeLessThan(0.4);
  expect(hitAt(first + 0.01, true)).toBe(false);
  expect(hitAt(first + 0.03, true)).toBe(true);
});
