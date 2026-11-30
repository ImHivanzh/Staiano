import { bounds, pointInPolygon } from "@/domain/geometry/primitives";
import type { Point, Room } from "@/schemas/project";

/** Un faretto LED a soffitto, in coordinate di pianta (x, z) e quota soffitto. */
export type InteriorLightPosition = {
  roomId: string;
  x: number;
  z: number;
  ceilingM: number;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Centri di cella di una griglia sopra l'ingombro, solo quelli dentro il poligono. */
function gridPoints(room: Room, count: number): Point[] {
  const b = bounds(room.polygon);
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const inside: Point[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const point = {
        x: b.minX + ((col + 0.5) * (b.maxX - b.minX)) / cols,
        y: b.minY + ((row + 0.5) * (b.maxY - b.minY)) / rows,
      };
      if (pointInPolygon(point, room.polygon)) inside.push(point);
    }
  // Poligono molto irregolare o degenere: si resta sul baricentro.
  if (!inside.length) return [room.centroid];
  if (inside.length <= count) return inside;
  // Punti a intervalli regolari: i faretti restano distribuiti sulla stanza.
  return Array.from(
    { length: count },
    (_, index) => inside[Math.floor(((index + 0.5) * inside.length) / count)],
  );
}

/** Faretti automatici: uno ogni ~10 m², da 1 a 4 per stanza, mai più di maxLights. */
export function interiorLightPositions(
  rooms: readonly Room[],
  maxLights = 10,
): InteriorLightPosition[] {
  const plans = rooms.map((room) => ({
    roomId: room.id,
    ceilingM: room.ceilingHeightM ?? room.heightM,
    points: gridPoints(room, clamp(Math.round(room.netAreaM2 / 10), 1, 4)),
  }));
  const light = (plan: (typeof plans)[number], point: Point) => ({
    roomId: plan.roomId,
    x: point.x,
    z: point.y,
    ceilingM: plan.ceilingM,
  });
  let left = Math.max(0, Math.floor(maxLights));
  // Prima un faretto per stanza, poi i restanti a giro: il tetto globale non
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
