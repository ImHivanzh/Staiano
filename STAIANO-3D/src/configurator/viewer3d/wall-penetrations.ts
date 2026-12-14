import type { Project, Wall } from "@/schemas/project";
import { distance, projection } from "@/domain/geometry/primitives";
import { roomWallSpan } from "@/domain/geometry/placement";
import { drywallSideForRoom } from "@/domain/geometry/drywall-sides";
import { airTerminalFaceWidthMm, linearTerminalSlots } from "@/domain/air-terminals/geometry";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { ductScenePaths } from "@/domain/ducted/collisions";
import { hydronicPipeRoute } from "@/domain/hydronic/routes";
import { airTerminalFamilyAtVersion } from "@/domain/catalogs/air-terminals";
import { isSlotOnlyAtCeiling } from "@/domain/geometry/slot-ceiling";
import { directEffectiveElevationM } from "@/domain/ducted/attached-plenums";

/** Foro quadrato in coordinate locali del muro: `left/right` da `wall.start`, `bottom/top` in quota. */
export type WallPenetration = {
  left: number;
  right: number;
  bottom: number;
  top: number;
};

/** Tubi idronici illustrativi: sezione minima sotto la quale il foro non si vede. */
const PIPE_SECTION_M = 0.022;
const PIPE_SIDE_M = Math.max(0.05, PIPE_SECTION_M + 0.03);
/** Intersezione sull'estremo del segmento: un waypoint appoggiato al filo del muro vale. */
const EPS = 1e-9;

/**
 * Bocchetta a parete incassata nella controparete: stessa condizione del foro
 * (cartongesso con segno >= profondità, corpo a filo span meno 2 mm).
 */
export function isRecessedWallTerminal(
  project: Project,
  terminal: Project["airTerminals"][number],
): boolean {
  const depth = (terminal.depthMm ?? 0) / 1000;
  if (terminal.mounting !== "wall" || needsTerminalReconfiguration(terminal) || terminal.elevationM == null || depth <= 0)
    return false;
  const wall = project.walls.find((item) => item.id === terminal.wallId);
  const room = project.rooms.find((item) => item.id === terminal.roomId);
  if (!wall || !room) return false;
  const side = drywallSideForRoom(wall, terminal.roomId);
  if (!side || side.offsetM < depth) return false;
  const span = roomWallSpan(room, wall);
  if (!span) return false;
  const fromFace = distance(terminal.position, projection(terminal.position, span.start, span.end));
  return Math.abs(fromFace - (depth / 2 - 0.002)) <= 0.005;
}

/**
 * Terminale di cui si vede solo il nero delle feritoie: incassato a parete
 * (`isRecessedWallTerminal`) oppure lineare a soffitto sotto controsoffitto
 * modellato (`isSlotOnlyCeilingTerminal`). Il chiamante verifica anche
 * `variant.slotCount`, come già faceva il ramo a parete.
 */
export function isSlotOnlyTerminal(
  project: Project,
  terminal: Project["airTerminals"][number],
): boolean {
  if (isRecessedWallTerminal(project, terminal)) return true;
  if (needsTerminalReconfiguration(terminal)) return false;
  const room = project.rooms.find((item) => item.id === terminal.roomId);
  const direct = project.plenums?.some((plenum) => plenum.directTerminalId === terminal.id);
  // Quota effettiva: la diretta sul fondo sopra il controsoffitto scende al
  // piano del soffitto (clamp di syncAttachedPlenums) anche prima del sync
  // che congela la quota salvata — il predicato la valuta già lì.
  const ceilingTerminal = direct
    ? {
        ...terminal,
        mounting: "ceiling" as const,
        elevationM: directEffectiveElevationM(project, terminal),
      }
    : terminal;
  return !!room && isSlotOnlyAtCeiling(project, room, ceilingTerminal);
}

