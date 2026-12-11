import { expect, it } from "vitest";
import type { Point } from "@/schemas/project";
import { layeredPath } from "../geometry/grid-router";
import {
  guidedProjectFixture,
  addGuidedTerminal,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import {
  insertPlenum,
  connectPlenum,
  syncAttachedPlenums,
} from "./attached-plenums";
import { placeSupplyPlenum } from "./placement";
import { ductPathHits, ductRoute, type RoutePoint } from "./routes";
import { healManualRoutes } from "./heal-routes";

const rectangle = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
];

const length = (points: RoutePoint[]) =>
  points
    .slice(1)
    .reduce(
      (sum, point, i) =>
        sum +
        Math.hypot(
          point.x - points[i].x,
          point.y - points[i].y,
          point.elevationM - points[i].elevationM,
        ),
      0,
    );

/** Le tratte non si attraversano: un cappio si riconosce anche così. */
function selfIntersects(points: Point[]) {
  const side = (a: Point, b: Point, c: Point) =>
    Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  for (let i = 1; i < points.length; i++)
    for (let j = i + 2; j < points.length; j++) {
      const a = points[i - 1],
        b = points[i],
        c = points[j - 1],
        d = points[j];
      if (
        side(a, b, c) * side(a, b, d) < 0 &&
        side(c, d, a) * side(c, d, b) < 0
      )
        return true;
    }
  return false;
}

it("passa in corsia parallela al tubo invece di girargli largo attorno", () => {
  const path = layeredPath({
    polygons: [rectangle(0, 0, 8, 4)],
    start: { x: 0.5, y: 2, elevationM: 2.4 },
    end: { x: 7.5, y: 2, elevationM: 2.4 },
    spanAt: () => [2.3, 2.9],
    obstacles: [],
    // Tubo già tracciato lungo la corsia: la distanza di sicurezza è 0,165 m
    // (5 mm di schiacciamento), quindi una corsia a 0,2 m basta.
    tubes: [
      {
        points: [
          { x: 3, y: 2, z: 2.4 },
          { x: 5, y: 2, z: 2.4 },
        ],
        radius: 0.08,
      },
    ],
    radius: 0.08,
    cell: 0.2,
  });
  expect(path).not.toBeNull();
  const points = path!.map((point) => ({ x: point.x, y: point.y }));
  // Niente giro largo: il percorso resta nella corsia adiacente.
  const crossing = path!.filter((point) => point.x > 2.9 && point.x < 5.1);
  for (const point of crossing)
    expect(Math.abs(point.y - 2)).toBeGreaterThan(0.14);
  expect(Math.max(...crossing.map((point) => Math.abs(point.y - 2)))).toBeLessThan(
    0.6,
  );
  expect(length(path!)).toBeLessThan(7 + 0.6);
  expect(selfIntersects(points)).toBe(false);
});

it("scende sotto un ostacolo a filo del controsoffitto invece di arrendersi", () => {
  // L'ostacolo arriva a 2,9 m: sopra non c'è spazio (il vuoto finisce a 2,95).
  // La quota di sicurezza sotto è 2,6 - 0,08 - 0,01 = 2,51, che è il bordo
  // dell'intervallo occupato: prima veniva scartato e non esisteva percorso.
  const path = layeredPath({
    polygons: [rectangle(0, 0, 8, 4)],
    start: { x: 0.5, y: 2, elevationM: 2.8 },
    end: { x: 7.5, y: 2, elevationM: 2.8 },
    spanAt: () => [2.3, 2.95],
    obstacles: [
      { minX: 3.5, minY: 0, minZ: 2.6, maxX: 4.5, maxY: 4, maxZ: 2.9 },
    ],
    radius: 0.08,
  });
  expect(path).not.toBeNull();
  const crossing = path!.filter((point) => point.x > 3.4 && point.x < 4.6);
  expect(Math.max(...crossing.map((point) => point.elevationM))).toBeLessThanOrEqual(
    2.51 + 1e-6,
  );
});

function fixture(ceilingHeightM?: number) {
  let p = guidedProjectFixture();
  if (ceilingHeightM !== undefined) p.rooms[0].ceilingHeightM = ceilingHeightM;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
    x: 3,
    y: 3,
  });
  p = addGuidedTerminal(p, 2000, "EDLS", "ceiling");
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  return placeSupplyPlenum(p, p.hvacSystems[0].id);
}

