import type { Point, Project } from "@/schemas/project";
import { recomputeProject } from "@/domain/project";
import {
  add,
  cross,
  distance,
  lineIntersection,
  projection,
  scale,
  subtract,
} from "./primitives";

export type WallEnd = "start" | "end";

/**
 * Dove finisce il capo trascinato: resta sull'asse del muro e si aggancia al
 * muro che incontra, così il contorno si chiude senza mira al millimetro.
 */
export function stretchPoint(
  project: Project,
  id: string,
  end: WallEnd,
  target: Point,
  snapM = 0.25,
): Point {
  const wall = project.walls.find((w) => w.id === id);
  if (!wall) throw new Error("Parete inesistente.");
  const fixed = wall[end === "start" ? "end" : "start"];
  const axis = scale(
    subtract(wall[end], fixed),
    1 / distance(wall[end], fixed),
  );
  const along = (p: Point) =>
    (p.x - fixed.x) * axis.x + (p.y - fixed.y) * axis.y;
  const wanted = Math.max(0.05, along(target));
  let length = wanted,
    nearest = snapM;
  for (const other of project.walls) {
    if (other.id === id || other.floorId !== wall.floorId) continue;
    // Di traverso si ferma sull'asse dell'altro, in linea sul suo capo.
    const direction = subtract(other.end, other.start);
    const straight =
      Math.abs(cross(axis, direction)) <
      distance(other.start, other.end) * 0.05;
    const hits = straight
      ? [other.start, other.end].filter(
          (p) =>
            distance(p, projection(p, fixed, add(fixed, scale(axis, 1000)))) <
            other.thickness,
        )
      : [lineIntersection(fixed, wall[end], other.start, other.end)].filter(
          (p): p is Point =>
            !!p &&
            distance(p, projection(p, other.start, other.end)) <=
              other.thickness,
        );
    for (const hit of hits) {
      const off = Math.abs(along(hit) - wanted);
      if (off < nearest && along(hit) >= 0.05) {
        nearest = off;
        length = along(hit);
      }
    }
  }
  return add(fixed, scale(axis, length));
}

/** Allunga o accorcia un solo capo: i muri collegati restano dove sono. */
export function stretchWall(
  project: Project,
  id: string,
  end: WallEnd,
  target: Point,
) {
  const wall = project.walls.find((w) => w.id === id);
  if (!wall || wall.locked) throw new Error("Parete inesistente o bloccata.");
  const point = stretchPoint(project, id, end, target, 0);
  const next = { ...wall, [end]: point };
  const length = distance(next.start, next.end);
  // Le aperture si misurano dall'inizio: restano ferme dove sono disegnate.
  const shift = end === "start" ? length - distance(wall.start, wall.end) : 0;
  const openings = project.openings.map((o) =>
    o.wallId === id ? { ...o, offsetM: o.offsetM + shift } : o,
  );
  if (
    openings.some(
      (o) =>
        o.wallId === id &&
        (o.offsetM < -1e-6 || o.offsetM + o.widthM > length + 1e-6),
    )
  )
    throw new Error("Spostare prima le aperture del tratto da togliere.");
  return recomputeProject({
    ...project,
    walls: project.walls.map((w) => (w.id === id ? next : w)),
    openings,
  });
}
