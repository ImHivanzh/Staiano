import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import {
  wallLevelOf,
  wallTerminalElevationM,
} from "@/domain/air-terminals/wall-level";
import { copyCategory, copyDeviceProperties } from "./copy-properties";

it("la bocchetta a parete si mette in alto o in basso e la quota segue la scelta", () => {
  const base = guidedProjectFixture();
  const system = base.hvacSystems[0];
  // Griglia di ripresa a parete: famiglia EGQ, primo punto valido di catalogo.
  const family = airTerminalCatalog.families.find((f) => f.familyCode === "EGQ")!;
  const variant = family.variants.find((v) =>
    v.operatingPoints.some((op) => op.quality === "valid"),
  )!;
  const operatingPointIndex = variant.operatingPoints.findIndex(
    (op) => op.quality === "valid",
  );
  const make = (wallLevel?: "high" | "low") =>
    addOperatorTerminal(base, {
      familyCode: "EGQ",
      variantId: variant.id,
      operatingPointIndex,
      roomId: system.roomIds[0],
      systemId: system.id,
      use: "return",
      mounting: "wall",
      lengthMm: variant.widthMm ?? 300,
      wallLevel,
    }).airTerminals.at(-1)!;
  const high = make("high"),
    low = make("low");
  expect(wallLevelOf(high.elevationM, high.heightMm)).toBe("high");
  expect(wallLevelOf(low.elevationM, low.heightMm)).toBe("low");
  expect(low.elevationM! - low.heightMm / 2000).toBeCloseTo(0.3, 5);
  expect(make().elevationM).toBe(high.elevationM);
  expect(
    wallTerminalElevationM({ heightM: 2.7, ceilingHeightM: 2.7 }, 200, "high"),
  ).toBeCloseTo(2.2);
});

it("Copia proprietà rende uguali gli apparecchi della stessa categoria e rifiuta le altre", () => {
  let project = addGuidedTerminal(guidedProjectFixture(), 500, "EDLS", "wall");
  project = addGuidedTerminal(project, 800, "EDLS", "wall");
  const [source, target] = project.airTerminals.slice(-2);
  expect(copyCategory(project, source.id)).toBe("airTerminal");
  const copied = copyDeviceProperties(project, source.id, target.id);
  const after = copied.airTerminals.find((t) => t.id === target.id)!;
  expect(after.widthMm).toBe(source.widthMm);
  expect(after.productId).toBe(source.productId);
  expect(after.position).toEqual(target.position);
  // Categoria diversa: bocchetta → macchina canalizzata.
  expect(() =>
    copyDeviceProperties(project, source.id, project.hvacSystems[0].indoorUnits[0]?.id ?? "x"),
  ).toThrow();
});
