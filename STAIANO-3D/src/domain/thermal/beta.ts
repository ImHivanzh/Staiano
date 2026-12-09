import type { Point, Project, Room } from "@/schemas/project";
import { area, distance } from "@/domain/geometry/primitives";
import { roomWallSpan } from "@/domain/geometry/placement";
import { roofPlanes } from "@/domain/geometry/ceilings";
import { clipToConvex } from "@/domain/geometry/pillars";

/**
 * Calcolo termico beta UNI 12831 semplificato, per dimensionamento
 * preliminare. Niente ponti termici, apporti solari o apporti interni.
 * Il metodo convenzionale resta il default e non passa da qui.
 *
 * Le superfici di confine (pareti, tetto, pavimento) sono classificate
 * per quota: verso una stanza climatizzata adiacente non contribuiscono,
 * verso una stanza esclusa/non climatizzata vale la U dei divisori verso
 * esclusi, senza stanza adiacente sono verso l'esterno.
 */
export type ThermalBetaParams = Project["projectSettings"]["thermalBeta"];

export interface BetaRoomLoad {
  totalW: number;
  transmissionW: number;
  ventilationW: number;
  deltaT: number;
  /** Superficie opaca netta delle quote di parete verso l'esterno. */
  externalAreaM2: number;
  /** Quota di tetto gravata dalla U tetto (esterno o verso escluso). */
  roofAreaM2: number;
  /** Quota di pavimento gravata dalla U pavimento (esterno o verso escluso). */
  floorAreaM2: number;
  volumeM3: number;
}

type Interval = [number, number];

function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = intervals
    .filter(([lo, hi]) => hi > lo)
    .sort((a, b) => a[0] - b[0]);
  const merged: Interval[] = [];
  for (const [lo, hi] of sorted) {
    const last = merged.at(-1);
    if (last && lo <= last[1] + 1e-9) last[1] = Math.max(last[1], hi);
    else merged.push([lo, hi]);
  }
  return merged;
}

function overlapLength(a: Interval[], b: Interval[]): number {
  let total = 0;
  for (const [alo, ahi] of a)
    for (const [blo, bhi] of b)
      total += Math.max(0, Math.min(ahi, bhi) - Math.max(alo, blo));
  return total;
}

function isConvexPolygon(polygon: Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const c = polygon[(i + 2) % polygon.length];
    const cross =
      (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) <= 1e-12) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

// shortcut: l'intersezione usa clipToConvex (Sutherland–Hodgman) esistente,
// esatta quando almeno una delle due stanze è convessa; con due stanze
// concave può sbagliare l'area. Upgrade: clipping poligonale generale.
function polygonOverlapAreaM2(a: Point[], b: Point[]): number {
  if (a.length < 3 || b.length < 3) return 0;
  const aConvex = isConvexPolygon(a);
  const bConvex = isConvexPolygon(b);
  const clip = aConvex ? a : bConvex ? b : a;
  const subject = clip === a ? b : a;
  const clipped = clipToConvex(subject, clip);
  return clipped.length >= 3 ? area(clipped) : 0;
}

/** Quota di pavimento della stanza coperta da stanze climatizzate del piano adiacente. */
function coveredByConditionedM2(
  project: Project,
  room: Room,
  floorId: string | undefined,
): number {
  if (!floorId) return 0;
  let covered = 0;
  for (const other of project.rooms) {
    if (other.floorId !== floorId || other.id === room.id) continue;
    if (other.conditioningExclusion) continue;
    covered += polygonOverlapAreaM2(room.polygon, other.polygon);
  }
  return Math.min(room.netAreaM2, covered);
}