it("evita una controcurva prima del raccordo su un percorso libero", () => {
  const project = fixture(2.4);
  project.airTerminals[0].position = { x: 5, y: 4 };
  const routed = syncAttachedPlenums(project);
  const duct = routed.ducts![0];
  const route = ductRoute(routed, duct);

  expect(route.length).toBeGreaterThan(3);
  expect(ductPathHits(routed, duct)).toBe(false);
  // Fra i due raccordi la traccia procede verso il terminale senza risalire
  // e poi scendere di nuovo per effetto di curve piccole non conteggiate.
  const betweenLeads = route.slice(1, -1);
  for (let i = 1; i < betweenLeads.length; i++)
    expect(betweenLeads[i].y).toBeLessThanOrEqual(
      betweenLeads[i - 1].y + 1e-6,
    );
});

it("scarta un percorso manuale stantio che collide ed è più lungo", () => {
  // Fixture con automatico pulito (controsoffitto, come il test sopra):
  // l'heal azzera solo se l'auto è valida e senza collisioni.
  const placed = fixture(2.4);
  placed.airTerminals[0].position = { x: 5, y: 4 };
  const p = syncAttachedPlenums(placed);
  const duct = p.ducts![0];
  const stale = {
    ...duct,
    kind: "flexible" as const,
    routing: "manual" as const,
    decisionOrigin: "manual" as const,
    // Waypoint fuori dalla stanza: il tubo attraversa il muro.
    waypoints: [{ x: -3, y: -3, elevationM: 2.6 }],
  };
  const healed = healManualRoutes({ ...p, ducts: [stale] });
  expect(healed.ducts![0].waypoints).toHaveLength(0);
  expect(healed.ducts![0].routing).toBe("orthogonal");
  expect(healed.ducts![0].decisionOrigin).toBe("suggested");
  // Il percorso automatico è più corto di quello manuale.
  expect(length(ductRoute(healed, healed.ducts![0]))).toBeLessThan(
    length(ductRoute({ ...p, ducts: [stale] }, stale)),
  );
});

it("non scarta un percorso manuale bloccato anche se collide", () => {
  // Stesso cappio del test sopra (hits=true, auto pulito disponibile), ma
  // locked: il blocco e' la scelta esplicita dell'operatore, l'heal lo lascia.
  const placed = fixture(2.4);
  placed.airTerminals[0].position = { x: 5, y: 4 };
  const p = syncAttachedPlenums(placed);
  const stale = {
    ...p.ducts![0],
    kind: "flexible" as const,
    routing: "manual" as const,
    decisionOrigin: "manual" as const,
    locked: true,
    waypoints: [{ x: -3, y: -3, elevationM: 2.6 }],
  };
  const healed = healManualRoutes({ ...p, ducts: [stale] });
  expect(healed.ducts![0].routing).toBe("manual");
  expect(healed.ducts![0].waypoints).toEqual([
    { x: -3, y: -3, elevationM: 2.6 },
  ]);
  expect(healed.ducts![0].decisionOrigin).toBe("manual");
  expect(healed.ducts![0].locked).toBe(true);
});

it("non azzera un manuale in cappio se l'automatico è vuoto", () => {
  const p = fixture();
  const duct = p.ducts![0];
  const stale = {
    ...duct,
    kind: "flexible" as const,
    routing: "manual" as const,
    decisionOrigin: "manual" as const,
    waypoints: [{ x: -3, y: -3, elevationM: 2.6 }],
  };
  // Senza bocchette la route automatica è vuota: il manuale non si perde.
  const healed = healManualRoutes({ ...p, ducts: [stale], airTerminals: [] });
  expect(healed.ducts![0].routing).toBe("manual");
  expect(healed.ducts![0].waypoints).toEqual([
    { x: -3, y: -3, elevationM: 2.6 },
  ]);
  expect(healed.ducts![0].decisionOrigin).toBe("manual");
});

it("non tocca un percorso manuale senza waypoint", () => {
  const p = fixture();
  const duct = {
    ...p.ducts![0],
    kind: "flexible" as const,
    routing: "manual" as const,
    decisionOrigin: "manual" as const,
    waypoints: [],
  };
  const healed = healManualRoutes({ ...p, ducts: [duct] });
  expect(healed.ducts![0].routing).toBe("manual");
  expect(healed.ducts![0].waypoints).toEqual([]);
});
