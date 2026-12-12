import type { Point, Project, Room, Wall } from "@/schemas/project";
import {
  area,
  bounds,
  centroid,
  distance,
  pointInPolygon,
  projection,
  samePoint,
  selfIntersects,
  subtract,
} from "./primitives";
import { addPillar } from "./pillars";
import { minimumCeilingHeightM } from "./ceilings";

/** Sotto questa superficie il contorno non lascia spazio fra i pannelli. */
const MIN_OUTLINE_AREA_M2 = 0.005;
/**
 * Scarto dal filo interno del muro: il clic cade sulla fascia del muro (che è
 * spessa) o appena dentro l'ambiente, non solo sulla mezzeria invisibile.
 */
const WALL_FACE_TOLERANCE_M = 0.05;

/**
 * Contorno chiuso del finto pilastro: almeno tre vertici, superficie utile e
 * nessun lato che ne incrocia un altro. null se non è ancora una figura chiusa.
 */
export function drywallOutline(points: Point[]): Point[] | null {
  const ring: Point[] = [];
  for (const point of points)
    if (!ring.length || !samePoint(point, ring.at(-1)!, 1e-4)) ring.push(point);
  if (ring.length > 1 && samePoint(ring[0], ring.at(-1)!, 1e-4)) ring.pop();
  if (ring.length < 3 || area(ring) < MIN_OUTLINE_AREA_M2) return null;
  return selfIntersects(ring) ? null : ring;
}

type BoundaryPoint = {
  point: Point;
  edge: number;
  t: number;
  distance: number;
};

/** Punto più vicino sul bordo del poligono, con lato e posizione lungo il lato. */
function boundaryProjection(point: Point, polygon: Point[]): BoundaryPoint {
  let best: BoundaryPoint | null = null;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length],
      hit = projection(point, a, b),
      length = distance(a, b);
    const candidate = {
      point: hit,
      edge: i,
      t: length > 1e-9 ? distance(a, hit) / length : 0,
      distance: distance(point, hit),
    };
    if (!best || candidate.distance < best.distance) best = candidate;
  }
  return best!;
}

/** Vertici del bordo attraversati andando da `from` a `to` in verso orario. */
function boundaryVertices(
  from: BoundaryPoint,
  to: BoundaryPoint,
  polygon: Point[],
) {
  const out: Point[] = [];
  // Sullo stesso lato a passo crescente non si passa da nessun vertice.
  if (from.edge === to.edge && from.t <= to.t) return out;
  let edge = from.edge;
  do {
    edge = (edge + 1) % polygon.length;
    // Il vertice di arrivo (inizio del lato di `to`) è l'angolo fra i due
    // lati: senza, la chiusura taglia in diagonale invece di passarci.
    out.push(polygon[edge]);
    if (edge === to.edge) break;
  } while (edge !== from.edge && out.length <= polygon.length);
  return out;
}

function arcLength(points: Point[]) {
  let total = 0;
  for (let i = 1; i < points.length; i++)
    total += distance(points[i - 1], points[i]);
  return total;
}

const boundaryArc = (
  from: BoundaryPoint,
  to: BoundaryPoint,
  polygon: Point[],
) => [from.point, ...boundaryVertices(from, to, polygon), to.point];

function nearestWall(
  walls: Pick<Wall, "start" | "end" | "thickness">[],
  point: Point,
) {
  let best: {
    wall: Pick<Wall, "start" | "end" | "thickness">;
    distance: number;
  } | null = null;
  for (const wall of walls) {
    const gap = distance(point, projection(point, wall.start, wall.end));
    if (!best || gap < best.distance) best = { wall, distance: gap };
  }
  return best?.wall ?? null;
}

const insideRoom = (point: Point, polygon: Point[]) =>
  pointInPolygon(point, polygon) ||
  boundaryProjection(point, polygon).distance < 0.02;

/**
 * Chiude il contorno sui muri esistenti: primo e ultimo punto si appoggiano a
 * un muro, il bordo della stanza li raggiunge seguendo il tratto più corto.
 * Serve al finto pilastro disegnato in traversale con due segmenti.
 */
export function wallClosure(
  rooms: Pick<Room, "polygon">[],
  walls: Pick<Wall, "start" | "end" | "thickness">[],
  points: Point[],
): Point[] | null {
  if (points.length < 3) return null;
  const first = points[0],
    last = points[points.length - 1],
    middle = points.slice(1, -1);
  const firstWall = nearestWall(walls, first),
    lastWall = nearestWall(walls, last);
  if (!firstWall || !lastWall) return null;
  let best: { ring: Point[]; area: number } | null = null;
  for (const room of rooms) {
    const from = boundaryProjection(first, room.polygon),
      to = boundaryProjection(last, room.polygon);
    // Il clic sta sulla fascia del muro o appena dentro il filo interno.
    if (from.distance > firstWall.thickness / 2 + WALL_FACE_TOLERANCE_M)
      continue;
    if (to.distance > lastWall.thickness / 2 + WALL_FACE_TOLERANCE_M)
      continue;
    if (middle.some((point) => !insideRoom(point, room.polygon))) continue;
    // La chiusura è il tratto di bordo più corto: sui muri adiacenti passa
    // dall'angolo, sullo stesso muro corre lungo la faccia.
    const back = boundaryArc(to, from, room.polygon),
      forward = boundaryArc(from, to, room.polygon);
    const closing =
      arcLength(back) <= arcLength(forward)
        ? back.slice(1, -1)
        : forward.slice(1, -1).reverse();
    const ring = drywallOutline([from.point, ...middle, to.point, ...closing]);
    if (!ring) continue;
    const outlineArea = area(ring);
    if (!best || outlineArea < best.area) best = { ring, area: outlineArea };
  }
  return best?.ring ?? null;
}

export function drywallWallClosure(
  project: Project,
  floorId: string,
  points: Point[],
) {
  return wallClosure(
    project.rooms.filter((room) => room.floorId === floorId),
    project.walls.filter((wall) => wall.floorId === floorId),
    points,
  );
}

/**
 * Finto pilastro dal contorno disegnato: il poligono diventa l'impronta,
 * `position` il centro dell'area e l'altezza arriva al controsoffitto minimo.
 */
export function addDrywallFromOutline(
  project: Project,
  floorId: string,
  outline: Point[],
): Project {
  const ring = drywallOutline(outline);
  if (!ring)
    throw new Error(
      "Contorno non chiuso: servono almeno tre punti e una superficie libera.",
    );
  const position = centroid(ring);
  const box = bounds(ring);
  const room =
    project.rooms.find(
      (r) => r.floorId === floorId && pointInPolygon(position, r.polygon),
    ) ??
    project.rooms.find(
      (r) =>
        r.floorId === floorId &&
        ring.some((point) => pointInPolygon(point, r.polygon)),
    );
  const ceiling = room ? minimumCeilingHeightM(project, room, ring) : 0;
  const heightM =
    ceiling > 0
      ? ceiling
      : (room?.ceilingHeightM ?? project.projectSettings.defaultHeightM);
  return addPillar(project, floorId, {
    kind: "drywall",
    position,
    rotation: 0,
    widthMm: Math.max(1, Math.round((box.maxX - box.minX) * 1000)),
    depthMm: Math.max(1, Math.round((box.maxY - box.minY) * 1000)),
    heightMm: Math.round(heightM * 1000),
    profile: ring.map((point) => subtract(point, position)),
  });
}
