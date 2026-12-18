import type { Project } from "@/schemas/project";
import { placedPlenumGeometry } from "./placement";
import { calculatePlenum } from "./plenum";
import type { RoutePoint } from "./routes";
import { portAxis, portMouthMm } from "./machine-plenum";
import { attachedPlenumPorts } from "./attached-plenums";

/** Fino a qui si provano tutti gli ordini; oltre, solo scambi migliorativi. */
const MAX_EXHAUSTIVE = 8;
const MAX_PORTS = 16;
const MAX_PASSES = 4;
/** Tratto dritto che il flessibile fa uscendo dal collare. */
const LEAD_M = 0.25;
/** Metri equivalenti per radiante di curva, per l'inversione e per un incrocio. */
const BEND_M = 0.35;
const U_TURN_M = 1;
const CROSSING_M = 3;
/** Sotto questo guadagno gli stacchi restano dove sono. */
const MIN_GAIN_M = 0.15;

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
  /** Metri equivalenti del tratto: lunghezza più fatica delle curve. */
  cost?: number;
};

type Slot = { mouth: RoutePoint; dir: { x: number; y: number } };

/**
 * Stima del flessibile da uno stacco a una bocchetta: esce dritto dal collare,
 * piega verso l'arrivo e, se si sa da che parte guarda l'attacco di arrivo, vi
 * entra dritto. Uno stacco girato dalla parte opposta costa.
 */
export function portCost(
  slot: Slot,
  end: RoutePoint,
  inlet?: { x: number; y: number },
) {
  const lead = (point: RoutePoint, dir: { x: number; y: number }) => ({
    x: point.x + dir.x * LEAD_M,
    y: point.y + dir.y * LEAD_M,
    elevationM: point.elevationM,
  });
  const knee = lead(slot.mouth, slot.dir);
  const target = inlet ? lead(end, inlet) : end;
  const dx = target.x - knee.x,
    dy = target.y - knee.y,
    run = Math.hypot(dx, dy);
  const bend = (x: number, y: number) => {
    if (run < 1e-6) return 0;
    const turn = Math.acos(Math.max(-1, Math.min(1, (dx * x + dy * y) / run)));
    return BEND_M * turn + (turn > (2 * Math.PI) / 3 ? U_TURN_M : 0);
  };
  return {
    knee,
    target,
    cost:
      LEAD_M * (inlet ? 2 : 1) +
      Math.hypot(run, target.elevationM - knee.elevationM) +
      bend(slot.dir.x, slot.dir.y) +
      // Nell'attacco si entra controverso rispetto al suo asse.
      (inlet ? bend(-inlet.x, -inlet.y) : 0),
  };
}

function segment(
  project: Project,
  terminalId: string,
  slot: Slot,
): PlanSegment | null {
  const terminal = project.airTerminals.find((item) => item.id === terminalId);
  if (
    !terminal ||
    project.plenums.some((item) => item.directTerminalId === terminalId)
  )
    return null;
  // Il tubo arriva agli stacchi del plenum della bocchetta, se ne ha uno.
  const body = project.plenums.find((item) => item.attachmentId === terminalId);
  const ports = body ? attachedPlenumPorts(project, body) : [];
  const mean = (key: "x" | "y" | "elevationM") =>
    ports.reduce((sum, port) => sum + port[key], 0) / ports.length;
  const end: RoutePoint = ports.length
    ? { x: mean("x"), y: mean("y"), elevationM: mean("elevationM") }
    : {
        x: terminal.position.x,
        y: terminal.position.y,
        elevationM: terminal.elevationM ?? slot.mouth.elevationM,
      };
  let inlet: { x: number; y: number } | undefined;
  if (body && ports.length) {
    const dx = end.x - body.position.x,
      dy = end.y - body.position.y,
      length = Math.hypot(dx, dy);
    if (length > 0.01) inlet = { x: dx / length, y: dy / length };
  }
  const { knee, target, cost } = portCost(slot, end, inlet);
  return {
    key: terminalId,
    a: knee,
    b: target,
    minZ: Math.min(knee.elevationM, target.elevationM),
    maxZ: Math.max(knee.elevationM, target.elevationM),
    cost,
  };
}

