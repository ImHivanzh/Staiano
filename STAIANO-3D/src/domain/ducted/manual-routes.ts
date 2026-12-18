import type { Project } from "@/schemas/project";

const moved = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y) > 1e-6;

/**
 * Rifà i flessibili calcolati di un impianto: «Applica plenum» li riposa con
 * le nuove regole anche quando il percorso attuale è ancora valido. I percorsi
 * tracciati dall'operatore restano: rilasciare anche quelli cancellava il
 * lavoro manuale a ogni applicazione del plenum.
 */
export function releaseFlexibleRoutes(
  project: Project,
  systemId: string | null | undefined,
): Project {
  if (!systemId) return project;
  return {
    ...project,
    ducts: (project.ducts ?? []).map((duct) =>
      duct.kind === "flexible" &&
      !duct.locked &&
      duct.decisionOrigin === "calculated" &&
      duct.systemId === systemId
        ? {
            ...duct,
            routing: "orthogonal" as const,
            waypoints: [],
            decisionOrigin: "suggested" as const,
          }
        : duct,
    ),
  };
}

/**
 * Spostare macchina o plenum cambia gli estacchi: i percorsi tracciati a mano
 * non valgono più e tornano automatici. I canali bloccati restano com'erano.
 */
export function clearManualRoutesForMovedMachines(
  before: Project,
  after: Project,
): Project {
  const systems = new Set<string>();
  for (const system of after.hvacSystems) {
    const old = before.hvacSystems.find((item) => item.id === system.id);
    if (!old) continue;
    const machineMoved = system.indoorUnits.some((unit) => {
      const previous = old.indoorUnits.find((item) => item.id === unit.id);
      return (
        !!previous &&
        (moved(unit.position, previous.position) ||
          Math.abs(unit.rotation - previous.rotation) > 1e-6)
      );
    });
    if (machineMoved) systems.add(system.id);
  }
  for (const fanCoil of after.fanCoils ?? []) {
    const previous = before.fanCoils?.find((item) => item.id === fanCoil.id);
    if (
      previous &&
      (moved(fanCoil.position, previous.position) ||
        Math.abs(fanCoil.rotation - previous.rotation) > 1e-6)
    )
      for (const system of after.hvacSystems)
        if (system.fanCoilId === fanCoil.id) systems.add(system.id);
  }
  // Trigger «morbidi» del corpo plenum (forma, stacchi, raccordi): rilasciano
  // solo i flessibili calcolati. Quelli tracciati dall'operatore restano: il
  // corpo può cambiare senza che i waypoint a mano perdano senso. Posizione,
  // rotazione, quota e opzioni di percorso restano trigger per tutti.
  const softSystems = new Set<string>();
  for (const plenum of after.plenums) {
    const previous = before.plenums.find((item) => item.id === plenum.id);
    if (!previous || !plenum.systemId) continue;
    if (
      moved(plenum.position, previous.position) ||
      Math.abs(plenum.rotation - previous.rotation) > 1e-6 ||
      plenum.elevationM !== previous.elevationM ||
      // Le opzioni di percorso cambiano le regole: i flessibili congelati
      // vanno rifatti anche se il percorso attuale è ancora valido.
      (plenum.routeRoomIds !== previous.routeRoomIds &&
        JSON.stringify(plenum.routeRoomIds ?? null) !==
          JSON.stringify(previous.routeRoomIds ?? null)) ||
      plenum.fanRouting !== previous.fanRouting ||
      plenum.fewestHoles !== previous.fewestHoles ||
      plenum.preferSameRoom !== previous.preferSameRoom ||
      plenum.roomId !== previous.roomId
    )
      systems.add(plenum.systemId);
    if (
      // Taglia del corpo e ordine degli stacchi spostano i collari: i
      // percorsi congelati calcolati non valgono più per la geometria nuova.
      plenum.widthMm !== previous.widthMm ||
      plenum.heightMm !== previous.heightMm ||
      plenum.depthMm !== previous.depthMm ||
      JSON.stringify(plenum.portOrder ?? null) !==
        JSON.stringify(previous.portOrder ?? null) ||
      plenum.shape !== previous.shape ||
      // Gli stacchi di una bocchetta seguono il catalogo e quelli del plenum
      // macchina automatico seguono le bocchette: il percorso manuale resta.
      // Solo un corpo dichiarato dall'operatore cambia i raccordi a mano.
      (!after.airTerminals.some((t) => t.id === plenum.attachmentId) &&
        plenum.status === "manual" &&
        (plenum.portCount !== previous.portCount ||
          plenum.portDiameterMm !== previous.portDiameterMm)) ||
      plenum.connectionMirrored !== previous.connectionMirrored ||
      JSON.stringify(plenum.connectionPositions) !==
        JSON.stringify(previous.connectionPositions)
    )
      softSystems.add(plenum.systemId);
  }
  // Bocchetta spostata o cambiata di quota: il collare d'arrivo si è mosso, il
  // percorso salvato (anche quello congelato) non regge più.
  for (const terminal of after.airTerminals) {
    const previous = before.airTerminals.find(
      (item) => item.id === terminal.id,
    );
    if (
      previous &&
      (moved(terminal.position, previous.position) ||
        Math.abs(terminal.rotation - previous.rotation) > 1e-6 ||
        terminal.elevationM !== previous.elevationM ||
        terminal.mounting !== previous.mounting ||
        terminal.use !== previous.use ||
        terminal.systemId !== previous.systemId ||
        terminal.plenumId !== previous.plenumId)
    )
      for (const systemId of [terminal.systemId, previous.systemId])
        if (systemId) systems.add(systemId);
  }
  if (!systems.size && !softSystems.size) return after;
  return {
    ...after,
    ducts: (after.ducts ?? []).map((duct) =>
      duct.routing === "manual" &&
      !duct.locked &&
      (systems.has(duct.systemId) ||
        (softSystems.has(duct.systemId) &&
          duct.decisionOrigin !== "manual"))
        ? {
            ...duct,
            routing: "orthogonal" as const,
            waypoints: [],
            decisionOrigin: "suggested" as const,
          }
        : duct,
    ),
  };
}
