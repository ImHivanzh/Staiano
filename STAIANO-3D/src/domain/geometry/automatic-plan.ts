import type { PlanAnalysis, WallCandidate } from "./plan-analysis";
import type { Reconstruction } from "@/services/import/reconstruction-schema";
import { distance, projection } from "./primitives";
import type { Point } from "@/schemas/project";
import { detectRoomFaces } from "./rooms";

const DARK = 160;

const polygonArea = (points: Point[]) => {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
};

const onLine = (p: Point, wall: { start: Point; end: Point }) => {
  const dx = wall.end.x - wall.start.x,
    dy = wall.end.y - wall.start.y;
  const t =
    ((p.x - wall.start.x) * dx + (p.y - wall.start.y) * dy) /
    (dx * dx + dy * dy);
  return { x: wall.start.x + t * dx, y: wall.start.y + t * dy };
};

/**
 * Fraction of samples along an edge that touch wall ink. Solid wall fills are
 * light neutral gray; furniture and hatches are darker or saturated.
 */
function inkSupport(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  start: Point,
  end: Point,
) {
  const length = distance(start, end);
  if (length < 4) return 0;
  const count = Math.max(8, Math.min(80, Math.round(length / 4)));
  // The model quantizes to 256 bins; on a large crop its edge can be several
  // pixels off. Scale the perpendicular search with the crop, not the drawing.
  const reach = Math.max(4, Math.min(width, height) / 256);
  const ux = (end.x - start.x) / length,
    uy = (end.y - start.y) / length,
    nx = -uy,
    ny = ux;
  let hits = 0;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count,
      x = start.x + (end.x - start.x) * t,
      y = start.y + (end.y - start.y) * t;
    let found = false;
    for (let offset = -reach; offset <= reach && !found; offset += 0.5) {
      const ix = Math.round(x + nx * offset),
        iy = Math.round(y + ny * offset);
      if (ix < 0 || iy < 0 || ix >= width || iy >= height) continue;
      const index = (iy * width + ix) * 4;
      const r = pixels[index],
        g = pixels[index + 1],
        b = pixels[index + 2],
        gray = (r * 299 + g * 587 + b * 114) / 1000;
      const neutral = Math.max(r, g, b) - Math.min(r, g, b) <= 12;
      if (gray < DARK || (neutral && gray >= 180 && gray <= 245)) found = true;
    }
    if (found) hits++;
  }
  return hits / count;
}

function polygonSupport(
  points: Point[],
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
) {
  let supported = 0,
    total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      length = distance(a, b);
    if (length < 4) continue;
    supported += inkSupport(pixels, width, height, a, b) * length;
    total += length;
  }
  return total ? supported / total : 0;
}

/** Choose the local wall that best supports a model edge: parallel, close, overlapping. */
function bestWall(
  start: Point,
  end: Point,
  walls: WallCandidate[],
  limit: number,
) {
  const length = distance(start, end);
  return (
    walls
      .flatMap((wall) => {
        const span = distance(wall.start, wall.end);
        if (span < 8 || length < 1) return [];
        const dot = Math.abs(
          ((end.x - start.x) * (wall.end.x - wall.start.x) +
            (end.y - start.y) * (wall.end.y - wall.start.y)) /
            (length * span),
        );
        const a = onLine(start, wall),
          b = onLine(end, wall);
        const offset = (distance(start, a) + distance(end, b)) / 2;
        const overlap = distance(
          projection(a, wall.start, wall.end),
          projection(b, wall.start, wall.end),
        );
        if (dot < 0.985 || offset > limit || overlap < length * 0.25) return [];
        return [
          {
            wall,
            offset,
            fit: Math.max(0, offset - (wall.thicknessUnits ?? 0) / 2),
            priority:
              wall.kind === "raster-paired-faces"
                ? 0
                : wall.confidence >= 0.7
                  ? 1
                  : 2,
          },
        ];
      })
      .sort(
        (a, b) =>
          a.priority - b.priority ||
          a.fit - b.fit ||
          b.wall.confidence - a.wall.confidence,
      )[0] ?? null
  );
}

