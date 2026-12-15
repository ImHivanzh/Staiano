/**
 * Pre-dimensionamento semplificato degli impianti a pavimento radiante.
 *
 * Modello: emissione superficiale tipo EN 1264, q = 8.92 * (Ts - Ti)^1.1
 * [W/m2], con Ts temperatura superficiale del pavimento, Ti temperatura
 * interna e caduta tra acqua media e superficie pari a q * R, dove R e'
 * la resistenza tubo-superficie (sottofondo + rivestimento). Lo spacing
 * influenza solo lunghezza tubi e numero di circuiti, non la curva di
 * capacita'.
 *
 * shortcut: lo spacing influenza solo lunghezza/circuiti, non la curva di
 * capacita' (nessuna curva EN 1264 di sistema nei cataloghi); sostituire
 * con curve del produttore quando disponibili.
 */

export interface RadiantFloorOptions {
  indoorTempC?: number; // default 20
  supplyTempC?: number; // default 35
  returnTempC?: number; // default 30
  pipeToSurfaceResistanceM2KperW?: number; // default 0.10, >= 0
  activeAreaFraction?: number; // default 0.9, (0, 1]
  pipeSpacingMm?: number; // se assente: selezione automatica
  maxCircuitLengthM?: number; // default 100, finito > 0
  connectionLengthPerCircuitM?: number; // mandata + ritorno al collettore
  maxSurfaceTempC?: number; // default 29
}

export interface RadiantFloorInput extends RadiantFloorOptions {
  areaM2: number; // superficie netta del locale (es. Room.netAreaM2)
  requiredPowerW: number; // carico di progetto (es. Room.designLoadW)
}

export interface RadiantFloorDesign {
  activeAreaM2: number;
  requiredHeatFluxWm2: number; // requiredPowerW / activeAreaM2
  surfaceTempC: number; // temperatura superficiale richiesta
  meanWaterTempRequiredC: number; // Tm richiesto per erogare requiredPowerW
  supplyTempRequiredC: number; // meanWaterTempRequiredC + (supply-return)/2
  availableMeanWaterTempC: number; // (supplyTempC + returnTempC) / 2
  availablePowerW: number; // potenza massima rispettando anche il limite superficiale
  pipeSpacingMm: number;
  totalPipeLengthM: number; // superficie attiva / passo + collegamenti dei circuiti
  circuits: number; // il collegamento sottrae lunghezza utile a ogni circuito
  circuitLengthM: number; // totalPipeLengthM / circuits
  circuitAreaM2: number; // activeAreaM2 / circuits
  flowPerCircuitLmin: number; // cp = 4186 J/kgK, rho ~ 1000 kg/m3 (1 kg ~ 1 L)
  totalFlowLmin: number;
  waterDeltaTK: number; // supplyTempC - returnTempC
  feasible: boolean;
  warnings: string[];
}

const SURFACE_EMISSION_COEFFICIENT = 8.92;
const SURFACE_EMISSION_EXPONENT = 1.1;
const WATER_SPECIFIC_HEAT_J_PER_KGK = 4186;

// shortcut: selection by heat flux only; lo spacing non modifica la curva
// di capacita'. Sostituire con curve del produttore quando disponibili.
function automaticPipeSpacingMm(requiredHeatFluxWm2: number): number {
  if (requiredHeatFluxWm2 <= 30) return 250;
  if (requiredHeatFluxWm2 <= 45) return 200;
  if (requiredHeatFluxWm2 <= 70) return 150;
  return 100;
}

