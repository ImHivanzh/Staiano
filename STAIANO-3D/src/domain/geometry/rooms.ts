import type { Point, Room, Wall } from "@/schemas/project";
import {
  EPS,
  add,
  area,
  centroid,
  cross,
  distance,
  lineIntersection,
  onSegment,
  pointInPolygon,
  samePoint,
  scale,
  selfIntersects,
  signedArea,
  subtract,
  perimeter,
} from "./primitives";
import {
  calculateThermal,
  THERMAL_COEFFICIENT_W_M3,
} from "@/domain/thermal/calculate";

type Edge = { a: Point; b: Point; wall: Wall };
export type RoomFace = {
  polygon: Point[];
  centerPolygon: Point[];
  wallIds: string[];
};
/**
 * Un nome per ogni nodo. Il solo arrotondamento separerebbe due capi distanti
 * un milionesimo di micron a cavallo del confine, aprendo la stanza.
 */
function nodeKeys() {
  const nodes = new Map<string, string>();
  return (p: Point) => {
    const x = Math.round(p.x * 1e5),
      y = Math.round(p.y * 1e5);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const found = nodes.get(`${x + dx},${y + dy}`);
        if (found) return found;
      }
    const id = `${x},${y}`;
    nodes.set(id, id);
    return id;
  };
}

/**
 * Build planar half-edge faces, splitting crossings and collinear T junctions.
 * Con `alreadySplit` i muri sono già tagliati a ogni giunzione (come fa
 * `recomputeProject`): i tagli interni non esistono e gli edge sono i muri
 * stessi, senza rifare lo split O(W²).
 */
