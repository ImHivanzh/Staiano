/**
 * Triangoli (come arrivano dal browser) → facce piane vere per SketchUp.
 *
 * SketchUp usa Push/Pull solo su facce planari e non su superfici «curve»
 * (facce con bordi lisci/morbidi). Ogni gruppo di triangoli complanari
 * adiacenti diventa quindi una sola faccia, con i fori come anelli interni.
 */

/** Distanza massima (m) per saldare due punti o dire che un punto è sul piano: sotto la tolleranza di SketchUp (0,001"). */
export const SKETCHUP_TOLERANCE_M = 1e-5;

/** Una faccia: il primo anello è il contorno, gli altri sono fori. Indici in `points`. */
export type SketchupFace = number[][];
export type SketchupFaceMesh = { points: number[]; faces: SketchupFace[] };

type Vec = [number, number, number];

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const length = (a: Vec) => Math.hypot(a[0], a[1], a[2]);

/** Salda i vertici duplicati (i triangoli non indicizzati ne hanno uno per angolo). */
function weld(vertices: readonly number[]) {
  const cell = SKETCHUP_TOLERANCE_M * 4;
  const grid = new Map<string, number[]>();
  const points: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i + 2 < vertices.length; i += 3) {
    const x = vertices[i],
      y = vertices[i + 1],
      z = vertices[i + 2];
    const cx = Math.floor(x / cell),
      cy = Math.floor(y / cell),
      cz = Math.floor(z / cell);
    let found = -1;
    search: for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (const candidate of grid.get(
            `${cx + dx},${cy + dy},${cz + dz}`,
          ) ?? [])
            if (
              Math.hypot(
                points[candidate * 3] - x,
                points[candidate * 3 + 1] - y,
                points[candidate * 3 + 2] - z,
              ) <= SKETCHUP_TOLERANCE_M
            ) {
              found = candidate;
              break search;
            }
    if (found < 0) {
      found = points.length / 3;
      points.push(x, y, z);
      const key = `${cx},${cy},${cz}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(found);
      else grid.set(key, [found]);
    }
    indices.push(found);
  }
  return { points, indices };
}

/** Anelli chiusi dal bordo di un insieme di triangoli, o null se il bordo non è un contorno pulito. */
function boundaryLoops(
  triangles: readonly (readonly [number, number, number])[],
  position: (index: number) => Vec,
  axisU: Vec,
  axisV: Vec,
) {
  const directed = new Set<string>();
  for (const [a, b, c] of triangles)
    for (const [from, to] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const key = `${from}>${to}`;
      if (directed.has(key)) return null;
      directed.add(key);
    }
  const outgoing = new Map<number, number[]>();
  let remaining = 0;
  for (const key of directed) {
    const [from, to] = key.split(">").map(Number);
    if (directed.has(`${to}>${from}`)) continue;
    const list = outgoing.get(from);
    if (list) list.push(to);
    else outgoing.set(from, [to]);
    remaining++;
  }
  const angle = (from: number, to: number) => {
    const d = sub(position(to), position(from));
    return Math.atan2(dot(d, axisV), dot(d, axisU));
  };
  const loops: number[][] = [];
  for (const [start, targets] of outgoing) {
    while (targets.length) {
      const loop = [start];
      let previous = start,
        current = targets.pop()!;
      remaining--;
      while (current !== start) {
        loop.push(current);
        const options = outgoing.get(current);
        if (!options?.length) return null;
        let pick = 0;
        if (options.length > 1) {
          // Con più uscite (anelli che si toccano in un punto) si resta nello
          // stesso spicchio: prima uscita in senso orario dal lato di arrivo.
          const back = angle(current, previous);
          let best = Infinity;
          options.forEach((option, i) => {
            let turn = back - angle(current, option);
            while (turn <= 1e-12) turn += 2 * Math.PI;
            if (turn < best) {
              best = turn;
              pick = i;
            }
          });
        }
        previous = current;
        [current] = options.splice(pick, 1);
        remaining--;
      }
      loops.push(loop);
    }
  }
  return remaining === 0 ? loops : null;
}

function area2D(
  loop: readonly number[],
  uv: (index: number) => [number, number],
) {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const [x1, y1] = uv(loop[i]),
      [x2, y2] = uv(loop[(i + 1) % loop.length]);
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function inside(
  point: [number, number],
  loop: readonly number[],
  uv: (index: number) => [number, number],
) {
  let result = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = uv(loop[i]),
      [xj, yj] = uv(loop[j]);
    if (
      yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
    )
      result = !result;
  }
  return result;
}

/**
 * Unisce i triangoli complanari adiacenti in facce con fori. Chi non si può
 * unire in modo pulito (bordi sovrapposti, triangoli non conformi) resta
 * triangolo: meglio una diagonale visibile di una faccia sbagliata.
 */
export function mergeCoplanarTriangles(
  vertices: readonly number[],
): SketchupFaceMesh {
  const { points, indices } = weld(vertices);
  const position = (index: number): Vec => [
    points[index * 3],
    points[index * 3 + 1],
    points[index * 3 + 2],
  ];
  type Triangle = {
    ids: [number, number, number];
    normal: Vec;
    area: number;
    used: boolean;
  };
  const triangles: Triangle[] = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const ids: [number, number, number] = [
      indices[i],
      indices[i + 1],
      indices[i + 2],
    ];
    if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]) continue;
    const [a, b, c] = ids.map(position) as [Vec, Vec, Vec];
    const n = cross(sub(b, a), sub(c, a));
    const size = length(n);
    if (size < 1e-10) continue;
    triangles.push({
      ids,
      normal: [n[0] / size, n[1] / size, n[2] / size],
      area: size / 2,
      used: false,
    });
  }
  const byEdge = new Map<string, Triangle[]>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  for (const triangle of triangles) {
    const [a, b, c] = triangle.ids;
    for (const key of [edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)]) {
      const list = byEdge.get(key);
      if (list) list.push(triangle);
      else byEdge.set(key, [triangle]);
    }
  }
  const faces: SketchupFace[] = [];
  const order = triangles.toSorted((x, y) => y.area - x.area);
  for (const seed of order) {
    if (seed.used) continue;
    seed.used = true;
    const planeOrigin = position(seed.ids[0]);
    // Lo stesso vertice si verifica per ogni triangolo vicino: distanza dal
    // piano calcolata una volta sola per componente.
    const planeDistance = new Map<number, number>();
    const onPlane = (index: number) => {
      let distance = planeDistance.get(index);
      if (distance === undefined) {
        distance = Math.abs(
          dot(sub(position(index), planeOrigin), seed.normal),
        );
        planeDistance.set(index, distance);
      }
      return distance <= SKETCHUP_TOLERANCE_M;
    };
    const component = [seed];
    for (let next = 0; next < component.length; next++) {
      const [a, b, c] = component[next].ids;
      for (const key of [edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)])
        for (const neighbour of byEdge.get(key) ?? [])
          if (
            !neighbour.used &&
            dot(neighbour.normal, seed.normal) > 0 &&
            neighbour.ids.every(onPlane)
          ) {
            neighbour.used = true;
            component.push(neighbour);
          }
    }
    const asTriangles = () => {
      for (const t of component) faces.push([[...t.ids]]);
    };
    if (component.length === 1) {
      asTriangles();
      continue;
    }
    const axisU = ((): Vec => {
      const d = sub(position(seed.ids[1]), planeOrigin);
      const l = length(d);
      return [d[0] / l, d[1] / l, d[2] / l];
    })();
    const axisV = cross(seed.normal, axisU);
    const uvCache = new Map<number, [number, number]>();
    const uv = (index: number): [number, number] => {
      let cached = uvCache.get(index);
      if (!cached) {
        const d = sub(position(index), planeOrigin);
        cached = [dot(d, axisU), dot(d, axisV)];
        uvCache.set(index, cached);
      }
      return cached;
    };
    const loops = boundaryLoops(
      component.map((t) => t.ids),
      position,
      axisU,
      axisV,
    );
    if (!loops) {
      asTriangles();
      continue;
    }
    const measured = loops
      .map((loop) => ({ loop, area: area2D(loop, uv) }))
      .filter((item) => Math.abs(item.area) > 1e-12);
    const outers = measured.filter((item) => item.area > 0);
    const holes = measured.filter((item) => item.area < 0);
    if (!outers.length) {
      asTriangles();
      continue;
    }
    const assigned = outers.map((outer) => ({
      outer: outer.loop,
      area: outer.area,
      holes: [] as number[][],
    }));
    let lost = false;
    for (const hole of holes) {
      const votes = assigned
        .map((candidate) => ({
          candidate,
          score: hole.loop.filter((v) => inside(uv(v), candidate.outer, uv))
            .length,
        }))
        .filter((item) => item.score > 0)
        .toSorted(
          (x, y) => x.candidate.area - y.candidate.area || y.score - x.score,
        );
      if (votes.length) votes[0].candidate.holes.push(hole.loop);
      else lost = true;
    }
    if (lost) {
      asTriangles();
      continue;
    }
    for (const item of assigned) faces.push([item.outer, ...item.holes]);
  }
  return { points, faces };
}
