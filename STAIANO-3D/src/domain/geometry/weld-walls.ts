import type { Point, Project, Wall } from "@/schemas/project";
import { distance, projection } from "./primitives";

/** Sotto i 4 cm due estremità sono lo stesso nodo: il segmento minimo ammesso è 5 cm. */
export const WELD_TOLERANCE_M = 0.04;

const exact = (p: Point) => `${Math.round(p.x * 1e6)},${Math.round(p.y * 1e6)}`;

/** Inclinazione massima (tangente) di un muro che l'utente intendeva dritto: circa 0,7°. */
const NEAR_AXIS_SLOPE = 0.012;
/** Scarto massimo (m) fra i valori di una stessa quota: oltre, la quota non si raddrizza. */
const MAX_SPREAD_M = 0.08;

/**
 * Raddrizza i muri quasi orizzontali o verticali: le estremità di un muro
 * appena storto prendono la stessa quota, così i muri adiacenti sullo stesso
 * asse tornano una sola fila (stessa retta) invece di restare separati da 1 cm.
 */
function alignNearAxisWalls(walls: Wall[]) {
  for (const axis of ["x", "y"] as const) {
    const across = axis === "x" ? "y" : "x";
    const nodes: Point[] = [];
    const index = new Map<string, number>();
    const ids = (p: Point) => {
      const k = exact(p);
      if (!index.has(k)) {
        index.set(k, nodes.length);
        nodes.push(p);
      }
      return index.get(k)!;
    };
    const links: [number, number][] = [];
    for (const wall of walls) {
      const along = Math.abs(wall.end[across] - wall.start[across]);
      const gap = Math.abs(wall.end[axis] - wall.start[axis]);
      if (
        along > 0 &&
        gap > 0 &&
        gap <= WELD_TOLERANCE_M &&
        gap / along < NEAR_AXIS_SLOPE
      )
        links.push([ids(wall.start), ids(wall.end)]);
    }
    const parent = nodes.map((_, i) => i);
    const find = (i: number): number =>
      parent[i] === i ? i : (parent[i] = find(parent[i]));
    for (const [a, b] of links) parent[find(a)] = find(b);
    const groups = new Map<number, number[]>();
    nodes.forEach((_, i) =>
      groups.set(find(i), [...(groups.get(find(i)) ?? []), i]),
    );
    const value = new Map<string, number>();
    for (const members of groups.values()) {
      const values = members.map((i) => nodes[i][axis]);
      if (
        members.length < 2 ||
        Math.max(...values) - Math.min(...values) > MAX_SPREAD_M
      )
        continue;
      const votes = new Map<number, number>();
      const count = (v: number) => {
        const k = Math.round(v * 1e6);
        votes.set(k, (votes.get(k) ?? 0) + 1);
      };
      for (const wall of walls)
        for (const p of [wall.start, wall.end])
          if (members.some((i) => exact(nodes[i]) === exact(p))) count(p[axis]);
      const best =
        [...votes.entries()].toSorted((a, b) => b[1] - a[1])[0][0] / 1e6;
      for (const i of members) value.set(exact(nodes[i]), best);
    }
    for (const wall of walls)
      for (const key of ["start", "end"] as const) {
        const next = value.get(exact(wall[key]));
        if (next !== undefined && next !== wall[key][axis])
          wall[key] = { ...wall[key], [axis]: next };
      }
  }
}

/**
 * Salda i muri quasi coincidenti, tipici di planimetrie importate dall'immagine:
 * estremità a pochi centimetri l'una dall'altra diventano un solo nodo, un
 * estremo quasi appoggiato a un altro muro si appoggia davvero e i muri ridotti
 * a un punto spariscono. Senza questo passaggio il perimetro di una stanza
 * normale resta aperto ("da richiudere") e i muri vicini restano distinti.
 * I muri curvi non si toccano: le loro corde sono corte per costruzione.
 */
