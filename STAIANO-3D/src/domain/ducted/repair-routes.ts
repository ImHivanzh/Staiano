import type { Duct, Project } from "@/schemas/project";
import {
  ductScenePaths,
  findDuctCollisions,
  type DuctCollision,
  type DuctScenePath,
} from "./collisions";
import { canReverseMachinePorts, computeDuctRoute, ductPathHits, ductRoute } from "./routes";
import { flexibleDuctCurve } from "./flexible-curve";
import { casingAt } from "../geometry/pillars";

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

export function repairCollidingRoutes(
  project: Project,
  /** Chiamato prima di ogni canale: tiene vivo il watchdog dell'import. */
  onProgress?: () => void,
): Project {
  project = repairTwinPairs(project, onProgress);
  // La corsia rigida è quella che risolve più casi reali, ma su un ventaglio
  // fitto ripiega il ramo attorno ai vicini: se lascia ancora incroci si
  // riprova senza corsia e si tiene il giro con meno canali in collisione.
  const strict = repairPass(project, true, onProgress);
  const strictLeft = repairableCollisions(strict);
  if (!strictLeft) return strict;
  const loose = repairPass(project, false, onProgress);
  return repairableCollisions(loose) < strictLeft ? loose : strict;
}
