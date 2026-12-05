import { describe, expect, it } from "vitest";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import {
  composeModules,
  composeModulesForAirflow,
  MAX_TOTAL_MM,
} from "./module-composition";
import { sizeAirTerminal } from "./size";

const EDLS = [800, 1000, 1200, 1500, 2000];

describe("composizione moduli EDLS", () => {
  it("3 m diventano 2000 + 1000 (3 stacchi), non 1500 + 1500 (4 stacchi)", () => {
    const result = composeModules(3000, EDLS)!;
    expect(result.lengthsMm).toEqual([2000, 1000]);
    expect(result.totalMm).toBe(3000);
    expect(result.modules).toBe(2);
    expect(result.stacchi).toBe(3);
    // Una sola giunzione fisica fra i due moduli.
    expect(result.modules - 1).toBe(1);
  });

  it("entro 2 m resta il singolo modulo sufficiente", () => {
    expect(composeModules(1000, EDLS)!.lengthsMm).toEqual([1000]);
    expect(composeModules(1500, EDLS)!.lengthsMm).toEqual([1500]);
    expect(composeModules(2000, EDLS)!.lengthsMm).toEqual([2000]);
  });

  it("minimizza gli stacchi e poi lo sfrido", () => {
    expect(composeModules(2500, EDLS)!.lengthsMm).toEqual([1500, 1000]);
    expect(composeModules(5000, EDLS)!.lengthsMm).toEqual([2000, 2000, 1000]);
  });

  it("compone dalla portata e dai metri cubi per metro", () => {
    const result = composeModulesForAirflow(300, 262, EDLS)!;
    expect(result.totalMm).toBe(1200);
    expect(result.lengthsMm).toEqual([1200]);
  });

  it("rifiuta richieste impossibili o fuori limite", () => {
    expect(composeModules(0, EDLS)).toBeNull();
    expect(composeModules(1000, [])).toBeNull();
    expect(composeModules(MAX_TOTAL_MM + 1, EDLS)).toBeNull();
    expect(composeModulesForAirflow(0, 262, EDLS)).toBeNull();
  });

  it("il dimensionamento EDLS usa la composizione minima per 3 m", () => {
    const family = airTerminalCatalog.families.find(
      (item) => item.familyCode === "EDLS",
    )!;
    const variant = family.variants.find(
      (item) => item.slotCount === 1 && item.slotWidthMm === 30,
    )!;
    const point = variant.operatingPoints.find(
      (item) => item.noiseDbA === 37 && item.airflowPerMeterM3h,
    )!;
    const solution = sizeAirTerminal(
      point.airflowPerMeterM3h! * 3,
      1,
      { ...family, variants: [variant] },
      "supply",
    )[0];
    expect(solution.moduleLengthsMm).toEqual([2000, 1000]);
    expect(solution.quantityPerPoint).toBe(2);
    expect(solution.stacchi).toBe(3);
    expect(solution.availableAirflowPerPointM3h).toBeGreaterThanOrEqual(
      point.airflowPerMeterM3h! * 3,
    );
  });
});