export function weldWalls(project: Project): Project {
  const walls = project.walls.map((w) => ({ ...w }));
  let changed = false;
  for (const floor of project.floors) {
    const flat = walls.filter((w) => w.floorId === floor.id && !w.curveId);
    if (flat.length < 2) continue;
    const ends = flat.flatMap((wall) => [
      { wall, key: "start" as const },
      { wall, key: "end" as const },
    ]);
    const parent = ends.map((_, i) => i);
    const find = (i: number): number =>
      parent[i] === i ? i : (parent[i] = find(parent[i]));
    for (let i = 0; i < ends.length; i++)
      for (let j = i + 1; j < ends.length; j++) {
        if (ends[i].wall === ends[j].wall) continue;
        const a = ends[i].wall[ends[i].key],
          b = ends[j].wall[ends[j].key];
        // Potatura bbox (OPT-RT-1): oltre la tolleranza su un asse la distanza
        // non può essere sotto WELD_TOLERANCE_M.
        if (
          Math.abs(a.x - b.x) >= WELD_TOLERANCE_M ||
          Math.abs(a.y - b.y) >= WELD_TOLERANCE_M
        )
          continue;
        if (distance(a, b) < WELD_TOLERANCE_M) parent[find(i)] = find(j);
      }
    const clusters = new Map<number, number[]>();
    ends.forEach((_, i) => {
      const root = find(i);
      clusters.set(root, [...(clusters.get(root) ?? []), i]);
    });
    for (const members of clusters.values()) {
      if (members.length < 2) continue;
      // Vince la coordinata condivisa dal maggior numero di estremi.
      const votes = new Map<string, { point: Point; count: number }>();
      for (const i of members) {
        const point = ends[i].wall[ends[i].key];
        const entry = votes.get(exact(point)) ?? { point, count: 0 };
        entry.count++;
        votes.set(exact(point), entry);
      }
      const target = [...votes.values()].toSorted(
        (a, b) => b.count - a.count,
      )[0].point;
      for (const i of members) {
        const { wall, key } = ends[i];
        if (exact(wall[key]) === exact(target)) continue;
        wall[key] = { ...target };
        changed = true;
      }
    }
    alignNearAxisWalls(flat);
    // Box ricalcolate dopo l'allineamento (le coordinate possono essere cambiate).
    const boxOf = (w: Wall) => ({
      minX: Math.min(w.start.x, w.end.x),
      minY: Math.min(w.start.y, w.end.y),
      maxX: Math.max(w.start.x, w.end.x),
      maxY: Math.max(w.start.y, w.end.y),
    });
    const flatBoxes = new Map(flat.map((w) => [w, boxOf(w)]));
    // Estremo quasi appoggiato a un altro muro: appoggio vero (giunzione a T).
    for (const { wall, key } of ends) {
      const point = wall[key];
      for (const other of flat) {
        if (other === wall) continue;
        // Potatura bbox (OPT-RT-1): punto oltre WELD_TOLERANCE_M dalla box del
        // muro → gap ≥ tolleranza, nessuna azione possibile (anche il break
        // per estremo coincidente richiede distanza < 1e-6).
        const ob = flatBoxes.get(other)!;
        if (
          point.x < ob.minX - WELD_TOLERANCE_M ||
          point.x > ob.maxX + WELD_TOLERANCE_M ||
          point.y < ob.minY - WELD_TOLERANCE_M ||
          point.y > ob.maxY + WELD_TOLERANCE_M
        )
          continue;
        if (
          distance(point, other.start) < 1e-6 ||
          distance(point, other.end) < 1e-6
        )
          break;
        const foot = projection(point, other.start, other.end);
        const gap = distance(point, foot);
        if (
          gap > 1e-6 &&
          gap < WELD_TOLERANCE_M &&
          distance(foot, other.start) > WELD_TOLERANCE_M &&
          distance(foot, other.end) > WELD_TOLERANCE_M
        ) {
          wall[key] = foot;
          changed = true;
          // Il segmento è cambiato: la box va riallineata, altrimenti le
          // coppie successive con questo muro come `other` vengono potate
          // sulla geometria vecchia in questa stessa passata.
          flatBoxes.set(wall, boxOf(wall));
          break;
        }
      }
    }
  }
  if (!changed) return project;
  const used = new Set(project.openings.map((o) => o.wallId));
  const kept = walls.filter(
    (w: Wall) => distance(w.start, w.end) > 1e-6 || used.has(w.id),
  );
  return { ...project, walls: kept };
}