export function detectRoomFaces(
  walls: Wall[],
  alreadySplit = false,
): RoomFace[] {
  const key = nodeKeys();
  const edges: Edge[] = [];
  const valid = walls.filter(
    (w) => distance(w.start, w.end) > EPS && w.thickness > 0,
  );
  if (alreadySplit) {
    for (const w of valid) edges.push({ a: w.start, b: w.end, wall: w });
  } else {
    // Potatura bbox: coppie con bbox distanti oltre la tolleranza di onSegment
    // (1e-5) non possono né incrociarsi né appoggiare un estremo sull'altro.
    const boxes = valid.map((w) => ({
      minX: Math.min(w.start.x, w.end.x),
      minY: Math.min(w.start.y, w.end.y),
      maxX: Math.max(w.start.x, w.end.x),
      maxY: Math.max(w.start.y, w.end.y),
    }));
    for (let wi = 0; wi < valid.length; wi++) {
      const w = valid[wi];
      const wb = boxes[wi];
      const cuts = [w.start, w.end];
      for (let vi = 0; vi < valid.length; vi++) {
        const v = valid[vi];
        if (v.id === w.id) continue;
        const vb = boxes[vi];
        if (
          Math.max(wb.minX, vb.minX) - Math.min(wb.maxX, vb.maxX) > 1e-5 ||
          Math.max(wb.minY, vb.minY) - Math.min(wb.maxY, vb.maxY) > 1e-5
        )
          continue;
        const hit = lineIntersection(w.start, w.end, v.start, v.end);
        if (
          hit &&
          onSegment(hit, w.start, w.end) &&
          onSegment(hit, v.start, v.end)
        )
          cuts.push(hit);
        for (const p of [v.start, v.end])
          if (onSegment(p, w.start, w.end)) cuts.push(p);
      }
      const unique = [
        ...new Map(cuts.map((p) => [key(p), p])).values(),
      ].toSorted((a, b) => distance(a, w.start) - distance(b, w.start));
      for (let i = 0; i < unique.length - 1; i++)
        edges.push({ a: unique[i], b: unique[i + 1], wall: w });
    }
  }
  const uniqueEdges = [
    ...new Map(
      edges.map((e) => [[key(e.a), key(e.b)].sort().join("|"), e]),
    ).values(),
  ];
  const outgoing = new Map<
    string,
    { edge: Edge; next: string; point: Point; angle: number }[]
  >();
  for (const e of uniqueEdges)
    for (const [a, b] of [
      [e.a, e.b],
      [e.b, e.a],
    ]) {
      const list = outgoing.get(key(a)) ?? [];
      list.push({
        edge: e,
        next: key(b),
        point: b,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      });
      outgoing.set(key(a), list);
    }
  for (const list of outgoing.values()) list.sort((a, b) => a.angle - b.angle);
  const visited = new Set<string>(),
    faces: RoomFace[] = [];
  for (const [origin, list] of outgoing)
    for (const initial of list) {
      if (visited.has(`${origin}>${initial.next}`)) continue;
      let from = origin,
        to = initial.next;
      const vertices: Point[] = [],
        faceEdges: Wall[] = [];
      let closed = false;
      for (let step = 0; step <= uniqueEdges.length * 2; step++) {
        const token = `${from}>${to}`;
        if (visited.has(token)) {
          closed = from === origin && to === initial.next;
          break;
        }
        visited.add(token);
        const current = outgoing.get(from)!.find((e) => e.next === to)!;
        vertices.push(
          current.edge.a && key(current.edge.a) === from
            ? current.edge.a
            : current.edge.b,
        );
        faceEdges.push(current.edge.wall);
        const choices = outgoing.get(to)!;
        const reverse = choices.findIndex((e) => e.next === from);
        const next = choices[(reverse - 1 + choices.length) % choices.length];
        from = to;
        to = next.next;
      }
      if (!closed || vertices.length < 3 || signedArea(vertices) <= EPS)
        continue;
      // Remove spurs retraced by dangling walls inside a closed face.
      // I muri pendenti restano della stanza anche se escono dal contorno.
      const bounding = faceEdges.map((w) => w.id);
      let changed = true;
      while (changed && vertices.length >= 3) {
        changed = false;
        for (let i = 0; i < vertices.length; i++) {
          const before = (i - 1 + vertices.length) % vertices.length,
            after = (i + 1) % vertices.length;
          if (samePoint(vertices[before], vertices[after])) {
            // Resta `after`: è suo il lato che prosegue, non il muro pendente.
            const remove = [before, i].sort((a, b) => b - a);
            for (const index of remove) {
              vertices.splice(index, 1);
              faceEdges.splice(index, 1);
            }
            changed = true;
            break;
          }
        }
      }
      if (vertices.length < 3 || selfIntersects(vertices)) continue;
      const offsetLines = vertices.map((p, i) => {
        const q = vertices[(i + 1) % vertices.length],
          v = subtract(q, p),
          len = distance(p, q);
        const normal = scale(
          { x: -v.y, y: v.x },
          faceEdges[i].thickness / (2 * len),
        );
        return [add(p, normal), add(q, normal)];
      });
      const inset: Point[] = [];
      let invalid = false;
      for (let i = 0; i < vertices.length; i++) {
        const previous =
            offsetLines[(i - 1 + vertices.length) % vertices.length],
          current = offsetLines[i];
        // Lati in linea, anche storti di un soffio: l'incrocio delle due facce
        // cadrebbe lontanissimo, quindi la faccia interna fa uno scalino.
        const u = subtract(previous[1], previous[0]),
          v = subtract(current[1], current[0]);
        if (
          Math.abs(cross(u, v)) <=
            0.01 * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) &&
          u.x * v.x + u.y * v.y > 0
        ) {
          // Uno scalino sotto i 2 cm è rumore e ripiegherebbe il contorno.
          if (distance(previous[1], current[0]) < 0.02) inset.push(current[0]);
          else inset.push(previous[1], current[0]);
          continue;
        }
        const hit = lineIntersection(
          previous[0],
          previous[1],
          current[0],
          current[1],
        );
        if (hit) inset.push(hit);
        else if (distance(previous[1], current[0]) < 1e-5)
          inset.push(current[0]);
        else {
          invalid = true;
          break;
        }
      }
      if (
        invalid ||
        inset.length < 3 ||
        signedArea(inset) <= EPS ||
        selfIntersects(inset) ||
        inset.some((p) => !pointInPolygon(p, vertices))
      )
        continue;
      faces.push({
        polygon: inset,
        centerPolygon: vertices,
        wallIds: [...new Set(bounding)],
      });
    }
  return faces;
}

