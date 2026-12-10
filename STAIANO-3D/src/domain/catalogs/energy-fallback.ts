import { heatPumpCatalog, type HeatPumpProduct } from "./heat-pumps";
import { splitCatalog } from "./splits";
import type {
  SplitCombination,
  SplitOutdoor,
} from "./split-schema";
import { hvacCatalog } from "./hvac";
import type { HvacProduct } from "./hvac-schema";
import { vrvCatalog } from "./vrv";
import type { VrvOutdoor } from "./vrv-schema";
import { fanCoilCatalog, type FanCoilProduct } from "./fan-coils";
import type {
  AirAirContoTermico,
  HeatPumpContoTermico,
} from "./conto-termico-schema";

/**
 * Fallback energetico-only per snapshot storici (F1): quando un campo
 * energetico (SCOP/SEER/COP/EER/inputW/input di raffreddamento-riscaldamento,
 * seasonal PdC, blocco contoTermico dichiarato) è assente/nullo sull'entità
 * alla `catalogVersion` salvata nel progetto, si legge lo STESSO id (o modello
 * outdoor) nel catalogo corrente — blocco contoTermico incluso (stessa chiave).
 * Geometria, capacità, punti operativi e Prated NON passano mai da qui:
 * restano rigorosamente quelli AtVersion.
 */
export const ENERGY_FALLBACK_NOTE =
  "dato energetico da catalogo corrente (snapshot storico senza campi energetici)";

function pos(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) && value > 0 ? value : null;
}

function pickNumber(
  hist: number | null | undefined,
  curr: number | null | undefined,
  isCurrent: boolean,
): { value: number | null; fromCurrent: boolean } {
  const h = pos(hist);
  if (h !== null) return { value: h, fromCurrent: false };
  const c = pos(curr);
  return { value: c, fromCurrent: c !== null && !isCurrent };
}

function pickText(
  hist: string | null | undefined,
  curr: string | null | undefined,
  isCurrent: boolean,
): { value: string | null; fromCurrent: boolean } {
  if (hist != null) return { value: hist, fromCurrent: false };
  return {
    value: curr ?? null,
    fromCurrent: curr != null && !isCurrent,
  };
}

function pickContoTermico<T>(
  hist: T | null | undefined,
  curr: T | null | undefined,
  isCurrent: boolean,
): { value: T | null; fromCurrent: boolean } {
  if (hist != null) return { value: hist, fromCurrent: false };
  return {
    value: curr ?? null,
    fromCurrent: curr != null && !isCurrent,
  };
}

export interface ResolvedEnergyEntry {
  scop: number | null;
  seer: number | null;
  cop: number | null;
  eer: number | null;
  inputCoolingW: number | null;
  inputHeatingW: number | null;
  energyConfidence: string | null;
  energyConditions: string | null;
  /** Blocco contoTermico dichiarato (stessa chiave id/modello; AtVersion, ripiego corrente). */
  contoTermico: AirAirContoTermico | null;
  contoTermicoFromCurrent: boolean;
  /** Per campo: true se il valore viene dal catalogo corrente (snapshot storico). */
  fromCurrent: Record<string, boolean>;
  usedCurrent: boolean;
}

interface EnergySource {
  scop?: number | null;
  seer?: number | null;
  cop?: number | null;
  eer?: number | null;
  inputCoolingW?: number | null;
  inputHeatingW?: number | null;
  energyConfidence?: string | null;
  energyConditions?: string | null;
  contoTermico?: AirAirContoTermico | null;
}

function resolveEntry(
  hist: EnergySource | null | undefined,
  curr: EnergySource | null | undefined,
  isCurrent: boolean,
): ResolvedEnergyEntry {
  const scop = pickNumber(hist?.scop, curr?.scop, isCurrent);
  const seer = pickNumber(hist?.seer, curr?.seer, isCurrent);
  const cop = pickNumber(hist?.cop, curr?.cop, isCurrent);
  const eer = pickNumber(hist?.eer, curr?.eer, isCurrent);
  const inputCoolingW = pickNumber(
    hist?.inputCoolingW,
    curr?.inputCoolingW,
    isCurrent,
  );
  const inputHeatingW = pickNumber(
    hist?.inputHeatingW,
    curr?.inputHeatingW,
    isCurrent,
  );
  const confidence = pickText(
    hist?.energyConfidence,
    curr?.energyConfidence,
    isCurrent,
  );
  const conditions = pickText(
    hist?.energyConditions,
    curr?.energyConditions,
    isCurrent,
  );
  const contoTermico = pickContoTermico(
    hist?.contoTermico,
    curr?.contoTermico,
    isCurrent,
  );
  const fromCurrent: Record<string, boolean> = {
    scop: scop.fromCurrent,
    seer: seer.fromCurrent,
    cop: cop.fromCurrent,
    eer: eer.fromCurrent,
    inputCoolingW: inputCoolingW.fromCurrent,
    inputHeatingW: inputHeatingW.fromCurrent,
    energyConfidence: confidence.fromCurrent,
    energyConditions: conditions.fromCurrent,
    contoTermico: contoTermico.fromCurrent,
  };
  return {
    scop: scop.value,
    seer: seer.value,
    cop: cop.value,
    eer: eer.value,
    inputCoolingW: inputCoolingW.value,
    inputHeatingW: inputHeatingW.value,
    energyConfidence: confidence.value,
    energyConditions: conditions.value,
    contoTermico: contoTermico.value,
    contoTermicoFromCurrent: contoTermico.fromCurrent,
    fromCurrent,
    usedCurrent: Object.values(fromCurrent).some(Boolean),
  };
}