/** Risolve q da q = 8.92*(Ts-Ti)^1.1 con Ts = Tm - q*R (bisezione). */
function availableHeatFluxWm2(
  meanWaterTempC: number,
  indoorTempC: number,
  resistanceM2KperW: number,
): number {
  const deltaT = meanWaterTempC - indoorTempC;
  if (deltaT <= 0) return 0;
  const zeroResistanceFluxWm2 =
    SURFACE_EMISSION_COEFFICIENT * deltaT ** SURFACE_EMISSION_EXPONENT;
  if (resistanceM2KperW === 0) return zeroResistanceFluxWm2;
  // f(q) = 8.92*(Tm - q*R - Ti)^1.1 - q e' decrescente in q: a q = 0 vale
  // 8.92*(Tm-Ti)^1.1 > 0; a q = (Tm-Ti)/R la superficie e' a Ti, q_e = 0.
  // Il minimo con il flusso a R = 0 (Ts <= Tm) evita overflow di (Tm-Ti)/R
  // per R subnormale; la finitezza finale e' verificata dal chiamante.
  let low = 0;
  let high = Math.min(deltaT / resistanceM2KperW, zeroResistanceFluxWm2);
  for (let iteration = 0; iteration < 60; iteration++) {
    const mid = (low + high) / 2;
    const surfaceTempC = meanWaterTempC - mid * resistanceM2KperW;
    const emittedWm2 =
      surfaceTempC > indoorTempC
        ? SURFACE_EMISSION_COEFFICIENT *
          (surfaceTempC - indoorTempC) ** SURFACE_EMISSION_EXPONENT
        : 0;
    if (emittedWm2 > mid) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function designRadiantFloor(
  input: RadiantFloorInput,
): RadiantFloorDesign {
  const {
    areaM2,
    requiredPowerW,
    indoorTempC = 20,
    supplyTempC = 35,
    returnTempC = 30,
    pipeToSurfaceResistanceM2KperW = 0.1,
    activeAreaFraction = 0.9,
    pipeSpacingMm,
    maxCircuitLengthM = 100,
    connectionLengthPerCircuitM = 0,
    maxSurfaceTempC = 29,
  } = input;

  if (
    !Number.isFinite(areaM2) ||
    !Number.isFinite(requiredPowerW) ||
    areaM2 <= 0 ||
    requiredPowerW <= 0
  )
    throw new Error(
      "Superficie e potenza richiesta devono essere positive e finite.",
    );
  if (
    !Number.isFinite(indoorTempC) ||
    !Number.isFinite(supplyTempC) ||
    !Number.isFinite(returnTempC) ||
    !Number.isFinite(maxSurfaceTempC)
  )
    throw new Error("Temperature devono essere finite.");
  if (supplyTempC <= returnTempC)
    throw new Error(
      "La temperatura di mandata deve essere maggiore del ritorno.",
    );
  if (indoorTempC >= supplyTempC)
    throw new Error(
      "La temperatura interna deve essere minore della mandata.",
    );
  if (
    !Number.isFinite(pipeToSurfaceResistanceM2KperW) ||
    pipeToSurfaceResistanceM2KperW < 0
  )
    throw new Error(
      "La resistenza tubo-superficie deve essere finita e non negativa.",
    );
  if (
    !Number.isFinite(activeAreaFraction) ||
    activeAreaFraction <= 0 ||
    activeAreaFraction > 1
  )
    throw new Error(
      "La frazione di superficie attiva deve essere finita, positiva e non superiore a 1.",
    );
  if (
    pipeSpacingMm !== undefined &&
    (!Number.isFinite(pipeSpacingMm) || pipeSpacingMm <= 0)
  )
    throw new Error("Il passo dei tubi deve essere finito e positivo.");
  if (!Number.isFinite(maxCircuitLengthM) || maxCircuitLengthM <= 0)
    throw new Error(
      "La lunghezza massima del circuito deve essere finita e positiva.",
    );
  if (!Number.isFinite(connectionLengthPerCircuitM) || connectionLengthPerCircuitM < 0 || connectionLengthPerCircuitM >= maxCircuitLengthM)
    throw new Error("La lunghezza di collegamento deve essere non negativa e inferiore alla lunghezza massima del circuito.");

  const activeAreaM2 = areaM2 * activeAreaFraction;
  const requiredHeatFluxWm2 = requiredPowerW / activeAreaM2;
  const surfaceTempC =
    indoorTempC +
    (requiredHeatFluxWm2 / SURFACE_EMISSION_COEFFICIENT) **
      (1 / SURFACE_EMISSION_EXPONENT);
  const meanWaterTempRequiredC =
    surfaceTempC +
    requiredHeatFluxWm2 * pipeToSurfaceResistanceM2KperW;
  const waterDeltaTK = supplyTempC - returnTempC;
  const availableMeanWaterTempC = (supplyTempC + returnTempC) / 2;
  const uncontrolledHeatFluxWm2 = availableHeatFluxWm2(
      availableMeanWaterTempC,
      indoorTempC,
      pipeToSurfaceResistanceM2KperW,
    );
  const availablePowerW =
    Math.min(uncontrolledHeatFluxWm2, SURFACE_EMISSION_COEFFICIENT *
      Math.max(0, maxSurfaceTempC - indoorTempC) ** SURFACE_EMISSION_EXPONENT) * activeAreaM2;

  const spacingMm =
    pipeSpacingMm ?? automaticPipeSpacingMm(requiredHeatFluxWm2);
  const spacingM = spacingMm / 1000;
  const floorPipeLengthM = activeAreaM2 / spacingM;
  const circuits = Math.max(
    1,
    Math.ceil(floorPipeLengthM / (maxCircuitLengthM - connectionLengthPerCircuitM)),
  );
  const totalPipeLengthM = floorPipeLengthM + circuits * connectionLengthPerCircuitM;
  const circuitLengthM = totalPipeLengthM / circuits;
  const circuitAreaM2 = activeAreaM2 / circuits;
  const flowPerCircuitLmin =
    (requiredPowerW / circuits / WATER_SPECIFIC_HEAT_J_PER_KGK / waterDeltaTK) *
    60;
  const totalFlowLmin = flowPerCircuitLmin * circuits;
  const supplyTempRequiredC = meanWaterTempRequiredC + waterDeltaTK / 2;

  // Input finiti ma estremi (es. spacing subnormale) possono produrre
  // derivati Infinity/NaN: mai restituire un progetto non finito.
  if (
    !(
      spacingM > 0 &&
      [
        activeAreaM2,
        requiredHeatFluxWm2,
        surfaceTempC,
        meanWaterTempRequiredC,
        supplyTempRequiredC,
        availableMeanWaterTempC,
        availablePowerW,
        totalPipeLengthM,
        circuits,
        circuitLengthM,
        circuitAreaM2,
        flowPerCircuitLmin,
        totalFlowLmin,
        waterDeltaTK,
      ].every(Number.isFinite)
    )
  )
    throw new Error("Parametri di progettazione fuori intervallo supportato.");

  const surfaceOverLimit = surfaceTempC > maxSurfaceTempC + 1e-9;
  const equilibriumSurfaceTempC = indoorTempC +
    (uncontrolledHeatFluxWm2 / SURFACE_EMISSION_COEFFICIENT) **
      (1 / SURFACE_EMISSION_EXPONENT);
  const equilibriumOverLimit = equilibriumSurfaceTempC > maxSurfaceTempC + 1e-9;
  const meanWaterTempOverLimit =
    meanWaterTempRequiredC > availableMeanWaterTempC + 1e-9;
  const powerInsufficient =
    availablePowerW < requiredPowerW * (1 - 1e-9);
  const warnings: string[] = [];
  if (surfaceOverLimit)
    warnings.push(
      "La temperatura superficiale richiesta supera il limite massimo impostato.",
    );
  if (equilibriumOverLimit)
    warnings.push(
      "Alle temperature acqua impostate la superficie a regime supera il limite: ridurre o regolare la temperatura di mandata.",
    );
  if (meanWaterTempOverLimit)
    warnings.push(
      "La temperatura media dell'acqua richiesta supera quella disponibile alle temperature impostate.",
    );
  if (powerInsufficient)
    warnings.push(
      "La potenza disponibile alle temperature impostate e' inferiore alla potenza richiesta.",
    );

  return {
    activeAreaM2,
    requiredHeatFluxWm2,
    surfaceTempC,
    meanWaterTempRequiredC,
    supplyTempRequiredC,
    availableMeanWaterTempC,
    availablePowerW,
    pipeSpacingMm: spacingMm,
    totalPipeLengthM,
    circuits,
    circuitLengthM,
    circuitAreaM2,
    flowPerCircuitLmin,
    totalFlowLmin,
    waterDeltaTK,
    feasible: !surfaceOverLimit && !equilibriumOverLimit && !meanWaterTempOverLimit && !powerInsufficient,
    warnings,
  };
}

