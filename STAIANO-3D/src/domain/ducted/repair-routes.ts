import type { Duct, Project } from "@/schemas/project";
import {
  ductScenePaths,
  findDuctCollisions,
  type DuctCollision,
  type DuctScenePath,
} from "./collisions";
import {
  canReverseMachinePorts,
  computeDuctRoute,
  ductPathHits,
  ductRoute,
  hoseTraces,
  machinePortOf,
} from "./routes";
import { machinePlenum, placedPlenumGeometry } from "./placement";
import { nudgeRoute, shortcutRoute } from "./route-nudge";
import { flexibleDuctCurve } from "./flexible-curve";
import { casingAt } from "../geometry/pillars";
import { routeStamp, routesUpToDate } from "./route-stamp";

/**
 * Un tubo che ne attraversa un altro si rifà in una corsia propria. Vale per i
 * percorsi automatici e per quelli congelati (`calculated`): la scelta
 * dell'operatore (`manual`) e i canali bloccati non si toccano.
 */
const MAX_ROUNDS = 2;

/** Prova insieme due rami gemelli, scambiando solo gli stacchi macchina. */
function repairTwinPairs(project: Project, onProgress?: () => void): Project {
  let current = project;
  const visited = new Set<string>();
  for (const id of collidingDuctIds(project)) {
    onProgress?.();
    const duct = current.ducts?.find((item) => item.id === id);
    if (!duct?.terminalId || visited.has(duct.terminalId)) continue;
    visited.add(duct.terminalId);
    if (!canReverseMachinePorts(current, duct.systemId, duct.terminalId)) continue;
    const twins = (current.ducts ?? []).filter((item) =>
      item.terminalId === duct.terminalId && item.plenumId === duct.plenumId && item.kind === "flexible",
    );
    if (twins.length !== 2 || twins.some((item) => item.locked || item.decisionOrigin === "manual" || item.reverseMachinePorts)) continue;
    const ids = new Set(twins.map((item) => item.id));
    const auto: Project = { ...current, ducts: (current.ducts ?? []).map((item) => ids.has(item.id)
      ? { ...item, reverseMachinePorts: true, routing: "orthogonal", waypoints: [], decisionOrigin: "suggested" }
      : item) };
    const calculated = twins.map((item) => {
      const next = auto.ducts!.find((candidate) => candidate.id === item.id)!;
      const route = ductRoute(auto, next);
      return { item, route };
    });
    if (calculated.some(({ item, route }) => route.length < 3 || route.length > 102 || !flexibleDuctCurve(route, item.diameterMm ?? 160, item.flexibleProductId))) continue;
    const candidate: Project = { ...auto, ducts: auto.ducts!.map((item) => {
      const entry = calculated.find(({ item: original }) => original.id === item.id);
      return entry ? { ...entry.item, reverseMachinePorts: true, routing: "manual", waypoints: entry.route.slice(1, -1), decisionOrigin: "calculated" } : item;
    }) };
    const paths = ductScenePaths(candidate);
    const collisions = findDuctCollisions(candidate, paths);
    if (twins.some((item) => collisions.has(item.id) || ductPathHits(candidate, candidate.ducts!.find((d) => d.id === item.id)!))) continue;
    current = candidate;
  }
  return current;
}

/**
 * Il tubo serve un plenum dentro un finto pilastro: il suo percorso congelato
 * può essere rimasto alla geometria di prima (collare, vuoto, cavedio) e
 * tagliare il controsoffitto. Vale la pena riprovare il calcolo automatico.
 */
function servesCasing(project: Project, duct: Duct): boolean {
  const plenum = project.plenums.find((item) => item.id === duct.plenumId);
  return (
    !!plenum &&
    !!casingAt(project, plenum.floorId, plenum.position, plenum.elevationM)
  );
}

/**
 * Innesco di riparazione: un altro tubo, un cavedio servito, oppure — solo per
 * i percorsi «calculated», mai manuali o bloccati (filtrati a monte/a valle) —
 * un corpo attraversato. Soffitto, pavimento e tetto non contano come corpi:
 * restano innesco solo nel cavedio, come prima.
 */
