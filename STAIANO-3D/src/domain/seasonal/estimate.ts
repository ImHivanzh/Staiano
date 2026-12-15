import {
  DEFAULT_SEASONAL_ASSUMPTIONS,
  type Project,
} from "@/schemas/project";
import { heatPumpProductAtVersion } from "@/domain/catalogs/heat-pumps";
import {
  splitCombinationAtVersion,
  splitOutdoorAtVersion,
} from "@/domain/catalogs/splits";
import { vrvOutdoorAtVersion } from "@/domain/catalogs/vrv";
import { hvacProductAtVersion } from "@/domain/catalogs/hvac";
import { fanCoilProductAtVersion } from "@/domain/catalogs/fan-coils";
import {
  ENERGY_FALLBACK_NOTE,
  currentSplitCombination,
  fanCoilInputWEnergy,
  heatPumpPointEnergy,
  heatPumpSeasonalEnergy,
  hvacEnergy,
  splitCombinationEnergy,
  splitOutdoorEnergy,
  vrvEnergy,
  type ResolvedEnergyEntry,
} from "@/domain/catalogs/energy-fallback";
import { isFanCoilAirSystem } from "@/domain/contotermico/estimate";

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
  scenarioId?: string | null;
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
  /** Fonte dell'efficienza usata per riscaldamento/raffrescamento (retrocompatibile: opzionale nel tipo). */
  efficiencySource?: string;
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

/** Risoluzione grezza per un sistema: null = nessun dato reale, subentra il fallback. */
interface ModeResolution {
  heating: number | null;
  heatingSource: string | null;
  cooling: number | null;
  coolingSource: string | null;
}

/** Annotazione percettibile del fallback F1 dal catalogo corrente. */
function withFallbackNote(source: string, fromCurrent: boolean): string {
  return fromCurrent ? `${source} — ${ENERGY_FALLBACK_NOTE}` : source;
}

/** SCOP→COP per il riscaldamento, SEER→EER per il raffrescamento, con fonte dichiarata. */
function resolveFromEntry(
  entry: ResolvedEnergyEntry,
  label: string,
): ModeResolution {
  return {
    heating: entry.scop ?? entry.cop,
    heatingSource: entry.scop
      ? withFallbackNote(
          `${label}: SCOP stagionale`,
          entry.fromCurrent.scop,
        )
      : entry.cop
        ? withFallbackNote(
            `${label}: COP nominale`,
            entry.fromCurrent.cop,
          )
        : null,
    cooling: entry.seer ?? entry.eer,
    coolingSource: entry.seer
      ? withFallbackNote(
          `${label}: SEER stagionale`,
          entry.fromCurrent.seer,
        )
      : entry.eer
        ? withFallbackNote(
            `${label}: EER nominale`,
            entry.fromCurrent.eer,
          )
        : null,
  };
}

