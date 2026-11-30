import type { Room, Wall } from "@/schemas/project";
import { bounds, pointInPolygon } from "@/domain/geometry/primitives";
import type { OutdoorUnitLike } from "@/domain/hydronic/placement";

export type SceneFrame = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  base?: number;
};

export function sceneFrame(
  walls: Wall[],
  rooms: Room[],
  defaultHeight: number,
  outdoorUnits: OutdoorUnitLike[] = [],
): SceneFrame {
  const box = bounds(walls.flatMap((wall) => [wall.start, wall.end]));
  const padding = Math.max(0.1, ...walls.map((wall) => wall.thickness / 2));
  const frame: SceneFrame = {
    minX: box.minX - padding,
    maxX: box.maxX + padding,
    minZ: box.minY - padding,
    maxZ: box.maxY + padding,
    height: Math.max(
      defaultHeight,
      ...rooms.map((room) => room.roof?.ridgeHeightM ?? room.heightM),
      ...walls.map((wall) => wall.height ?? 0),
    ),
  };
  for (const unit of outdoorUnits) {
    const radius = Math.hypot(unit.widthMm, unit.depthMm) / 2000 + 0.3;
    frame.minX = Math.min(frame.minX, unit.position.x - radius);
    frame.maxX = Math.max(frame.maxX, unit.position.x + radius);
    frame.minZ = Math.min(frame.minZ, unit.position.y - radius);
    frame.maxZ = Math.max(frame.maxZ, unit.position.y + radius);
    frame.height = Math.max(
      frame.height,
      unit.elevationM + unit.heightMm / 2000,
    );
  }
  return frame;
}

/**
 * Normale esterna del muro: quella che esce dalla stanza. Si sceglie testando
 * un punto per lato contro il poligono, non con la direzione dal baricentro:
 * nei locali a L il baricentro non è perpendicolare al muro e il taglio
 * cambiava lato mentre la camera girava attorno a uno spigolo.
 */
function wallOutwardNormal(
  wall: Wall,
  room: Room,
): { x: number; z: number } | null {
  const dx = wall.end.x - wall.start.x;
  const dz = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dz);
  if (length < 1e-9) return null;
  const nx = -dz / length;
  const nz = dx / length;
  const midX = (wall.start.x + wall.end.x) / 2;
  const midZ = (wall.start.y + wall.end.y) / 2;
  const offset = wall.thickness / 2 + 0.01;
  const plus = pointInPolygon(
    { x: midX + nx * offset, y: midZ + nz * offset },
    room.polygon,
  );
  const minus = pointInPolygon(
    { x: midX - nx * offset, y: midZ - nz * offset },
    room.polygon,
  );
  if (plus !== minus) return plus ? { x: -nx, z: -nz } : { x: nx, z: nz };
  // Muro non esattamente sul bordo del poligono: si torna al baricentro.
  const ox = midX - room.centroid.x;
  const oz = midZ - room.centroid.y;
  const outside = Math.hypot(ox, oz);
  return outside < 1e-9 ? null : { x: ox / outside, z: oz / outside };
}

/** Cut the near envelope, while retaining the far walls that communicate real height. */
export function cameraCutWalls(
  walls: Wall[],
  rooms: Room[],
  camera: { x: number; z: number },
  top: boolean,
): Set<string> {
  const ids = new Set<string>();
  for (const wall of walls) {
    const neighbours = rooms.filter((room) => room.wallIds.includes(wall.id));
    if (top || neighbours.length !== 1) {
      ids.add(wall.id);
      continue;
    }
    const normal = wallOutwardNormal(wall, neighbours[0]);
    if (!normal) continue;
    const midX = (wall.start.x + wall.end.x) / 2;
    const midZ = (wall.start.y + wall.end.y) / 2;
    // Il taglio resta finché la camera non ha superato la faccia interna:
    // dentro il corpo del muro il gesso riempirebbe lo schermo.
    const facing = normal.x * (camera.x - midX) + normal.z * (camera.z - midZ);
    if (facing > -wall.thickness / 2) ids.add(wall.id);
  }
  return ids;
}
