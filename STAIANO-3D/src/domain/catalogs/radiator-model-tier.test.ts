import { expect, it } from "vitest";
import { radiatorProducts } from "./radiators";
import {
  hasOriginalModel,
  radiatorFamilyHasOriginalModel,
} from "./radiator-model-tier";

const byId = (id: string) => radiatorProducts.find((p) => p.id === id)!;
const byFamily = (family: string) =>
  radiatorProducts.filter((p) => p.family === family);

it("famiglie con GLB del viewer: Ardesia, Tamara verticale, Charleston", () => {
  expect(hasOriginalModel(byId("cordivari-ardesia-2-600"))).toBe(true);
  expect(hasOriginalModel(byId("cordivari-tamara-verticale-600"))).toBe(true);
  expect(byFamily("Charleston 2 colonne").some(hasOriginalModel)).toBe(true);
  expect(radiatorFamilyHasOriginalModel(byFamily("Tamara verticale"))).toBe(true);
});

it("profili towel procedurali (Federica, Lisa): nessun GLB, pallino assente", () => {
  expect(hasOriginalModel(byId("cordivari-federica-3551726100050"))).toBe(false);
  expect(hasOriginalModel(byId("cordivari-lisa22-3551646101077"))).toBe(false);
  expect(radiatorFamilyHasOriginalModel(byFamily("Federica"))).toBe(false);
  expect(radiatorFamilyHasOriginalModel(byFamily("Lisa 22"))).toBe(false);
});

it("Yucca whitelist: true solo per le taglie GLB, famiglia true se almeno una", () => {
  expect(hasOriginalModel(byId("zehnder-ys-180-080-s011-9016"))).toBe(true);
  expect(hasOriginalModel(byId("zehnder-ya-170-060-s011-9016"))).toBe(true);
  expect(hasOriginalModel(byId("zehnder-ys-180-050-s011-9016"))).toBe(false);
  expect(radiatorFamilyHasOriginalModel(byFamily("Yucca semplice"))).toBe(true);
});

it("Nova ZNV/ZNVV con GLB, ZNVL alette escluse dal gate", () => {
  expect(hasOriginalModel(byId("zehnder-nova-znv-180-005-3570-9016"))).toBe(true);
  expect(hasOriginalModel(byId("zehnder-nova-znvl-180-005-3570-9016"))).toBe(false);
  expect(
    radiatorFamilyHasOriginalModel(byFamily("Nova Easy verticale ZNV")),
  ).toBe(true);
  expect(
    radiatorFamilyHasOriginalModel(byFamily("Nova Easy verticale ZNVL")),
  ).toBe(false);
});

it("Metropolitan whitelist: famiglia true con almeno una taglia GLB", () => {
  expect(hasOriginalModel(byId("zehnder-mep-150-060-s012-9016"))).toBe(true);
  expect(hasOriginalModel(byId("zehnder-mep-150-050-s012-9016"))).toBe(false);
  expect(
    radiatorFamilyHasOriginalModel(byFamily("Metropolitan Bar orizzontale")),
  ).toBe(true);
});
