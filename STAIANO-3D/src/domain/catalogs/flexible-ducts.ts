import raw from "../../../catalog-data/generated/flexible-ducts.json" with { type: "json" };

export const flexibleDuctProducts = raw.products;
export type FlexibleDuctProductId = (typeof flexibleDuctProducts)[number]["id"];

export function flexibleDuctInsulationMm(productId?: string | null) {
  // Generic silver hose: 25 mm insulation chosen by the user; ETF10 keeps its uninsulated construction.
  return productId === "ecoclima-etf10" ? 0 : 25;
}

export function flexibleDuctOuterRadiusM(diameterMm: number, productId?: string | null) {
  return diameterMm / 2000 + flexibleDuctInsulationMm(productId) / 1000;
}

export function flexibleDuctMinimumRadiusFactor(
  productId: string | null | undefined,
  diameterMm: number | null | undefined,
) {
  const product = flexibleDuctProducts.find((item) => item.id === productId);
  if (!product || !diameterMm) return 1;
  // Diametro nominale: il tubo scelto in progetto è spesso il nominale
  // commerciale (200) del diametro reale di catalogo (203 = 8"). Abbina il
  // diametro di catalogo più vicino entro il 5%; fuori tolleranza, fattore 1.
  const nearest = product.diametersMm.reduce(
    (best, d) =>
      Math.abs(d - diameterMm) < Math.abs(best - diameterMm) ? d : best,
    product.diametersMm[0],
  );
  return nearest !== undefined &&
    Math.abs(nearest - diameterMm) <= 0.05 * nearest
    ? product.minimumBendRadiusFactor
    : 1;
}

export function flexibleDuctPressureLossPaM(
  productId: string | null | undefined,
  diameterMm: number | null | undefined,
  airflowM3h: number | null | undefined,
) {
  if (!diameterMm || airflowM3h === null || airflowM3h === undefined)
    return null;
  const product = flexibleDuctProducts.find((item) => item.id === productId);
  return (
    product?.pressureLosses.find(
      (row) => row.diameterMm === diameterMm && row.airflowM3h === airflowM3h,
    )?.pressureDropPaM ?? null
  );
}
