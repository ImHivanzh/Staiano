import { vec3 } from "../geometry/vectors";
import type { Duct, Pillar, Point, Project, Wall } from "@/schemas/project";
import { flexibleDuctOuterRadiusM } from "@/domain/catalogs/flexible-ducts";
import { pillarFootprint, pillarSpanM } from "../geometry/pillars";
import { footprintCorners } from "../geometry/footprint";
import { drywallGeometries } from "../geometry/drywall";
import { pointInPolygon } from "../geometry/primitives";
import { segmentDistance } from "../geometry/segment-distance";
import { ductRoute, type RoutePoint } from "./routes";

/**
 * Il percorso calcolato di un flessibile viene congelato come «manuale» e non
 * si ricalcola più. Se dopo il calcolo cambiano il tubo, il controsoffitto
 * della stanza o un pilastro sotto il tracciato, la quota e la pianta salvate
 * restano quelle di prima e il tubo finisce dentro il pannello o nel pilastro.
 * Qui si scongelano solo i percorsi calcolati dall'app (mai quelli tracciati
 * dall'operatore): tornano «orthogonal» senza waypoint e il worker li rifà.
 */
export function thawStaleRoutes(previous: Project, next: Project): Project {
  const beforeDucts = new Map(
    (previous.ducts ?? []).map((duct) => [duct.id, duct] as const),
  );
  if (!(previous.ducts ?? []).some(stale)) return next;
  const beforeRooms = new Map(
    previous.rooms.map((room) => [room.id, room] as const),
  );
  const beforePillars = new Map(
    (previous.pillars ?? []).map((pillar) => [pillar.id, pillar] as const),
  );
  const beforePlenums = new Map(
    previous.plenums.map((plenum) => [plenum.id, plenum] as const),
  );
  const nextPlenums = new Map(
    next.plenums.map((plenum) => [plenum.id, plenum] as const),
  );

  /** Piani con la quota di una stanza già presente cambiata. */
  const changedRoomFloors = new Set<string>();
  for (const room of next.rooms) {
    const before = beforeRooms.get(room.id);
    if (
      before &&
      ((before.ceilingHeightM ?? null) !== (room.ceilingHeightM ?? null) ||
        before.heightM !== room.heightM)
    )
      changedRoomFloors.add(room.floorId);
  }
  // Stanza comparsa, sparita o con un muro spostato: conta solo se un percorso
  // la attraversa, non tutto il piano (dieci flessibili sarebbero dieci
  // ricalcoli inutili). Sul muro spostato valgono entrambe le impronte.
  const roomIds = new Set(next.rooms.map((room) => room.id));
  const movedPolygons = [
    ...next.rooms
      .filter((room) => !beforeRooms.has(room.id))
      .map((room) => ({ floorId: room.floorId, polygon: room.polygon })),
    ...previous.rooms
      .filter((room) => !roomIds.has(room.id))
      .map((room) => ({ floorId: room.floorId, polygon: room.polygon })),
  ];
  for (const room of next.rooms) {
    const before = beforeRooms.get(room.id);
    if (before && JSON.stringify(before.polygon) !== JSON.stringify(room.polygon))
      movedPolygons.push(
        { floorId: room.floorId, polygon: before.polygon },
        { floorId: room.floorId, polygon: room.polygon },
      );
  }

  const nextPillars = next.pillars ?? [];
  const changedPillars: { pillar: Pillar; project: Project }[] = nextPillars
    .filter((pillar) => {
      const before = beforePillars.get(pillar.id);
      return !before || !samePillar(before, pillar);
    })
    .map((pillar) => ({ pillar, project: next }));
  // Muri aggiunti, tolti o spostati e contropareti cambiate: conta solo se
  // l'impronta (vecchia o nuova) tocca il tracciato, come per le stanze. Un
  // muro nuovo che attraversa il tubo congelato, o una controparete che gli
  // sposta il cavedio, rendono il percorso salvato obsoleto.
  const beforeWalls = new Map(previous.walls.map((wall) => [wall.id, wall] as const));
  const changedWalls: { floorId: string; polygon: Point[] }[] = [];
  for (const wall of next.walls) {
    const before = beforeWalls.get(wall.id);
    if (!before || !sameWall(before, wall)) {
      changedWalls.push(...wallPolygons(next, wall));
      // Anche la vecchia impronta/cavità: un muro spostato via dal tracciato
      // o una controparete ridotta lasciano il percorso nella geometria di prima.
      if (before) changedWalls.push(...wallPolygons(previous, before));
    }
  }
  const nextWallIds = new Set(next.walls.map((wall) => wall.id));
  for (const wall of previous.walls) {
    if (nextWallIds.has(wall.id)) continue;
    changedWalls.push(...wallPolygons(previous, wall));
  }

  // Un pilastro tolto sposta il percorso anche se non c'è più: si prova sulla
  // sua vecchia impronta.
  const pillarIds = new Set(nextPillars.map((pillar) => pillar.id));
  for (const pillar of previous.pillars ?? [])
    if (!pillarIds.has(pillar.id))
      changedPillars.push({ pillar, project: previous });

  let changed = false;
  const reopen = (duct: Duct): Duct => {
    changed = true;
    return {
      ...duct,
      routing: "orthogonal" as const,
      decisionOrigin: "suggested" as const,
      waypoints: [],
    };
  };
  const thawed = (next.ducts ?? []).map((duct) => {
    const before = beforeDucts.get(duct.id);
    if (!before || !stale(duct)) return duct;
    if (
      before.diameterMm !== duct.diameterMm ||
      before.flexibleProductId !== duct.flexibleProductId
    )
      return reopen(duct);
    // Taglia del corpo o ordine degli stacchi cambiati: i collari si sono
    // spostati e il tracciato congelato non descrive più il tubo nuovo.
    const beforePlenum = beforePlenums.get(duct.plenumId ?? "");
    const plenum = nextPlenums.get(duct.plenumId ?? "");
    if (
      beforePlenum &&
      plenum &&
      (beforePlenum.widthMm !== plenum.widthMm ||
        beforePlenum.heightMm !== plenum.heightMm ||
        beforePlenum.depthMm !== plenum.depthMm ||
        JSON.stringify(beforePlenum.portOrder ?? null) !==
          JSON.stringify(plenum.portOrder ?? null))
    )
      return reopen(duct);
    const floorId = next.plenums.find(
      (plenum) => plenum.id === duct.plenumId,
    )?.floorId;
    if (floorId && changedRoomFloors.has(floorId)) return reopen(duct);
    if (!movedPolygons.length && !changedPillars.length && !changedWalls.length)
      return duct;
    const plan = routePlan(next, duct);
    if (!plan.length) return duct;
    if (
      movedPolygons.some(
        (room) =>
          (!floorId || room.floorId === floorId) &&
          planTouchesPolygon(plan, room.polygon),
      )
    )
      return reopen(duct);
    const radiusM = flexibleDuctOuterRadiusM(
      duct.diameterMm ?? 160,
      duct.flexibleProductId,
    );
    if (
      changedWalls.some(
        (wall) =>
          (!floorId || wall.floorId === floorId) &&
          planTouchesPolygon(plan, wall.polygon, radiusM + 0.01),
      )
    )
      return reopen(duct);
    const under = changedPillars.some(
      ({ pillar, project }) =>
        (!floorId || pillar.floorId === floorId) &&
        crossesFootprint(project, pillar, plan, radiusM),
    );
    return under ? reopen(duct) : duct;
  });
  return changed ? { ...next, ducts: thawed } : next;
}

