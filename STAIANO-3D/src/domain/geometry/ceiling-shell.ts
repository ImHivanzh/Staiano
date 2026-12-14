import { ShapeUtils, Vector2 } from "three";
import type { Point, Project, Room } from "@/schemas/project";
import { ceilingBandPolygon, roofHeightAt, roofPlanes } from "./ceilings";
import {
  centroid,
  distance,
  onSegment,
  pointInPolygon,
  projection,
  signedArea,
} from "./primitives";

/** Anello aperto: via l'eventuale punto di chiusura duplicato in coda. */
export function openRing(points: Point[]): Point[] {
  return points.length > 1 &&
    distance(points[0], points[points.length - 1]) < 1e-9
    ? points.slice(0, -1)
    : points;
}

/**
 * Ritaglia un foro dentro un piano: restringe verso il centroide finché ogni
 * vertice è dentro con margine ~2mm dai bordi (stesso inset dei cavedii in
 * ceiling-surfaces). I fori a cavallo del bordo si accorciano invece di
 * sparire; null solo se il centro è fuori dal piano o l'area utile è ~0.
 */
export function clipOpeningToPolygon(
  hole: Point[],
  polygon: Point[],
  insetM = 0.002,
): Point[] | null {
  const ring = openRing(polygon);
  const open = openRing(hole);
  if (open.length < 3 || ring.length < 3) return null;
  const center = centroid(open);
  if (!pointInPolygon(center, ring)) return null;
  const fits = (pts: Point[]) =>
    pts.every(
      (p) =>
        pointInPolygon(p, ring) &&
        ring.every(
          (a, i) =>
            distance(p, projection(p, a, ring[(i + 1) % ring.length])) >=
            insetM - 1e-9,
        ),
    );
  const scaled = (s: number) =>
    open.map((p) => ({
      x: center.x + (p.x - center.x) * s,
      y: center.y + (p.y - center.y) * s,
    }));
  let scale = 1;
  if (!fits(open)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24 && hi - lo > 1e-4; i++) {
      const mid = (lo + hi) / 2;
      if (fits(scaled(mid))) lo = mid;
      else hi = mid;
    }
    scale = lo;
  }
  if (scale <= 1e-6) return null;
  const cut = scaled(scale);
  return Math.abs(signedArea(cut)) < 1e-6 ? null : cut;
}