function triggersRepair(
  project: Project,
  path: DuctScenePath,
  key: string,
  collision: DuctCollision,
  byId: Map<string, DuctScenePath>,
): boolean {
  if (collision.withIds.some((id) => id !== key && byId.has(id))) return true;
  if (servesCasing(project, path.duct!)) return true;
  return (
    path.duct?.decisionOrigin === "calculated" &&
    collision.withIds.some(
      (id) =>
        id !== key &&
        !byId.has(id) &&
        !id.startsWith("ceiling:") &&
        !id.startsWith("floor:") &&
        !id.startsWith("roof:"),
    )
  );
}

/** Canali flessibili salvati che toccano un altro percorso o che servono un cavedio. */
function collidingDuctIds(project: Project): string[] {
  const paths = ductScenePaths(project);
  const byId = new Map(paths.map((path) => [path.id, path] as const));
  const ids: string[] = [];
  for (const [key, collision] of findDuctCollisions(project, paths)) {
    const path = byId.get(key)?.duct;
    if (!path || path.kind !== "flexible") continue;
    if (triggersRepair(project, byId.get(key)!, key, collision, byId))
      ids.push(path.id);
  }
  return ids;
}

/** Il canale in corsia propria, se pulito: percorso esatto salvato come congelato. */
function repaired(
  project: Project,
  duct: Duct,
  strictLane: boolean,
): Project | null {
  const automatic: Duct = {
    ...duct,
    routing: "orthogonal",
    waypoints: [],
    decisionOrigin: "suggested",
  };
  const reset: Project = {
    ...project,
    ducts: (project.ducts ?? []).map((item) =>
      item.id === duct.id ? automatic : item,
    ),
  };
  const route = computeDuctRoute(reset, automatic, undefined, strictLane);
  // Primo e ultimo punto sono le bocche dei collari, come nel congelamento.
  const waypoints = route.slice(1, -1);
  if (waypoints.length < 1 || waypoints.length > 100) return null;
  if (!flexibleDuctCurve(route, duct.diameterMm ?? 160, duct.flexibleProductId))
    return null;
  const frozen: Duct = {
    ...duct,
    routing: "manual",
    waypoints,
    decisionOrigin: "calculated",
  };
  const candidate: Project = {
    ...reset,
    ducts: (reset.ducts ?? []).map((item) =>
      item.id === duct.id ? frozen : item,
    ),
  };
  if (ductPathHits(candidate, frozen)) return null;
  // Il controllo degli ostacoli del router non sostituisce la verifica sulla
  // curva effettivamente disegnata: le raccordature possono invadere un tubo
  // vicino anche quando la spezzata di progetto è libera.
  const paths = ductScenePaths(candidate);
  const pathIds = new Set(paths.map((path) => path.id));
  const collision = findDuctCollisions(candidate, paths).get(duct.id);
  if (collision?.withIds.some((id) => id !== duct.id && pathIds.has(id)))
    return null;
  return candidate;
}

/** Un giro di riparazione. `strict` prova prima la corsia rigida. */
function repairPass(
  project: Project,
  strictLane: boolean,
  onProgress?: () => void,
): Project {
  let current = project;
  const tried = new Set<string>();
  const repairedIds = new Set<string>();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let pending = collidingDuctIds(current);
    let changed = false;
    while (pending.length) {
      onProgress?.();
      const id = pending.shift()!;
      if (tried.has(id)) continue;
      tried.add(id);
      const duct = (current.ducts ?? []).find((item) => item.id === id);
      if (!duct || duct.locked || duct.decisionOrigin === "manual") continue;
      // Se la corsia propria non è pulita il canale resta com'era.
      const next = repaired(current, duct, strictLane);
      if (!next) continue;
      current = next;
      changed = true;
      repairedIds.add(id);
      // La scena è cambiata: un canale fallito prima può ora riuscire perché
      // il vicino riparato non gli blocca più la corsia. Si tengono in tried
      // solo i riparati; i falliti tornano ritentabili se ancora in collisione.
      for (const triedId of [...tried])
        if (!repairedIds.has(triedId)) tried.delete(triedId);
      // Restano da tentare solo i canali ancora in collisione.
      pending = collidingDuctIds(current).filter((each) => !tried.has(each));
    }
    if (!changed) break;
  }
  return current;
}

