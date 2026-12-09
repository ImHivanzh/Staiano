import {
  DEFAULT_SEASONAL_ASSUMPTIONS,
  type Project,
} from "@/schemas/project";
import { heatPumpEfficiency } from "@/domain/catalogs/heat-pumps";

/**
 * COP/EER utilizzabili per una divisione: valore reale se finito e > 0,
 * altrimenti il fallback delle assunzioni, altrimenti il default di schema.
 * Mai 0/negativo/non finito al denominatore, anche con input fuori schema.
 */
function usableEfficiency(
  value: number | null | undefined,
  fallback: number,
  schemaDefault: number,
): number {
  if (value != null && Number.isFinite(value) && value > 0) return value;
  if (Number.isFinite(fallback) && fallback > 0) return fallback;
  return schemaDefault;
}

export type SeasonalAssumptions =
  Project["projectSettings"]["seasonalAssumptions"];

export interface SeasonalInstallationEstimate {
  installationId: string;
  name: string;
  type: Project["installations"][number]["type"];
  scenarioId?: string;
  roomIds: string[];
  designLoadW: number;
  thermalHeatingKwh: number;
  thermalCoolingKwh: number;
  electricHeatingKwh: number | null;
  electricCoolingKwh: number | null;
  electricTotalKwh: number | null;
  costEuro: number | null;
  cop: number | null;
  eer: number | null;
  /** Perché l'elettrico è stimato così (o perché non è determinabile). */
  efficiencyNote: string;
}

export interface SeasonalEstimate {
  assumptions: SeasonalAssumptions;
  installations: SeasonalInstallationEstimate[];
  totals: {
    designLoadKw: number;
    thermalHeatingKwh: number;
    thermalCoolingKwh: number;
    electricKwh: number | null;
    costEuro: number | null;
    /** false se qualche impianto con carico non ha un elettrico stimabile. */
    electricComplete: boolean;
  };
  notes: string[];
}

const BASE_NOTES = [
  "Stima preliminare dei consumi stagionali: non è una certificazione energetica.",
  "Il carico di raffrescamento è approssimato con il carico termico di progetto (designLoadW) della stanza.",
];

/**
 * Stima stagionale per impianto. Ogni stanza climatizzata è assegnata al
 * primo impianto (ordine dell'array) che la copre: mai conteggiata due volte.
 * L'elettrico usa COP/EER reali della pompa di calore al punto operativo
 * selezionato (fallback delle assunzioni se non pubblicati); split, VRV e
 * canalizzati usano i fallback. Radiatori/fan-coil senza pompa di calore:
 * solo termico, elettrico non determinabile.
 */
