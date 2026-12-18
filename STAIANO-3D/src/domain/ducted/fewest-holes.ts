import type { Project } from "@/schemas/project";

type Room = Project["rooms"][number];

/** Due stanze confinano se hanno lati paralleli affacciati entro un muro. */
function adjacent(a: Room, b: Room): boolean {
  for (let i = 0; i < a.polygon.length; i++) {
    const p = a.polygon[i],
      q = a.polygon[(i + 1) % a.polygon.length],
      length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length < 1e-6) continue;
    const ux = (q.x - p.x) / length,
      uy = (q.y - p.y) / length;
    for (let j = 0; j < b.polygon.length; j++) {
      const r = b.polygon[j],
        s = b.polygon[(j + 1) % b.polygon.length];
      // Distanza dei due estremi dalla retta del lato: ≤ 60 cm di muro.
      const off = [r, s].map((v) =>
        Math.abs((v.x - p.x) * uy - (v.y - p.y) * ux),
      );
      if (off.some((d) => d > 0.6) || Math.abs(off[0] - off[1]) > 0.05)
        continue;
      const along = [r, s].map((v) => (v.x - p.x) * ux + (v.y - p.y) * uy);
      // Almeno 30 cm affacciati: un angolo in comune non è un passaggio.
      if (
        Math.min(length, Math.max(...along)) - Math.max(0, Math.min(...along)) >
        0.3
      )
        return true;
    }
  }
  return false;
}

/**
 * Catena di stanze dalla partenza all'arrivo che attraversa meno muri; a parità
 * di fori vince la più corta. null se non sono collegate.
 */
export function fewestWallRooms(
  project: Project,
  floorId: string,
  fromRoomId: string,
  toRoomId: string,
): string[] | null {
  const rooms = project.rooms.filter(
    (room) => room.floorId === floorId && room.geometryStatus === "closed",
  );
  const start = rooms.find((room) => room.id === fromRoomId);
  if (!start) return null;
  const best = new Map([[start.id, { cost: 0, path: [start.id] }]]);
  const open = new Set([start]);
  while (open.size) {
    const room = [...open].sort(
      (a, b) => best.get(a.id)!.cost - best.get(b.id)!.cost,
    )[0];
    open.delete(room);
    const here = best.get(room.id)!;
    if (room.id === toRoomId) return here.path;
    for (const next of rooms) {
      if (next === room || !adjacent(room, next)) continue;
      // Un foro pesa 1; la distanza fra i centri decide solo i pareggi.
      const cost =
        here.cost +
        1 +
        Math.hypot(
          next.centroid.x - room.centroid.x,
          next.centroid.y - room.centroid.y,
        ) /
          10000;
      if (cost >= (best.get(next.id)?.cost ?? Infinity)) continue;
      best.set(next.id, { cost, path: [...here.path, next.id] });
      open.add(next);
    }
  }
  return null;
}

type Point = { x: number; y: number };

const side = (a: Point, b: Point, c: Point) =>
  Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

/** Fori di un percorso: quante volte la spezzata passa l'asse di un muro. */
export function wallCrossings(
  project: Project,
  floorId: string,
  points: Point[],
): number {
  let holes = 0;
  for (const wall of project.walls) {
    if (wall.floorId !== floorId) continue;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      if (
        side(a, b, wall.start) * side(a, b, wall.end) < 0 &&
        side(wall.start, wall.end, a) * side(wall.start, wall.end, b) < 0
      )
        holes++;
    }
  }
  return holes;
}

/**
 * Il percorso vincolato alla catena di stanze si prova solo se quello libero
 * fora più del necessario, e vince solo se fora davvero meno.
 */
export function routeWithFewestHoles<T extends Point>(
  project: Project,
  floorId: string,
  chain: string[] | null,
  route: (roomIds?: string[]) => T[],
): T[] {
  const free = route();
  if (!chain) return free;
  const holes = wallCrossings(project, floorId, free);
  if (holes <= chain.length - 1) return free;
  const bound = route(chain);
  return bound.length && wallCrossings(project, floorId, bound) < holes
    ? bound
    : free;
}