/**
 * Severità delle collisioni rimaste sui canali riparabili: non il numero dei
 * canali, ma i corpi toccati. Un percorso che morde solo lo spigolo di un
 * pannello è meglio di uno che attraversa pannello e controsoffitto, anche se
 * entrambi contano «un canale in collisione» (il confronto stretto/largo qui
 * sotto deciderebbe altrimenti per il percorso vecchio).
 */
function repairableCollisions(project: Project) {
  const paths = ductScenePaths(project);
  const byId = new Map(paths.map((path) => [path.id, path] as const));
  let total = 0;
  for (const [key, collision] of findDuctCollisions(project, paths)) {
    const duct = byId.get(key)?.duct;
    if (
      !duct ||
      duct.kind !== "flexible" ||
      duct.locked ||
      duct.decisionOrigin === "manual"
    )
      continue;
    if (triggersRepair(project, byId.get(key)!, key, collision, byId))
      total += collision.withIds.length;
  }
  return total;
}

/** Peso delle collisioni su tutti i flessibili: ogni corpo toccato conta uno. */
function severity(collisions: Map<string, DuctCollision>): number {
  let total = 0;
  for (const collision of collisions.values()) total += collision.withIds.length;
  return total;
}

function collisionsOf(project: Project) {
  return findDuctCollisions(project, ductScenePaths(project));
}

/** Percorso calcolato salvato come congelato, se la curva si può disegnare. */
function frozenWith(
  project: Project,
  duct: Duct,
  route: ReturnType<typeof ductRoute>,
): Project | null {
  const waypoints = route.slice(1, -1);
  if (waypoints.length < 1 || waypoints.length > 100) return null;
  if (!flexibleDuctCurve(route, duct.diameterMm ?? 160, duct.flexibleProductId))
    return null;
  return {
    ...project,
    ducts: (project.ducts ?? []).map((item) =>
      item.id === duct.id
        ? { ...duct, routing: "manual", waypoints, decisionOrigin: "calculated" }
        : item,
    ),
  };
}

function floorOf(project: Project, duct: Duct) {
  return project.plenums.find((item) => item.id === duct.plenumId)?.floorId;
}

/** Flessibili in collisione che la riparazione può riscrivere. */
function movableColliding(
  project: Project,
  collisions: Map<string, DuctCollision>,
): Duct[] {
  return (project.ducts ?? []).filter(
    (duct) =>
      collisions.has(duct.id) &&
      duct.kind === "flexible" &&
      !duct.locked &&
      duct.decisionOrigin !== "manual",
  );
}

/** Scosta di pochi centimetri il tubo che urta ancora. */
function nudgePass(project: Project, onProgress?: () => void): Project {
  let current = project;
  let collisions = collisionsOf(current);
  for (const { id } of movableColliding(current, collisions)) {
    onProgress?.();
    const duct = current.ducts!.find((item) => item.id === id)!;
    const floorId = floorOf(current, duct);
    if (!floorId || !collisions.has(id)) continue;
    const others = hoseTraces(current, floorId, new Set([id]));
    const scene = current;
    const route = nudgeRoute(
      ductRoute(scene, duct),
      (candidate) => !ductPathHits(scene, duct, candidate, others),
    );
    const next = route && frozenWith(current, duct, route);
    if (!next) continue;
    const after = collisionsOf(next);
    if (severity(after) >= severity(collisions)) continue;
    current = next;
    collisions = after;
  }
  return current;
}

/** Lunghezza in pianta e quota dei percorsi indicati. */
function lengthOf(project: Project, ids: string[]): number {
  let total = 0;
  for (const id of ids) {
    const points = ductRoute(
      project,
      project.ducts!.find((duct) => duct.id === id)!,
    );
    for (let i = 1; i < points.length; i++)
      total += Math.hypot(
        points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y,
        points[i].elevationM - points[i - 1].elevationM,
      );
  }
  return total;
}

