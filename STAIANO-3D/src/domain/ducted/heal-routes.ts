import type { Duct, Project } from "@/schemas/project";
import { ductLength, ductPathHits, ductRoute, type RoutePoint } from "./routes";

const lengthOf = (points: RoutePoint[]) =>
  points
    .slice(1)
    .reduce(
      (sum, point, i) =>
        sum +
        Math.hypot(
          point.x - points[i].x,
          point.y - points[i].y,
          point.elevationM - points[i].elevationM,
        ),
      0,
    );

/**
 * Percorsi manuali rimasti da una posa precedente. Il plenum della macchina ha
 * cambiato stacchi, ma il waypoint salvato non lo sa: nel file non c'è lo stato
 * di prima, quindi `resetPorts` non può invalidarlo. Qui il cappio si scarta
 * alla riapertura: se il percorso manuale collide e quello automatico con gli
 * stacchi correnti è pulito, azzerare i waypoint costa meno di lasciarlo.
 *
 * Non tocca i manuali puliti, e nemmeno quelli più corti dell'automatico: la
 * scelta dell'operatore resta quando è ancora valida.
 */
export function healManualRoutes(project: Project): Project {
  const stale = (project.ducts ?? []).filter(
    (duct) =>
      duct.kind === "flexible" &&
      duct.routing === "manual" &&
      duct.waypoints.length > 0,
  );
  if (!stale.length) return project;
  let current = project;
  for (const duct of stale) {
    if (!ductPathHits(current, duct)) continue;
    const automatic: Duct = {
      ...duct,
      routing: "orthogonal",
      waypoints: [],
      decisionOrigin: "suggested",
    };
    const candidate: Project = {
      ...current,
      ducts: (current.ducts ?? []).map((item) =>
        item.id === duct.id ? automatic : item,
      ),
    };
    const manualLength = lengthOf(ductRoute(current, duct));
    const manualCurve =
      ductRoute(current, duct).length >= 2 &&
      ductLength(
        ductRoute(current, duct),
        duct.diameterMm ?? 160,
        duct.flexibleProductId,
      ) !== null;
    const autoLength = lengthOf(ductRoute(candidate, automatic));
    // Un tracciato manuale che non si riesce nemmeno a curvare è sempre da
    // correggere, anche se la lunghezza non basta a superare la soglia.
    if (!manualCurve) {
      current = candidate;
      continue;
    }
    // Un metro o un quinto: sotto questa soglia il waypoint è ancora utile.
    if (autoLength > manualLength - 1 && autoLength > manualLength * 0.8)
      continue;
    current = candidate;
  }
  return current;
}
