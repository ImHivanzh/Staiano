import type { Duct, Plenum, Project } from "@/schemas/project";
import { syncAttachedPlenums } from "./attached-plenums";
import { optimizePlenumPortOrders } from "./auto-ports";
import { ductsNeedingRoute } from "./freeze-routes";
import {
  clearManualRoutesForMovedMachines,
  releaseFlexibleRoutes,
} from "./manual-routes";
import { thawStaleRoutes } from "./thaw-routes";
import { ductLength, ductRoute } from "./routes";
import { syncCeilingTerminals } from "@/domain/geometry/ceilings";

/**
 * Il progetto com'è dopo «Applica» al plenum, senza salvarlo: stessi passi del
 * commit (sync, ottimizzazione ordine stacchi, rilascio dei percorsi), con i
 * flessibili da ricalcolare ancora senza percorso.
 */
export function projectWithPlenum(project: Project, draft: Plenum): Project {
  const applied = releaseFlexibleRoutes(
    {
      ...project,
      plenums: project.plenums.map((item) =>
        item.id === draft.id ? draft : item,
      ),
    },
    draft.systemId,
  );
  let next = syncAttachedPlenums(syncCeilingTerminals(applied), project);
  try {
    next = optimizePlenumPortOrders(next);
  } catch {
    // Come nel commit: l'ottimizzazione è un tentativo in più.
  }
  return thawStaleRoutes(
    project,
    clearManualRoutesForMovedMachines(project, next),
  );
}

/** Flessibili del sistema che il router deve rifare dopo la modifica. */
export const idsToRoute = (project: Project, systemId: string) =>
  ductsNeedingRoute(project).filter(
    (id) => project.ducts?.find((d) => d.id === id)?.systemId === systemId,
  );

export type RouteChange = {
  ductId: string;
  terminalId?: string | null;
  beforeM: number | null;
  afterM: number | null;
  /** Il nuovo percorso attraversa un corpo o un altro tubo. */
  hits: boolean;
};

/** Confronto per ogni flessibile del sistema: lunghezza prima/dopo e urti. */
export function compareRoutes(
  before: Project,
  after: Project,
  systemId: string,
  /** Tubi in urto, già calcolati dal worker. */
  colliding: ReadonlySet<string> = new Set(),
): RouteChange[] {
  const length = (project: Project, duct: Duct) =>
    ductLength(
      ductRoute(project, duct),
      duct.diameterMm ?? 160,
      duct.flexibleProductId,
    );
  const out = (after.ducts ?? [])
    .filter((d) => d.kind === "flexible" && d.systemId === systemId)
    .map((duct) => {
      const old = before.ducts?.find((d) => d.id === duct.id);
      return {
        ductId: duct.id,
        terminalId: duct.terminalId,
        beforeM: old ? length(before, old) : null,
        afterM: length(after, duct),
        hits: colliding.has(duct.id),
      };
    });
  return out;
}
