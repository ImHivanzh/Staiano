import { expect, it } from "vitest";
import { airTerminalCatalog } from "../catalogs/air-terminals";
import { acousticUpperBound, sizeAirTerminal } from "./size";

const family = (code: string) =>
  airTerminalCatalog.families.find((item) => item.familyCode === code)!;

it("prefers the smallest return grille that covers, then 3:1 among equal areas", () => {
  const solutions = sizeAirTerminal(150, 1, family("EGA6"), "return");
  const at38 = solutions.filter(
    (solution) => acousticUpperBound(solution.operatingPoint) === 38,
  );
  const [first] = at38;
  expect([first.variant.widthMm, first.variant.heightMm]).toEqual([400, 200]);
  const sameArea = at38.filter(
    (solution) =>
      solution.variant.widthMm! * solution.variant.heightMm! === 120000,
  );
  expect(sameArea.length).toBeGreaterThan(0);
  expect([sameArea[0].variant.widthMm, sameArea[0].variant.heightMm]).toEqual([
    600, 200,
  ]);
});

it("con 446 m³/h sceglie la griglia più piccola che copre, non una più grande", () => {
  const at38 = sizeAirTerminal(446, 1, family("EGA6"), "return").filter(
    (solution) => acousticUpperBound(solution.operatingPoint) === 38,
  );
  expect([at38[0].variant.widthMm, at38[0].variant.heightMm]).toEqual([
    500, 300,
  ]);
  expect(at38[0].availableAirflowPerPointM3h).toBeGreaterThanOrEqual(446);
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