/** Close small endpoint gaps without extending a wall into missing geometry. */
function snapCorners(walls: WallCandidate[], tolerance: number) {
  for (const wall of walls)
    for (const key of ["start", "end"] as const) {
      const length = distance(wall.start, wall.end);
      const nearest = walls
        .filter((other) => other !== wall)
        .flatMap((other) => {
          const span = distance(other.start, other.end);
          if (span < 8) return [];
          const dot = Math.abs(
            ((wall.end.x - wall.start.x) * (other.end.x - other.start.x) +
              (wall.end.y - wall.start.y) * (other.end.y - other.start.y)) /
              (length * span),
          );
          if (dot > 0.99) return [];
          const p = onLine(wall[key], other);
          const delta = distance(wall[key], p);
          const beyond =
            distance(other.start, p) + distance(p, other.end) - span;
          return delta <= tolerance && beyond <= tolerance
            ? [{ p, delta }]
            : [];
        })
        .sort((a, b) => a.delta - b.delta)[0];
      if (nearest) wall[key] = nearest.p;
    }
}

/**
 * Use the learned room topology as the wall skeleton, then anchor every edge to
 * the measured wall when one is close. Noise in the local detector can no longer
 * discard the whole reconstruction: only the edges it cannot support stay
 * proposals with lower confidence.
 */
