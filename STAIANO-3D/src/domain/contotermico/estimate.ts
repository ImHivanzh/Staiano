import {
  heatPumpProductAtVersion,
} from "@/domain/catalogs/heat-pumps";
import {
  splitCombinationAtVersion,
  splitIndoorAtVersion,
  splitOutdoorAtVersion,
} from "@/domain/catalogs/splits";
import { vrvOutdoorAtVersion } from "@/domain/catalogs/vrv";
import { hvacProductAtVersion } from "@/domain/catalogs/hvac";
import {
  ENERGY_FALLBACK_NOTE,
  currentSplitCombination,
  heatPumpSeasonalEnergy,
  hvacEnergy,
  splitCombinationEnergy,
  splitOutdoorEnergy,
  vrvEnergy,
} from "@/domain/catalogs/energy-fallback";
import {
  DEFAULT_CONTOTERMINO,
  type ContotermicoSettings,
  type Project,
} from "@/schemas/project";

/**
 * Conto Termico 3.0 (DM 7/8/2025, Titolo III.A — pompe di calore), stima per
 * macchina. Fonti e costanti: catalog-data/energy-recovery/conto-termico-3-regole.md
 * (Allegato 1 Tabelle 3–4, Allegato 2 §2.1 Tabelle 8–9; correzioni §7 incluse).
 * Solo generatori ammissibili entrano nei totali; questa è una stima di
 * pre-qualificazione, non una pratica GSE.
 */

export type ContoTermicoTechnology = "split" | "vrf" | "aria-acqua";
export type ContoTermicoClimateZone = ContotermicoSettings["climateZone"];
export type ContoTermicoSubjectType = ContotermicoSettings["subjectType"];
export type ContoTermicoApplicationClass = "BT" | "MT";

/** Quf: ore convenzionali annue per zona climatica (All. 2, Tabella 8). */
export const QUF_HOURS_PER_CLIMATE_ZONE: Record<
  ContoTermicoClimateZone,
  number
> = { A: 600, B: 850, C: 1100, D: 1400, E: 1700, F: 1800 };

/** Intensità massimale % sulla spesa ammissibile, per soggetto (DM art. 11; imprese Titolo III per dimensione). */
export const CONTOTERMINO_INTENSITY: Record<ContoTermicoSubjectType, number> = {
  privato: 0.65,
  pa: 0.65,
  paSpecial: 1.0,
  impresaPiccola: 0.65,
  impresaMedia: 0.55,
  impresaGrande: 0.45,
  etsNonEconomico: 0.65,
};

const CC = 2.5; // coefficiente di conversione energia elettrica → primaria (All. 2 §2.1)
const SUM_F = 3; // ripiego dichiarato quando l'ηs in scheda manca: ηs = SCOP/CC×100 − ΣF

interface EcodesignMinima {
  etaMin: number;
  scopMin: number;
}

/** Soglie minime Ecodesign (All. 1, Tabella 3). Acqua/acqua non è in catalogo: riga non implementata. */
function ecodesignMinima(
  technology: ContoTermicoTechnology,
  applicationClass: ContoTermicoApplicationClass | undefined,
  gwpLess150: boolean | undefined,
): EcodesignMinima {
  if (technology === "split")
    return gwpLess150
      ? { etaMin: 134, scopMin: 3.42 }
      : { etaMin: 149, scopMin: 3.8 };
  if (technology === "vrf") return { etaMin: 137, scopMin: 3.5 };
  return applicationClass === "BT"
    ? { etaMin: 125, scopMin: 3.2 }
    : { etaMin: 110, scopMin: 2.825 };
}

/** Ci €/kWht per tecnologia sulla somma Prated della stessa tipologia (All. 2, Tabella 9). */
function ciForTechnology(
  technology: ContoTermicoTechnology,
  sumPratedSameTechKw: number,
): number {
  if (technology === "split") return 0.07;
  if (technology === "vrf") return sumPratedSameTechKw <= 35 ? 0.15 : 0.055;
  return sumPratedSameTechKw <= 35 ? 0.15 : 0.06;
}

