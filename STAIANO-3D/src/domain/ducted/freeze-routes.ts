import type { Duct, Project } from "@/schemas/project";
import { ductRoute } from "./routes";
import { flexibleDuctCurve } from "./flexible-curve";

/**
 * Il percorso automatico di un flessibile costa ~1 s a tubo. Una volta calcolato
 * è un dato: lo si salva come manuale "calculated", con `waypoints` uguale al
 * percorso esatto (raccordi di collare compresi), e `computeDuctRoute` lo
 * restituisce così com'è. Un corpo attraversato o un incrocio con un altro tubo
 * non impediscono di memorizzarlo: la collisione è un'informazione della
 * validazione, non un motivo per rifare il calcolo a ogni revisione. Gira solo
 * sui canali rimasti automatici (i file vecchi), una volta sola e fuori dal
 * thread della pagina.
 */
export function freezeComputedRoutes(
  project: Project,
  ids?: Iterable<string>,
): Project {
  const only = ids ? new Set(ids) : null;
  let changed = false;
  const ducts = (project.ducts ?? []).map((duct) => {
    if (only && !only.has(duct.id)) return duct;
    const frozen = frozenDuct(project, duct);
    if (frozen !== duct) changed = true;
    return frozen;
  });
  return changed ? { ...project, ducts } : project;
}

/**
 * Il canale congelato, o lo stesso canale se non c'è nulla da fissare. Ogni
 * canale si valuta sul progetto di partenza, uno alla volta: il worker riporta
 * l'avanzamento senza cambiare il risultato.
 */
export function frozenDuct(project: Project, duct: Duct): Duct {
  // Bocchetta montata sul corpo: collegamento diretto, nessun flessibile.
  if (
    duct.terminalId &&
    project.plenums.some((p) => p.directTerminalId === duct.terminalId)
  )
    return duct;
  if (duct.kind !== "flexible" || duct.routing !== "orthogonal" || duct.locked)
    return duct;
  const route = ductRoute(project, duct);
  // Primo e ultimo punto sono le bocche dei collari: `manualFlexibleRoute`
  // li ricostruisce da sé e ricalcola i raccordi, quindi si salvano tutti gli altri.
  const waypoints = route.slice(1, -1);
  if (!waypoints.length || waypoints.length > 100) return duct;
  if (!flexibleDuctCurve(route, duct.diameterMm ?? 160, duct.flexibleProductId))
    return duct;
  return {
    ...duct,
    routing: "manual" as const,
    waypoints,
    decisionOrigin: "calculated" as const,
  };
}

/** Flessibili che non hanno ancora un percorso memorizzato da conservare. */
export function ductsNeedingRoute(project: Project): string[] {
  return (project.ducts ?? [])
    .filter(
      (duct) =>
        duct.kind === "flexible" && duct.routing !== "manual" && !duct.locked,
    )
    .map((duct) => duct.id);
}