export function currentSplitCombination(id: string): SplitCombination | null {
  return splitCatalog.combinations.find((c) => c.id === id) ?? null;
}

export function splitCombinationEnergy(
  hist: SplitCombination | null,
  version: string,
  id: string,
): ResolvedEnergyEntry {
  const curr = currentSplitCombination(hist?.id ?? id);
  return resolveEntry(hist, curr, version === splitCatalog.version);
}

export function splitOutdoorEnergy(
  hist: SplitOutdoor | null,
  version: string,
  model: string,
  manufacturer: string,
): ResolvedEnergyEntry {
  const curr =
    splitCatalog.outdoorUnits.find(
      (u) => u.model === model && u.manufacturer === manufacturer,
    ) ?? null;
  return resolveEntry(hist, curr, version === splitCatalog.version);
}

export function hvacEnergy(
  hist: HvacProduct | null,
  version: string,
  id: string,
): ResolvedEnergyEntry {
  const curr =
    hvacCatalog.products.find((p) => p.id === (hist?.id ?? id)) ?? null;
  return resolveEntry(hist, curr, version === hvacCatalog.version);
}

export function vrvEnergy(
  hist: VrvOutdoor | null,
  version: string,
  id: string,
): ResolvedEnergyEntry {
  const curr =
    vrvCatalog.outdoorUnits.find((u) => u.id === (hist?.id ?? id)) ?? null;
  return resolveEntry(hist, curr, version === vrvCatalog.version);
}

export interface ResolvedHeatPumpSeasonal {
  scopLowTempW35: number | null;
  scopMediumTempW55: number | null;
  seer: number | null;
  etaLowTempPercent: number | null;
  etaMediumTempPercent: number | null;
  /** Blocco contoTermico dichiarato (stessa chiave id; AtVersion, ripiego corrente). */
  contoTermico: HeatPumpContoTermico | null;
  contoTermicoFromCurrent: boolean;
  fromCurrent: Record<string, boolean>;
  usedCurrent: boolean;
}

export function currentHeatPumpProduct(
  id: string,
): HeatPumpProduct | null {
  return heatPumpCatalog.products.find((p) => p.id === id) ?? null;
}

export function heatPumpSeasonalEnergy(
  hist: HeatPumpProduct | null,
  version: string,
  id: string,
): ResolvedHeatPumpSeasonal {
  const isCurrent = version === heatPumpCatalog.version;
  const curr = currentHeatPumpProduct(hist?.id ?? id);
  const h = hist?.seasonal ?? null;
  const c = curr?.seasonal ?? null;
  const scopLowTempW35 = pickNumber(
    h?.scopLowTempW35,
    c?.scopLowTempW35,
    isCurrent,
  );
  const scopMediumTempW55 = pickNumber(
    h?.scopMediumTempW55,
    c?.scopMediumTempW55,
    isCurrent,
  );
  const seer = pickNumber(h?.seer, c?.seer, isCurrent);
  const etaLowTempPercent = pickNumber(
    h?.etaLowTempPercent,
    c?.etaLowTempPercent,
    isCurrent,
  );
  const etaMediumTempPercent = pickNumber(
    h?.etaMediumTempPercent,
    c?.etaMediumTempPercent,
    isCurrent,
  );
  const contoTermico = pickContoTermico(
    hist?.contoTermico,
    curr?.contoTermico,
    isCurrent,
  );
  const fromCurrent: Record<string, boolean> = {
    scopLowTempW35: scopLowTempW35.fromCurrent,
    scopMediumTempW55: scopMediumTempW55.fromCurrent,
    seer: seer.fromCurrent,
    etaLowTempPercent: etaLowTempPercent.fromCurrent,
    etaMediumTempPercent: etaMediumTempPercent.fromCurrent,
    contoTermico: contoTermico.fromCurrent,
  };
  return {
    scopLowTempW35: scopLowTempW35.value,
    scopMediumTempW55: scopMediumTempW55.value,
    seer: seer.value,
    etaLowTempPercent: etaLowTempPercent.value,
    etaMediumTempPercent: etaMediumTempPercent.value,
    contoTermico: contoTermico.value,
    contoTermicoFromCurrent: contoTermico.fromCurrent,
    fromCurrent,
    usedCurrent: Object.values(fromCurrent).some(Boolean),
  };
}