export interface ContoTermicoGeneratorInput {
  pratedKw: number;
  scop?: number | null;
  etaS?: number | null;
  technology: ContoTermicoTechnology;
  /** Solo aria/acqua: BT = dati W35, MT = dati W55 (vincolata ai terminali installati). */
  applicationClass?: ContoTermicoApplicationClass;
  climateZone: ContoTermicoClimateZone;
  sumPratedSameTechKw: number;
  /** true solo se il refrigerante è noto e ha GWP < 150 (soglie split ridotte). */
  gwpLess150?: boolean;
}

export interface ContoTermicoGeneratorResult {
  quKwh: number;
  kp: number;
  eiKwh: number;
  ci: number;
  iaEuroYear: number;
  eligible: boolean;
  reasons: string[];
  derivedEta: boolean;
  derivedScop: boolean;
  scopUsed: number | null;
  etaUsed: number | null;
  scopMin: number;
  etaMin: number;
}

function positive(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Calcolo di UN generatore: Qu = Prated × Quf(zona); Ei = Qu × (1 − 1/SCOP) × kp;
 * kp = ηs/ηs,min; Ia = Ei × Ci. Importi mai arrotondati qui dentro.
 */
export function estimateContoTermicoGenerator(
  input: ContoTermicoGeneratorInput,
): ContoTermicoGeneratorResult {
  const reasons: string[] = [];
  const pratedKw = positive(input.pratedKw);
  if (pratedKw === null)
    reasons.push("Potenza nominale Prated non disponibile o non valida.");

  let applicationClass = input.applicationClass;
  if (input.technology === "aria-acqua" && !applicationClass) {
    applicationClass = "MT";
    reasons.push(
      "Classe applicativa aria/acqua non dichiarata: assunta MT (dati W55).",
    );
  }
  const minima = ecodesignMinima(
    input.technology,
    applicationClass,
    input.gwpLess150,
  );
  const ci = ciForTechnology(input.technology, input.sumPratedSameTechKw);

  let scop = positive(input.scop);
  let etaS = positive(input.etaS);
  let derivedEta = false;
  let derivedScop = false;
  if (scop !== null && etaS === null) {
    etaS = (scop / CC) * 100 - SUM_F;
    derivedEta = true;
    reasons.push(
      "ηs non disponibile in catalogo: derivata da SCOP (ηs = SCOP/2,5×100 − 3, ΣF=3 dichiarata).",
    );
  } else if (etaS !== null && scop === null) {
    scop = ((etaS + SUM_F) * CC) / 100;
    derivedScop = true;
    reasons.push(
      "SCOP non disponibile in catalogo: derivato da ηs dichiarata (SCOP = (ηs+3)×2,5/100).",
    );
  }

  const quKwh = (pratedKw ?? 0) * QUF_HOURS_PER_CLIMATE_ZONE[input.climateZone];
  const kp = etaS !== null && etaS > 0 ? etaS / minima.etaMin : 0;
  const factor = scop !== null ? 1 - 1 / scop : 0;
  const eiKwh = Math.max(0, quKwh * factor * kp);
  const iaEuroYear = eiKwh * ci;

  let eligible = pratedKw !== null;
  if (scop === null || etaS === null) {
    eligible = false;
    reasons.push(
      "Dati stagionali assenti (SCOP/ηs): macchina non valutabile ai fini Conto Termico 3.0.",
    );
  } else {
    if (scop < minima.scopMin) {
      eligible = false;
      reasons.push(
        `SCOP ${scop} sotto la soglia Ecodesign ${minima.scopMin} della categoria.`,
      );
    }
    if (etaS < minima.etaMin) {
      eligible = false;
      reasons.push(
        `ηs ${etaS.toFixed(1)}% sotto la soglia Ecodesign ${minima.etaMin}% della categoria.`,
      );
    }
  }

  return {
    quKwh,
    kp,
    eiKwh,
    ci,
    iaEuroYear,
    eligible,
    reasons,
    derivedEta,
    derivedScop,
    scopUsed: scop,
    etaUsed: etaS,
    scopMin: minima.scopMin,
    etaMin: minima.etaMin,
  };
}

/* ------------------------------------------------------------------ */
/* Mappatura progetto → generatori                                     */
/* ------------------------------------------------------------------ */

const GWP_BY_REFRIGERANT: ReadonlyArray<readonly [string, number]> = [
  ["R290", 3],
  ["R744", 1],
  ["R152A", 124],
  ["R32", 675],
  ["R410A", 2088],
  ["R454B", 466],
  ["R452B", 676],
  ["R513A", 631],
  ["R134A", 1430],
  ["R407C", 1774],
];

/** true se dai testi risulta un refrigerante con GWP < 150, false se noto ≥ 150, undefined se ignoto. */
export function gwpLess150FromTexts(texts: Array<string | null | undefined>): boolean | undefined {
  const haystack = texts.filter(Boolean).join(" ").toUpperCase();
  // m4: prima i gas ad alto GWP (≥150) — se un testo contiene entrambi,
  // vincono le soglie standard; il basso-token vince solo se nessun alto presente.
  for (const [token, gwp] of GWP_BY_REFRIGERANT)
    if (gwp >= 150 && haystack.includes(token)) return false;
  for (const [token, gwp] of GWP_BY_REFRIGERANT)
    if (gwp < 150 && haystack.includes(token)) return true;
  return undefined;
}

/** Ventilconvettore canalizzato: lato aria del fan-coil, non un generatore DX (stesso predicato di ducted/machine.ts). */
export function isFanCoilAirSystem(
  system: Project["hvacSystems"][number],
): boolean {
  return Boolean(system.fanCoilId) || system.dataOrigin === "fanCoil";
}

interface RawGenerator {
  systemId: string;
  label: string;
  technology: ContoTermicoTechnology;
  category: string;
  pratedKw: number | null;
  scop: number | null;
  etaS: number | null;
  applicationClass?: ContoTermicoApplicationClass;
  gwpLess150?: boolean;
  notes: string[];
}

function airAirTechnology(pratedKw: number | null): ContoTermicoTechnology {
  // Soglia Reg. 206/2012 vs 2281/2016: singola unità esterna ≤ 12 kW = split.
  return pratedKw !== null && pratedKw > 12 ? "vrf" : "split";
}

function hydronicGenerator(
  project: Project,
  system: NonNullable<Project["hydronicSystems"]>[number],
): RawGenerator {
  const product = heatPumpProductAtVersion(
    system.productId,
    system.catalogVersion,
  );
  const base: RawGenerator = {
    systemId: system.id,
    label: system.name ?? system.productId,
    technology: "aria-acqua",
    category: "Aria/acqua",
    pratedKw: null,
    scop: null,
    etaS: null,
    notes: [],
  };
  if (!product) {
    base.notes.push(
      "Pompa di calore non trovata nel catalogo alla versione salvata nel progetto.",
    );
    return base;
  }
  base.label = system.name || product.model;

  // Classe applicativa dai terminali collegati, con la semantica canonica di
  // hydronicTargets (ducted/plan-connections.ts:139-144, replicata qui per
  // evitare cicli): terminalIds ∪ fanCoilIds ∪ radiatori nelle roomIds del
  // sistema (i sistemi reali da hydronic/apply.ts non hanno installationId e
  // terminalIds solo preesistente), più il legacy stesso installationId.
  // Radiatori (anche misti) → MT (W55); soli fan-coil → BT (W35).
  const terminalIds = new Set(system.terminalIds ?? []);
  const radiatorIds = new Set(project.radiators.map((r) => r.id));
  const fanCoilIdsAll = new Set((project.fanCoils ?? []).map((f) => f.id));
  const roomIdSet = new Set(system.roomIds);
  const linkedRadiator =
    system.installationId != null &&
    project.radiators.some(
      (r) => r.installationId === system.installationId,
    );
  const linkedFanCoil =
    system.installationId != null &&
    (project.fanCoils ?? []).some(
      (f) => f.installationId === system.installationId,
    );
  const radiatorInRooms = project.radiators.some((r) =>
    roomIdSet.has(r.roomId),
  );
  const draftTypeById = new Map(
    (project.equipmentDrafts ?? []).map((d) => [d.id, d.type] as const),
  );
  const ductedFanCoilViaTerminal = project.hvacSystems.some(
    (s) =>
      s.type === "ducted" &&
      s.fanCoilId != null &&
      fanCoilIdsAll.has(s.fanCoilId) &&
      s.indoorUnits.some((u) => terminalIds.has(u.id)),
  );
  const hasRadiator =
    linkedRadiator ||
    radiatorInRooms ||
    [...terminalIds].some(
      (id) => radiatorIds.has(id) || draftTypeById.get(id) === "radiator",
    );
  const hasFanCoil =
    linkedFanCoil ||
    system.fanCoilIds.length > 0 ||
    ductedFanCoilViaTerminal ||
    [...terminalIds].some(
      (id) =>
        fanCoilIdsAll.has(id) || draftTypeById.get(id) === "fanCoil",
    );

  const applicationClass: ContoTermicoApplicationClass = hasRadiator
    ? "MT"
    : hasFanCoil
      ? "BT"
      : "MT";
  if (!hasRadiator && !hasFanCoil)
    base.notes.push(
      "Nessun terminale collegato alla pompa di calore: classe MT (W55) assunta.",
    );
  base.applicationClass = applicationClass;
  base.category = `Aria/acqua ${applicationClass} (${applicationClass === "BT" ? "W35" : "W55"})`;

  // Prated dal punto operativo più vicino a −7 °C / temperatura applicativa
  // (shortcut: non è la Prated da Scheda Prodotto ErP, vedi nota in UI).
  const targetSupplyC = applicationClass === "BT" ? 35 : 55;
  const points = product.operatingPoints ?? [];
  let best: (typeof points)[number] | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const point of points) {
    const distance =
      Math.abs(point.heatingOutdoorC - -7) +
      Math.abs(point.heatingWaterSupplyC - targetSupplyC);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = point;
    }
  }
  if (best) {
    base.pratedKw = best.heatingW / 1000;
    base.notes.push(
      `Prated dal punto operativo di catalogo più vicino a −7 °C/${targetSupplyC} °C (esterna ${best.heatingOutdoorC} °C, mandata ${best.heatingWaterSupplyC} °C): non è la Prated da Scheda Prodotto ErP.`,
    );
  } else {
    base.notes.push(
      "Nessun punto operativo di riscaldamento in catalogo: Prated non determinabile.",
    );
  }

  // F1: solo campi seasonal energetici dal corrente se assenti nello snapshot.
  const seasonal = heatPumpSeasonalEnergy(
    product,
    system.catalogVersion,
    system.productId,
  );
  base.scop =
    applicationClass === "BT"
      ? seasonal.scopLowTempW35
      : seasonal.scopMediumTempW55;
  base.etaS =
    applicationClass === "BT"
      ? seasonal.etaLowTempPercent
      : seasonal.etaMediumTempPercent;
  const scopField =
    applicationClass === "BT" ? "scopLowTempW35" : "scopMediumTempW55";
  const etaField =
    applicationClass === "BT"
      ? "etaLowTempPercent"
      : "etaMediumTempPercent";
  if (
    (base.scop !== null && seasonal.fromCurrent[scopField]) ||
    (base.etaS !== null && seasonal.fromCurrent[etaField])
  )
    base.notes.push(
      `SCOP/ηs: ${ENERGY_FALLBACK_NOTE}.`,
    );
  return base;
}

