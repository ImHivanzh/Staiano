import { describe, expect, it } from "vitest";
import { fanCoilCatalog, type FanCoilProduct } from "./fan-coils";
import { fanCoilInputWEnergy } from "./energy-fallback";

function syntheticProduct(
  points: Array<{
    label: string;
    airflowM3h: number | null;
    inputW: number | null;
  }>,
  inputWMax: number | null = null,
): FanCoilProduct {
  const base = fanCoilCatalog.products.find(
    (p) => p.id === "innova-airleaf-sl-200-2t",
  )!;
  return {
    ...base,
    inputWMax,
    operatingPoints: points.map((point) => ({
      label: point.label,
      coolingW: 1000,
      heatingW: 1000,
      airflowM3h: point.airflowM3h,
      noiseDbA: null,
      coolingConditions: "",
      heatingConditions: "",
      noiseConditions: "",
      inputW: point.inputW,
    })),
  };
}

describe("fanCoilInputWEnergy — m6: punti con airflowM3h 0 ignorati", () => {
  const version = fanCoilCatalog.version;

  it("punto a portata 0 con inputW alto non vince sul punto a portata reale", () => {
    const product = syntheticProduct([
      { label: "off", airflowM3h: 0, inputW: 999 },
      { label: "max", airflowM3h: 300, inputW: 25 },
    ]);
    expect(fanCoilInputWEnergy(product, version, product.id)).toEqual({
      inputW: 25,
      usedCurrent: false,
    });
  });

  it("solo punti a portata 0: ripiega su inputWMax del prodotto", () => {
    const product = syntheticProduct(
      [{ label: "off", airflowM3h: 0, inputW: 999 }],
      40,
    );
    expect(fanCoilInputWEnergy(product, version, product.id).inputW).toBe(40);
  });

  it("tutti airflow null: comportamento null-coerente come prima (primo punto utilizzabile)", () => {
    const product = syntheticProduct([
      { label: "bassa", airflowM3h: null, inputW: 12 },
      { label: "alta", airflowM3h: null, inputW: 30 },
    ]);
    expect(fanCoilInputWEnergy(product, version, product.id).inputW).toBe(12);
  });
});