/** COP/EER al punto operativo: AtVersion, con ripiego solo energetico sullo stesso indice nel corrente. */
export function heatPumpPointEnergy(
  hist: HeatPumpProduct | null,
  version: string,
  operatingPointIndex: number,
): {
  cop: number | null;
  eer: number | null;
  fromCurrent: Record<string, boolean>;
  usedCurrent: boolean;
} {
  const isCurrent = version === heatPumpCatalog.version;
  const curr = hist ? currentHeatPumpProduct(hist.id) : null;
  const histPoint = hist?.operatingPoints[operatingPointIndex];
  const currPoint = curr?.operatingPoints[operatingPointIndex];
  const cop = pickNumber(histPoint?.cop, currPoint?.cop, isCurrent);
  const eer = pickNumber(histPoint?.eer, currPoint?.eer, isCurrent);
  return {
    cop: cop.value,
    eer: eer.value,
    fromCurrent: { cop: cop.fromCurrent, eer: eer.fromCurrent },
    usedCurrent: cop.fromCurrent || eer.fromCurrent,
  };
}

function maxAirflowPointWithInput<
  T extends { inputW?: number | null; airflowM3h?: number | null },
>(points: readonly T[]): T | null {
  // m6: i punti con airflowM3h === 0 non sono velocità reali, si ignorano;
  // airflow null resta ammesso (null-coerente come prima quando tutti null).
  const usable = points.filter(
    (p) => pos(p.inputW) !== null && p.airflowM3h !== 0,
  );
  if (!usable.length) return null;
  return usable.reduce((best, point) =>
    (point.airflowM3h ?? -1) > (best.airflowM3h ?? -1) ? point : best,
  );
}

/**
 * inputW del ventilatore fan-coil: prima i punti AtVersion (max airflow>0 o
 * null-coerente), poi inputWMax AtVersion, poi il prodotto corrente stesso id
 * (punti accoppiati per airflow, poi per label, poi max airflow, poi
 * inputWMax corrente dichiarato).
 */
export function fanCoilInputWEnergy(
  hist: FanCoilProduct | null,
  version: string,
  id: string,
): { inputW: number | null; usedCurrent: boolean } {
  const isCurrent = version === fanCoilCatalog.version;
  const histBest = hist ? maxAirflowPointWithInput(hist.operatingPoints) : null;
  if (histBest) return { inputW: pos(histBest.inputW), usedCurrent: false };
  const histMax = hist ? pos(hist.inputWMax) : null;
  if (histMax !== null) return { inputW: histMax, usedCurrent: false };

  const curr =
    fanCoilCatalog.products.find((p) => p.id === (hist?.id ?? id)) ?? null;
  if (!curr) return { inputW: null, usedCurrent: false };
  const fromCurrent = !isCurrent;

  if (hist?.operatingPoints.length) {
    const byAirflow = hist.operatingPoints.flatMap((hp) =>
      hp.airflowM3h != null && hp.airflowM3h !== 0
        ? curr.operatingPoints.filter(
            (cp) => cp.airflowM3h === hp.airflowM3h && pos(cp.inputW) !== null,
          )
        : [],
    );
    const matchedAirflow = maxAirflowPointWithInput(byAirflow);
    if (matchedAirflow)
      return { inputW: pos(matchedAirflow.inputW), usedCurrent: fromCurrent };
    const labels = new Set(hist.operatingPoints.map((p) => p.label));
    const matchedLabel = maxAirflowPointWithInput(
      curr.operatingPoints.filter((cp) => labels.has(cp.label)),
    );
    if (matchedLabel)
      return { inputW: pos(matchedLabel.inputW), usedCurrent: fromCurrent };
  }
  const currBest = maxAirflowPointWithInput(curr.operatingPoints);
  if (currBest)
    return { inputW: pos(currBest.inputW), usedCurrent: fromCurrent };
  const currMax = pos(curr.inputWMax);
  if (currMax !== null) return { inputW: currMax, usedCurrent: fromCurrent };
  return { inputW: null, usedCurrent: false };
}