/** The same finite roof and band surfaces feed rendering and physical checks. */
export function ceilingShellPositions(
  project: Project,
  room: Room,
  polygon: Point[],
  bottom?: number,
  bandId?: string,
  /**
   * Fori della sola faccia inferiore (fasce): impronte dei terminali a soffitto.
   * Senza `bottom` (piano piatto o tetto a falde) i fori tagliano la faccia
   * superiore, spezzati per falda al colmo quando il tetto è inclinato.
   */
  holes: Point[][] = [],
) {
  const positions: number[] = [];
  const neighbors = bandId
    ? (room.ceilingBands ?? [])
        .filter((band) => band.id !== bandId)
        .map((band) => ({
          polygon: ceilingBandPolygon(project, room, band),
          bottom: band.elevationM,
        }))
    : [];
  const topAt = (p: Point) =>
    bottom !== undefined && room.ceilingHeightM !== null
      ? room.ceilingHeightM
      : roofHeightAt(project, room, p);
  const triangle = (
    a: Point,
    ah: number,
    b: Point,
    bh: number,
    c: Point,
    ch: number,
  ) => positions.push(a.x, ah, a.y, b.x, bh, b.y, c.x, ch, c.y);
  for (const plane of roofPlanes(project, room, polygon)) {
    // triangulateShape rimuove l'eventuale punto di chiusura: gli indici
    // devono puntare all'anello aperto, o i vertici si sfalsano di uno.
    const ring = openRing(plane);
    const contour = ring.map((p) => new Vector2(p.x, p.y));
    const faces = ShapeUtils.triangulateShape(contour, []);
    // Fori ritagliati nel piano (inset 2mm), non scartati, come per le fasce.
    // Il foro è prima spezzato per falda (`roofPlanes`): un foro a cavallo del
    // colmo diventa un ritaglio per piano; senza tetto resta intero.
    const planeHoles = holes.flatMap((hole) =>
      roofPlanes(project, room, hole).flatMap((piece) => {
        const cut = clipOpeningToPolygon(piece, ring);
        return cut ? [cut] : [];
      }),
    );
    const holeVerts = [...ring, ...planeHoles.flat()];
    const holedFaces = () =>
      ShapeUtils.triangulateShape(
        contour,
        planeHoles.map((hole) => hole.map((p) => new Vector2(p.x, p.y))),
      );
    // Senza bottom la faccia superiore è l'unica che si vede: forata come la
    // faccia inferiore delle fasce (niente piano che taglia le feritoie sotto
    // la cornice), tetto inclinato incluso. Con controsoffitto misurato il
    // top sta sopra il piano e resta pieno.
    const flatTopHoles =
      bottom === undefined && room.ceilingHeightM === null && planeHoles.length
        ? holedFaces()
        : faces;
    for (const [ia, ib, ic] of flatTopHoles) {
      const a = holeVerts[ia],
        b = holeVerts[ib],
        c = holeVerts[ic];
      triangle(a, topAt(a), b, topAt(b), c, topAt(c));
    }
    if (bottom !== undefined) {
      // Faccia inferiore forata: il collo del plenum passa nel foro della
      // bocchetta invece di bucare il cartongesso della fascia.
      const bottomFaces = planeHoles.length ? holedFaces() : faces;
      for (const [ia, ib, ic] of bottomFaces) {
        const a = holeVerts[ia],
          b = holeVerts[ib],
          c = holeVerts[ic];
        triangle(c, bottom, b, bottom, a, bottom);
      }
    }
    for (let i = 0; i < plane.length; i++) {
      const a = plane[i],
        b = plane[(i + 1) % plane.length];
      if (
        !polygon.some(
          (p, j) =>
            onSegment(a, p, polygon[(j + 1) % polygon.length]) &&
            onSegment(b, p, polygon[(j + 1) % polygon.length]),
        )
      )
        continue;
      const low = bottom ?? room.heightM;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        lengthSq = dx * dx + dy * dy;
      if (lengthSq < 1e-16) continue;
      const cuts = [0, 1];
      for (const neighbor of neighbors)
        for (const point of neighbor.polygon)
          if (onSegment(point, a, b))
            cuts.push(
              Math.max(
                0,
                Math.min(
                  1,
                  ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq,
                ),
              ),
            );
      const steps = [...new Set(cuts)].sort((a, b) => a - b);
      const at = (t: number) =>
        t === 0 ? a : t === 1 ? b : { x: a.x + dx * t, y: a.y + dy * t };
      for (let j = 1; j < steps.length; j++) {
        if (steps[j] - steps[j - 1] < 1e-10) continue;
        const from = at(steps[j - 1]),
          to = at(steps[j]),
          mid = at((steps[j - 1] + steps[j]) / 2);
        const adjacent = neighbors.filter((neighbor) =>
          neighbor.polygon.some((point, k) =>
            onSegment(
              mid,
              point,
              neighbor.polygon[(k + 1) % neighbor.polygon.length],
            ),
          ),
        );
        const high = (point: Point) =>
          Math.min(
            topAt(point),
            ...adjacent.map((neighbor) => neighbor.bottom),
          );
        const ah = high(from),
          bh = high(to);
        // Shared voids have no internal skin; unequal undersides retain their exposed step.
        if (adjacent.length && Math.max(ah, bh) <= low + 1e-8) continue;
        triangle(from, low, to, low, from, ah);
        triangle(to, low, to, bh, from, ah);
      }
    }
  }
  return positions;
}
