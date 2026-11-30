import { distance, signedArea } from "@/domain/geometry/primitives";
import type { Point, Room } from "@/schemas/project";

/** Un punto luce della striscia LED perimetrale, in coordinate di pianta. */
export type InteriorLightPosition = {
  roomId: string;
  x: number;
  z: number;
  ceilingM: number;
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

/** Segmenti della striscia LED lungo il perimetro interno, alla quota del soffitto. */
export function interiorLightStrips(rooms: readonly Room[]) {
  return rooms.flatMap((room) => {
    const ceilingM = room.ceilingHeightM ?? room.heightM;
    if (ceilingM <= 0 || room.polygon.length < 3) return [];
    const counterClockwise = signedArea(room.polygon) >= 0;
    return room.polygon.flatMap((a, index) => {
      const b = room.polygon[(index + 1) % room.polygon.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < 0.25) return [];
      const nx = counterClockwise ? -dy / length : dy / length;
      const ny = counterClockwise ? dx / length : -dx / length;
      return [
        {
          key: `${room.id}-${index}`,
          x: (a.x + b.x) / 2 + nx * 0.055,
          z: (a.y + b.y) / 2 + ny * 0.055,
          y: ceilingM - 0.025,
          length,
          rotation: -Math.atan2(dy, dx),
        },
      ];
    });
  });
}
