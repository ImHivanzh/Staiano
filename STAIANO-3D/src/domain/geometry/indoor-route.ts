import type { Point, Project, Room } from "@/schemas/project";
import { footprintCorners } from "./footprint";
import {
  distance,
  lineIntersection,
  onSegment,
  pointInPolygon,
  projection,
  samePoint,
} from "./primitives";
import { planPath } from "./grid-router";

/** Impronte dei muri non forabili, aperte solo sulle porte: di lì si passa senza bucare. */
function solidWallPolygons(project: Project, floorId: string): Point[][] {
  return project.walls
    .filter((w) => w.floorId === floorId && w.drillable === false)
    .flatMap((wall) => {
      const length = distance(wall.start, wall.end);
      if (length < 1e-6) return [];
      const ux = (wall.end.x - wall.start.x) / length,
        uy = (wall.end.y - wall.start.y) / length,
        piece = (from: number, to: number) =>
          footprintCorners(
            {
              x: wall.start.x + (ux * (from + to)) / 2,
              y: wall.start.y + (uy * (from + to)) / 2,
            },
            to - from,
            wall.thickness,
            Math.atan2(uy, ux),
          );
      const result: Point[][] = [];
      let from = 0;
      for (const door of project.openings
        .filter((o) => o.wallId === wall.id && o.type === "door")
        .toSorted((a, b) => a.offsetM - b.offsetM)) {
        if (door.offsetM > from) result.push(piece(from, door.offsetM));
        from = Math.max(from, door.offsetM + door.widthM);
      }
      if (length > from) result.push(piece(from, length));
      return result;
    });
}

/** Ostacoli legati all'insieme di poligoni: griglia e tratte li leggono da qui. */
const solidCache = new WeakMap<Point[][], Point[][]>();
export const solidWalls = (polygons: Point[][]) =>
  solidCache.get(polygons) ?? [];
export function withSolidWalls(
  project: Project,
  floorId: string,
  polygons: Point[][],
) {
  solidCache.set(polygons, solidWallPolygons(project, floorId));
  return polygons;
}

function cutsAny(a: Point, b: Point, solid: Point[][]) {
  return solid.some(
    (polygon) =>
      pointInPolygon(a, polygon) ||
      pointInPolygon(b, polygon) ||
      polygon.some((c, i) => {
        const d = polygon[(i + 1) % polygon.length];
        const hit = lineIntersection(a, b, c, d);
        return !!hit && onSegment(hit, a, b) && onSegment(hit, c, d);
      }),
  );
}

/** La spezzata fora un muro dichiarato non forabile. */
export function drillsSolidWall(
  project: Project,
  floorId: string,
  points: readonly Point[],
) {
  const solid = solidWallPolygons(project, floorId);
  return (
    solid.length > 0 &&
    points.some((p, i) => i > 0 && cutsAny(points[i - 1], p, solid))
  );
}

/** Partition walls belong to the building; routing through the exterior does not. */
const routingPolygonsCache = new WeakMap<Project, Map<string, Point[][]>>();
export function floorRoutingPolygons(
  project: Project,
  floorId: string,
): Point[][] {
  let perFloor = routingPolygonsCache.get(project);
  if (!perFloor) routingPolygonsCache.set(project, (perFloor = new Map()));
  const cached = perFloor.get(floorId);
  if (cached) return cached;
  const polygons = [
    ...project.rooms
      .filter((r) => r.floorId === floorId && r.geometryStatus === "closed")
      .map((r) => r.polygon),
    ...project.walls
      .filter((w) => w.floorId === floorId)
      .map((w) =>
        footprintCorners(
          { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 },
          distance(w.start, w.end),
          w.thickness,
          Math.atan2(w.end.y - w.start.y, w.end.x - w.start.x),
        ),
      ),
  ];
  // L'array deve restare lo stesso oggetto: griglia e visibilità sono in cache
  // per identità, e ricostruirlo a ogni chiamata annullava il risparmio.
  perFloor.set(floorId, polygons);
  return withSolidWalls(project, floorId, polygons);
}