export function reconstructPlan2D(
  model: Reconstruction,
  physical: PlanAnalysis,
  pixels?: Uint8ClampedArray,
  width = model.width,
  height = model.height,
): PlanAnalysis {
  const tolerance = Math.max(10, Math.min(model.width, model.height) * 0.03);
  const maximumOpening = Math.min(model.width, model.height) * 0.18;
  const minimumArea = model.width * model.height * 0.002;
  const imageWalls = (physical.imageWalls ?? physical.walls).filter(
    (w) => w.layer !== "Contorni da verificare",
  );
  if (!imageWalls.length) return physical;
  const rooms = model.shapes.filter(
    (shape) =>
      shape.label > 0 &&
      shape.label < 9 &&
      shape.points.length >= 3 &&
      polygonArea(shape.points) >= minimumArea &&
      (!pixels || polygonSupport(shape.points, pixels, width, height) >= 0.3),
  );
  if (!rooms.length) return physical;
  const vertexTolerance = Math.max(4, Math.min(6, tolerance / 3));
  const vertices: Point[] = [];
  const vertex = (p: Point) => {
    const found = vertices.find((v) => distance(v, p) <= vertexTolerance);
    if (found) return found;
    const copy = { x: p.x, y: p.y };
    vertices.push(copy);
    return copy;
  };
  const edges = new Map<string, { start: Point; end: Point; count: number }>();
  for (const shape of rooms) {
    const points = shape.points.map(vertex);
    for (let i = 0; i < points.length; i++) {
      const start = points[i],
        end = points[(i + 1) % points.length];
      if (distance(start, end) < 8) continue;
      const key = [
        `${start.x.toFixed(2)},${start.y.toFixed(2)}`,
        `${end.x.toFixed(2)},${end.y.toFixed(2)}`,
      ]
        .sort()
        .join("|");
      const existing = edges.get(key);
      if (existing) existing.count++;
      else edges.set(key, { start, end, count: 1 });
    }
  }
  const walls: WallCandidate[] = [...edges.values()].flatMap((edge, index) => {
    const match = bestWall(edge.start, edge.end, imageWalls, 18);
    const support = pixels
      ? inkSupport(pixels, width, height, edge.start, edge.end)
      : 0;
    // Without pixels a learned partition needs a measured axis; with pixels the
    // room-level ink filter already accepted or rejected the whole polygon.
    if (!match && !pixels) return [];
    // An internal model edge needs a measured wall with real thickness. A thin
    // furniture/hatch line would otherwise cut one room into two editable parts.
    if (
      pixels &&
      edge.count > 1 &&
      (!match ||
        match.wall.thicknessUnits === null ||
        match.wall.thicknessUnits < 4)
    )
      return [];
    const reference = match?.wall;
    // Move the whole line only when the measured axis is nearly on top of the
    // predicted edge; otherwise a noisy local candidate would break the rooms.
    // With pixels the learned loop stays exact: moving one edge alone reopens it.
    const shift =
      !pixels && match && match.offset <= 6 && reference!.confidence >= 0.7;
    const start = shift ? onLine(edge.start, reference!) : edge.start;
    const end = shift ? onLine(edge.end, reference!) : edge.end;
    return [
      {
        id: `auto-${index}`,
        layer: "Muri riconosciuti",
        kind: reference?.kind ?? "model-edge",
        start,
        end,
        thicknessUnits: reference?.thicknessUnits ?? null,
        confidence: match ? 0.85 : support >= 0.55 ? 0.8 : 0.65,
        reason: match
          ? "Confine di stanza del modello con un muro visibile vicino: verificare la posa."
          : support >= 0.55
            ? "Confine di stanza del modello confermato dal tratto dell’immagine: verificare la posa."
            : "Confine di stanza proposto dal modello, senza riscontro netto nell’immagine: verificare.",
      },
    ];
  });
  const intervalsFor = (wall: WallCandidate) => {
    const length = distance(wall.start, wall.end),
      ux = (wall.end.x - wall.start.x) / length,
      uy = (wall.end.y - wall.start.y) / length;
    const along = (p: Point) =>
      (p.x - wall.start.x) * ux + (p.y - wall.start.y) * uy;
    const intervals = imageWalls
      .flatMap((ink) => {
        const span = distance(ink.start, ink.end);
        if (
          span < Math.max(24, Math.min(model.width, model.height) * 0.08) ||
          Math.abs(
            ((ink.end.x - ink.start.x) * ux + (ink.end.y - ink.start.y) * uy) /
              span,
          ) < 0.995 ||
          distance(ink.start, onLine(ink.start, wall)) > 4
        )
          return [];
        return [
          [
            Math.max(0, Math.min(along(ink.start), along(ink.end))),
            Math.min(length, Math.max(along(ink.start), along(ink.end))),
          ],
        ];
      })
      .filter(([a, b]) => b > a)
      .sort((a, b) => a[0] - b[0]);
    const merged: number[][] = [];
    for (const interval of intervals) {
      const previous = merged[merged.length - 1];
      if (previous && interval[0] <= previous[1] + 3)
        previous[1] = Math.max(previous[1], interval[1]);
      else merged.push([...interval]);
    }
    return { merged, length, ux, uy, along };
  };
  const kept: WallCandidate[] = [];
  for (const wall of walls) {
    // The production path always has the pixels: keep the learned room loop
    // closed. The room-level ink filter above already rejected whole invented
    // rooms; dropping single edges would reopen the ones the model closed.
    if (pixels) {
      kept.push(wall);
      continue;
    }
    const { merged, length, ux, uy } = intervalsFor(wall);
    if (!merged.length) {
      kept.push(wall);
      continue;
    }
    const largeGap = merged.some(
      ([from], index) =>
        index > 0 && from - merged[index - 1][1] > maximumOpening,
    );
    // A missing stretch larger than a door means the model edge is wrong there.
    if (largeGap) continue;
    const threshold = Math.max(24, length * 0.25);
    const from = merged[0][0] > threshold ? merged[0][0] : 0;
    const through =
      length - merged[merged.length - 1][1] > threshold
        ? merged[merged.length - 1][1]
        : length;
    if (through - from < 8) continue;
    kept.push({
      ...wall,
      start: { x: wall.start.x + ux * from, y: wall.start.y + uy * from },
      end: { x: wall.start.x + ux * through, y: wall.start.y + uy * through },
    });
  }
  if (!pixels) {
    snapCorners(kept, Math.min(tolerance, 20));
    // A shared corner measured twice can differ by a couple of pixels; average
    // it so the planar face closes.
    const joints: {
      point: Point;
      ends: { wall: WallCandidate; key: "start" | "end" }[];
    }[] = [];
    for (const wall of kept)
      for (const key of ["start", "end"] as const) {
        const joint = joints.find(
          (joint) => distance(joint.point, wall[key]) <= 2.5,
        );
        if (joint) joint.ends.push({ wall, key });
        else joints.push({ point: wall[key], ends: [{ wall, key }] });
      }
    for (const joint of joints) {
      const point = {
        x:
          joint.ends.reduce((sum, end) => sum + end.wall[end.key].x, 0) /
          joint.ends.length,
        y:
          joint.ends.reduce((sum, end) => sum + end.wall[end.key].y, 0) /
          joint.ends.length,
      };
      for (const end of joint.ends) end.wall[end.key] = point;
    }
  }
  const selected = kept.filter((wall) => distance(wall.start, wall.end) >= 2);
  const openings: PlanAnalysis["openings"] = [];
  const addOpening = (
    start: Point,
    end: Point,
    wall: WallCandidate,
    type: "door" | "window",
    confidence: number,
    reason: string,
  ) => {
    const length = distance(start, end);
    const wallLength = distance(wall.start, wall.end);
    if (length < 3 || length > Math.min(maximumOpening, wallLength * 0.8))
      return;
    const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    if (
      openings.some(
        (opening) =>
          opening.wallCandidateId === wall.id &&
          distance(
            {
              x: (opening.start.x + opening.end.x) / 2,
              y: (opening.start.y + opening.end.y) / 2,
            },
            middle,
          ) < Math.max(4, length * 0.4),
      )
    )
      return;
    openings.push({
      start,
      end,
      wallCandidateId: wall.id,
      type,
      confidence,
      reason,
    });
  };
  const nearestWall = (a: Point, b: Point) => {
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return selected
      .map((wall) => ({
        wall,
        delta: distance(middle, projection(middle, wall.start, wall.end)),
      }))
      .filter((item) => item.delta <= tolerance)
      .sort((x, y) => x.delta - y.delta)[0]?.wall;
  };
  for (const shape of model.shapes.filter(
    (s) => s.label === 9 || s.label === 10,
  )) {
    const a = shape.points[0],
      b = shape.points[shape.points.length - 1];
    if (!a || !b || distance(a, b) < 6 || distance(a, b) > maximumOpening)
      continue;
    const wall = nearestWall(a, b);
    if (!wall) continue;
    addOpening(
      projection(a, wall.start, wall.end),
      projection(b, wall.start, wall.end),
      wall,
      shape.label === 10 ? "door" : "window",
      0.7,
      "Apertura 2D proposta dal modello; verificare larghezza e quote verticali.",
    );
  }
  // A visible gap between two supported wall stretches is a door proposal, but
  // the wall stays closed so the room can still be recognised.
  for (const wall of selected) {
    const { merged, length, ux, uy } = intervalsFor(wall);
    for (let i = 1; i < merged.length; i++) {
      const [from, to] = [merged[i - 1][1], merged[i][0]];
      if (from < 6 || length - to < 6) continue;
      if (to - from < 6 || to - from > maximumOpening) continue;
      addOpening(
        { x: wall.start.x + ux * from, y: wall.start.y + uy * from },
        { x: wall.start.x + ux * to, y: wall.start.y + uy * to },
        wall,
        "door",
        0.5,
        "Varco visibile tra due tratti muro: tipo porta proposto, da verificare.",
      );
    }
  }
  const faces = detectRoomFaces(
    selected.map((wall) => ({
      ...wall,
      floorId: "preview",
      thickness: wall.thicknessUnits ?? 4,
      height: null,
      locked: false,
      type: "INTERNO" as const,
    })),
  ).filter((face) => polygonArea(face.polygon) >= minimumArea);
  if (!faces.length)
    return {
      ...physical,
      walls: selected,
      openings,
      notes: [
        "Ricostruzione delle stanze non sufficientemente coerente: sono conservati i muri proposti dal modello e dall’immagine.",
        ...physical.notes,
      ],
    };
  return {
    walls: selected,
    openings,
    reconstructed: true,
    roomsDetected: faces.length,
    notes: [
      "Planimetria 2D ricostruita automaticamente: muri e stanze restano modificabili. Verificare la scala su una misura reale prima dell’importazione.",
      "Porte e finestre sono proposte 2D; le quote verticali iniziali usano i valori preliminari del programma.",
      ...physical.notes,
    ],
  };
}
