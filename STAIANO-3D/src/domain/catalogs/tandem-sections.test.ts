import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { radiatorProducts } from "./radiators";
import {
  TANDEM_SECTIONS,
  tandemSectionFor,
  tandemSectionVertexY,
  tandemStackFactor,
} from "./tandem-sections";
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
    expect([tamara.count, tamara.lengthMm, tamara.horizontal]).toEqual([
      8,
      1800,
      false,
    ]);
    const arianna = tandemSectionFor(
      asItem("cordivari-arianna-tandem-1830", 16),
      product("cordivari-arianna-tandem-1830"),
    )!;
    expect([arianna.count, arianna.pitchMm, arianna.lengthMm]).toEqual([
      16, 56, 1830,
    ]);
  });

  it("orizzontale: gli elementi si ripetono in altezza, la lunghezza è la larghezza", () => {
    const id = "cordivari-tamara-tandem-orizzontale-1000x480";
    const section = tandemSectionFor(asItem(id, 1), product(id))!;
    expect([section.count, section.lengthMm, section.horizontal]).toEqual([
      8,
      1000,
      true,
    ]);
  });

  it("Rosy e Rosy Tandem: lame a passo 56, verticali e orizzontali", () => {
    const rosy = tandemSectionFor(
      asItem("cordivari-rosy-verticale-1500", 12),
      product("cordivari-rosy-verticale-1500"),
    )!;
    expect([rosy.count, rosy.lengthMm, rosy.horizontal, rosy.pitchMm]).toEqual([
      12,
      1500,
      false,
      56,
    ]);
    const tandem = tandemSectionFor(
      asItem("cordivari-rosy-tandem-verticale-1000", 10),
      product("cordivari-rosy-tandem-verticale-1000"),
    )!;
    expect([tandem.count, tandem.lengthMm, tandem.url]).toEqual([
      10,
      1000,
      "/models/hvac/cordivari-rosy-tandem-element.glb",
    ]);
    const id = "cordivari-rosy-orizzontale-1000x392";
    const horizontal = tandemSectionFor(asItem(id, 1), product(id))!;
    expect([
      horizontal.count,
      horizontal.lengthMm,
      horizontal.horizontal,
    ]).toEqual([7, 1000, true]);
  });

  it("misure fuori catalogo non usano il modello", () => {
    const id = "cordivari-tamara-tandem-verticale-1800";
    const item = { ...asItem(id, 8), widthMm: 500 };
    expect(tandemSectionFor(item, product(id))).toBeNull();
    expect(
      tandemSectionFor(
        asItem(id, 8),
        product("cordivari-lisa22-3551646101133"),
      ),
    ).toBeNull();
  });

  it("allunga solo il centro: teste ferme rispetto agli estremi", () => {
    const section = { referenceMm: 1800, fixedEndMm: 22 };
    expect(tandemSectionVertexY(0, 1000, section)).toBe(0);
    // l'estremo superiore sale di metà variazione di lunghezza (qui −400 mm)
    expect(tandemSectionVertexY(0.9, 1000, section)).toBeCloseTo(0.5);
    expect(tandemSectionVertexY(-0.9, 1000, section)).toBeCloseTo(-0.5);
    expect(tandemSectionVertexY(0.9, 1800, section)).toBeCloseTo(0.9);
  });

  it("la scala di ripetizione resta entro il 10% per tutti i prodotti registrati", () => {
    for (const family of Object.keys(TANDEM_SECTIONS)) {
      for (const variant of radiatorProducts.filter(
        (p) => p.manufacturer === "Cordivari" && p.family === family,
      )) {
        const elements = variant.commercialElementCounts?.[0] ?? 1;
        const section = tandemSectionFor(
          asItem(variant.id, elements),
          variant,
        )!;
        const factor = tandemStackFactor(section);
        expect(factor, variant.id).toBeGreaterThan(0.89);
        expect(factor, variant.id).toBeLessThan(1.11);
      }
    }
  });

  it("le 31 famiglie living dell'audit sono tutte registrate", () => {
    const expected = [
      "Alice 18 verticale",
      "Alice 18 orizzontale",
      "Alice 18 Tandem verticale",
      "Alice 18 Tandem orizzontale",
      "Alice 22 verticale",
      "Alice 22 orizzontale",
      "Alice 22 Tandem verticale",
      "Alice 22 Tandem orizzontale",
      "Alice 25 verticale",
      "Alice 25 orizzontale",
      "Alice 25 Tandem verticale",
      "Alice 25 Tandem orizzontale",
      "Doriana verticale",
      "Doriana orizzontale",
      "Giada 18 inox lucido verticale",
      "Giada 18 inox lucido orizzontale",
      "Giada 18 inox satinato verticale",
      "Giada 18 inox satinato orizzontale",
      "Karin VX verticale",
      "Karin VX orizzontale",
      "Karin VX Tandem verticale",
      "Karin VX Tandem orizzontale",
      "Keira verticale",
      "Keira Tandem verticale",
      "Tamara verticale",
      "Tamara orizzontale",
      "Rosy 70 verticale",
      "Rosy 70 orizzontale",
      "Rosy 70 Tandem verticale",
      "Rosy 70 Tandem orizzontale",
      "Rosy Max verticale",
    ];
    expect(expected.filter((family) => !(family in TANDEM_SECTIONS))).toEqual(
      [],
    );
  });

  it("ogni famiglia living registrata esiste nel catalogo e usa il proprio elemento", () => {
    for (const family of Object.keys(TANDEM_SECTIONS)) {
      const products = radiatorProducts.filter(
        (p) => p.manufacturer === "Cordivari" && p.family === family,
      );
      expect(products.length, family).toBeGreaterThan(0);
      for (const variant of products) {
        const elements = variant.commercialElementCounts?.[0] ?? 1;
        const section = tandemSectionFor(
          {
            manufacturer: variant.manufacturer,
            elements,
            widthMm: radiatorWidth(variant, elements),
            heightMm: variant.heightMm,
            depthMm: variant.depthMm,
          } as Project["radiators"][number],
          variant,
        );
        expect(section, variant.id).not.toBeNull();
        expect(section!.url, variant.id).toBe(
          TANDEM_SECTIONS[family as keyof typeof TANDEM_SECTIONS].url,
        );
      }
    }
  });

  it("ogni elemento registrato ha il GLB in public", () => {
    for (const [family, section] of Object.entries(TANDEM_SECTIONS))
      expect(existsSync(`public${section.url}`), family).toBe(true);
  });

  it("Giada 18: elemento dall'OBJ ufficiale, ingombro 24,6×1800×47 centrato", () => {
    const file = readFileSync(
      "public/models/hvac/cordivari-giada18-element.glb",
    );
    const jsonBytes = file.readUInt32LE(12);
    const doc = JSON.parse(file.subarray(20, 20 + jsonBytes).toString());
    const accessor =
      doc.accessors[
        doc.meshes[0].primitives[0].attributes.POSITION
      ];
    const node = doc.nodes.find(
      (n: { mesh?: number }) => n.mesh !== undefined,
    );
    const translation: number[] = node?.translation ?? [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      const expected = [24.6, 1800, 47][axis];
      expect((accessor.max[axis] - accessor.min[axis]) * 1000).toBeCloseTo(
        expected,
        1,
      );
      expect(
        ((accessor.max[axis] + accessor.min[axis]) / 2 +
          translation[axis]) *
          1000,
      ).toBeCloseTo(0, 1);
    }
  });

  it("Alice 25 orizzontale: altezza = elementi × 37 − 9, non un multiplo del passo", () => {
    const id = "cordivari-alice-25-orizzontale-1000x398";
    const section = tandemSectionFor(asItem(id, 1), product(id))!;
    expect([section.count, section.lengthMm, section.horizontal]).toEqual([
      11,
      1000,
      true,
    ]);
  });

  it("Alice, Karin, Keira, Doriana, Giada, Tamara e Rosy 70 usano solo il modello della famiglia", () => {
    const cases: [string, number, string][] = [
      ["cordivari-alice-18-verticale-1600", 8, "cordivari-alice18-element.glb"],
      [
        "cordivari-alice-22-tandem-verticale-1400",
        8,
        "cordivari-alice22-tandem-element.glb",
      ],
      ["cordivari-alice-25-verticale-1600", 6, "cordivari-alice25-element.glb"],
      ["cordivari-karin-vx-verticale-1800", 10, "cordivari-karin-element.glb"],
      [
        "cordivari-keira-tandem-verticale-538",
        9,
        "cordivari-keira-tandem-element.glb",
      ],
      ["cordivari-doriana-verticale-1600", 8, "cordivari-doriana-element.glb"],
      [
        "cordivari-giada-18-inox-lucido-verticale-400",
        8,
        "cordivari-giada18-element.glb",
      ],
      ["cordivari-tamara-verticale-600", 5, "cordivari-tamara-element.glb"],
      ["cordivari-rosy-70-verticale-400", 4, "cordivari-rosy70-element.glb"],
      ["cordivari-rosy-max-verticale-540", 5, "cordivari-rosy-max-element.glb"],
    ];
    for (const [id, elements, file] of cases) {
      const section = tandemSectionFor(asItem(id, elements), product(id))!;
      expect(section.url, id).toBe(`/models/hvac/${file}`);
      expect(section.count, id).toBe(elements);
    }
  });
});