export function nearestIndoorPoint(
  project: Project,
  floorId: string,
  point: Point,
): Point | null {
  const candidates = project.rooms
    .filter((r) => r.floorId === floorId && r.geometryStatus === "closed")
    .flatMap((r) =>
      r.polygon.map((p, i) =>
        projection(point, p, r.polygon[(i + 1) % r.polygon.length]),
      ),
    )
    .filter((entry) => !drillsSolidWall(project, floorId, [point, entry]));
  return (
    candidates.toSorted((a, b) => distance(point, a) - distance(point, b))[0] ??
    null
  );
}

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

// Il piano si ripete a ogni tratto del grafo di visibilità: le cornici dei
// poligoni si calcolano una volta per l'array passato, non per ogni coppia.
const boundsCache = new WeakMap<Point[][], Map<Point[], Bounds>>();

function polygonBounds(polygon: Point[]): Bounds {
  const bounds = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  for (const point of polygon) {
    bounds.minX = Math.min(bounds.minX, point.x);
    bounds.minY = Math.min(bounds.minY, point.y);
    bounds.maxX = Math.max(bounds.maxX, point.x);
    bounds.maxY = Math.max(bounds.maxY, point.y);
  }
  return bounds;
}

export function floorBounds(polygons: Point[][]) {
  let bounds = boundsCache.get(polygons);
  if (!bounds) {
    bounds = new Map(
      polygons.map((polygon) => [polygon, polygonBounds(polygon)]),
    );
    boundsCache.set(polygons, bounds);
  }
  return bounds;
}

const EPSILON = 1e-9;

const insideBounds = (p: Point, b: Bounds) =>
  p.x >= b.minX - EPSILON &&
  p.x <= b.maxX + EPSILON &&
  p.y >= b.minY - EPSILON &&
  p.y <= b.maxY + EPSILON;

/** Segment-AABB overlap, conservative: a polygon outside it cannot be cut. */
function touchesBounds(a: Point, b: Point, bounds: Bounds) {
  return !(
    Math.max(a.x, b.x) < bounds.minX - EPSILON ||
    Math.min(a.x, b.x) > bounds.maxX + EPSILON ||
    Math.max(a.y, b.y) < bounds.minY - EPSILON ||
    Math.min(a.y, b.y) > bounds.maxY + EPSILON
  );
}

/**
 * Indice spaziale dei poligoni del piano. `segmentInsideFloor` viene chiamata
 * migliaia di volte per ogni percorso: senza indice ogni controllo tocca tutti
 * i poligoni, ed era la voce più cara del calcolo dei canali.
 */
const INDEX_CELL_M = 2;

type PolygonIndex = {
  cell: number;
  minX: number;
  minY: number;
  cols: number;
  rows: number;
  buckets: number[][];
  /** Deduplica dei poligoni già visitati in una ricerca. */
  stamp: Uint32Array;
  current: number;
};

const polygonIndexCache = new WeakMap<Point[][], PolygonIndex>();

function polygonIndex(polygons: Point[][], bounds: Map<Point[], Bounds>) {
  const cached = polygonIndexCache.get(polygons);
  if (cached) return cached;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const polygon of polygons) {
    const box = bounds.get(polygon)!;
    minX = Math.min(minX, box.minX);
    minY = Math.min(minY, box.minY);
    maxX = Math.max(maxX, box.maxX);
    maxY = Math.max(maxY, box.maxY);
  }
  if (!Number.isFinite(minX)) {
    minX = minY = 0;
    maxX = maxY = 1;
  }
  const cell = INDEX_CELL_M;
  const cols = Math.max(1, Math.ceil((maxX - minX) / cell) + 1);
  const rows = Math.max(1, Math.ceil((maxY - minY) / cell) + 1);
  const buckets: number[][] = Array.from({ length: cols * rows }, () => []);
  polygons.forEach((polygon, index) => {
    const box = bounds.get(polygon)!;
    const fromX = Math.max(0, Math.floor((box.minX - minX) / cell));
    const toX = Math.min(cols - 1, Math.floor((box.maxX - minX) / cell));
    const fromY = Math.max(0, Math.floor((box.minY - minY) / cell));
    const toY = Math.min(rows - 1, Math.floor((box.maxY - minY) / cell));
    for (let iy = fromY; iy <= toY; iy++)
      for (let ix = fromX; ix <= toX; ix++) buckets[iy * cols + ix].push(index);
  });
  const index: PolygonIndex = {
    cell,
    minX,
    minY,
    cols,
    rows,
    buckets,
    stamp: new Uint32Array(polygons.length),
    current: 0,
  };
  polygonIndexCache.set(polygons, index);
  return index;
}

