import type {
  AirTerminalFamily,
  AirTerminalVariant,
  OperatingPoint,
} from "@/domain/catalogs/air-terminal-schema";
import { composeModulesForAirflow } from "./module-composition";
export const MAX_NOISE_DBA = 37;
export type AirTerminalSolution = {
  variant: AirTerminalVariant;
  operatingPoint: OperatingPoint;
  requiredAirflowPerPointM3h: number;
  theoreticalLengthM: number | null;
  /** Lunghezza nominale totale della composizione per punto. */
  commercialLengthM: number | null;
  quantityPerPoint: number;
  numberOfPoints: number;
  availableAirflowPerPointM3h: number;
  /** Moduli dal più lungo al più corto; null per i terminali non lineari. */
  moduleLengthsMm: number[] | null;
  /** Somma dei moduli della composizione per punto. */
  totalLengthMm: number | null;
  /** Peso "stacchi" della composizione secondo la regola di progetto. */
  stacchi: number | null;
  log: string[];
};
export function acousticUpperBound(point: OperatingPoint): number | null {
  return point.noiseDbA ?? point.noiseUpperBoundDbA;
}
export function sizeAirTerminal(
  requiredAirflowM3h: number | null,
  numberOfPoints: number,
  family: AirTerminalFamily,
  use: "supply" | "return",
): AirTerminalSolution[] {
  if (
    requiredAirflowM3h !== null &&
    (!Number.isFinite(requiredAirflowM3h) || requiredAirflowM3h <= 0)
  )
    throw new Error("Portata richiesta positiva necessaria.");
  if (
    !Number.isInteger(numberOfPoints) ||
    numberOfPoints < 1 ||
    numberOfPoints > 100
  )
    throw new Error("Numero punti da 1 a 100.");
  if (!family.use.includes(use)) return [];
  const perPoint = (requiredAirflowM3h ?? 0) / numberOfPoints,
    solutions: AirTerminalSolution[] = [];
  // Bocchette EBL/EBLS/EBLR: il suggerimento resta entro 200 mm di altezza.
  const lowSupplyGrille =
    use === "supply" && ["EBL", "EBLS", "EBLR"].includes(family.familyCode);
  for (const variant of family.variants) {
    if (lowSupplyGrille && (variant.heightMm ?? 0) > 200) continue;
    for (const point of variant.operatingPoints) {
      if (point.quality === "review") continue;
      if (point.use && point.use !== use) continue;
      const noise = acousticUpperBound(point);
      if (use === "supply" && (noise === null || noise > MAX_NOISE_DBA))
        continue;
      if (family.isLinearPerMeter) {
        if (!point.airflowPerMeterM3h) continue;
        const theoreticalLengthM = perPoint / point.airflowPerMeterM3h;
        // Con portata nulla (dimensionamento non ancora noto) si parte dal
        // modulo più corto, come faceva il vecchio criterio a un solo pezzo.
        const composition = composeModulesForAirflow(
          perPoint > 0 ? perPoint : Number.EPSILON,
          point.airflowPerMeterM3h,
          variant.commercialLengthsMm,
        );
        if (!composition) continue;
        const commercialLengthM = composition.totalMm / 1000,
          available = point.airflowPerMeterM3h * commercialLengthM;
        solutions.push({
          variant,
          operatingPoint: point,
          requiredAirflowPerPointM3h: perPoint,
          theoreticalLengthM,
          commercialLengthM,
          quantityPerPoint: composition.modules,
          numberOfPoints,
          availableAirflowPerPointM3h: available,
          moduleLengthsMm: composition.lengthsMm,
          totalLengthMm: composition.totalMm,
          stacchi: composition.stacchi,
          log: [
            `${requiredAirflowM3h} / ${numberOfPoints} = ${perPoint} m³/h per punto`,
            `${perPoint} / ${point.airflowPerMeterM3h} = ${theoreticalLengthM} m teorici`,
            `Composizione: ${composition.lengthsMm.join(" + ")} mm (${composition.modules} ${composition.modules === 1 ? "modulo" : "moduli"}, ${composition.stacchi} stacchi); ${composition.totalMm} mm per punto; portata di riferimento ${available} m³/h`,
            `Rumore di riferimento ${point.noiseLabel} dB(A), lunghezza di prova ${point.referenceLengthM ?? "non dichiarata"} m`,
            family.operatingConditions,
          ],
        });
      } else {
        const quantity = Math.max(1, Math.ceil(perPoint / point.airflowM3h));
        // Noise data is per unit. Multiple-unit combined room noise is not claimed.
        solutions.push({
          variant,
          operatingPoint: point,
          requiredAirflowPerPointM3h: perPoint,
          theoreticalLengthM: null,
          commercialLengthM: null,
          quantityPerPoint: quantity,
          numberOfPoints,
          availableAirflowPerPointM3h: quantity * point.airflowM3h,
          moduleLengthsMm: null,
          totalLengthMm: null,
          stacchi: null,
          log: [
            `${requiredAirflowM3h} / ${numberOfPoints} = ${perPoint} m³/h per punto`,
            `${quantity} unità × ${point.airflowM3h} = ${quantity * point.airflowM3h} m³/h`,
            `Rumore per unità: ${point.noiseLabel} dB(A); rumore complessivo da verificare.`,
            ...(typeof point.openingMm === "number"
              ? [`Apertura cono S: ${point.openingMm} mm`]
              : []),
            family.operatingConditions,
          ],
        });
      }
    }
  }
  if (requiredAirflowM3h === null)
    for (const solution of solutions) {
      solution.theoreticalLengthM = null;
      solution.log = [];
    }
  // EDLS/EDLH: la tabella Ecoclima si legge sempre alla riga 37 dB(A), la
  // condizione di progetto del diffusore lineare. Fra le soluzioni valide si
  // sceglie quindi la prima a 37 dB, poi fra quelle la più corta.
  const atLimit = (solution: AirTerminalSolution) =>
    family.isLinearPerMeter &&
    acousticUpperBound(solution.operatingPoint) === MAX_NOISE_DBA;
  // EDLS: la 1 feritoia da 30 mm è la scelta di progetto predefinita, prima
  // della lunghezza commerciale. Restano valide le alternative a 20 mm.
  const preferredEdls = (solution: AirTerminalSolution) =>
    family.familyCode === "EDLS" &&
    solution.variant.slotCount === 1 &&
    solution.variant.slotWidthMm === 30;
  const sizeKey = (solution: AirTerminalSolution) =>
    solution.totalLengthMm ?? solution.quantityPerPoint;
  // Griglie di ripresa: prima la taglia più piccola che copre la portata; a
  // parità di superficie si preferisce il rapporto larghezza:altezza 3:1.
  const returnRatio = (solution: AirTerminalSolution) => {
    if (use !== "return" || family.type !== "grille") return 0;
    const width = solution.variant.widthMm,
      height = solution.variant.heightMm;
    return width && height ? Math.abs(width / height - 3) : Infinity;
  };
  const faceArea = (solution: AirTerminalSolution) => {
    if (use !== "return" || family.type !== "grille") return 0;
    const { widthMm, heightMm, nominalDiameterMm } = solution.variant;
    if (widthMm && heightMm) return widthMm * heightMm;
    return nominalDiameterMm ? nominalDiameterMm ** 2 : 0;
  };
  solutions.sort(
    (a, b) =>
      Number(atLimit(b)) - Number(atLimit(a)) ||
      Number(preferredEdls(b)) - Number(preferredEdls(a)) ||
      sizeKey(a) - sizeKey(b) ||
      faceArea(a) - faceArea(b) ||
      returnRatio(a) - returnRatio(b) ||
      a.availableAirflowPerPointM3h - b.availableAirflowPerPointM3h ||
      (acousticUpperBound(a.operatingPoint) ?? Infinity) -
        (acousticUpperBound(b.operatingPoint) ?? Infinity),
  );
  // EDSC-C/EDSC-Q: la taglia e il numero di unità restano quelli scelti, ma
  // l'apertura di progetto è D0. D1 e le altre restano selezionabili.
  const best = solutions[0];
  if (
    best &&
    /^D\d$/.test(best.operatingPoint.settingCode ?? "") &&
    best.operatingPoint.settingCode !== "D0"
  ) {
    const d0 = solutions.find(
      (solution) =>
        solution.variant.id === best.variant.id &&
        solution.operatingPoint.settingCode === "D0" &&
        solution.quantityPerPoint === best.quantityPerPoint,
    );
    if (d0) {
      solutions.splice(solutions.indexOf(d0), 1);
      solutions.unshift(d0);
    }
  }
  return solutions;
}
