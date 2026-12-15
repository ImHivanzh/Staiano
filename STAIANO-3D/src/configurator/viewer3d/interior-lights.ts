import { pointInPolygon, signedArea } from "@/domain/geometry/primitives";
import { roomLabelPoint } from "@/domain/geometry/room-label";
import type { Point, Room } from "@/schemas/project";

/** Un punto luce del perimetro, in coordinate di pianta. */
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
  // Arretramento dal muro: a 0,35m il faretto brucia la parete vicina
  // (hotspot nel path tracer). Negli ambienti stretti resta al minimo.
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  const inset = Math.min(
    0.9,
    Math.max(
      0.35,
      Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) *
        0.25,
    ),
  );
  let labelPoint: Point | undefined;
  const points = edges.map(({ a, b, length }) => {
    const dx = (b.x - a.x) / length;
    const dy = (b.y - a.y) / length;
    // Normale rivolta verso l'interno: a sinistra per un contorno antiorario.
    const nx = counterClockwise ? -dy : dy;
    const ny = counterClockwise ? dx : -dx;
    const point = {
      x: (a.x + b.x) / 2 + nx * inset,
      y: (a.y + b.y) / 2 + ny * inset,
    };
    if (pointInPolygon(point, polygon)) return point;
    // Piante concave/strette: l'arretramento può scavallare il braccio ed
    // uscire dalla stanza. Prima il centroide; se anche lui è fuori (è il
    // centroide areale, che in una pianta concava può cadere nella
    // rientranza), il punto etichetta, garantito dentro il poligono.
    if (pointInPolygon(room.centroid, polygon)) return room.centroid;
    labelPoint ??= roomLabelPoint(polygon);
    return labelPoint;
  });
  // Più fallback nella stessa stanza collasserebbero sullo stesso punto:
  // luci sovrapposte. Tieni il primo, scarta i duplicati esatti.
  const seen = new Set<string>();
  return points.filter((point) => {
    const key = `${point.x}|${point.y}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Luci interne: una ogni ~10 m², da 1 a 4 per stanza, mai più di maxLights.
 * Sono faretti invisibili: nessuna striscia LED disegnata in scena.
 */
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