/**
 * Stima stagionale per impianto. Ogni stanza climatizzata è assegnata al
 * primo impianto (ordine dell'array) che la copre: mai conteggiata due volte.
 * Risoluzione efficienze (FASE I1): PdC idroniche SCOP/SEER stagionali di
 * prodotto (per classe W35/W55 dal supply del punto scelto), poi COP/EER al
 * punto operativo; split/VRV/canalizzati dai campi energetici di catalogo
 * (combo exact, outdoor di serie via join combo→outdoorModel per i multi
 * senza valori per-combo), poi fallback delle assunzioni. Fan-coil senza
 * PdC: solo consumo di ventilazione (inputW a velocità massima).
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
    for (const row of project.floorHeatingSystems ?? [])
      if (row.installationId === installation.id) rooms.add(row.roomId);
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

  const relatedSystems = (
    installation: Project["installations"][number],
    assignedRoomIds: Set<string>,
  ) =>
    project.hvacSystems.filter(
      (system) =>
        resolvedInstallationId(system) === installation.id ||
        (!system.installationId &&
          system.roomIds.some((r) => assignedRoomIds.has(r))),
    );

  const resolveHeatPump = (
    system: NonNullable<Project["hydronicSystems"]>[number],
  ): ModeResolution => {
    const product = heatPumpProductAtVersion(
      system.productId,
      system.catalogVersion,
    );
    const point =
      product?.operatingPoints[system.operatingPointIndex] ?? null;
    // F1: solo COP/EER puntuali e seasonal dal corrente se assenti nello snapshot.
    const pointEnergy = heatPumpPointEnergy(
      product,
      system.catalogVersion,
      system.operatingPointIndex,
    );
    const seasonal = heatPumpSeasonalEnergy(
      product,
      system.catalogVersion,
      system.productId,
    );
    // Classe applicativa dal supply del punto AtVersion: ≤40 °C = bassa (W35), oltre = media (W55).
    const lowTemp = point ? point.heatingWaterSupplyC <= 40 : null;
    const scopField =
      lowTemp === null
        ? null
        : lowTemp
          ? "scopLowTempW35"
          : "scopMediumTempW55";
    const etaField =
      lowTemp === null
        ? null
        : lowTemp
          ? "etaLowTempPercent"
          : "etaMediumTempPercent";
    const scop = point
      ? lowTemp
        ? seasonal.scopLowTempW35
        : seasonal.scopMediumTempW55
      : null;
    const eta = point
      ? lowTemp
        ? seasonal.etaLowTempPercent
        : seasonal.etaMediumTempPercent
      : null;
    // m1: SCOP derivato da ηs (ΣF=3, stessa convenzione del CT) prima del COP puntuale.
    const derivedScop =
      scop === null && eta !== null ? ((eta + 3) * 2.5) / 100 : null;
    const pointCop = point ? pointEnergy.cop : null;
    const pointEer = point ? pointEnergy.eer : null;
    const seer = seasonal.seer;
    const classLabel = lowTemp ? "W35" : "W55";
    return {
      heating: scop ?? derivedScop ?? pointCop,
      heatingSource: scop
        ? withFallbackNote(
            `Pompa di calore: SCOP stagionale (${classLabel})`,
            scopField !== null && seasonal.fromCurrent[scopField],
          )
        : derivedScop !== null
          ? withFallbackNote(
              `Pompa di calore: SCOP derivato da ηs (${classLabel})`,
              etaField !== null && seasonal.fromCurrent[etaField],
            )
          : pointCop !== null
            ? withFallbackNote(
                "Pompa di calore: COP al punto operativo di catalogo",
                pointEnergy.fromCurrent.cop,
              )
            : null,
      cooling: seer ?? pointEer,
      coolingSource: seer
        ? withFallbackNote(
            "Pompa di calore: SEER stagionale",
            seasonal.fromCurrent.seer,
          )
        : pointEer !== null
          ? withFallbackNote(
              "Pompa di calore: EER al punto operativo di catalogo",
              pointEnergy.fromCurrent.eer,
            )
          : null,
    };
  };

  const resolveSystem = (
    system: Project["hvacSystems"][number],
  ): ModeResolution => {
    if (system.type === "split") {
      const combo = splitCombinationAtVersion(
        system.productId,
        system.catalogVersion,
      );
      // F1+m2: efficienze effettive combo/outdoor (AtVersion, ripiego corrente
      // stesso id/modello), precedenza cross-sorgente SCOP combo → SCOP outdoor
      // → COP combo → COP outdoor (idem SEER/SEER/EER/EER).
      const effCombo = splitCombinationEnergy(
        combo,
        system.catalogVersion,
        system.productId,
      );
      const joinCombo = combo ?? currentSplitCombination(system.productId);
      const outdoorHist = joinCombo
        ? splitOutdoorAtVersion(
            joinCombo.outdoorModel,
            joinCombo.manufacturer,
            system.catalogVersion,
          )
        : null;
      const effOutdoor = joinCombo
        ? splitOutdoorEnergy(
            outdoorHist,
            system.catalogVersion,
            joinCombo.outdoorModel,
            joinCombo.manufacturer,
          )
        : splitOutdoorEnergy(null, system.catalogVersion, "", "");
      const comboLabel = `split combo (${combo?.energyConfidence ?? effCombo.energyConfidence ?? "catalogo"})`;
      const outdoorLabel = joinCombo
        ? `split outdoor di serie (${joinCombo.outdoorModel})`
        : "split outdoor di serie";
      // Precedenza m2 esplicita in ordine di elenco: SCOP combo → SCOP outdoor
      // → COP combo → COP outdoor (idem SEER → SEER → EER → EER).
      const pickTier = (
        tiers: Array<{
          value: number | null;
          label: string;
          kind: string;
          fromCurrent: boolean;
        }>,
      ): { value: number | null; source: string | null } => {
        const hit = tiers.find((t) => t.value !== null);
        return hit && hit.value !== null
          ? {
              value: hit.value,
              source: withFallbackNote(
                `${hit.label}: ${hit.kind}`,
                hit.fromCurrent,
              ),
            }
          : { value: null, source: null };
      };
      const heating = pickTier([
        { value: effCombo.scop, label: comboLabel, kind: "SCOP stagionale", fromCurrent: effCombo.fromCurrent.scop },
        { value: effOutdoor.scop, label: outdoorLabel, kind: "SCOP stagionale", fromCurrent: effOutdoor.fromCurrent.scop },
        { value: effCombo.cop, label: comboLabel, kind: "COP nominale", fromCurrent: effCombo.fromCurrent.cop },
        { value: effOutdoor.cop, label: outdoorLabel, kind: "COP nominale", fromCurrent: effOutdoor.fromCurrent.cop },
      ]);
      const cooling = pickTier([
        { value: effCombo.seer, label: comboLabel, kind: "SEER stagionale", fromCurrent: effCombo.fromCurrent.seer },
        { value: effOutdoor.seer, label: outdoorLabel, kind: "SEER stagionale", fromCurrent: effOutdoor.fromCurrent.seer },
        { value: effCombo.eer, label: comboLabel, kind: "EER nominale", fromCurrent: effCombo.fromCurrent.eer },
        { value: effOutdoor.eer, label: outdoorLabel, kind: "EER nominale", fromCurrent: effOutdoor.fromCurrent.eer },
      ]);
      return {
        heating: heating.value,
        heatingSource: heating.source,
        cooling: cooling.value,
        coolingSource: cooling.source,
      };
    }
    if (system.type === "vrv") {
      const outdoor = vrvOutdoorAtVersion(
        system.productId,
        system.catalogVersion,
      );
      const eff = vrvEnergy(outdoor, system.catalogVersion, system.productId);
      return resolveFromEntry(eff, "VRV outdoor (reference-indoor)");
    }
    // F3: il ducted da fan-coil non è un generatore DX (mai risolto qui).
    if (isFanCoilAirSystem(system))
      return { heating: null, heatingSource: null, cooling: null, coolingSource: null };
    const product = hvacProductAtVersion(
      system.productId,
      system.catalogVersion,
    );
    const eff = hvacEnergy(product, system.catalogVersion, system.productId);
    return resolveFromEntry(eff, "unità canalizzata di catalogo");
  };

  /** Assorbimento ventilatore di un fan-coil: inputW al punto a massima velocità disponibile (airflow 0 escluso, m6), altrimenti inputWMax; F1 dal corrente stesso id se assenti nello snapshot. */
  const fanCoilInputW = (
    unit: NonNullable<Project["fanCoils"]>[number],
  ): { inputW: number | null; usedCurrent: boolean } => {
    const product = fanCoilProductAtVersion(
      unit.productId,
      unit.catalogVersion,
    );
    return fanCoilInputWEnergy(product, unit.catalogVersion, unit.productId);
  };

  const roomLoadW = new Map(project.rooms.map((r) => [r.id, r.designLoadW]));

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
      // F3: i ducted da fan-coil sono il lato aria del ventilconvettore, non
      // generatori DX. Restano terminali ventilazione (inputW) salvo PdC
      // idronica collegata allo stesso fan-coil (ramo hydronic qui sopra).
      const relatedAll = relatedSystems(installation, roomSet);
      const dxSystems = relatedAll.filter((s) => !isFanCoilAirSystem(s));
      const fanCoilAirSystems = relatedAll.filter((s) =>
        isFanCoilAirSystem(s),
      );
      let cop: number | null = null;
      let eer: number | null = null;
      let efficiencyNote: string;
      let efficiencySource: string;
      let directElectricHeatingKwh: number | null = null;
      let directElectricCoolingKwh: number | null = null;
      let hasDirectElectric = false;
      if (hydronic.length) {
        const resolved = resolveHeatPump(hydronic[0]);
        cop = usableEfficiency(
          resolved.heating,
          assumptions.fallbackCop,
          DEFAULT_SEASONAL_ASSUMPTIONS.fallbackCop,
        );
        eer = usableEfficiency(
          resolved.cooling,
          assumptions.fallbackEer,
          DEFAULT_SEASONAL_ASSUMPTIONS.fallbackEer,
        );
        const sources = [
          resolved.heatingSource ?? "riserva delle assunzioni",
          resolved.coolingSource ?? "riserva delle assunzioni",
        ];
        efficiencySource = `Riscaldamento: ${sources[0]}; Raffrescamento: ${sources[1]}`;
        efficiencyNote =
          resolved.heating !== null || resolved.cooling !== null
            ? `Pompa di calore: ${sources[0].replace("Pompa di calore: ", "").toLowerCase()}, ${sources[1].replace("Pompa di calore: ", "").toLowerCase()} (fallback dove non pubblicati).`
            : "Pompa di calore senza COP/EER pubblicati: valori di riserva delle assunzioni.";
      } else if (dxSystems.length) {
        const systems = dxSystems;
        const weighted = systems
          .map((system) => {
            const ids = new Set<string>([
              ...system.roomIds,
              ...system.indoorUnits.map((u) => u.roomId),
            ]);
            const weightW = [...ids]
              .filter((id) => roomSet.has(id))
              .reduce((sum, id) => sum + (roomLoadW.get(id) ?? 0), 0);
            return { system, weightW, resolution: resolveSystem(system) };
          })
          .filter((entry) => entry.weightW > 0);
        const entries = weighted.length
          ? weighted
          : [{ system: systems[0], weightW: 1, resolution: resolveSystem(systems[0]) }];
        const aggregate = (
          pick: (r: ModeResolution) => number | null,
          fallback: number,
          schemaDefault: number,
        ) => {
          const totalW = entries.reduce((s, e) => s + e.weightW, 0);
          const weightedInverse = entries.reduce(
            (s, e) =>
              s +
              e.weightW /
                usableEfficiency(pick(e.resolution), fallback, schemaDefault),
            0,
          );
          return totalW > 0 ? totalW / weightedInverse : null;
        };
        cop = aggregate(
          (r) => r.heating,
          assumptions.fallbackCop,
          DEFAULT_SEASONAL_ASSUMPTIONS.fallbackCop,
        );
        eer = aggregate(
          (r) => r.cooling,
          assumptions.fallbackEer,
          DEFAULT_SEASONAL_ASSUMPTIONS.fallbackEer,
        );
        const heatingSources = [
          ...new Set(
            entries.map(
              (e) => e.resolution.heatingSource ?? "fallback assunzioni",
            ),
          ),
        ].join("; ");
        const coolingSources = [
          ...new Set(
            entries.map(
              (e) => e.resolution.coolingSource ?? "fallback assunzioni",
            ),
          ),
        ].join("; ");
        efficiencySource = `Riscaldamento: ${heatingSources}; Raffrescamento: ${coolingSources}`;
        efficiencyNote =
          entries.some(
            (e) => e.resolution.heating !== null || e.resolution.cooling !== null,
          )
            ? `Efficienze di catalogo: ${heatingSources}; ${coolingSources} (fallback dove non pubblicati).`
            : "Nessun dato di efficienza in catalogo per i sistemi associati: COP/EER di riserva delle assunzioni.";
      } else if (
        fanCoilAirSystems.length === 0 &&
        (installation.type === "split" ||
          installation.type === "vrv" ||
          installation.type === "ducted")
      ) {
        cop = usableEfficiency(
          null,
          assumptions.fallbackCop,
          DEFAULT_SEASONAL_ASSUMPTIONS.fallbackCop,
        );
        eer = usableEfficiency(
          null,
          assumptions.fallbackEer,
          DEFAULT_SEASONAL_ASSUMPTIONS.fallbackEer,
        );
        efficiencySource =
          "Riscaldamento: fallback assunzioni; Raffrescamento: fallback assunzioni";
        efficiencyNote =
          "Nessun dato di efficienza stagionale in catalogo: COP/EER di riserva delle assunzioni.";
      } else {
        const fanUnitById = new Map<string, NonNullable<Project["fanCoils"]>[number]>();
        for (const unit of (project.fanCoils ?? []).filter(
          (u) =>
            (u.installationId
              ? u.installationId === installation.id
              : roomSet.has(u.roomId)),
        ))
          fanUnitById.set(unit.id, unit);
        // F3: i fan-coil dei sistemi aeraulici collegati sono i terminali
        // ventilazione di questo impianto, anche se la loro installationId
        // punta all'impianto idronico/fan-coil e non a quello ducted.
        for (const airSystem of fanCoilAirSystems) {
          if (!airSystem.fanCoilId) continue;
          const unit = (project.fanCoils ?? []).find(
            (u) => u.id === airSystem.fanCoilId,
          );
          if (unit) fanUnitById.set(unit.id, unit);
        }
        const fanUnits = [...fanUnitById.values()];
        const inputs = fanUnits.map(fanCoilInputW);
        const inputsW = inputs.map((v) => v.inputW);
        const inputFromCurrent = inputs.some((v) => v.usedCurrent);
        const hoursOk =
          Number.isFinite(assumptions.heatingEquivalentHours) &&
          Number.isFinite(assumptions.coolingEquivalentHours) &&
          Number.isFinite(assumptions.heatingLoadFactor) &&
          Number.isFinite(assumptions.coolingLoadFactor) &&
          assumptions.heatingEquivalentHours >= 0 &&
          assumptions.coolingEquivalentHours >= 0 &&
          assumptions.heatingLoadFactor >= 0 &&
          assumptions.coolingLoadFactor >= 0;
        if (
          fanUnits.length &&
          hoursOk &&
          inputsW.every((value) => value !== null)
        ) {
          const inputKw =
            inputsW.reduce<number>((s, v) => s + (v ?? 0), 0) / 1000;
          directElectricHeatingKwh =
            inputKw *
            assumptions.heatingEquivalentHours *
            assumptions.heatingLoadFactor;
          directElectricCoolingKwh =
            inputKw *
            assumptions.coolingEquivalentHours *
            assumptions.coolingLoadFactor;
          hasDirectElectric = true;
          efficiencySource =
            "Fan-coil: solo ventilazione, velocità max (inputW di catalogo)" +
            (inputFromCurrent ? ` — ${ENERGY_FALLBACK_NOTE}` : "");
          efficiencyNote =
            "Solo ventilazione (fan-coil senza pompa di calore): consumo elettrico = inputW a velocità max × ore equivalenti con gli stessi fattori di carico delle assunzioni." +
            (inputFromCurrent ? ` InputW: ${ENERGY_FALLBACK_NOTE}.` : "");
        } else if (fanUnits.length) {
          efficiencySource = "Fan-coil: inputW non pubblicato";
          efficiencyNote =
            "Elettrico non determinabile: inputW dei ventilatori non pubblicato in catalogo (es. max azzerato in fonte) e nessun generatore elettrico (pompa di calore) associato all'impianto.";
        } else {
          efficiencySource = "Nessun generatore elettrico associato";
          efficiencyNote =
            "Elettrico non determinabile: nessun generatore elettrico (pompa di calore) associato all'impianto.";
        }
      }

      const electricHeatingKwh = hasDirectElectric
        ? directElectricHeatingKwh
        : cop === null
          ? null
          : thermalHeatingKwh / cop;
      const electricCoolingKwh = hasDirectElectric
        ? directElectricCoolingKwh
        : eer === null
          ? null
          : thermalCoolingKwh / eer;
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
        efficiencySource,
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