/** Aperture della sola lastra frontale: lasciano visibile la cavità delle bocchette incassate. */
export function recessedTerminalOpenings(project: Project, wall: Wall, roomId: string): WallPenetration[] {
  const room = project.rooms.find((item) => item.id === roomId);
  const side = drywallSideForRoom(wall, roomId);
  const span = room && roomWallSpan(room, wall);
  const length = distance(wall.start, wall.end);
  if (!room || !side || !span || length < 1e-8) return [];
  const tx = (wall.end.x - wall.start.x) / length;
  const ty = (wall.end.y - wall.start.y) / length;
  return project.airTerminals.flatMap((terminal) => {
    if (terminal.wallId !== wall.id || terminal.roomId !== roomId || !isRecessedWallTerminal(project, terminal)) return [];
    const along = (terminal.position.x - wall.start.x) * tx + (terminal.position.y - wall.start.y) * ty;
    const faceWidthM = airTerminalFaceWidthMm(terminal) / 1000;
    const width = (terminal.wallVertical ? terminal.heightMm : airTerminalFaceWidthMm(terminal)) / 1000;
    const height = (terminal.wallVertical ? airTerminalFaceWidthMm(terminal) : terminal.heightMm) / 1000;
    const variant = airTerminalFamilyAtVersion(terminal.family, terminal.catalogVersion)?.variants.find((v) => v.id === terminal.productId);
    if (variant?.slotCount) {
      const slots = linearTerminalSlots(variant, faceWidthM, terminal.heightMm / 1000, 0);
      return slots.flatMap((slot) => {
        const [cx, cy] = slot.position;
        const [sx, sy] = slot.scale;
        const hole = terminal.wallVertical
          ? { left: along - cy - sy / 2, right: along - cy + sy / 2, bottom: terminal.elevationM! + cx - sx / 2, top: terminal.elevationM! + cx + sx / 2 }
          : { left: along + cx - sx / 2, right: along + cx + sx / 2, bottom: terminal.elevationM! + cy - sy / 2, top: terminal.elevationM! + cy + sy / 2 };
        return hole.right > hole.left && hole.top > hole.bottom ? [hole] : [];
      });
    }
    const inset = 0.003;
    if (width <= 2 * inset || height <= 2 * inset) return [];
    const halfWidth = width / 2 - inset, halfHeight = height / 2 - inset;
    if (terminal.shape === "circle") {
      // I pannelli sono rettangolari: piccole fasce interne approssimano il foro
      // ellittico senza aprire gli angoli oltre il bordo della bocchetta.
      return Array.from({ length: 48 }, (_, i) => {
        const low = -1 + i * 2 / 48, high = -1 + (i + 1) * 2 / 48;
        const halfChord = halfWidth * Math.sqrt(Math.max(0, 1 - Math.max(Math.abs(low), Math.abs(high)) ** 2));
        return { left: along - halfChord, right: along + halfChord, bottom: terminal.elevationM! + low * halfHeight, top: terminal.elevationM! + high * halfHeight };
      }).filter((hole) => hole.right > hole.left);
    }
    return [{ left: along - halfWidth, right: along + halfWidth, bottom: terminal.elevationM! - halfHeight, top: terminal.elevationM! + halfHeight }];
  });
}

type Passage = {
  points: readonly { x: number; y: number; elevationM: number }[];
  /** Lato del foro lungo la parete e in quota, già comprensivo di gioco. */
  sideX: number;
  sideY: number;
};

/** Fori su una copia del muro traslata lungo la parete (controparete, strati). */
export function shiftPenetrations(
  holes: readonly WallPenetration[],
  shiftM: number,
): WallPenetration[] {
  return holes.map((hole) => ({
    ...hole,
    left: hole.left - shiftM,
    right: hole.right - shiftM,
  }));
}

/** Un giro di `hydronicPipeRoute` per piano, non per muro. */
const pipePassagesCache = new WeakMap<Project, Map<string, Passage[]>>();

function pipePassages(project: Project, floorId: string): Passage[] {
  let byFloor = pipePassagesCache.get(project);
  if (!byFloor) pipePassagesCache.set(project, (byFloor = new Map()));
  const cached = byFloor.get(floorId);
  if (cached) return cached;
  const passages: Passage[] = [];
  for (const system of project.hydronicSystems ?? []) {
    if (system.outdoorUnit.floorId !== floorId) continue;
    for (const fanCoilId of system.fanCoilIds) {
      const points = hydronicPipeRoute(project, system, fanCoilId);
      if (points.length)
        passages.push({ points, sideX: PIPE_SIDE_M, sideY: PIPE_SIDE_M });
    }
  }
  byFloor.set(floorId, passages);
  return passages;
}

