import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fanCoilCatalog, fanCoilMaximumPoint } from "./fan-coils";

const SOURCE =
  "https://rep.innova.it/downloads/cataloghi/Catalogo%20DUCTO%20-%202026.pdf";
const sha256 = createHash("sha256")
  .update(readFileSync("catalog-data/sources/fan-coils/innova-ducto-2026.pdf"))
  .digest("hex");

// Schede tecniche P.24-P.25 del catalogo Ducto 2026 (PDF pp. 26-27).
// Il produttore pubblica solo impianti a 2 tubi: nel catalogo e nelle pagine
// prodotto non esiste alcuna taglia Ducto Multi a 4 tubi.
const published = [
  ["Ducto Multi", "FNC+ 600", 790, 240, 695, 2, 3790, 4140, 600, 46, 2000, 2390, 300],
  ["Ducto Multi", "FNC+ 800", 990, 240, 695, 3, 5540, 6940, 900, 48, 2000, 2390, 300],
  ["Ducto Multi", "FNC+ 1000", 1190, 240, 695, 4, 6370, 8290, 1500, 49, 2000, 2370, 300],
  ["Ducto Multi", "FNC+ 1200", 1440, 240, 695, 5, 7730, 8940, 1500, 51, 2000, 2390, 300],
  ["Ducto Multi THIN", "FNC+ THIN 600", 790, 185, 575, 2, 3010, 3390, 480, 44, 1600, 1810, 240],
  ["Ducto Multi THIN", "FNC+ THIN 800", 990, 185, 575, 3, 4420, 5140, 720, 46, 1600, 1590, 240],
  ["Ducto Multi THIN", "FNC+ THIN 1000", 1190, 185, 575, 4, 5000, 5590, 960, 48, 1600, 1910, 240],
  ["Ducto Multi THIN", "FNC+ THIN 1200", 1440, 185, 575, 5, 5820, 6700, 1200, 50, 1600, 1900, 240],
] as const;

it("importa le otto taglie Ducto Multi e THIN dalle schede tecniche 2026", () => {
  const products = fanCoilCatalog.products.filter((p) =>
    p.family.startsWith("Ducto Multi"),
  );
  expect(products).toHaveLength(published.length);
  expect(new Set(products.map((p) => p.id)).size).toBe(published.length);

  for (const [family, model, widthMm, heightMm, depthMm, fans, coolingW, heatingW, airflowM3h, noiseDbA, zoneCoolingW, zoneHeatingW, zoneAirflowM3h] of published) {
    const product = products.find((p) => p.model === model)!;
    expect(product.family).toBe(family);
    expect(product.pipes).toBe("2");
    expect([product.widthMm, product.heightMm, product.depthMm]).toEqual([
      widthMm,
      heightMm,
      depthMm,
    ]);
    expect(product.features).toContain(
      `Canalizzabile multizona: ${fans} ventilatori EC brushless, ${fans} zone indipendenti`,
    );
    expect(product.sourceMetadata).toMatchObject({
      manufacturer: "Innova",
      sourceUrl: SOURCE,
      sha256,
      page: 26,
      documentRevision: "Catalogo Ducto 2026, edizione 2026/1",
    });
    expect(product.productPhoto?.sourceUrl).toContain("innova.it/site/assets");

    const [whole, zone] = product.operatingPoints;
    expect(product.operatingPoints).toHaveLength(2);
    expect(whole).toMatchObject({
      label: "Massima · unità intera",
      coolingW,
      heatingW,
      airflowM3h,
      noiseDbA,
    });
    expect(whole.coolingConditions).toContain("7/12 °C");
    expect(whole.heatingConditions).toContain("45/40 °C");
    expect(whole.noiseConditions).toContain("UNI EN 3741");
    // La singola zona riduce la resa; il rumore per zona non è pubblicato.
    expect(zone).toMatchObject({
      label: "Singola zona · massima",
      coolingW: zoneCoolingW,
      heatingW: zoneHeatingW,
      airflowM3h: zoneAirflowM3h,
      noiseDbA: null,
    });
    expect(zone.coolingConditions).not.toBe("");
    expect(zone.heatingConditions).not.toBe("");
    expect(zone.noiseConditions).not.toBe("");
    expect(fanCoilMaximumPoint(product).point).toBe(whole);
  }
});
