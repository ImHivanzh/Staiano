import { describe, expect, it } from "vitest";
import { radiatorProducts } from "./radiators";
import { tandemSectionFor, tandemSectionVertexY } from "./tandem-sections";
import { radiatorWidth } from "../radiators/size";
import type { Project } from "@/schemas/project";

const product = (id: string) => radiatorProducts.find((p) => p.id === id)!;
const asItem = (id: string, elements: number) => {
  const p = product(id);
  return {
    manufacturer: p.manufacturer,
    elements,
    widthMm: radiatorWidth(p, elements),
    heightMm: p.heightMm,
    depthMm: p.depthMm,
  } as Project["radiators"][number];
};

describe("modelli Blender Tandem", () => {
  it("verticali: un elemento per passo, altezza e larghezza dal catalogo", () => {
    const tamara = tandemSectionFor(
      asItem("cordivari-tamara-tandem-verticale-1800", 8),
      product("cordivari-tamara-tandem-verticale-1800"),
    )!;
    expect([tamara.count, tamara.lengthMm, tamara.horizontal]).toEqual([8, 1800, false]);
    const arianna = tandemSectionFor(
      asItem("cordivari-arianna-tandem-1830", 16),
      product("cordivari-arianna-tandem-1830"),
    )!;
    expect([arianna.count, arianna.pitchMm, arianna.lengthMm]).toEqual([16, 56, 1830]);
  });

  it("orizzontale: gli elementi si ripetono in altezza, la lunghezza è la larghezza", () => {
    const id = "cordivari-tamara-tandem-orizzontale-1000x480";
    const section = tandemSectionFor(asItem(id, 1), product(id))!;
    expect([section.count, section.lengthMm, section.horizontal]).toEqual([8, 1000, true]);
  });

  it("Rosy e Rosy Tandem: lame a passo 56, verticali e orizzontali", () => {
    const rosy = tandemSectionFor(
      asItem("cordivari-rosy-verticale-1500", 12),
      product("cordivari-rosy-verticale-1500"),
    )!;
    expect([rosy.count, rosy.lengthMm, rosy.horizontal, rosy.pitchMm]).toEqual([12, 1500, false, 56]);
    const tandem = tandemSectionFor(
      asItem("cordivari-rosy-tandem-verticale-1000", 10),
      product("cordivari-rosy-tandem-verticale-1000"),
    )!;
    expect([tandem.count, tandem.lengthMm, tandem.url]).toEqual([10, 1000, "/models/hvac/cordivari-rosy-tandem-element.glb"]);
    const id = "cordivari-rosy-orizzontale-1000x392";
    const horizontal = tandemSectionFor(asItem(id, 1), product(id))!;
    expect([horizontal.count, horizontal.lengthMm, horizontal.horizontal]).toEqual([7, 1000, true]);
  });

  it("misure fuori catalogo non usano il modello", () => {
    const id = "cordivari-tamara-tandem-verticale-1800";
    const item = { ...asItem(id, 8), widthMm: 500 };
    expect(tandemSectionFor(item, product(id))).toBeNull();
    expect(tandemSectionFor(asItem(id, 8), product("cordivari-lisa22-3551646101133"))).toBeNull();
  });

  it("allunga solo il centro: teste ferme rispetto agli estremi", () => {
    const section = { referenceMm: 1800, fixedEndMm: 22 };
    expect(tandemSectionVertexY(0, 1000, section)).toBe(0);
    // l'estremo superiore sale di metà variazione di lunghezza (qui −400 mm)
    expect(tandemSectionVertexY(0.9, 1000, section)).toBeCloseTo(0.5);
    expect(tandemSectionVertexY(-0.9, 1000, section)).toBeCloseTo(-0.5);
    expect(tandemSectionVertexY(0.9, 1800, section)).toBeCloseTo(0.9);
  });
});
