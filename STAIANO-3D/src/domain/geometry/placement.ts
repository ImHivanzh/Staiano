import type { Point, Room, Wall } from "@/schemas/project";
import { add, distance, projection, scale, subtract } from "./primitives";
import { drywallSideForRoom } from "./drywall-sides";
/** Net usable face, independent of wall axis and neighboring wall thickness. */
export function roomWallSpan(
  room: Room,
  wall: Wall,
): { start: Point; end: Point; lengthM: number } | null {
  const edges = room.polygon.map((a, i) => ({
    start: a,
    end: room.polygon[(i + 1) % room.polygon.length],
  }));
  const half = wall.thickness / 2;
  const exact = edges.filter((e) =>
    [e.start, e.end].every(
      (p) =>
        Math.abs(distance(p, projection(p, wall.start, wall.end)) - half) <
        1e-4,
    ),
  );
  // Muri non ortogonali o più corti del lato stanza: l'angolo del contorno cade
  // oltre la fine del muro e la distanza dal segmento sbaglia. Vale la distanza
  // dalla retta, purché il lato stia sul muro (metà lato dentro l'estensione).
  const wallLength = distance(wall.start, wall.end);
  const lineDistance = (p: Point) =>
    wallLength < 1e-9
      ? Infinity
      : Math.abs(
          (wall.end.x - wall.start.x) * (p.y - wall.start.y) -
            (wall.end.y - wall.start.y) * (p.x - wall.start.x),
        ) / wallLength;
  const segments = exact.length
    ? exact
    : edges.filter((e) => {
        const mid = { x: (e.start.x + e.end.x) / 2, y: (e.start.y + e.end.y) / 2 };
        return (
          [e.start, e.end].every((p) => Math.abs(lineDistance(p) - half) < 1e-3) &&
          Math.abs(distance(mid, projection(mid, wall.start, wall.end)) - half) <
            1e-3
        );
      });
  const span =
    segments
      .map((e) => ({ ...e, lengthM: distance(e.start, e.end) }))
      .sort((a, b) => b.lengthM - a.lengthM)[0] ?? null;
  const offset = drywallSideForRoom(wall, room.id)?.offsetM ?? 0;
  if (!span || offset <= 0) return span;
  const dx = (-(span.end.y - span.start.y) / span.lengthM) * offset;
  const dy = ((span.end.x - span.start.x) / span.lengthM) * offset;
  return {
    ...span,
    start: { x: span.start.x + dx, y: span.start.y + dy },
    end: { x: span.end.x + dx, y: span.end.y + dy },
  };
}
export function positionAlongRoomWall(
  room: Room,
  wall: Wall,
  offsetM: number,
  depthM: number,
): Point {
  const span = roomWallSpan(room, wall);
  if (!span)
    throw new Error("Parete non associata al contorno interno stanza.");
  const v = scale(subtract(span.end, span.start), 1 / span.lengthM);
  // polygon is CCW in metric coordinates, so interior is on its left.
  return add(
    add(span.start, scale(v, offsetM)),
    scale({ x: -v.y, y: v.x }, depthM / 2 + 0.02),
  );
}
/**
 * Centro di un corpo ad incasso: la faccia anteriore resta a filo della faccia
 * interna della parete (2 mm di gola), il resto del corpo va nella muratura o
 * nella controparete.
 */
export function positionRecessedAlongRoomWall(
  room: Room,
  wall: Wall,
  offsetM: number,
  depthM: number,
): Point {
  const span = roomWallSpan(room, wall);
  if (!span)
    throw new Error("Parete non associata al contorno interno stanza.");
  const v = scale(subtract(span.end, span.start), 1 / span.lengthM);
  const normal = { x: -v.y, y: v.x };
  return add(
    add(span.start, scale(v, offsetM)),
    scale(normal, -(depthM / 2 - 0.002)),
  );
}

/**
 * Bocchetta a parete: dietro un cartongesso abbastanza profondo il corpo sta
 * nella controparete e fuori esce soltanto la griglia (o la feritoia).
 */
export function positionWallTerminal(
  room: Room,
  wall: Wall,
  offsetM: number,
  depthM: number,
): Point {
  return depthM > 0 &&
    (drywallSideForRoom(wall, room.id)?.offsetM ?? 0) >= depthM
    ? positionRecessedAlongRoomWall(room, wall, offsetM, depthM)
    : positionAlongRoomWall(room, wall, offsetM, depthM);
}