function splitGenerator(
  system: Project["hvacSystems"][number],
): RawGenerator {
  const combo = splitCombinationAtVersion(
    system.productId,
    system.catalogVersion,
  );
  const base: RawGenerator = {
    systemId: system.id,
    label: system.name ?? system.productId,
    technology: "split",
    category: "Split/multisplit (Reg. 206/2012)",
    pratedKw: null,
    scop: null,
    etaS: null,
    notes: [],
  };
  if (!combo) {
    // F1 energetico-only: SCOP dal corrente stesso id, Prated resta dal progetto.
    const effComboOnly = splitCombinationEnergy(
      null,
      system.catalogVersion,
      system.productId,
    );
    base.scop = effComboOnly.scop;
    base.pratedKw =
      system.capacityW != null ? system.capacityW / 1000 : null;
    base.technology = airAirTechnology(base.pratedKw);
    base.notes.push(
      base.scop !== null
        ? `Combinazione non trovata alla versione salvata: SCOP da catalogo corrente (${ENERGY_FALLBACK_NOTE}).`
        : "Combinazione split non trovata nel catalogo alla versione salvata: SCOP non disponibile.",
    );
    return base;
  }
  base.label =
    system.name ?? `${combo.manufacturer} ${combo.outdoorModel}`;

  const outdoor = splitOutdoorAtVersion(
    combo.outdoorModel,
    combo.manufacturer,
    system.catalogVersion,
  );
  // F1: efficienze effettive per-entità (AtVersion, ripiego corrente stesso id/modello).
  const effCombo = splitCombinationEnergy(
    combo,
    system.catalogVersion,
    combo.id,
  );
  const effOutdoor = splitOutdoorEnergy(
    outdoor,
    system.catalogVersion,
    combo.outdoorModel,
    combo.manufacturer,
  );
  base.scop = effCombo.scop ?? effOutdoor.scop;
  const scopFromCurrent =
    effCombo.scop !== null
      ? effCombo.fromCurrent.scop
      : effOutdoor.fromCurrent.scop;
  if (base.scop === null && (effCombo.cop ?? effOutdoor.cop) !== null) {
    base.notes.push(
      "Sulla combinazione è pubblicato solo il COP nominale, nessun SCOP: il COP non si usa come SCOP (CT 3.0).",
    );
  } else if (base.scop !== null) {
    if (effCombo.scop === null && effOutdoor.scop !== null) {
      base.notes.push(
        `SCOP assente per la combinazione: usato il valore outdoor di serie (${combo.outdoorModel}, confidenza ${effOutdoor.energyConfidence ?? outdoor?.energyConfidence ?? "serie"}).`,
      );
    }
    if (scopFromCurrent)
      base.notes.push(`SCOP: ${ENERGY_FALLBACK_NOTE}.`);
  }

  // Prated: nominale riscaldamento della combinazione (= unità esterna);
  // se assente, somma delle potenze nominali delle indoor della combinazione.
  if (combo.heatingCapacityW != null) {
    base.pratedKw = combo.heatingCapacityW / 1000;
  } else {
    const indoorIds =
      combo.indoorProductIds.length > 0
        ? combo.indoorProductIds
        : system.indoorUnits.map((u) => u.productId);
    let sumW = 0;
    for (const indoorId of indoorIds) {
      const indoor = splitIndoorAtVersion(indoorId, system.catalogVersion);
      if (indoor?.nominalHeatingW != null) sumW += indoor.nominalHeatingW;
    }
    base.pratedKw =
      sumW > 0
        ? sumW / 1000
        : system.capacityW != null
          ? system.capacityW / 1000
          : null;
    if (base.pratedKw !== null)
      base.notes.push(
        "Prated dalla somma delle potenze nominali di riscaldamento delle unità interne (assente il nominale esterno).",
      );
  }

  const currentComboForGwp = effCombo.usedCurrent
    ? currentSplitCombination(combo.id)
    : null;
  const gwpLess150 = gwpLess150FromTexts([
    combo.id,
    combo.outdoorModel,
    combo.notes,
    combo.energyConditions,
    effCombo.energyConditions,
    currentComboForGwp?.notes,
    outdoor?.model,
    outdoor?.energyConditions,
    effOutdoor.energyConditions,
    combo.sourceMetadata?.documentRevision,
    system.productId,
  ]);
  if (gwpLess150 === true) {
    base.gwpLess150 = true;
    base.notes.push(
      "Refrigerante con GWP < 150 desunto dai dati di catalogo: applicate le soglie split ridotte (ηs 134% / SCOP 3,42).",
    );
  }

  base.technology = airAirTechnology(base.pratedKw);
  base.category =
    base.technology === "vrf"
      ? "VRF/VRV (Reg. 2281/2016)"
      : "Split/multisplit (Reg. 206/2012)";
  return base;
}