/** Retain metadata through movement, split and merge using wall identity and containment. */
export function reconcileRooms(
  walls: Wall[],
  previous: Room[],
  floorId: string,
  defaultHeightM: number,
  coefficientWm3: number = THERMAL_COEFFICIENT_W_M3,
  defaultCeilingHeightM: number | null = null,
  alreadySplit = false,
): Room[] {
  const used = new Set<string>();
  return detectRoomFaces(
    walls.filter((w) => w.floorId === floorId),
    alreadySplit,
  ).map((face, i) => {
    const center = centroid(face.polygon);
    const candidates = previous
      .filter((r) => r.floorId === floorId && !used.has(r.id))
      .map((r) => {
        const shared = r.wallIds.filter((wid) =>
          face.wallIds.includes(wid),
        ).length;
        const exact =
          r.wallIds.length === face.wallIds.length &&
          shared === face.wallIds.length;
        return {
          r,
          eligible:
            exact ||
            shared >= 2 ||
            pointInPolygon(r.centroid, face.centerPolygon) ||
            pointInPolygon(center, r.polygon),
          score:
            (exact ? 1000 : 0) +
            shared * 10 +
            (pointInPolygon(r.centroid, face.centerPolygon) ? 100 : 0) +
            (pointInPolygon(center, r.polygon) ? 50 : 0),
        };
      })
      .filter((c) => c.eligible && c.score > 0)
      .toSorted((a, b) => b.score - a.score);
    const old = candidates[0]?.r;
    if (old) used.add(old.id);
    const parent =
      old ??
      previous.find(
        (room) =>
          room.floorId === floorId && pointInPolygon(center, room.polygon),
      );
    const netAreaM2 = area(face.polygon),
      heightM = parent?.heightM ?? defaultHeightM,
      inheritedCeilingM = parent
        ? parent.ceilingHeightM
        : defaultCeilingHeightM;
    return {
      id: old?.id ?? crypto.randomUUID(),
      floorId,
      name:
        old?.name ??
        (parent ? `${parent.name} — parte ${i + 1}` : `Ambiente ${i + 1}`),
      geometryStatus: "closed",
      polygon: face.polygon,
      wallIds: face.wallIds,
      netAreaM2,
      perimeterM: perimeter(face.polygon),
      centroid: center,
      heightM,
      ceilingHeightM:
        inheritedCeilingM !== null && inheritedCeilingM < heightM
          ? inheritedCeilingM
          : null,
      ceilingBands: parent?.ceilingBands?.filter((band) =>
        face.wallIds.includes(band.wallId),
      ),
      roof:
        parent?.roof && face.wallIds.includes(parent.roof.ridgeWallId)
          ? parent.roof
          : undefined,
      ...calculateThermal(netAreaM2, heightM, coefficientWm3),
      ...(parent?.conditioningExclusion
        ? {
            conditioningExclusion: parent.conditioningExclusion,
            designLoadW: 0,
          }
        : {}),
      systemType: parent?.systemType ?? "none",
      supplyPoints: parent?.supplyPoints ?? 1,
      returnPoints: parent?.returnPoints ?? 1,
      usage: parent?.usage ?? "",
    };
  });
}

export function overlappingPolygons(a: Point[], b: Point[]) {
  for (const polygon of [a, b]) {
    const center = centroid(polygon);
    if (pointInPolygon(center, a) && pointInPolygon(center, b)) return true;
  }
  if (
    a.some((p) => pointInPolygon(p, b)) ||
    b.some((p) => pointInPolygon(p, a))
  )
    return true;
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) {
      const av = subtract(a[(i + 1) % a.length], a[i]),
        bv = subtract(b[(j + 1) % b.length], b[j]);
      const denom = cross(av, bv);
      if (Math.abs(denom) < EPS) continue;
      const delta = subtract(b[j], a[i]),
        t = cross(delta, bv) / denom,
        u = cross(delta, av) / denom;
      if (t > EPS && t < 1 - EPS && u > EPS && u < 1 - EPS) return true;
    }
  return false;
}