/** Stacchi del plenum macchina in coordinate di pianta, nell'ordine dei numeri. */
function plenumSlots(project: Project, plenum: Project["plenums"][number]) {
  const geometry = placedPlenumGeometry(project, plenum);
  if (!geometry) return [];
  const cos = Math.cos(plenum.rotation);
  const sin = Math.sin(plenum.rotation);
  const shift = -plenum.depthMm / 2000;
  const elevation = plenum.elevationM ?? 0;
  return geometry.ports.map((port) => {
    const mouth = portMouthMm(port);
    const axis = portAxis(port);
    const localX = mouth[0] / 1000;
    const localZ = mouth[2] / 1000 + shift;
    return {
      mouth: {
        x: plenum.position.x + localX * cos - localZ * sin,
        y: plenum.position.y + localX * sin + localZ * cos,
        elevationM: elevation + mouth[1] / 1000,
      },
      dir: {
        x: axis[0] * cos - axis[2] * sin,
        y: axis[0] * sin + axis[2] * cos,
      },
      diameterMm: port.diameterMm,
      terminalIds: port.branch.terminalIds,
    };
  });
}

function plenumSegments(
  project: Project,
  plenum: Project["plenums"][number],
): PlanSegment[] {
  return plenumSlots(project, plenum).flatMap((slot) =>
    slot.terminalIds.flatMap(
      (terminalId) => segment(project, terminalId, slot) ?? [],
    ),
  );
}