function vrvGenerator(
  system: Project["hvacSystems"][number],
): RawGenerator {
  const outdoor = vrvOutdoorAtVersion(system.productId, system.catalogVersion);
  const base: RawGenerator = {
    systemId: system.id,
    label: system.name ?? system.productId,
    technology: "vrf",
    category: "VRF/VRV (Reg. 2281/2016)",
    pratedKw: null,
    scop: null,
    etaS: null,
    notes: [],
  };
  if (!outdoor) {
    const effOnly = vrvEnergy(null, system.catalogVersion, system.productId);
    base.scop = effOnly.scop;
    base.pratedKw =
      system.capacityW != null ? system.capacityW / 1000 : null;
    base.notes.push(
      base.scop !== null
        ? `Unità esterna VRV non trovata alla versione salvata: SCOP da catalogo corrente (${ENERGY_FALLBACK_NOTE}).`
        : "Unità esterna VRV non trovata nel catalogo alla versione salvata: SCOP non disponibile.",
    );
    return base;
  }
  base.label = system.name ?? outdoor.model;
  base.pratedKw = outdoor.heatingW / 1000;
  const effVrv = vrvEnergy(outdoor, system.catalogVersion, outdoor.id);
  base.scop = effVrv.scop;
  if (base.scop === null && effVrv.cop !== null)
    base.notes.push(
      "Sull'unità esterna VRV è pubblicato solo il COP nominale, nessun SCOP: il COP non si usa come SCOP (CT 3.0).",
    );
  else if (base.scop !== null && effVrv.fromCurrent.scop)
    base.notes.push(`SCOP: ${ENERGY_FALLBACK_NOTE}.`);
  return base;
}