export function calculateBetaRoomLoad(
  project: Project,
  room: Room,
  params: ThermalBetaParams,
  volumeOverrideM3?: number,
): BetaRoomLoad {
  const deltaT = params.indoorTempC - params.outdoorDesignTempC;
  const volumeM3 = volumeOverrideM3 ?? room.volumeM3;

  // Divisorio: stesso muro in >= 2 stanze chiuse dello stesso piano.
  const closedRoomsByWall = new Map<string, Room[]>();
  for (const other of project.rooms) {
    if (other.geometryStatus === "unresolved") continue;
    if (other.floorId !== room.floorId) continue;
    for (const wallId of other.wallIds) {
      const list = closedRoomsByWall.get(wallId) ?? [];
      list.push(other);
      closedRoomsByWall.set(wallId, list);
    }
  }

  let transmissionW = 0;
  let externalAreaM2 = 0;
  for (const wallId of room.wallIds) {
    const wall = project.walls.find((w) => w.id === wallId);
    if (!wall) continue;
    const heightM = wall.height ?? room.heightM;
    const wallLengthM = distance(wall.start, wall.end);
    const dir =
      wallLengthM > 1e-9
        ? {
            x: (wall.end.x - wall.start.x) / wallLengthM,
            y: (wall.end.y - wall.start.y) / wallLengthM,
          }
        : { x: 1, y: 0 };
    const tOf = (p: Point) =>
      (p.x - wall.start.x) * dir.x + (p.y - wall.start.y) * dir.y;
    const span = roomWallSpan(room, wall);
    const intervalOf = (
      s: { start: Point; end: Point } | null,
    ): Interval => {
      if (!s) return [0, wallLengthM];
      const a = tOf(s.start);
      const b = tOf(s.end);
      return a <= b ? [a, b] : [b, a];
    };
    let roomInterval = intervalOf(span);
    if (roomInterval[1] - roomInterval[0] <= 1e-9)
      roomInterval = [0, wallLengthM];
    const roomLengthM = roomInterval[1] - roomInterval[0];
    if (roomLengthM <= 1e-9) continue;
    const grossAreaM2 = roomLengthM * heightM;

    // Quote dello span della stanza coperte dai vicini sullo stesso muro:
    // verso esclusa = U interna esclusi, verso climatizzata = 0, senza
    // vicino adiacente = esterna. Un vicino senza span copre tutto il lato.
    const excludedIntervals: Interval[] = [];
    const conditionedIntervals: Interval[] = [];
    for (const neighbour of (closedRoomsByWall.get(wallId) ?? []).filter(
      (r) => r.id !== room.id,
    )) {
      const [lo, hi] = intervalOf(roomWallSpan(neighbour, wall));
      const clipped: Interval = [
        Math.max(lo, roomInterval[0]),
        Math.min(hi, roomInterval[1]),
      ];
      if (clipped[1] <= clipped[0]) continue;
      (neighbour.conditioningExclusion
        ? excludedIntervals
        : conditionedIntervals
      ).push(clipped);
    }
    const excludedUnion = mergeIntervals(excludedIntervals);
    const conditionedUnion = mergeIntervals(conditionedIntervals);
    const excludedLengthM = excludedUnion.reduce(
      (sum, [lo, hi]) => sum + (hi - lo),
      0,
    );
    const conditionedOnlyLengthM = Math.max(
      0,
      conditionedUnion.reduce((sum, [lo, hi]) => sum + (hi - lo), 0) -
        overlapLength(conditionedUnion, excludedUnion),
    );
    const externalLengthM = Math.max(
      0,
      roomLengthM - excludedLengthM - conditionedOnlyLengthM,
    );
    const fExternal = externalLengthM / roomLengthM;
    const fExcluded = excludedLengthM / roomLengthM;

    // Aperture già sottratte per lato, ripartite sulle quote in proporzione
    // alla lunghezza dello span (stessa proporzione del lato opaco).
    let windowAreaM2 = 0;
    let doorAreaM2 = 0;
    for (const opening of project.openings.filter(
      (o) => o.wallId === wallId,
    )) {
      const openingAreaM2 = opening.widthM * opening.heightM;
      if (opening.type === "window") windowAreaM2 += openingAreaM2;
      else doorAreaM2 += openingAreaM2;
    }
    const openingsAreaM2 = windowAreaM2 + doorAreaM2;
    const opaqueAreaM2 = Math.max(0, grossAreaM2 - openingsAreaM2);

    externalAreaM2 += Math.max(
      0,
      grossAreaM2 * fExternal - openingsAreaM2 * fExternal,
    );
    transmissionW +=
      (opaqueAreaM2 * fExternal * params.uExternalWallWm2k +
        windowAreaM2 * fExternal * params.uWindowWm2k +
        doorAreaM2 * fExternal * params.uDoorWm2k +
        (opaqueAreaM2 + openingsAreaM2) *
          fExcluded *
          params.uInternalExcludedWm2k) *
      deltaT;
  }

  // Piani adiacenti per quota: il piano immediatamente sopra/sotto.
  const roomFloor = project.floors.find((f) => f.id === room.floorId);
  const sortedFloors = [...project.floors].sort(
    (a, b) => a.elevationM - b.elevationM,
  );
  const floorAbove = roomFloor
    ? sortedFloors.find(
        (f) => f.id !== roomFloor.id && f.elevationM > roomFloor.elevationM + 1e-9,
      )
    : undefined;
  const floorBelow = roomFloor
    ? sortedFloors
        .filter(
          (f) =>
            f.id !== roomFloor.id &&
            f.elevationM < roomFloor.elevationM - 1e-9,
        )
        .at(-1)
    : undefined;

  // Tetto: quota coperta da stanza climatizzata sopra = 0; quota coperta da
  // stanza esclusa sopra o senza nulla sopra (nessun piano sopra, o quota
  // non coperta dal piano sopra) = U tetto. Con tetto a falde resta tutto
  // verso l'esterno, come prima.
  let roofAreaM2 = 0;
  if (room.roof) {
    roofAreaM2 = roofPlanes(project, room).reduce(
      (sum, plane) => sum + area(plane),
      0,
    );
    transmissionW += roofAreaM2 * params.uRoofWm2k * deltaT;
  } else {
    roofAreaM2 = Math.max(
      0,
      room.netAreaM2 -
        coveredByConditionedM2(project, room, floorAbove?.id),
    );
    transmissionW += roofAreaM2 * params.uRoofWm2k * deltaT;
  }

  // Pavimento: stessa regola speculare verso il piano sotto.
  const floorAreaM2 = Math.max(
    0,
    room.netAreaM2 - coveredByConditionedM2(project, room, floorBelow?.id),
  );
  transmissionW += floorAreaM2 * params.uFloorWm2k * deltaT;

  const ventilationW = 0.34 * params.airChangesPerHour * volumeM3 * deltaT;
  const totalW = Math.max(0, Math.round(transmissionW + ventilationW));
  return {
    totalW,
    transmissionW,
    ventilationW,
    deltaT,
    externalAreaM2: Math.max(0, externalAreaM2),
    roofAreaM2,
    floorAreaM2,
    volumeM3,
  };
}
