import { Box3, Ray, ShapeUtils, Triangle, Vector2, Vector3 } from "three";
import type { Point, Project } from "@/schemas/project";
import { ceilingBandPolygon } from "../geometry/ceilings";
import {
  ceilingOpenings,
  measuredCeilingOpenings,
} from "../geometry/ceiling-openings";
import {
  ceilingShellPositions,
  clipOpeningToPolygon,
} from "../geometry/ceiling-shell";
import { roomNetPolygon } from "../geometry/drywall";
import {
  clipToConvex,
  isCasing,
  isHollowBeam,
  pillarFootprint,
  pillarSpanM,
} from "../geometry/pillars";
import { area, signedArea } from "../geometry/primitives";
import { segmentDistance } from "./duct-bodies";

export type CeilingSurface = {
  deviceId: string;
  floorId: string;
  label: string;
  bounds: Box3;
  triangles: Array<{ triangle: Triangle; bounds: Box3 }>;
};

/** Finite skins only: the technical void inside a lowered band stays empty. */
export function ceilingSurfaces(
  project: Project,
  floorId: string,
): CeilingSurface[] {
  const result: CeilingSurface[] = [];
  // La falsa trave cava è un blocco di cartongesso collegato al vuoto: il
  // controsoffitto non la attraversa, così il flessibile entra e scende. Lo
  // stesso vale per un finto pilastro che arriva al controsoffitto: è il suo
  // cavedio, e il pannello si interrompe sul suo ingombro.
  const openings = (project.pillars ?? [])
    .filter(
      (pillar) =>
        pillar.floorId === floorId &&
        (isHollowBeam(pillar) || isCasing(pillar)),
    )
    .map((pillar) => ({
      footprint: pillarFootprint(pillar),
      top: pillarSpanM(project, pillar)[1],
    }));
  const add = (deviceId: string, label: string, positions: number[]) => {
    const triangles: CeilingSurface["triangles"] = [];
    for (let i = 0; i < positions.length; i += 9) {
      const triangle = new Triangle(
        ...([0, 3, 6].map((offset) =>
          new Vector3().fromArray(positions, i + offset),
        ) as [Vector3, Vector3, Vector3]),
      );
      if (triangle.getArea() <= 1e-12) continue;
      triangles.push({
        triangle,
        bounds: new Box3().setFromPoints([triangle.a, triangle.b, triangle.c]),
      });
    }
    if (!triangles.length) return;
    const bounds = new Box3();
    for (const facet of triangles) bounds.union(facet.bounds);
    result.push({ deviceId, floorId, label, bounds, triangles });
  };
  const flat = (
    polygon: Point[],
    height: number,
    withOpenings = false,
    extraHoles: Point[][] = [],
  ) => {
    const contour = polygon.map((p) => new Vector2(p.x, p.y));
    // La falsa trave e il finto pilastro interrompono il controsoffitto: la
    // pista passa dal loro vano. Il foro è l'intersezione con la stanza,
    // rientrata di 2 mm: un contorno che tocca il bordo non si triangola.
    // shortcut: il foro usa il ritaglio convesso; un profilo di pilastro
    // concavo può lasciare il pannello sopra uno spigolo.
    const holes = withOpenings
      ? openings
          .filter((opening) => opening.top >= height - 1e-6)
          .flatMap(({ footprint }) => {
            const cut = clipToConvex(polygon, footprint);
            if (cut.length < 3 || Math.abs(signedArea(cut)) < 1e-3) return [];
            const center = {
              x: cut.reduce((sum, p) => sum + p.x, 0) / cut.length,
              y: cut.reduce((sum, p) => sum + p.y, 0) / cut.length,
            };
            const inset = cut.map((p) => {
              const dx = center.x - p.x,
                dy = center.y - p.y,
                length = Math.hypot(dx, dy);
              return length > 1e-9
                ? {
                    x: p.x + (dx / length) * 0.002,
                    y: p.y + (dy / length) * 0.002,
                  }
                : p;
            });
            return [
              signedArea(inset) * signedArea(polygon) > 0
                ? inset.reverse()
                : inset,
            ];
          })
      : [];
    // Fori del piano misurato come nel render (CeilingReference): ritagliati
    // sul poligono con lo stesso clip; quelli che intersecano un'impronta
    // pilastro già forata escono, due fori sovrapposti romperebbero il piano.
    const holedFootprints = withOpenings
      ? openings
          .filter((opening) => opening.top >= height - 1e-6)
          .map((opening) => opening.footprint)
      : [];
    for (const hole of extraHoles) {
      if (
        holedFootprints.some(
          (footprint) => area(clipToConvex(hole, footprint)) > 1e-8,
        )
      )
        continue;
      const cut = clipOpeningToPolygon(hole, polygon);
      if (!cut) continue;
      holes.push(signedArea(cut) * signedArea(polygon) > 0 ? cut.reverse() : cut);
    }
    const points = [...polygon, ...holes.flat()];
    return ShapeUtils.triangulateShape(
      contour,
      holes.map((hole) => hole.map((p) => new Vector2(p.x, p.y))),
    ).flatMap((face) =>
      face.flatMap((index) => {
        const point = points[index];
        return [point.x, height, point.y];
      }),
    );
  };
  for (const room of project.rooms.filter((room) => room.floorId === floorId)) {
    // Stessi fori del render: tetto senza misura forato per falda, solaio
    // pieno con controsoffitto misurato senza fori nel top, piano misurato
    // con le impronte fascia dei fori di `measuredCeilingOpenings`.
    add(
      `roof:${room.id}`,
      `soffitto ${room.name}`,
      ceilingShellPositions(project, room, room.polygon, undefined, undefined,
        room.roof
          ? room.ceilingHeightM === null
            ? ceilingOpenings(project, room)
            : []
          : measuredCeilingOpenings(project, room),
      ),
    );
    if (room.ceilingHeightM !== null)
      add(
        `ceiling:${room.id}`,
        `controsoffitto ${room.name}`,
        flat(roomNetPolygon(project, room), room.ceilingHeightM, true,
          measuredCeilingOpenings(project, room),
        ),
      );
    for (const band of room.ceilingBands ?? [])
      add(
        band.id,
        `fascia ${band.name}`,
        ceilingShellPositions(
          project,
          room,
          ceilingBandPolygon(project, room, band),
          band.elevationM,
          band.id,
          ceilingOpenings(project, room),
        ),
      );
  }
  return result;
}