function ductedGenerator(
  system: Project["hvacSystems"][number],
): RawGenerator {
  const base: RawGenerator = {
    systemId: system.id,
    label: system.name ?? system.productId,
    technology: "split",
    category: "Split/multisplit (Reg. 206/2012)",
    pratedKw: null,
    scop: null,
    etaS: null,
    notes: [],
  };
  if (system.genericMachine) {
    const heatingW =
      system.genericMachine.heatingCapacityW ?? system.capacityW ?? null;
    base.pratedKw = heatingW != null ? heatingW / 1000 : null;
    base.notes.push(
      "Macchina canalizzata dichiarata a mano: nessun SCOP di catalogo, non valutabile CT 3.0.",
    );
  } else {
    const product = hvacProductAtVersion(
      system.productId,
      system.catalogVersion,
    );
    if (!product) {
      const effOnly = hvacEnergy(null, system.catalogVersion, system.productId);
      base.scop = effOnly.scop;
      base.pratedKw =
        system.capacityW != null ? system.capacityW / 1000 : null;
      base.notes.push(
        base.scop !== null
          ? `Macchina canalizzata non trovata alla versione salvata: SCOP da catalogo corrente (${ENERGY_FALLBACK_NOTE}).`
          : "Macchina canalizzata non trovata nel catalogo alla versione salvata: SCOP non disponibile.",
      );
    } else {
      base.label = system.name ?? product.indoorModel;
      const heatingW = product.heatingCapacityW ?? system.capacityW ?? null;
      base.pratedKw = heatingW != null ? heatingW / 1000 : null;
      const effHvac = hvacEnergy(product, system.catalogVersion, product.id);
      base.scop = effHvac.scop;
      if (base.scop === null && effHvac.cop !== null)
        base.notes.push(
          "Sulla macchina canalizzata è pubblicato solo il COP nominale, nessun SCOP: il COP non si usa come SCOP (CT 3.0).",
        );
      else if (base.scop !== null && effHvac.fromCurrent.scop)
        base.notes.push(`SCOP: ${ENERGY_FALLBACK_NOTE}.`);
    }
  }
  base.technology = airAirTechnology(base.pratedKw);
  base.category =
    base.technology === "vrf"
      ? "VRF/VRV (Reg. 2281/2016)"
      : "Split/multisplit (Reg. 206/2012)";
  return base;
}

