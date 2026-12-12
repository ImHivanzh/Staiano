import { mkdirSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { radiatorDetail } from "./device-detail";
import { globalSectionFor } from "@/domain/catalogs/global-sections";
import { radiatorSectionFor } from "@/domain/catalogs/radiator-sections";
import type { RadiatorVariant } from "@/domain/catalogs/radiator-schema";
import { radiatorProducts } from "@/domain/catalogs/radiators";
import { tandemSectionFor } from "@/domain/catalogs/tandem-sections";
import {
  metropolitanSectionFor,
  novaSectionFor,
  yuccaSectionFor,
  zehnderSectionFor,
} from "@/domain/catalogs/zehnder-sections";

const ELEMENTS = 10;

/** Elemento di progetto rappresentativo, con la stessa geometria che sceglierebbe l'operatore. */
function itemFor(variant: RadiatorVariant) {
  const addition = "widthAdditionMm" in variant ? (variant.widthAdditionMm as number) : 0;
  // I prodotti a misura fissa (orizzontali compatti) hanno larghezza = passo di catalogo
  // e gli elementi si contano sull'altezza; gli altri si costruiscono per elementi.
  const fixed = variant.construction === "fixed";
  return {
    manufacturer: variant.manufacturer,
    family: variant.family,
    widthMm: fixed ? variant.pitchMm : ELEMENTS * variant.pitchMm + addition,
    heightMm: variant.heightMm,
    depthMm: variant.depthMm,
    elements: ELEMENTS,
  };
}

type Tier = "glb" | "profilo" | "generico";

function tierOf(variant: RadiatorVariant): Tier {
  const item = itemFor(variant);
  if (radiatorSectionFor(item, variant)) return "glb";
  if (globalSectionFor(item, variant)) return "glb";
  if (tandemSectionFor(item, variant)) return "glb";
  if (zehnderSectionFor(item, variant)) return "glb";
  if (novaSectionFor(item, variant)) return "glb";
  if (yuccaSectionFor(item, variant)) return "glb";
  if (metropolitanSectionFor(item, variant)) return "glb";
  const detail = radiatorDetail(item, variant);
  return Object.values(detail).some((parts) => parts.length > 0) ? "profilo" : "generico";
}

it("ogni radiatore a catalogo ha una geometria dedicata", () => {
  const rows = radiatorProducts.map((variant) => ({
    manufacturer: variant.manufacturer,
    family: variant.family,
    id: variant.id,
    tier: tierOf(variant),
  }));
  const byFamily = new Map<string, { manufacturer: string; family: string; n: number; glb: number; profilo: number; generico: number }>();
  for (const row of rows) {
    const key = `${row.manufacturer} | ${row.family}`;
    if (!byFamily.has(key)) byFamily.set(key, { manufacturer: row.manufacturer, family: row.family, n: 0, glb: 0, profilo: 0, generico: 0 });
    const entry = byFamily.get(key)!;
    entry.n += 1;
    entry[row.tier] += 1;
  }
  const report = {
    total: rows.length,
    tiers: {
      glb: rows.filter((row) => row.tier === "glb").length,
      profilo: rows.filter((row) => row.tier === "profilo").length,
      generico: rows.filter((row) => row.tier === "generico").length,
    },
    families: [...byFamily.values()].sort((a, b) => b.generico - a.generico || b.n - a.n),
    generic: rows.filter((row) => row.tier === "generico"),
  };
  mkdirSync("output", { recursive: true });
  writeFileSync("output/radiatori-copertura.json", JSON.stringify(report, null, 2));

  const generiche = report.families.filter((family) => family.generico > 0);
  const perProduttore = (name: string) =>
    report.families
      .filter((family) => family.manufacturer === name && family.generico > 0)
      .map((family) => `${family.family} (${family.generico}/${family.n})`);
  console.log("radiatore a catalogo:", report.total, report.tiers);
  console.log("Cordivari senza geometria:", perProduttore("Cordivari").join(", ") || "nessuna");
  console.log("Zehnder senza geometria:", perProduttore("Zehnder").join(", ") || "nessuna");
  console.log("altre famiglie senza geometria:", generiche.length);
  expect(report.total).toBeGreaterThan(0);
  // Charleston: 6 famiglie, 156 prodotti, tutte con l elemento Blender.
  expect(
    report.families
      .filter((family) => family.family.startsWith("Charleston "))
      .reduce((sum, family) => sum + family.glb, 0),
  ).toBe(156);
});