/** Capsule-to-triangle contact, including edges and faces between sampled centres. */
export function segmentHitsCeilingSurface(
  a: Vector3,
  b: Vector3,
  radius: number,
  surface: CeilingSurface,
): boolean {
  const bounds = new Box3().setFromPoints([a, b]).expandByScalar(radius);
  if (!bounds.intersectsBox(surface.bounds)) return false;
  const lengthSq = a.distanceToSquared(b),
    direction = b.clone().sub(a).normalize(),
    ray = new Ray(a, direction);
  const near = new Vector3(),
    intersection = new Vector3(),
    limit = (radius - 1e-5) ** 2;
  for (const { triangle, bounds: facetBounds } of surface.triangles) {
    if (!bounds.intersectsBox(facetBounds)) continue;
    if (
      lengthSq > 1e-16 &&
      ray.intersectTriangle(
        triangle.a,
        triangle.b,
        triangle.c,
        false,
        intersection,
      ) &&
      a.distanceToSquared(intersection) <= lengthSq + 1e-12
    )
      return true;
    if (
      a.distanceToSquared(triangle.closestPointToPoint(a, near)) < limit ||
      b.distanceToSquared(triangle.closestPointToPoint(b, near)) < limit
    )
      return true;
    for (const [c, d] of [
      [triangle.a, triangle.b],
      [triangle.b, triangle.c],
      [triangle.c, triangle.a],
    ])
      if (segmentDistance(a, b, c, d) < limit) return true;
  }
  return false;
}