/** Congelato dall'app: può essere rifatto, non è una scelta dell'operatore. */
const stale = (duct: Duct) =>
  duct.kind === "flexible" &&
  !duct.locked &&
  duct.routing === "manual" &&
  duct.decisionOrigin === "calculated";

const sameWall = (a: Wall, b: Wall) =>
  a.floorId === b.floorId &&
  a.start.x === b.start.x &&
  a.start.y === b.start.y &&
  a.end.x === b.end.x &&
  a.end.y === b.end.y &&
  a.thickness === b.thickness &&
  a.drillable === b.drillable &&
  JSON.stringify(a.drywall ?? null) === JSON.stringify(b.drywall ?? null);

/** Impronta rettangolare più i poligoni cavità dei lati con controparete. */
function wallPolygons(
  project: Project,
  wall: Wall,
): { floorId: string; polygon: Point[] }[] {
  const polygons: { floorId: string; polygon: Point[] }[] = [];
  const footprint = wallFootprint(wall);
  if (footprint) polygons.push({ floorId: wall.floorId, polygon: footprint });
  for (const geometry of drywallGeometries(project, wall))
    polygons.push({ floorId: wall.floorId, polygon: geometry.polygon });
  return polygons;
}

/** Impronta rettangolare del muro, come `routeWallPolygons` in routes.ts. */
function wallFootprint(wall: Wall): Point[] | null {
  const dx = wall.end.x - wall.start.x,
    dy = wall.end.y - wall.start.y,
    length = Math.hypot(dx, dy);
  if (length < 1e-6) return null;
  return footprintCorners(
    {
      x: (wall.start.x + wall.end.x) / 2,
      y: (wall.start.y + wall.end.y) / 2,
    },
    length,
    wall.thickness,
    Math.atan2(dy, dx),
  );
}