export interface ContoTermicoMachineEstimate {
  systemId: string;
  label: string;
  technology: ContoTermicoTechnology;
  category: string;
  pratedKw: number | null;
  scopUsed: number | null;
  etaUsed: number | null;
  derivedEta: boolean;
  derivedScop: boolean;
  kp: number;
  quKwh: number;
  eiKwh: number;
  ci: number;
  iaEuroYear: number;
  eligible: boolean;
  reasons: string[];
}

export interface ContoTermicoEstimate {
  generators: ContoTermicoMachineEstimate[];
  totalPratedKw: number;
  years: number;
  formulaTotalEuro: number;
  capEuro: number | null;
  totalEuro: number;
  singlePayment: boolean;
  climateZone: ContoTermicoClimateZone;
  subjectType: ContoTermicoSubjectType;
  structuralWarnings: string[];
}

/**
 * Stima progetto: i generatori sono i sistemi già filtrati per scenario dal
 * chiamante (scenarioProject). Fan-coil/radiatori senza pompa di calore non
 * sono generatori incentivabili da soli: nessuna riga.
 */
export function estimateContoTermico(project: Project): ContoTermicoEstimate {
  const settings: ContotermicoSettings = {
    ...DEFAULT_CONTOTERMINO,
    ...(project.projectSettings.contotermico ?? {}),
  };

  const raws: RawGenerator[] = [
    ...(project.hydronicSystems ?? []).map((system) =>
      hydronicGenerator(project, system),
    ),
    // F3: il ducted da ventilconvettore (fanCoilId/dataOrigin fanCoil) è il
    // lato aria del fan-coil, non un generatore DX: nessuna riga, nessuna
    // Prated in Σ (anni/Ci/tetto restano quelli dei generatori veri).
    ...project.hvacSystems
      .filter(
        (system) =>
          !(system.type === "ducted" && isFanCoilAirSystem(system)),
      )
      .map((system) => {
        if (system.type === "split") return splitGenerator(system);
        if (system.type === "vrv") return vrvGenerator(system);
        return ductedGenerator(system);
      }),
  ];

  const sumByTechnology = new Map<ContoTermicoTechnology, number>();
  for (const raw of raws)
    if (raw.pratedKw !== null)
      sumByTechnology.set(
        raw.technology,
        (sumByTechnology.get(raw.technology) ?? 0) + raw.pratedKw,
      );
  const totalPratedKw = raws.reduce(
    (sum, raw) => sum + (raw.pratedKw ?? 0),
    0,
  );

  const generators: ContoTermicoMachineEstimate[] = raws.map((raw) => {
    const core = estimateContoTermicoGenerator({
      pratedKw: raw.pratedKw ?? 0,
      scop: raw.scop,
      etaS: raw.etaS,
      technology: raw.technology,
      applicationClass: raw.applicationClass,
      climateZone: settings.climateZone,
      sumPratedSameTechKw: sumByTechnology.get(raw.technology) ?? 0,
      gwpLess150: raw.gwpLess150,
    });
    return {
      systemId: raw.systemId,
      label: raw.label,
      technology: raw.technology,
      category: raw.category,
      pratedKw: raw.pratedKw,
      scopUsed: core.scopUsed,
      etaUsed: core.etaUsed,
      derivedEta: core.derivedEta,
      derivedScop: core.derivedScop,
      kp: core.kp,
      quKwh: core.quKwh,
      eiKwh: core.eiKwh,
      ci: core.ci,
      iaEuroYear: core.iaEuroYear,
      eligible: core.eligible,
      reasons: [...core.reasons, ...raw.notes],
    };
  });

  const structuralWarnings: string[] = [];
  if (!settings.replacesExistingGenerator)
    structuralWarnings.push(
      "Sostituzione di un generatore esistente non dichiarata: il Conto Termico 3.0 richiede la sostituzione di un impianto di climatizzazione esistente su edificio esistente.",
    );
  if (!settings.noOtherIncentives)
    structuralWarnings.push(
      "Nessun altro incentivo non dichiarato: cumulo vietato con altri incentivi statali sulle stesse spese ammissibili (salvo eccezioni PA/ETS non economici e costi diversi per le imprese).",
    );
  if (totalPratedKw > 2000) {
    structuralWarnings.push(
      "Somma Prated oltre il tetto III.A di 2.000 kW: intervento non ammissibile.",
    );
    for (const generator of generators) {
      generator.eligible = false;
      generator.reasons.push(
        "Somma Prated totale oltre 2.000 kW: non ammissibile (tetto III.A).",
      );
    }
  }

  const years = totalPratedKw <= 35 ? 2 : 5;
  const annualEligibleEuro = generators
    .filter((g) => g.eligible)
    .reduce((sum, g) => sum + g.iaEuroYear, 0);
  const formulaTotalEuro = annualEligibleEuro * years;
  const capEuro =
    settings.eligibleSpendEuro != null
      ? CONTOTERMINO_INTENSITY[settings.subjectType] *
        settings.eligibleSpendEuro
      : null;
  const totalEuro =
    capEuro === null ? formulaTotalEuro : Math.min(formulaTotalEuro, capEuro);

  return {
    generators,
    totalPratedKw,
    years,
    formulaTotalEuro,
    capEuro,
    totalEuro,
    // m5: rata unica per totali ≤ 15.000 €, sempre per PA/ETS non economici.
    singlePayment:
      totalEuro > 0 &&
      (totalEuro <= 15000 ||
        settings.subjectType === "pa" ||
        settings.subjectType === "paSpecial" ||
        settings.subjectType === "etsNonEconomico"),
    climateZone: settings.climateZone,
    subjectType: settings.subjectType,
    structuralWarnings,
  };
}
