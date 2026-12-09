import { vec3 } from "../geometry/vectors";
import type { Duct, Pillar, Point, Project } from "@/schemas/project";
import { flexibleDuctOuterRadiusM } from "@/domain/catalogs/flexible-ducts";
import { pillarFootprint, pillarSpanM } from "../geometry/pillars";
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
    const floorId = next.plenums.find(
      (plenum) => plenum.id === duct.plenumId,
    )?.floorId;
    if (floorId && changedRoomFloors.has(floorId)) return reopen(duct);
    if (!movedPolygons.length && !changedPillars.length) return duct;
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
    const under = changedPillars.some(
      ({ pillar, project }) =>
        (!floorId || pillar.floorId === floorId) &&
        crossesFootprint(
          project,
          pillar,
          plan,
          flexibleDuctOuterRadiusM(
            duct.diameterMm ?? 160,
            duct.flexibleProductId,
          ),
        ),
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
