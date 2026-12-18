import type { Duct, Project } from "@/schemas/project";
import { ductLength, ductPathHits, ductRoute, type RoutePoint } from "./routes";
import { routesUpToDate } from "./route-stamp";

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

/** Piega che torna indietro in pianta: è la firma della «S» da correggere. */
function reversals(points: RoutePoint[]) {
  let count = 0;
  for (let i = 2; i < points.length; i++) {
    const ax = points[i - 1].x - points[i - 2].x,
      ay = points[i - 1].y - points[i - 2].y;
    const bx = points[i].x - points[i - 1].x,
      by = points[i].y - points[i - 1].y;
    const la = Math.hypot(ax, ay),
      lb = Math.hypot(bx, by);
    if (la < 1e-6 || lb < 1e-6) continue;
    if ((ax * bx + ay * by) / (la * lb) < -0.3) count++;
  }
  return count;
}

/**
 * Percorsi manuali rimasti da una posa precedente. Il plenum della macchina ha
 * cambiato stacchi, ma il waypoint salvato non lo sa: nel file non c'è lo stato
 * di prima, quindi `resetPorts` non può invalidarlo. Qui il cappio si scarta
 * alla riapertura: se il percorso manuale collide e quello automatico con gli
 * stacchi correnti è pulito, azzerare i waypoint costa meno di lasciarlo.
 *
 * Non tocca i manuali puliti, e nemmeno quelli più corti dell'automatico: la
 * scelta dell'operatore resta quando è ancora valida. I manuali bloccati
 * (`locked`, come in `thaw-routes`) non si toccano mai.
 */
export function healManualRoutes(project: Project): Project {
  const stale = (project.ducts ?? []).filter(
    (duct) =>
      duct.kind === "flexible" &&
      !duct.locked &&
      duct.routing === "manual" &&
      duct.waypoints.length > 0,
  );
  if (!stale.length || routesUpToDate(project)) return project;
  let current = project;
  for (const duct of stale) {
    const hits = ductPathHits(current, duct);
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
    const manualRoute = ductRoute(current, duct);
    // Un manuale che si disegna, non urta e non torna indietro resta comunque:
    // l'automatico (secondi a tubo) non va nemmeno calcolato.
    if (
      !hits &&
      !reversals(manualRoute) &&
      manualRoute.length >= 2 &&
      ductLength(
        manualRoute,
        duct.diameterMm ?? 160,
        duct.flexibleProductId,
      ) !== null
    )
      continue;
    const manualLength = lengthOf(manualRoute);
    const manualCurve =
      manualRoute.length >= 2 &&
      ductLength(
        manualRoute,
        duct.diameterMm ?? 160,
        duct.flexibleProductId,
      ) !== null;
    const autoRoute = ductRoute(candidate, automatic);
    const autoLength = lengthOf(autoRoute);
    // Azzera solo se l'automatico esiste e non colpisce corpi: un auto
    // vuoto/incurvabile/in collisione con corpi farebbe perdere il manuale
    // per niente. `ductPathHits` con priori vuoti controlla solo curva e
    // corpi (niente incroci fra tubi): se il manuale collide già (`hits`,
    // collisione o curva impossibile), un auto che incrocia soltanto un tubo
    // già tracciato è comunque meglio del cappio manuale; senza `hits`
    // l'auto deve essere pulito del tutto, incroci compresi.
    const autoBodyClear =
      autoRoute.length >= 2 &&
      !ductPathHits(candidate, automatic, autoRoute, []);
    const autoValid =
      autoBodyClear &&
      (hits || !ductPathHits(candidate, automatic, autoRoute));
    // Un tracciato manuale che non si riesce nemmeno a curvare è sempre da
    // correggere, anche se la lunghezza non basta a superare la soglia.
    if (!manualCurve && autoValid) {
      current = candidate;
      continue;
    }
    // Un manuale che collide o che fa una «S» in più dell'automatico non vale
    // la pena di conservarlo quando l'automatico è più corto di almeno 30 cm.
    const shorter = autoLength <= manualLength - 0.3;
    if (
      autoValid &&
      shorter &&
      (hits || reversals(manualRoute) > reversals(autoRoute))
    ) {
      current = candidate;
      continue;
    }
  }
  return current;
}
