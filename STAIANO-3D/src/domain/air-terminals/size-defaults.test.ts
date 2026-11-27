import { expect, it } from "vitest";
import { airTerminalCatalog } from "../catalogs/air-terminals";
import { sizeAirTerminal } from "./size";

const family = (code: string) =>
  airTerminalCatalog.families.find((item) => item.familyCode === code)!;

it("prefers a 3:1 grille for return air among the smallest valid solutions", () => {
  const solutions = sizeAirTerminal(150, 1, family("EGA6"), "return");
  const [first] = solutions;
  expect([first.variant.widthMm, first.variant.heightMm]).toEqual([600, 200]);
  expect(first.variant.widthMm! / first.variant.heightMm!).toBeCloseTo(3);
  expect(
    solutions.filter(
      (solution) =>
        solution.quantityPerPoint === first.quantityPerPoint &&
        Math.abs(
          solution.variant.widthMm! / solution.variant.heightMm! - 3,
        ) < 1e-9,
    ).length,
  ).toBeGreaterThan(0);
});

it.each(["EBL", "EBLS", "EBLR"])(
  "keeps %s supply suggestions at or below 200 mm height",
  (code) => {
    for (const airflow of [300, 500, 1000, 1500, 2000]) {
      const solutions = sizeAirTerminal(airflow, 1, family(code), "supply");
      expect(solutions.length).toBeGreaterThan(0);
      expect(
        solutions.every((solution) => (solution.variant.heightMm ?? 0) <= 200),
      ).toBe(true);
    }
  },
);

it("uses opening D0 for the suggested EDSC circular size", () => {
  for (const use of ["supply", "return"] as const) {
    const solutions = sizeAirTerminal(120, 1, family("EDSC-C"), use);
    expect(solutions[0]).toMatchObject({
      variant: { nominalDiameterMm: 160 },
      operatingPoint: { settingCode: "D0" },
    });
    // D1 remains available for an explicit choice.
    expect(
      solutions.some(
        (solution) =>
          solution.variant.nominalDiameterMm === 160 &&
          solution.operatingPoint.settingCode === "D1",
      ),
    ).toBe(true);
  }
});