/**
 * Visita i poligoni il cui riquadro può toccare la tratta `a`-`b`: è un
 * sovrainsieme esatto di quelli che possono contribuire a un taglio o contenere
 * un punto, quindi il risultato non cambia.
 */
function eachPolygonNear(
  index: PolygonIndex,
  polygons: Point[][],
  a: Point,
  b: Point,
  visit: (polygon: Point[]) => boolean | void,
) {
  const { cell, minX, minY, cols, rows, buckets, stamp } = index;
  const tag = ++index.current;
  // Il clamp va fatto da entrambi i lati: un punto esattamente sul bordo
  // dell'indice dà un indice di cella -1 (errore di virgola mobile) e con il
  // clamp su un solo lato l'intervallo si svuotava, perdendo il poligono.
  const cellX = (x: number) =>
    Math.max(0, Math.min(cols - 1, Math.floor((x - minX) / cell)));
  const cellY = (y: number) =>
    Math.max(0, Math.min(rows - 1, Math.floor((y - minY) / cell)));
  const fromX = cellX(Math.min(a.x, b.x));
  const toX = cellX(Math.max(a.x, b.x));
  const fromY = cellY(Math.min(a.y, b.y));
  const toY = cellY(Math.max(a.y, b.y));
  for (let iy = fromY; iy <= toY; iy++)
    for (let ix = fromX; ix <= toX; ix++) {
      const bucket = buckets[iy * cols + ix];
      for (let k = 0; k < bucket.length; k++) {
        const slot = bucket[k];
        if (stamp[slot] === tag) continue;
        stamp[slot] = tag;
        if (visit(polygons[slot])) return true;
      }
    }
  return false;
}

function insideFloor(
  p: Point,
  polygons: Point[][],
  bounds = floorBounds(polygons),
): boolean {
  if (!polygons.length) return false;
  return eachPolygonNear(
    polygonIndex(polygons, bounds),
    polygons,
    p,
    p,
    (polygon) => {
      const box = bounds.get(polygon)!;
      return (
        insideBounds(p, box) &&
        (pointInPolygon(p, polygon) ||
          polygon.some((q, i) =>
            onSegment(p, q, polygon[(i + 1) % polygon.length]),
          ))
      );
    },
  );
}

const insideSegments = new WeakMap<Point[][], Map<string, boolean>>();
export function segmentInsideFloor(
  a: Point,
  b: Point,
  polygons: Point[][],
): boolean {
  let known = insideSegments.get(polygons);
  if (!known) insideSegments.set(polygons, (known = new Map()));
  const key = `${a.x},${a.y},${b.x},${b.y}`;
  let inside = known.get(key);
  if (inside === undefined) {
    // shortcut: svuotata quando è piena.
    if (known.size >= 50000) known.clear();
    known.set(key, (inside = segmentCovered(a, b, polygons)));
  }
  return inside;
}

