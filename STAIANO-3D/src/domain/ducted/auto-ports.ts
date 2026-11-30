import type { Project } from "@/schemas/project";
import { placedPlenumGeometry } from "./placement";
import { calculatePlenum } from "./plenum";
import type { RoutePoint } from "./routes";

/** Oltre questo numero di stacchi l'ordine si regola a mano dal pannello. */
const MAX_AUTO_PORTS = 8;
const MAX_PASSES = 4;

function uniqueTerminals(branches: { terminalIds: string[] }[]): string[] {
  return [
    ...new Set(
      branches
        .map((branch) => branch.terminalIds[0])
        .filter((id): id is string => !!id),
    ),
  ];
}

/**
 * Prova tutte le inversioni a due a due e tiene solo quelle che abbassano il
 * punteggio. Puro: il chiamante decide come misurare un ordine.
 */
export function optimizeOrder(
  order: readonly string[],
  score: (order: readonly string[]) => number,
): string[] {
  let best = [...order];
  let bestScore = score(best);
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let improved = false;
    for (let first = 0; first < best.length; first++) {
      for (let second = first + 1; second < best.length; second++) {
        const candidate = [...best];
        [candidate[first], candidate[second]] = [
          candidate[second],
          candidate[first],
        ];
        const value = score(candidate);
        if (value < bestScore) {
          best = candidate;
          bestScore = value;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return best;
}

type PlanSegment = {
  key: string;
  a: RoutePoint;
  b: RoutePoint;
  minZ: number;
  maxZ: number;
};

function plenumSegments(
  project: Project,
  plenum: Project["plenums"][number],
): PlanSegment[] {
  const geometry = placedPlenumGeometry(project, plenum);
  if (!geometry) return [];
  const cos = Math.cos(plenum.rotation);
  const sin = Math.sin(plenum.rotation);
  const shift = -plenum.depthMm / 2000;
  const elevation = plenum.elevationM ?? 0;
  const segments: PlanSegment[] = [];
  for (const port of geometry.ports) {
    for (const terminalId of port.branch.terminalIds) {
      const terminal = project.airTerminals.find(
        (item) => item.id === terminalId,
      );
      if (
        !terminal ||
        project.plenums.some((item) => item.directTerminalId === terminalId)
      )
        continue;
      const localX = port.centerMm[0] / 1000;
      const localZ = port.centerMm[2] / 1000 + shift;
      const start: RoutePoint = {
        x: plenum.position.x + localX * cos - localZ * sin,
        y: plenum.position.y + localX * sin + localZ * cos,
        elevationM: elevation + port.centerMm[1] / 1000,
      };
      const end: RoutePoint = {
        x: terminal.position.x,
        y: terminal.position.y,
        elevationM: terminal.elevationM ?? elevation,
      };
      segments.push({
        key: terminalId,
        a: start,
        b: end,
        minZ: Math.min(start.elevationM, end.elevationM),
        maxZ: Math.max(start.elevationM, end.elevationM),
      });
    }
  }
  return segments;
}

function crosses(a: RoutePoint, b: RoutePoint, c: RoutePoint, d: RoutePoint) {
  const det = (p: RoutePoint, q: RoutePoint, r: RoutePoint) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const first = det(a, b, c);
  const second = det(a, b, d);
  const third = det(c, d, a);
  const fourth = det(c, d, b);
  // Solo incroci veri: condividere un'estremità (collare) non conta.
  return (
    ((first > 1e-9 && second < -1e-9) ||
      (first < -1e-9 && second > 1e-9)) &&
    ((third > 1e-9 && fourth < -1e-9) ||
      (third < -1e-9 && fourth > 1e-9))
  );
}

export function crossingPairs(
  segments: readonly PlanSegment[],
  affected: ReadonlySet<string>,
): Set<string> {
  const pairs = new Set<string>();
  for (let first = 0; first < segments.length; first++) {
    for (let second = first + 1; second < segments.length; second++) {
      const a = segments[first];
      const b = segments[second];
      if (a.key === b.key) continue;
      if (!affected.has(a.key) && !affected.has(b.key)) continue;
      // Stessa quota: un incrocio in pianta a quote diverse non è un incrocio.
      if (Math.max(a.minZ, b.minZ) - Math.min(a.maxZ, b.maxZ) > 0.25) continue;
      if (!crosses(a.a, a.b, b.a, b.b)) continue;
      pairs.add([a.key, b.key].sort().join("|"));
    }
  }
  return pairs;
}

/**
 * Prova a risolvere gli incroci cambiando l'ordine degli stacchi del plenum.
 * Il confronto è sulla proiezione in pianta dei percorsi: è veloce e sceglie
 * solo l'ordine; la verifica 3D definitiva resta quella della scena.
 */
export function optimizePlenumPortOrders(project: Project): Project {
  if (!project.ducts?.length) return project;
  let current = project;
  const machinePlenums = project.plenums.filter((plenum) => {
    if (plenum.locked || !plenum.systemId) return false;
    const system = project.hvacSystems.find(
      (item) => item.id === plenum.systemId && item.type === "ducted",
    );
    return (
      !!system &&
      (plenum.attachmentId == null ||
        system.indoorUnits.some((unit) => unit.id === plenum.attachmentId))
    );
  });
  const cache = new Map<string, PlanSegment[]>();
  for (const plenum of machinePlenums)
    cache.set(plenum.id, plenumSegments(current, plenum));
  let all = [...cache.values()].flat();
  const allKeys = new Set(all.map((segment) => segment.key));
  const initial = crossingPairs(all, allKeys);
  if (!initial.size) return project;
  const involved = new Set<string>();
  for (const pair of initial) for (const key of pair.split("|")) involved.add(key);
  for (const plenum of machinePlenums) {
    const own = cache.get(plenum.id) ?? [];
    const affected = new Set(own.map((segment) => segment.key));
    if (affected.size < 2) continue;
    if (![...affected].some((key) => involved.has(key))) continue;
    // Un percorso tracciato a mano o un canale bloccato è una scelta: non
    // cambiargli lo stacco sotto.
    const plenumDucts = (current.ducts ?? []).filter((duct) => {
      const terminal = current.airTerminals.find(
        (item) => item.id === duct.terminalId,
      );
      return (
        terminal?.systemId === plenum.systemId && terminal.use === plenum.use
      );
    });
    if (
      plenumDucts.some(
        (duct) => duct.locked || duct.decisionOrigin === "manual",
      )
    )
      continue;
    const branches = calculatePlenum(
      current,
      plenum.systemId!,
      plenum.use,
    ).branches;
    const order = uniqueTerminals(branches);
    if (order.length < 2 || order.length > MAX_AUTO_PORTS) continue;
    const other = all.filter((segment) => !affected.has(segment.key));
    const evaluate = (candidateOrder: readonly string[]) => {
      const candidate: Project = {
        ...current,
        plenums: current.plenums.map((item) =>
          item.id === plenum.id
            ? { ...item, portOrder: [...candidateOrder] }
            : item,
        ),
      };
      return crossingPairs(
        [...plenumSegments(candidate, plenum), ...other],
        affected,
      ).size;
    };
    const nextOrder = optimizeOrder(order, evaluate);
    if (nextOrder.join("|") === order.join("|")) continue;
    current = {
      ...current,
      plenums: current.plenums.map((item) =>
        item.id === plenum.id
          ? { ...item, portOrder: [...nextOrder] }
          : item,
      ),
    };
    cache.set(plenum.id, plenumSegments(current, plenum));
    all = [...cache.values()].flat();
  }
  return current;
}
