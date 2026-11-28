import type { Project } from "@/schemas/project";
import { ductPathHits, ductRoute } from "./routes";
import { flexibleDuctCurve } from "./flexible-curve";

/**
 * Il percorso automatico di un flessibile costa ~1 s a tubo. Quando è valido lo
 * si salva come manuale "calculated": `waypoints` è il percorso esatto, raccordi
 * di collare compresi, e `computeDuctRoute` lo restituisce così com'è. Gira solo
 * in apertura (`get()` del repository e `decodeProject`), mai nel salvataggio.
 */
export function freezeComputedRoutes(project: Project): Project {
  let changed = false;
  const ducts = (project.ducts ?? []).map((duct) => {
    if (duct.kind !== "flexible" || duct.routing !== "orthogonal" || duct.locked)
      return duct;
    const route = ductRoute(project, duct);
    // Primo e ultimo punto sono le bocche dei collari: `manualFlexibleRoute`
    // li ricostruisce da sé e ricalcola i raccordi, quindi si salvano tutti gli altri.
    const waypoints = route.slice(1, -1);
    if (!waypoints.length || waypoints.length > 100) return duct;
    if (!flexibleDuctCurve(route, duct.diameterMm ?? 160, duct.flexibleProductId))
      return duct;
    if (ductPathHits(project, duct)) return duct;
    changed = true;
    return {
      ...duct,
      routing: "manual" as const,
      waypoints,
      decisionOrigin: "calculated" as const,
    };
  });
  return changed ? { ...project, ducts } : project;
}
