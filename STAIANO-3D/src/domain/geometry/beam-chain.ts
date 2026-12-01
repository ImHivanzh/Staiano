import type { Point, Project, Room, Wall } from "@/schemas/project";
import { newId } from "@/domain/project";
import { add, distance, pointInPolygon, scale } from "./primitives";
import { addPillar } from "./pillars";

/** Tolleranza fra la fine di un muro e l'inizio del successivo. */
const CHAIN_TOLERANCE_M = 0.01;
const NOT_CONTIGUOUS =
  "I muri selezionati non sono contigui: selezionare muri che si toccano in fila.";
const BRANCHED =
  "I muri selezionati si diramano: selezionare una linea continua, senza incroci.";

/**
 * Riordina i muri lungo un'unica catena e li orienta in sequenza: la fine di
 * ciascuno tocca l'inizio del successivo. Una diramazione o un muro staccato
 * rendono la catena non valida.
 */
function chainWalls(walls: Wall[]): Wall[] {
  const adjacent = (a: Wall, b: Wall) =>
    distance(a.start, b.start) <= CHAIN_TOLERANCE_M ||
    distance(a.start, b.end) <= CHAIN_TOLERANCE_M ||
    distance(a.end, b.start) <= CHAIN_TOLERANCE_M ||
    distance(a.end, b.end) <= CHAIN_TOLERANCE_M;
  const neighbours = walls.map((wall, i) =>
    walls.flatMap((other, j) => (i !== j && adjacent(wall, other) ? [j] : [])),
  );
  if (neighbours.some((list) => list.length > 2)) throw new Error(BRANCHED);
  // Catena aperta: si parte da un estremo. Ciclo chiuso: un muro qualsiasi.
  const first = Math.max(
    0,
    neighbours.findIndex((list) => list.length === 1),
  );
  const order: number[] = [];
  let current: number | undefined = first;
  while (current !== undefined && !order.includes(current)) {
    order.push(current);
    current = neighbours[current].find((index) => !order.includes(index));
  }
  if (order.length !== walls.length) throw new Error(NOT_CONTIGUOUS);
  const chain = [walls[order[0]]];
  for (const index of order.slice(1)) {
    const wall = walls[index];
    const previous = chain.at(-1)!;
    if (distance(previous.end, wall.start) <= CHAIN_TOLERANCE_M)
      chain.push(wall);
    else if (distance(previous.end, wall.end) <= CHAIN_TOLERANCE_M)
      chain.push({ ...wall, start: wall.end, end: wall.start });
    else throw new Error(NOT_CONTIGUOUS);
  }
  return chain;
}

/** Normale verso la stanza: quella il cui punto spostato di mezzo spessore cade dentro un ambiente. */
function inwardNormal(wall: Wall, rooms: Room[]): Point {
  const dx = wall.end.x - wall.start.x,
    dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-9) throw new Error("Muro di lunghezza nulla.");
  const normal = { x: -dy / length, y: dx / length };
  const middle = {
    x: (wall.start.x + wall.end.x) / 2,
    y: (wall.start.y + wall.end.y) / 2,
  };
  const probe = wall.thickness / 2 + CHAIN_TOLERANCE_M;
  if (
    rooms.some((room) =>
      pointInPolygon(add(middle, scale(normal, probe)), room.polygon),
    )
  )
    return normal;
  if (
    rooms.some((room) =>
      pointInPolygon(add(middle, scale(normal, -probe)), room.polygon),
    )
  )
    return scale(normal, -1);
  // Nessuna stanza adiacente: il nastro resta sull'asse del muro.
  return { x: 0, y: 0 };
}

/**
 * Catena valida per la falsa trave: muri del piano attivo, almeno due, tutti
 * in fila. Serve al comando per dirsi disponibile prima del commit.
 */
export function canBeamChain(
  project: Project,
  floorId: string,
  wallIds: string[],
): boolean {
  const ids = [...new Set(wallIds)];
  if (ids.length < 2) return false;
  const selected = ids.map((id) =>
    project.walls.find((wall) => wall.id === id),
  );
  if (selected.some((wall) => !wall || wall.floorId !== floorId)) return false;
  try {
    chainWalls(selected as Wall[]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Falsa trave cava che segue i muri selezionati: un segmento per muro, stesso
 * `chainId`, agganciato alla faccia interna della stanza. I segmenti possono
 * compenetrarsi allo spigolo: è cartongesso, non serve una geometria a unione.
 */
export function addBeamChain(
  project: Project,
  floorId: string,
  wallIds: string[],
  sectionMm = 300,
  heightMm = 300,
): Project {
  const ids = [...new Set(wallIds)];
  if (ids.length < 2)
    throw new Error("Selezionare almeno due muri contigui.");
  const selected = ids.map((id) =>
    project.walls.find((wall) => wall.id === id),
  );
  if (selected.some((wall) => !wall))
    throw new Error("Muro selezionato inesistente.");
  const chain = selected as Wall[];
  if (chain.some((wall) => wall.floorId !== floorId))
    throw new Error("Tutti i muri devono appartenere al piano attivo.");
  const ordered = chainWalls(chain);
  const rooms = project.rooms.filter((room) => room.floorId === floorId);
  const chainId = newId();
  let next = project;
  for (const wall of ordered) {
    const lengthMm = Math.round(distance(wall.start, wall.end) * 1000);
    if (lengthMm <= 0 || lengthMm > 10000)
      throw new Error(
        "La falsa trave può essere lunga al massimo 10 m per segmento.",
      );
    const normal = inwardNormal(wall, rooms);
    const middle = {
      x: (wall.start.x + wall.end.x) / 2,
      y: (wall.start.y + wall.end.y) / 2,
    };
    next = addPillar(next, floorId, {
      kind: "beam",
      hollow: true,
      chainId,
      position: add(middle, scale(normal, wall.thickness / 2 + sectionMm / 2000)),
      rotation: Math.atan2(
        wall.end.y - wall.start.y,
        wall.end.x - wall.start.x,
      ),
      widthMm: lengthMm,
      depthMm: sectionMm,
      heightMm,
    });
  }
  return next;
}