export function estimateSeasonal(
  project: Project,
  assumptions: SeasonalAssumptions,
): SeasonalEstimate {
  const resolvedInstallationId = (
    system: Project["hvacSystems"][number],
  ): string => system.installationId ?? `installation-${system.id}`;

  const coveredRooms = (
    installation: Project["installations"][number],
  ): Set<string> => {
    const rooms = new Set(installation.roomIds);
    for (const d of project.radiators)
      if (d.installationId === installation.id) rooms.add(d.roomId);
    for (const d of project.fanCoils ?? [])
      if (d.installationId === installation.id) rooms.add(d.roomId);
    for (const system of project.hvacSystems)
      if (resolvedInstallationId(system) === installation.id) {
        for (const roomId of system.roomIds) rooms.add(roomId);
        for (const unit of system.indoorUnits) rooms.add(unit.roomId);
      }
    for (const system of project.hydronicSystems ?? [])
      if (system.installationId === installation.id)
        for (const roomId of system.roomIds) rooms.add(roomId);
    return rooms;
  };

  const relatedHydronic = (
    installation: Project["installations"][number],
    assignedRoomIds: Set<string>,
  ) =>
    (project.hydronicSystems ?? []).filter(
      (system) =>
        system.installationId === installation.id ||
        (!system.installationId &&
          (system.roomIds.some((r) => assignedRoomIds.has(r)) ||
            system.fanCoilIds.some((id) => {
              const unit = (project.fanCoils ?? []).find((u) => u.id === id);
              return unit?.installationId === installation.id;
            }))),
    );

  const assigned = new Map<string, string[]>(); // installationId -> roomIds
  const accounted = new Set<string>();
  for (const installation of project.installations) {
    const covered = coveredRooms(installation);
    const rooms = project.rooms
      .filter(
        (room) =>
          covered.has(room.id) &&
          !accounted.has(room.id) &&
          !room.conditioningExclusion &&
          room.designLoadW > 0,
      )
      .map((room) => room.id);
    for (const roomId of rooms) accounted.add(roomId);
    assigned.set(installation.id, rooms);
  }

  const installations: SeasonalInstallationEstimate[] =
    project.installations.map((installation) => {
      const roomIds = assigned.get(installation.id) ?? [];
      const roomSet = new Set(roomIds);
      const designLoadW = project.rooms
        .filter((room) => roomSet.has(room.id))
        .reduce((sum, room) => sum + room.designLoadW, 0);
      const loadKw = designLoadW / 1000;
      const thermalHeatingKwh =
        loadKw *
        assumptions.heatingEquivalentHours *
        assumptions.heatingLoadFactor;
      const thermalCoolingKwh =
        loadKw *
        assumptions.coolingEquivalentHours *
        assumptions.coolingLoadFactor;

      const hydronic = relatedHydronic(installation, roomSet);
      let cop: number | null = null;
      let eer: number | null = null;
      let efficiencyNote: string;
      if (hydronic.length) {
        const real = heatPumpEfficiency(
          hydronic[0].productId,
          hydronic[0].catalogVersion,
          hydronic[0].operatingPointIndex,
        );
        cop = usableEfficiency(
          real.cop,
          assumptions.fallbackCop,
          DEFAULT_SEASONAL_ASSUMPTIONS.fallbackCop,
        );
        eer = usableEfficiency(
          real.eer,
          assumptions.fallbackEer,
          DEFAULT_SEASONAL_ASSUMPTIONS.fallbackEer,
        );
        efficiencyNote =
          real.cop !== null || real.eer !== null
            ? "Pompa di calore: COP/EER al punto operativo di catalogo (fallback dove non pubblicati)."
            : "Pompa di calore senza COP/EER pubblicati: valori di riserva delle assunzioni.";
      } else if (
        installation.type === "split" ||
        installation.type === "vrv" ||
        installation.type === "ducted"
      ) {
        cop = usableEfficiency(
          assumptions.fallbackCop,
          assumptions.fallbackCop,
          DEFAULT_SEASONAL_ASSUMPTIONS.fallbackCop,
        );
        eer = usableEfficiency(
          assumptions.fallbackEer,
          assumptions.fallbackEer,
          DEFAULT_SEASONAL_ASSUMPTIONS.fallbackEer,
        );
        efficiencyNote =
          "Nessun dato di efficienza stagionale in catalogo: COP/EER di riserva delle assunzioni.";
      } else {
        efficiencyNote =
          "Elettrico non determinabile: nessun generatore elettrico (pompa di calore) associato all'impianto.";
      }

      const electricHeatingKwh =
        cop === null ? null : thermalHeatingKwh / cop;
      const electricCoolingKwh = eer === null ? null : thermalCoolingKwh / eer;
      const electricTotalKwh =
        electricHeatingKwh === null || electricCoolingKwh === null
          ? null
          : electricHeatingKwh + electricCoolingKwh;
      return {
        installationId: installation.id,
        name: installation.name,
        type: installation.type,
        scenarioId: installation.scenarioId,
        roomIds,
        designLoadW,
        thermalHeatingKwh,
        thermalCoolingKwh,
        electricHeatingKwh,
        electricCoolingKwh,
        electricTotalKwh,
        costEuro:
          electricTotalKwh === null
            ? null
            : electricTotalKwh * assumptions.energyPriceEuroPerKwh,
        cop,
        eer,
        efficiencyNote,
      };
    });

  const withElectric = installations.filter((i) => i.electricTotalKwh !== null);
  const electricComplete = installations.every(
    (i) => i.electricTotalKwh !== null || i.designLoadW === 0,
  );
  const electricKwh = withElectric.length
    ? withElectric.reduce((sum, i) => sum + (i.electricTotalKwh ?? 0), 0)
    : null;
  return {
    assumptions,
    installations,
    totals: {
      designLoadKw:
        installations.reduce((sum, i) => sum + i.designLoadW, 0) / 1000,
      thermalHeatingKwh: installations.reduce(
        (sum, i) => sum + i.thermalHeatingKwh,
        0,
      ),
      thermalCoolingKwh: installations.reduce(
        (sum, i) => sum + i.thermalCoolingKwh,
        0,
      ),
      electricKwh,
      costEuro:
        electricKwh === null
          ? null
          : electricKwh * assumptions.energyPriceEuroPerKwh,
      electricComplete,
    },
    notes: [...BASE_NOTES],
  };
}