/**
 * Fori di canali e tubi nei muri. Il foro nasce dalla partizione dei pannelli
 * (`wallPanels`), non da CSG: restano le spallette e la scena non paga triangolazioni.
 */
export function wallPenetrations(
  project: Project,
  wall: Wall,
): WallPenetration[] {
  const length = distance(wall.start, wall.end);
  if (length < 1e-8) return [];
  const sx = wall.start.x,
    sy = wall.start.y,
    wx = wall.end.x - sx,
    wy = wall.end.y - sy;
  const passages: Passage[] = ductScenePaths(project, wall.floorId).map(
    (path) => {
      // Rettangolare: il foro è largo quanto il canale, non quanto la diagonale.
      const rectangular = path.duct?.shape === "rectangle";
      const width = rectangular
        ? (path.duct?.widthMm ?? 0) / 1000
        : path.diameterMm / 1000;
      const height = rectangular
        ? (path.duct?.heightMm ?? 0) / 1000
        : path.diameterMm / 1000;
      // Il flessibile è isolato: il foro deve contenere la calza (diametro
      // esterno), altrimenti il muro taglia l'isolante che passa.
      const outer = path.flexible ? path.radiusM * 2 : 0;
      return {
        points: path.points,
        sideX: Math.max(0.05, Math.max(width, outer) + 0.03),
        sideY: Math.max(0.05, Math.max(height, outer) + 0.03),
      };
    },
  );
  passages.push(...pipePassages(project, wall.floorId));
  const holes: WallPenetration[] = [];
  for (const { points, sideX, sideY } of passages)
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      const r = { x: b.x - a.x, y: b.y - a.y },
        q = { x: sx - a.x, y: sy - a.y };
      const den = r.x * wy - r.y * wx;
      // Parallelo al muro o percorso in colonna: nessun attraversamento da forare.
      if (Math.abs(den) < 1e-9) continue;
      const rawT = (q.x * wy - q.y * wx) / den,
        rawU = (q.x * r.y - q.y * r.x) / den;
      if (
        rawT < -EPS ||
        rawT > 1 + EPS ||
        rawU < -EPS ||
        rawU > 1 + EPS
      )
        continue;
      const t = Math.min(1, Math.max(0, rawT)),
        u = Math.min(1, Math.max(0, rawU));
      const elevation = a.elevationM + t * (b.elevationM - a.elevationM);
      // Un flessibile in salita o obliquo attraversa il muro di taglio: il foro
      // deve coprire la sezione proiettata (Ø / cos), altrimenti la parete
      // affetta la calza e sembra fuori asse.
      const along = Math.hypot(r.x, r.y),
        climb = b.elevationM - a.elevationM,
        slant = Math.hypot(along, climb) || 1;
      const stretch = (value: number) =>
        Math.min(
          3,
          1 / Math.sqrt(Math.max(0.01, 1 - Math.min(1, Math.abs(value)) ** 2)),
        );
      const across = stretch((r.x * wx + r.y * wy) / (slant * length));
      const upwards = stretch(climb / slant);
      const halfX = (sideX / 2) * across,
        halfY = (sideY / 2) * upwards;
      holes.push({
        left: u * length - halfX,
        right: u * length + halfX,
        bottom: elevation - halfY,
        top: elevation + halfY,
      });
    }
  // Stesso passaggio visto da due segmenti dello stesso percorso: un solo foro.
  const unique: WallPenetration[] = [];
  for (const hole of holes) {
    const cx = (hole.left + hole.right) / 2,
      cy = (hole.bottom + hole.top) / 2;
    if (
      unique.some(
        (kept) =>
          Math.abs((kept.left + kept.right) / 2 - cx) < 0.001 &&
          Math.abs((kept.bottom + kept.top) / 2 - cy) < 0.001,
      )
    )
      continue;
    unique.push(hole);
  }
  return unique;
}