/** Tutti gli ordini possibili, per scegliere il migliore e non uno buono. */
function bestPermutation(
  order: readonly string[],
  score: (order: readonly string[]) => number,
): string[] {
  let best = [...order],
    bestScore = score(best);
  const walk = (head: string[], rest: string[]) => {
    if (!rest.length) {
      const value = score(head);
      if (value < bestScore) {
        best = head;
        bestScore = value;
      }
      return;
    }
    rest.forEach((id, i) =>
      walk([...head, id], [...rest.slice(0, i), ...rest.slice(i + 1)]),
    );
  };
  walk([], [...order]);
  return best;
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
 * Assegna a ogni bocchetta lo stacco migliore: flessibile più corto, curve
 * fattibili, nessun incrocio. È una stima in pianta: veloce, sceglie solo
 * l'ordine; la verifica 3D definitiva resta quella della scena.
 */
export function optimizePlenumPortOrders(project: Project): Project {
  if (!project.ducts?.length) return project;
  let current = project;
  const machinePlenums = project.plenums.filter((plenum) => {
    if (plenum.locked || !plenum.systemId || plenum.portOrderManual)
      return false;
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
  for (const plenum of machinePlenums) {
    const own = cache.get(plenum.id) ?? [];
    const affected = new Set(own.map((segment) => segment.key));
    if (affected.size < 2) continue;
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
    if (order.length < 2 || order.length > MAX_PORTS) continue;
    const other = all.filter((segment) => !affected.has(segment.key));
    const withOrder = (candidateOrder: readonly string[]) => ({
      ...current,
      plenums: current.plenums.map((item) =>
        item.id === plenum.id
          ? { ...item, portOrder: [...candidateOrder] }
          : item,
      ),
    });
    const total = (segments: PlanSegment[]) =>
      segments.reduce((sum, item) => sum + (item.cost ?? 0), 0) +
      CROSSING_M * crossingPairs([...segments, ...other], affected).size;
    // Stacchi di uguale diametro: le bocche non si muovono cambiando ordine,
    // quindi si valutano senza ricalcolare il plenum.
    const slots = plenumSlots(withOrder(order), plenum);
    // Meno stacchi che richieste: riordinare lascerebbe senza attacco un altro
    // flessibile, quindi si tiene l'ordine attuale.
    if (slots.length < branches.length) continue;
    const fixedSlots =
      slots.length > 0 && new Set(slots.map((s) => s.diameterMm)).size === 1;
    const evaluate = (candidateOrder: readonly string[]) => {
      if (!fixedSlots) {
        const candidate = withOrder(candidateOrder);
        return total(
          plenumSegments(
            candidate,
            candidate.plenums.find((item) => item.id === plenum.id)!,
          ),
        );
      }
      let next = 0;
      return total(
        candidateOrder.flatMap((terminalId) =>
          branches
            .filter((branch) => branch.terminalIds[0] === terminalId)
            .flatMap(() => {
              const slot = slots[next++];
              return (slot && segment(current, terminalId, slot)) || [];
            }),
        ),
      );
    };
    // Partenza in più: bocchette ordinate da sinistra a destra del plenum.
    const bearing = (id: string) => {
      const at = current.airTerminals.find((item) => item.id === id)!.position;
      const dx = at.x - plenum.position.x,
        dy = at.y - plenum.position.y;
      const cos = Math.cos(plenum.rotation),
        sin = Math.sin(plenum.rotation);
      return Math.atan2(dx * cos + dy * sin, -dx * sin + dy * cos);
    };
    const sorted = order.toSorted((a, b) => bearing(a) - bearing(b));
    const nextOrder =
      fixedSlots && order.length <= MAX_EXHAUSTIVE
        ? bestPermutation(order, evaluate)
        : [order, sorted]
            .map((start) => optimizeOrder(start, evaluate))
            .toSorted((a, b) => evaluate(a) - evaluate(b))[0];
    if (evaluate(nextOrder) > evaluate(order) - MIN_GAIN_M) continue;
    current = withOrder(nextOrder);
    cache.set(
      plenum.id,
      plenumSegments(
        current,
        current.plenums.find((item) => item.id === plenum.id)!,
      ),
    );
    all = [...cache.values()].flat();
  }
  // Poi il lato di ogni stacco. shortcut: solo plenum con almeno due bocchette;
  // su quelli a una sola la stima in pianta ha lasciato tubi irrisolti nei
  // progetti sp (bocchetta in un finto pilastro): estenderlo quando la stima
  // conoscerà il cavedio.
  for (const plenum of machinePlenums) {
    const own = new Set((cache.get(plenum.id) ?? []).map((segment) => segment.key));
    if (own.size < 2) continue;
    const plenumDucts = (current.ducts ?? []).filter((duct) =>
      own.has(duct.terminalId ?? ""),
    );
    if (plenumDucts.some((duct) => duct.locked || duct.decisionOrigin === "manual"))
      continue;
    const other = all.filter((segment) => !own.has(segment.key));
    const total = (segments: PlanSegment[]) =>
      segments.reduce((sum, item) => sum + (item.cost ?? 0), 0) +
      CROSSING_M * crossingPairs([...segments, ...other], own).size;
    const next = withBestSides(current, plenum.id, total);
    if (next === current) continue;
    current = next;
    cache.set(
      plenum.id,
      plenumSegments(current, current.plenums.find((item) => item.id === plenum.id)!),
    );
    all = [...cache.values()].flat();
  }
  return current;
}

const SIDES = ["front", "left", "right"] as const;

/**
 * Lato di ogni stacco, come lo sceglie l'installatore: verso la sua bocchetta,
 * così il flessibile non esce dalla parte opposta per poi girarsi. Solo sui
 * plenum proposti: un lato scelto nel configuratore (plenum «manual») resta.
 * Un lato per volta, finché il costo stimato (lunghezza, curve, inversioni,
 * incroci) scende di almeno MIN_GAIN_M.
 */
function withBestSides(
  project: Project,
  plenumId: string,
  total: (segments: PlanSegment[]) => number,
): Project {
  const plenum = project.plenums.find((item) => item.id === plenumId)!;
  if (plenum.status !== "proposed") return project;
  const count = plenumSlots(project, plenum).length;
  if (!count) return project;
  const withSides = (sides: readonly (typeof SIDES)[number][]) => ({
    ...project,
    plenums: project.plenums.map((item) =>
      item.id === plenumId
        ? {
            ...item,
            connectionPositions: [...sides],
            connectionPosition: sides.every((side) => side === sides[0])
              ? sides[0]
              : undefined,
          }
        : item,
    ),
  });
  const cost = (sides: readonly (typeof SIDES)[number][]) => {
    const candidate = withSides(sides);
    const body = candidate.plenums.find((item) => item.id === plenumId)!;
    // Faccia che il corpo non sa disporre (stacchi fuori o sovrapposti): scartata.
    if (plenumSlots(candidate, body).length < count) return Infinity;
    return total(plenumSegments(candidate, body));
  };
  const saved = Array.from({ length: count }, (_, index) => {
    const side =
      plenum.connectionPositions?.[index] ?? plenum.connectionPosition;
    return SIDES.find((item) => item === side) ?? "front";
  });
  const best = bestSides(saved, cost);
  return best ? withSides(best) : project;
}

type Side = (typeof SIDES)[number];

/**
 * Un lato per volta, finché il costo scende; `null` se il guadagno resta sotto
 * MIN_GAIN_M (gli stacchi restano dove sono).
 */
export function bestSides(
  saved: readonly Side[],
  cost: (sides: readonly Side[]) => number,
): Side[] | null {
  let best = [...saved];
  let bestCost = cost(best);
  const start = bestCost;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let improved = false;
    for (let index = 0; index < best.length; index++)
      for (const side of SIDES) {
        if (best[index] === side) continue;
        const candidate = best.map((item, i) => (i === index ? side : item));
        const value = cost(candidate);
        if (value < bestCost - 1e-6) {
          best = candidate;
          bestCost = value;
          improved = true;
        }
      }
    if (!improved) break;
  }
  return bestCost <= start - MIN_GAIN_M ? best : null;
}
