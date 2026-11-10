import type { Project } from "@/schemas/project";
import { solidFaces, solidTopZ, vertexTop, type P2, type P3 } from "./geometry";
import { roomFaceSolids } from "./tools";

export type SnapKind =
  | "endpoint"
  | "midpoint"
  | "edge"
  | "axis-x"
  | "axis-y"
  | "axis-z"
  | "face"
  | "free";

export type Inference = { point: P3; kind: SnapKind; label: string };

type Source = P2 & { z?: number };
export type SnapSources = { points: Source[]; segments: [Source, Source][] };

export const snapLabels: Record<SnapKind, string> = {
  endpoint: "Punto finale",
  midpoint: "Punto medio",
  edge: "Sullo spigolo",
  "axis-x": "Sull'asse rosso",
  "axis-y": "Sull'asse verde",
  "axis-z": "Sull'asse blu",
  face: "Sulla faccia",
  free: "",
};

/** Vertici e spigoli del piano attivo: volumi, linee libere, muri e pilastri (questi ultimi senza quota). */
export function snapSources(project: Project, floorId: string): SnapSources {
  const points: Source[] = [];
  const segments: [Source, Source][] = [];
  const ring = (poly: readonly P2[], z: number | ((p: P2) => number)) => {
    const pts = poly.map((p) => ({ x: p.x, y: p.y, z: typeof z === "number" ? z : z(p) }));
    points.push(...pts);
    pts.forEach((p, i) => segments.push([p, pts[(i + 1) % pts.length]]));
  };
  // Soffitti e falde delle stanze: si disegna e si aggancia anche a quota gronda e colmo.
  for (const face of roomFaceSolids(project, floorId))
    ring(face.profile, (p) => vertexTop(face, p));
  for (const solid of project.solids ?? []) {
    if (solid.floorId !== floorId) continue;
    ring(solid.profile, (p) => vertexTop(solid, p));
    for (const hole of solid.holes ?? []) ring(hole, solidTopZ(solid));
    if (solid.heightM > 1e-6) {
      ring(solid.profile, solid.baseZ);
      // Spigoli verticali: il punto sale lungo l'altezza del volume.
      for (const face of solidFaces(solid))
        if (face.kind === "side" && !face.hole)
          segments.push([face.polygon[0], face.polygon[3]]);
    }
  }
  for (const line of project.sketchLines ?? [])
    if (line.floorId === floorId) {
      points.push(line.start, line.end);
      segments.push([line.start, line.end]);
    }
  for (const wall of project.walls)
    if (wall.floorId === floorId) {
      points.push(wall.start, wall.end);
      segments.push([wall.start, wall.end]);
    }
  return { points, segments };
}

const flatDist = (a: P3, b: Source) =>
  Math.hypot(a.x - b.x, a.y - b.y, b.z === undefined ? 0 : a.z - b.z);

function nearestOnSegment(p: P3, a: Source, b: Source) {
  const az = a.z ?? p.z,
    bz = b.z ?? p.z;
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dz = bz - az,
    l2 = dx * dx + dy * dy + dz * dz;
  const t =
    l2 < 1e-12
      ? 0
      : Math.max(
          0,
          Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - az) * dz) / l2),
        );
  return { x: a.x + dx * t, y: a.y + dy * t, z: az + dz * t };
}

/**
 * Cerca il punto notevole più vicino al cursore (distanza massima `tolerance`, in metri).
 * Priorità come in SketchUp: estremi, punti medi, spigoli, poi gli assi dall'ultimo punto.
 */
export function infer(options: {
  raw: P3;
  anchor?: P3 | null;
  lock?: "x" | "y" | null;
  tolerance: number;
  sources: SnapSources;
}): Inference {
  const { raw, anchor, lock, tolerance, sources } = options;
  const result = (point: P3, kind: SnapKind): Inference => ({
    point,
    kind,
    label: snapLabels[kind],
  });
  if (anchor && lock === "x") return result({ x: raw.x, y: anchor.y, z: raw.z }, "axis-x");
  if (anchor && lock === "y") return result({ x: anchor.x, y: raw.y, z: raw.z }, "axis-y");
  let best: { d: number; p: P3; kind: SnapKind } | null = null;
  const offer = (d: number, p: P3, kind: SnapKind) => {
    if (d <= tolerance && (!best || d < best.d - 1e-9)) best = { d, p, kind };
  };
  for (const p of sources.points)
    offer(flatDist(raw, p), { x: p.x, y: p.y, z: p.z ?? raw.z }, "endpoint");
  if (best) {
    const b = best as { p: P3; kind: SnapKind };
    return result(b.p, b.kind);
  }
  for (const [a, b] of sources.segments) {
    const mid = {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      z: a.z !== undefined && b.z !== undefined ? (a.z + b.z) / 2 : raw.z,
    };
    offer(flatDist(raw, mid), mid, "midpoint");
  }
  if (best) {
    const b = best as { p: P3; kind: SnapKind };
    return result(b.p, b.kind);
  }
  for (const [a, b] of sources.segments) {
    const p = nearestOnSegment(raw, a, b);
    offer(Math.hypot(raw.x - p.x, raw.y - p.y, raw.z - p.z), p, "edge");
  }
  if (best) {
    const b = best as { p: P3; kind: SnapKind };
    return result(b.p, b.kind);
  }
  if (anchor) {
    const dx = raw.x - anchor.x,
      dy = raw.y - anchor.y,
      l = Math.hypot(dx, dy);
    // Entro ~3° dall'asse rosso o verde: aggancia.
    if (l > tolerance && Math.abs(dy) < l * 0.052) return result({ x: raw.x, y: anchor.y, z: raw.z }, "axis-x");
    if (l > tolerance && Math.abs(dx) < l * 0.052) return result({ x: anchor.x, y: raw.y, z: raw.z }, "axis-y");
  }
  return result(raw, "free");
}