function segmentCovered(a: Point, b: Point, polygons: Point[][]): boolean {
  const bounds = floorBounds(polygons);
  const contains = (p: Point) => insideFloor(p, polygons, bounds);
  if (!contains(a) || !contains(b)) return false;
  if (cutsAny(a, b, solidWalls(polygons))) return false;
  const length = distance(a, b);
  if (length < 1e-7) return true;
  const cuts = [0, 1];
  eachPolygonNear(
    polygonIndex(polygons, bounds),
    polygons,
    a,
    b,
    (polygon) => {
      if (!touchesBounds(a, b, bounds.get(polygon)!)) return;
      for (let i = 0; i < polygon.length; i++) {
        const c = polygon[i],
          d = polygon[(i + 1) % polygon.length];
        const hit = lineIntersection(a, b, c, d);
        if (hit && onSegment(hit, a, b) && onSegment(hit, c, d))
          cuts.push(distance(a, hit) / length);
        // Collinear edges must also split coverage, including gaps between rooms.
        for (const p of [c, d])
          if (onSegment(p, a, b)) cuts.push(distance(a, p) / length);
      }
    },
  );
  cuts.sort((x, y) => x - y);
  return cuts.slice(1).every((t, i) => {
    const middle = (t + cuts[i]) / 2;
    return contains({
      x: a.x + (b.x - a.x) * middle,
      y: a.y + (b.y - a.y) * middle,
    });
  });
}

const roomPolygonsCache = new WeakMap<Project, Map<string, Point[][]>>();
function roomRoutingPolygons(project: Project, room: Room): Point[][] {
  let perRoom = roomPolygonsCache.get(project);
  if (!perRoom) roomPolygonsCache.set(project, (perRoom = new Map()));
  const cached = perRoom.get(room.id);
  if (cached) return cached;
  const polygons = [
    room.polygon,
    ...project.walls
      .filter((wall) => room.wallIds.includes(wall.id))
      .map((wall) =>
        footprintCorners(
          {
            x: (wall.start.x + wall.end.x) / 2,
            y: (wall.start.y + wall.end.y) / 2,
          },
          distance(wall.start, wall.end),
          wall.thickness,
          Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x),
        ),
      ),
  ];
  perRoom.set(room.id, polygons);
  return withSolidWalls(project, room.floorId, polygons);
}

/** Try orthogonal elbows first; use a visibility path around concave boundaries. */
export function indoorRoute(
  project: Project,
  floorId: string,
  start: Point,
  end: Point,
  polygons?: Point[][],
): Point[] {
  const room = project.rooms.find(
    (candidate) =>
      candidate.floorId === floorId &&
      candidate.geometryStatus === "closed" &&
      [start, end].every(
        (point) =>
          pointInPolygon(point, candidate.polygon) ||
          candidate.polygon.some((vertex, index) =>
            onSegment(
              point,
              vertex,
              candidate.polygon[(index + 1) % candidate.polygon.length],
            ),
          ),
      ),
  );
  polygons ??= room
    ? roomRoutingPolygons(project, room)
    : floorRoutingPolygons(project, floorId);
  // Partially drawn plans leave no walkable polygon: keep devices connectable.
  // Con un muro non forabile in mezzo è meglio nessun percorso che un foro.
  const direct = () =>
    samePoint(start, end)
      ? [start]
      : drillsSolidWall(project, floorId, [start, end])
        ? []
        : [start, end];
  // Fuori piano il grafo di visibilità non può collegare nulla: stesso esito,
  // senza esplorare tutti i vertici (era il blocco su piante grandi).
  const bounds = floorBounds(polygons);
  if (
    !insideFloor(start, polygons, bounds) ||
    !insideFloor(end, polygons, bounds)
  )
    return direct();
  for (const corner of [
    { x: start.x, y: end.y },
    { x: end.x, y: start.y },
  ]) {
    if (
      segmentInsideFloor(start, corner, polygons) &&
      segmentInsideFloor(corner, end, polygons)
    )
      return [start, corner, end].filter(
        (p, i, all) => i === 0 || !samePoint(p, all[i - 1]),
      );
  }
  // A* sulla griglia del piano: qualche millisecondo anche su piante grandi,
  // dove il grafo di visibilità completo impiegava secondi per ogni coppia.
  const gridPath = planPath(polygons, start, end, {
    inside: (a, b) => segmentInsideFloor(a, b, polygons),
  });
  if (gridPath) return gridPath;
  return direct();
}
