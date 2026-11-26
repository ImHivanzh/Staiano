import { expect, it } from "vitest";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { acousticUpperBound, sizeAirTerminal } from "./size";

const family = (code: string) =>
  airTerminalCatalog.families.find((item) => item.familyCode === code)!;

it("per i diffusori lineari la scelta cade sempre sulla riga 37 dB(A)", () => {
  const edls = family("EDLS");
  for (const flow of [120, 210, 300, 420, 649, 840]) {
    const [first] = sizeAirTerminal(flow, 1, edls, "supply");
    expect(first, `${flow} m³/h senza soluzioni`).toBeDefined();
    expect(acousticUpperBound(first.operatingPoint)).toBe(37);
  }
});

it("anche la ripresa lineare usa la riga 37 dB(A)", () => {
  const [first] = sizeAirTerminal(300, 1, family("EDLS"), "return");
  expect(first).toBeDefined();
  expect(acousticUpperBound(first.operatingPoint)).toBe(37);
});

it("le famiglie non lineari mantengono l'ordine per numero di pezzi", () => {
  const plenumFree = airTerminalCatalog.families.find(
    (item) =>
      !item.isLinearPerMeter &&
      sizeAirTerminal(300, 1, item, "supply").length > 0,
  )!;
  const solutions = sizeAirTerminal(300, 1, plenumFree, "supply");
  // Nessuna preferenza di rumore: prima la soluzione con meno pezzi.
  expect(solutions[0].quantityPerPoint).toBe(
    Math.min(...solutions.map((solution) => solution.quantityPerPoint)),
  );
});

it("senza una riga a 37 dB la scelta resta quella più corta", () => {
  const edls = family("EDLS");
  const quiet = {
    ...edls,
    variants: edls.variants.map((variant) => ({
      ...variant,
      operatingPoints: variant.operatingPoints.filter(
        (point) => (acousticUpperBound(point) ?? Infinity) < 37,
      ),
    })),
  };
  const [first] = sizeAirTerminal(300, 1, quiet, "supply");
  expect(first).toBeDefined();
  expect(acousticUpperBound(first.operatingPoint)).toBeLessThan(37);
});
