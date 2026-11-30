import { distance, lineIntersection, pointInPolygon, signedArea } from "@/domain/geometry/primitives";
import type { Point, Room } from "@/schemas/project";

/** Sezione della striscia LED e raccordo d'angolo, in metri. */
export const INTERIOR_STRIP = {
  /** Distanza del centro della striscia dal filo del muro. */
  insetM: 0.055,
  heightM: 0.018,
  depthM: 0.03,
  /** Raggio del raccordo che copre l'incrocio delle due strisce. */
  cornerRadiusM: 0.024,
  /** Il raccordo è un filo più alto della striscia per coprirne gli spigoli. */
  cornerHeightM: 0.021,
} as const;

/** Un punto luce della striscia LED perimetrale, in coordinate di pianta. */
export type InteriorLightPosition = {
  roomId: string;
  x: number;
  z: number;
  ceilingM: number;
};

/** Raccordo verticale che chiude l'angolo fra due strisce. */
export type InteriorLightCorner = {
  key: string;
  x: number;
  z: number;
  y: number;
  radiusM: number;
  heightM: number;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Punti al centro dei lati più lunghi, arretrati verso l'interno. */
function perimeterPoints(room: Room, count: number): Point[] {
  const polygon = room.polygon;
  if (polygon.length < 2) return [room.centroid];
  const counterClockwise = signedArea(polygon) >= 0;
  const edges = polygon
    .map((a, index) => {
      const b = polygon[(index + 1) % polygon.length];
      return { a, b, length: Math.hypot(b.x - a.x, b.y - a.y) };
    })
    .filter((edge) => edge.length > 0.2)
    .sort((first, second) => second.length - first.length)
    .slice(0, Math.max(1, count));
  if (!edges.length) return [room.centroid];
  return edges.map(({ a, b, length }) => {
    const dx = (b.x - a.x) / length;
    const dy = (b.y - a.y) / length;
    // Normale rivolta verso l'interno: a sinistra per un contorno antiorario.
    const nx = counterClockwise ? -dy : dy;
    const ny = counterClockwise ? dx : -dx;
    return {
      x: (a.x + b.x) / 2 + nx * 0.35,
      y: (a.y + b.y) / 2 + ny * 0.35,
    };
  });
}

/** Strisce LED perimetrali: una luce ogni ~10 m², da 1 a 4 per stanza, mai più di maxLights. */
export function interiorLightPositions(
  rooms: readonly Room[],
  maxLights = 10,
): InteriorLightPosition[] {
  const plans = rooms.map((room) => ({
    roomId: room.id,
    ceilingM: room.ceilingHeightM ?? room.heightM,
    points: perimeterPoints(
      room,
      clamp(Math.round(room.netAreaM2 / 10), 1, 4),
    ),
  }));
  const light = (plan: (typeof plans)[number], point: Point) => ({
    roomId: plan.roomId,
    x: point.x,
    z: point.y,
    ceilingM: plan.ceilingM,
  });
  let left = Math.max(0, Math.floor(maxLights));
  // Prima una luce per stanza, poi le restanti a giro: il tetto globale non
  // lascia stanze buie finché possono averne almeno una.
  const served = plans.filter((plan) => plan.points.length > 0).slice(0, left);
  const result = served.map((plan) => light(plan, plan.points[0]));
  left -= result.length;
  for (let index = 1; left > 0; index++) {
    const added = served.filter((plan) => plan.points[index]);
    if (!added.length) break;
    for (const plan of added) {
      if (left === 0) break;
      result.push(light(plan, plan.points[index]));
      left--;
    }
  }
  return result;
}

function inwardNormal(a: Point, b: Point, counterClockwise: boolean) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-9) return null;
  return counterClockwise
    ? { x: -dy / length, y: dx / length }
    : { x: dy / length, y: -dx / length };
}

/** Segmenti della striscia LED lungo il perimetro interno, alla quota del soffitto. */
export function interiorLightStrips(rooms: readonly Room[]) {
  return rooms.flatMap((room) => {
    const ceilingM = room.ceilingHeightM ?? room.heightM;
    if (ceilingM <= 0 || room.polygon.length < 3) return [];
    const counterClockwise = signedArea(room.polygon) >= 0;
    return room.polygon.flatMap((a, index) => {
      const b = room.polygon[(index + 1) % room.polygon.length];
      const normal = inwardNormal(a, b, counterClockwise);
      if (!normal) return [];
      const length = distance(a, b);
      if (length < 0.25) return [];
      return [
        {
          key: `${room.id}-${index}`,
          x: (a.x + b.x) / 2 + normal.x * INTERIOR_STRIP.insetM,
          z: (a.y + b.y) / 2 + normal.y * INTERIOR_STRIP.insetM,
          y: ceilingM - 0.025,
          length,
          rotation: -Math.atan2(b.y - a.y, b.x - a.x),
        },
      ];
    });
  });
}

/**
 * Raccordi d'angolo: un cilindro sul punto d'incontro delle due strisce copre
 * l'incrocio dei due segmenti, che altrimenti si compenetrano nello spigolo.
 */
export function interiorLightCorners(
  rooms: readonly Room[],
): InteriorLightCorner[] {
  return rooms.flatMap((room) => {
    const ceilingM = room.ceilingHeightM ?? room.heightM;
    if (ceilingM <= 0 || room.polygon.length < 3) return [];
    const counterClockwise = signedArea(room.polygon) >= 0;
    const count = room.polygon.length;
    const corners: InteriorLightCorner[] = [];
    for (let index = 0; index < count; index++) {
      const prev = room.polygon[(index - 1 + count) % count];
      const here = room.polygon[index];
      const next = room.polygon[(index + 1) % count];
      const before = inwardNormal(prev, here, counterClockwise);
      const after = inwardNormal(here, next, counterClockwise);
      if (!before || !after) continue;
      const inset = INTERIOR_STRIP.insetM;
      const beforeStart = {
        x: prev.x + before.x * inset,
        y: prev.y + before.y * inset,
      };
      const beforeEnd = {
        x: here.x + before.x * inset,
        y: here.y + before.y * inset,
      };
      const afterStart = {
        x: here.x + after.x * inset,
        y: here.y + after.y * inset,
      };
      const afterEnd = {
        x: next.x + after.x * inset,
        y: next.y + after.y * inset,
      };
      const corner = lineIntersection(
        beforeStart,
        beforeEnd,
        afterStart,
        afterEnd,
      );
      if (!corner) continue;
      // Spigoli quasi piatti: le strisce si toccano senza incrociarsi.
      if (distance(corner, here) > 0.5) continue;
      if (!pointInPolygon(corner, room.polygon)) continue;
      corners.push({
        key: `${room.id}-corner-${index}`,
        x: corner.x,
        z: corner.y,
        y: ceilingM - 0.025,
        radiusM: INTERIOR_STRIP.cornerRadiusM,
        heightM: INTERIOR_STRIP.cornerHeightM,
      });
    }
    return corners;
  });
}