/** Rifà i tubi nell'ordine dato; quelli ancora da rifare non sono ostacoli. */
function rerouted(
  project: Project,
  order: Duct[],
  onProgress?: () => void,
): Project | null {
  const pending = new Set(order.map((duct) => duct.id));
  let candidate = project;
  for (const duct of order) {
    onProgress?.();
    pending.delete(duct.id);
    const floorId = floorOf(candidate, duct);
    if (!floorId) return null;
    const automatic: Duct = {
      ...duct,
      routing: "orthogonal",
      waypoints: [],
      decisionOrigin: "suggested",
    };
    const reset: Project = {
      ...candidate,
      ducts: candidate.ducts!.map((item) =>
        item.id === duct.id ? automatic : item,
      ),
    };
    const others = hoseTraces(
      candidate,
      floorId,
      new Set([duct.id, ...pending]),
    );
    const next = frozenWith(
      reset,
      automatic,
      computeDuctRoute(reset, automatic, undefined, false, others),
    );
    if (!next) return null;
    candidate = next;
  }
  return candidate;
}

type Alternative = { base: Project; ducts: Duct[] };

/**
 * Stacchi macchina alternativi per il primo tubo del gruppo, uno per compagno.
 * Plenum con geometria propria: si scambiano le due bocchette nell'ordine degli
 * stacchi e si rifanno tutti i suoi tubi. Plenum agganciato senza geometria:
 * si scambiano gli stacchi dei due soli tubi.
 */
function otherPorts(project: Project, group: Duct[]): Alternative[] {
  const [first, ...partners] = group;
  const source = (duct: Duct) => {
    const terminal = project.airTerminals.find((t) => t.id === duct.terminalId);
    return terminal && machinePlenum(project, duct.systemId, terminal.use);
  };
  const plenum = source(first);
  if (!plenum) return [];
  const same = partners.filter((duct) => source(duct)?.id === plenum.id);
  const geometry = placedPlenumGeometry(project, plenum);
  if (!geometry) {
    const own = machinePortOf(project, first);
    if (!own) return [];
    return same.flatMap((partner) => {
      const other = machinePortOf(project, partner);
      if (!other || other.index === own.index) return [];
      return [
        {
          base: project,
          ducts: group.map((duct) =>
            duct.id === first.id
              ? { ...duct, machinePort: other.index }
              : duct.id === partner.id
                ? { ...duct, machinePort: own.index }
                : duct,
          ),
        },
      ];
    });
  }
  const saved = project.plenums.find((item) => item.id === plenum.id);
  const onPlenum = (project.ducts ?? []).filter(
    (duct) =>
      duct.kind === "flexible" &&
      duct.terminalId &&
      source(duct)?.id === plenum.id,
  );
  // Un ordine scelto a mano o un tubo intoccabile: gli stacchi non si muovono.
  if (
    !saved ||
    saved.locked ||
    saved.portOrderManual ||
    onPlenum.some((duct) => duct.locked || duct.decisionOrigin === "manual")
  )
    return [];
  const order = [
    ...new Set(geometry.ports.flatMap((port) => port.branch.terminalIds)),
  ];
  return same.flatMap((partner) => {
    const a = order.indexOf(first.terminalId!),
      b = order.indexOf(partner.terminalId!);
    if (a < 0 || b < 0 || a === b) return [];
    const swapped = [...order];
    [swapped[a], swapped[b]] = [swapped[b], swapped[a]];
    const lead = [first, partner];
    return [
      {
        base: {
          ...project,
          plenums: project.plenums.map((item) =>
            item.id === plenum.id ? { ...item, portOrder: swapped } : item,
          ),
        },
        // Le bocche si spostano: vanno rifatti anche i tubi fuori dal gruppo.
        ducts: [...lead, ...onPlenum.filter((d) => !lead.some((l) => l.id === d.id))],
      },
    ];
  });
}

/**
 * Tubi che si ostacolano: si scelgono insieme stacchi macchina e percorsi.
 * Si rifanno uno alla volta, provando ogni tubo come primo, con gli stacchi
 * attuali e scambiati. Vince la prima alternativa con meno collisioni che non
 * allunga il gruppo oltre un quarto.
 */
