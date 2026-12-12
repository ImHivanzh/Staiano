import * as THREE from "three";
import type { Project } from "@/schemas/project";

/**
 * Piani di sezione del viewer (stato effimero, mai persistito nel progetto).
 *
 * Assi mondo Three.js di questo viewer, verificati nel codice:
 * +X = x di planimetria, +Y = quota (su), +Z = y di planimetria.
 * Evidenza: i vertici sono [p.x, height, p.y] (CeilingReference.tsx) e lo
 * scostamento verticale dei piani di contesto è position [0, offsetM, 0]
 * (ContextFloors.tsx). Quindi minY/maxY sono dal basso/dall'alto e
 * minZ/maxZ sono dietro/davanti (+Z verso la camera di default).
 *
 * THREE scarta i frammenti con normal·p + constant < 0: la normale punta
 * verso il semispazio tenuto, la costante è fissata dal bordo tagliato.
 */
export type SectionBounds = {
  minX: number;
  maxX: number;
  /** Quota mondo più bassa (pavimento del piano più sotto, offset inclusi). */
  minY: number;
  /** Quota mondo più alta (colmo/soffitto più alto tra tutti i piani). */
  maxY: number;
  minZ: number;
  maxZ: number;
};

export type SectionSide =
  | "minX"
  | "maxX"
  | "minZ"
  | "maxZ"
  | "minY"
  | "maxY";

/** Scostamento in metri dal bordo, verso l'interno, per ciascun lato. */
export type SectionOffsets = Record<SectionSide, number>;

export const ZERO_SECTION_OFFSETS: SectionOffsets = {
  minX: 0,
  maxX: 0,
  minZ: 0,
  maxZ: 0,
  minY: 0,
  maxY: 0,
};

/** Etichette UI dei sei semispazi, coerenti con gli assi mondo qui sopra. */
export const SECTION_SIDES: readonly { side: SectionSide; label: string }[] = [
  { side: "minX", label: "Taglia da sinistra" },
  { side: "maxX", label: "Taglia da destra" },
  { side: "minZ", label: "Taglia da dietro" },
  { side: "maxZ", label: "Taglia da davanti" },
  { side: "minY", label: "Taglia dal basso" },
  { side: "maxY", label: "Taglia dall'alto" },
];

export const sectionSpan = (bounds: SectionBounds, side: SectionSide) =>
  side === "minX" || side === "maxX"
    ? bounds.maxX - bounds.minX
    : side === "minZ" || side === "maxZ"
      ? bounds.maxZ - bounds.minZ
      : bounds.maxY - bounds.minY;

/** Quota mondo dei due piani opposti di un asse, offset inclusi e clippati. */
export function sectionInnerBox(
  bounds: SectionBounds,
  offsets: SectionOffsets,
): SectionBounds {
  const clamp = (side: SectionSide) =>
    Math.max(0, Math.min(sectionSpan(bounds, side), offsets[side] || 0));
  return {
    minX: bounds.minX + clamp("minX"),
    maxX: bounds.maxX - clamp("maxX"),
    minZ: bounds.minZ + clamp("minZ"),
    maxZ: bounds.maxZ - clamp("maxZ"),
    minY: bounds.minY + clamp("minY"),
    maxY: bounds.maxY - clamp("maxY"),
  };
}

/** I 6 piani, in ordine SECTION_SIDES: offset 0 = bordo, nessun taglio. */
export function buildSectionPlanes(
  bounds: SectionBounds,
  offsets: SectionOffsets,
): THREE.Plane[] {
  const inner = sectionInnerBox(bounds, offsets);
  return [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -inner.minX),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), inner.maxX),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -inner.minZ),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), inner.maxZ),
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -inner.minY),
    new THREE.Plane(new THREE.Vector3(0, -1, 0), inner.maxY),
  ];
}

/**
 * Bounds mondo dai poligoni di tutte le stanze di tutti i piani.
 * X/Z dai poligoni, allargati di metà spessore muro massimo: il bordo del
 * poligono sta sul filo dei muri, così a offset 0 nessun muro è tagliato.
 * Y: per ogni piano, da `floorOffsetM` (quota mondo del piano di contesto,
 * stessa regola di ContextFloors) alla quota più alta della stanza
 * (heightM, colmo se falde, controsoffitto misurato, fasce).
 */
export function projectSectionBounds(
  project: Project,
  floorOffsetMByFloorId: Readonly<Record<string, number>>,
): SectionBounds | null {
  const rooms = project.rooms.filter((room) => room.polygon.length >= 3);
  if (!rooms.length) return null;
  const wallMargin = project.walls.length
    ? Math.max(...project.walls.map((wall) => wall.thickness / 2))
    : 0.1;
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const room of rooms) {
    const offset = floorOffsetMByFloorId[room.floorId] ?? 0;
    for (const point of room.polygon) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.y);
      maxZ = Math.max(maxZ, point.y);
    }
    const top = Math.max(
      room.heightM,
      room.roof?.ridgeHeightM ?? 0,
      room.ceilingHeightM ?? 0,
      ...(room.ceilingBands ?? []).map((band) => band.elevationM),
    );
    minY = Math.min(minY, offset);
    maxY = Math.max(maxY, offset + top);
  }
  return {
    minX: minX - wallMargin,
    maxX: maxX + wallMargin,
    minY,
    maxY,
    minZ: minZ - wallMargin,
    maxZ: maxZ + wallMargin,
  };
}
