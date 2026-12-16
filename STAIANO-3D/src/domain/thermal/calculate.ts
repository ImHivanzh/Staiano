export const THERMAL_COEFFICIENT_W_M3 = 37 as const;
export function calculateThermal(
  areaM2: number,
  heightM: number,
  coefficientWm3: number = THERMAL_COEFFICIENT_W_M3,
) {
  if (
    !Number.isFinite(areaM2) ||
    !Number.isFinite(heightM) ||
    areaM2 <= 0 ||
    heightM <= 0
  )
    throw new Error("Superficie e altezza devono essere positive.");
  if (!Number.isFinite(coefficientWm3) || coefficientWm3 <= 0)
    throw new Error("Il coefficiente termico deve essere positivo e finito.");
  const volumeM3 = areaM2 * heightM;
  return { volumeM3, designLoadW: volumeM3 * coefficientWm3 };
}
export const wattsToBtuh = (watts: number) => watts * 3.412142;
const BTU_SIZES = [
  7, 9, 12, 15, 18, 21, 24, 28, 30, 36, 42, 48, 60, 72, 96,
].map((k) => k * 1000);
/** Taglia commerciale in BTU/h più vicina alla potenza frigorifera nominale. */
export const btuSize = (watts: number) => {
  const btu = wattsToBtuh(watts);
  return BTU_SIZES.reduce((best, size) =>
    Math.abs(size - btu) < Math.abs(best - btu) ? size : best,
  );
};