function reorderPass(project: Project, onProgress?: () => void): Project {
  let current = project;
  let collisions = collisionsOf(current);
  const tried = new Set<string>();
  for (const { id } of movableColliding(current, collisions)) {
    if (!collisions.has(id)) continue;
    const touched = collisions.get(id)!.withIds;
    const group = movableColliding(current, collisions)
      .filter(
        (duct) =>
          duct.id === id ||
          touched.includes(duct.id) ||
          collisions.get(duct.id)!.withIds.includes(id),
      )
      .sort((a, b) => Number(b.id === id) - Number(a.id === id));
    // shortcut: oltre quattro tubi insieme le alternative costano troppo.
    if (group.length < 2 || group.length > 4) continue;
    const ids = group.map((duct) => duct.id);
    const key = [...ids].sort().join();
    if (tried.has(key)) continue;
    tried.add(key);
    search: for (const { base, ducts } of [
      ...otherPorts(current, group),
      { base: current, ducts: group },
    ]) {
      const moved = ducts.map((duct) => duct.id);
      const limit = lengthOf(current, moved) * 1.25 + 0.5;
      // Con gli stacchi scambiati bastano i due protagonisti come primi.
      const leads = base === current ? ducts.length : Math.min(2, ducts.length);
      for (let lead = 0; lead < leads; lead++) {
        const candidate = rerouted(
          base,
          [...ducts.slice(lead), ...ducts.slice(0, lead)],
          onProgress,
        );
        if (!candidate || lengthOf(candidate, moved) > limit) continue;
        const after = collisionsOf(candidate);
        if (severity(after) >= severity(collisions)) continue;
        current = candidate;
        collisions = after;
        break search;
      }
    }
  }
  return current;
}

/**
 * Accorcia i percorsi calcolati senza creare collisioni. Chi ha un vincolo di
 * stanze o il ventaglio resta com'è: la corda diritta li ignorerebbe.
 */
function shortcutPass(project: Project, onProgress?: () => void): Project {
  let current = project;
  let total = severity(collisionsOf(current));
  const constrained = project.plenums.some(
    (plenum) =>
      plenum.fanRouting ||
      plenum.fewestHoles ||
      plenum.preferSameRoom ||
      plenum.routeRoomIds?.length,
  );
  if (constrained) return current;
  for (const { id, locked, decisionOrigin } of project.ducts ?? []) {
    if (locked || decisionOrigin !== "calculated") continue;
    onProgress?.();
    const duct = current.ducts!.find((item) => item.id === id)!;
    const floorId = duct.kind === "flexible" && floorOf(current, duct);
    if (!floorId || !duct.terminalId) continue;
    const others = hoseTraces(current, floorId, new Set([id]));
    const scene = current;
    const route = shortcutRoute(
      ductRoute(scene, duct),
      (candidate) => !ductPathHits(scene, duct, candidate, others),
    );
    const next = route && frozenWith(current, duct, route);
    if (!next) continue;
    const after = severity(collisionsOf(next));
    if (after > total) continue;
    current = next;
    total = after;
  }
  return current;
}

export function repairCollidingRoutes(
  project: Project,
  /** Chiamato prima di ogni canale: tiene vivo il watchdog dell'import. */
  onProgress?: () => void,
): Project {
  // Nulla è cambiato dall'ultimo controllo: non si ripetono le stesse ricerche.
  if (routesUpToDate(project)) return project;
  const step = () => onProgress?.();
  const source = project;
  project = repairTwinPairs(project, step);
  // La corsia rigida è quella che risolve più casi reali, ma su un ventaglio
  // fitto ripiega il ramo attorno ai vicini: se lascia ancora incroci si
  // riprova senza corsia e si tiene il giro con meno canali in collisione.
  const strict = repairPass(project, true, step);
  const strictLeft = repairableCollisions(strict);
  let best = strict;
  if (strictLeft) {
    const loose = repairPass(project, false, step);
    if (repairableCollisions(loose) < strictLeft) best = loose;
  }
  // Ultime passate sui residui: prima lo scostamento, che costa poco.
  for (const pass of [nudgePass, reorderPass, nudgePass, shortcutPass])
    best = pass(best, step);
  // Senza percorsi calcolati non c'è nulla di costoso da ricordare.
  if (
    !best.ducts?.some(
      (duct) => duct.decisionOrigin === "calculated" && !duct.locked,
    )
  )
    return best === source ? source : best;
  return { ...best, routeStamp: routeStamp(best) };
}