const samePillar = (a: Pillar, b: Pillar) =>
  a.floorId === b.floorId &&
  a.kind === b.kind &&
  !!a.hollow === !!b.hollow &&
  a.position.x === b.position.x &&
  a.position.y === b.position.y &&
  a.widthMm === b.widthMm &&
  a.depthMm === b.depthMm &&
  a.rotation === b.rotation &&
  a.heightMm === b.heightMm &&
  JSON.stringify(a.profile ?? null) === JSON.stringify(b.profile ?? null);

/** Tracciato in pianta: il percorso congelato, o i waypoint se la route manca. */
function routePlan(project: Project, duct: Duct): RoutePoint[] {
  const points = ductRoute(project, duct);
  return points.length >= 2 ? points : duct.waypoints;
}

/** Il tracciato passa sull'impronta del pilastro (raggio compreso) e alla sua quota. */
function crossesFootprint(
  project: Project,
  pillar: Pillar,
  plan: RoutePoint[],
  radiusM: number,
) {
  const footprint = pillarFootprint(pillar);
  if (plan.length < 2 || footprint.length < 3) return false;
  // Un pilastro basso o una trave sopra il tubo non sono ostacoli.
  const elevations = plan.map((point) => point.elevationM);
  const [low, high] = pillarSpanM(project, pillar);
  if (
    high < Math.min(...elevations) - 0.01 ||
    low > Math.max(...elevations) + 0.01
  )
    return false;
  const margin = radiusM + 0.01;
  return planTouchesPolygon(plan, footprint, margin);
}

/** Distanza fra il tracciato e il poligono sotto il margine. */
function planTouchesPolygon(plan: RoutePoint[], polygon: Point[], margin = 0) {
  const reach = margin + 1e-6;
  const at = (point: { x: number; y: number }) => vec3(point.x, point.y, 0);
  for (let i = 1; i < plan.length; i++) {
    if (pointInPolygon(plan[i], polygon)) return true;
    for (let j = 0; j < polygon.length; j++)
      if (
        segmentDistance(
          at(plan[i - 1]),
          at(plan[i]),
          at(polygon[j]),
          at(polygon[(j + 1) % polygon.length]),
        ) <=
        reach ** 2
      )
        return true;
  }
  return pointInPolygon(plan[0], polygon);
}
