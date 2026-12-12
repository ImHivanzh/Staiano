import { describe, expect, it } from "vitest";
import { radiatorProducts } from "@/domain/catalogs/radiators";
import { TOWEL_PROFILES } from "@/domain/catalogs/towel-profiles";
import type { Project } from "@/schemas/project";
import { radiatorDetail } from "@/configurator/viewer3d/device-detail";

const towelFamilies = [
  ...new Set(
    radiatorProducts
      .filter(
        (p) => p.manufacturer === "Cordivari" && p.visualShape === "towel",
      )
      .map((p) => p.family),
  ),
];

describe("profili scaldasalviette Cordivari", () => {
  it("copre tutte le 63 famiglie e i 1.051 prodotti del catalogo", () => {
    expect(towelFamilies).toHaveLength(63);
    expect(
      radiatorProducts.filter(
        (p) => p.manufacturer === "Cordivari" && p.visualShape === "towel",
      ),
    ).toHaveLength(1051);
    expect(
      towelFamilies.filter((family) => !(family in TOWEL_PROFILES)),
    ).toEqual([]);
    expect(Object.keys(TOWEL_PROFILES)).toHaveLength(63);
  });

  it("usa i profili stampati nelle schede", () => {
    expect(TOWEL_PROFILES["Alessandra CL 50"]).toMatchObject({
      collector: { shape: "round", widthMm: 30, depthMm: 30 },
      bar: { shape: "box", heightMm: 50, depthMm: 10 },
      double: false,
    });
    // Claudia: collettore ovale 40×30 misurato da OBJ (la scheda stampava 30×40).
    expect(TOWEL_PROFILES.Claudia).toMatchObject({
      collector: { shape: "ellipse", widthMm: 40, depthMm: 30 },
      bar: { shape: "round", heightMm: 25 },
      double: false,
    });
    expect(TOWEL_PROFILES["Katia VXn"]).toMatchObject({
      bar: { shape: "box", heightMm: 20, depthMm: 15 },
      double: true,
    });
    expect(TOWEL_PROFILES.Anna).toMatchObject({
      collector: { shape: "box", widthMm: 30, depthMm: 30 },
      bands: 5,
    });
    expect(TOWEL_PROFILES.Samira).toMatchObject({
      bar: { shape: "box", heightMm: 50, depthMm: 25 },
      bands: 3,
    });
    // Il nome non implica il diametro: la scheda Gloria 18 stampa barre Ø22.
    expect(TOWEL_PROFILES["Gloria 18"]).toMatchObject({
      bar: { shape: "round", heightMm: 22 },
    });
    // Lucy 18 Wide / Gloria 22 Wide: barre tonde dal diametro del nome (OBJ), non piatte.
    expect(TOWEL_PROFILES["Lucy 18 Wide"]).toMatchObject({
      bar: { shape: "round", heightMm: 18 },
    });
    expect(TOWEL_PROFILES["Gloria 22 Wide"]).toMatchObject({
      bar: { shape: "round", heightMm: 22 },
    });
    // Federica: layout misurato dagli OBJ ufficiali Cordivari (SX, gruppi di tubi).
    expect(TOWEL_PROFILES.Federica).toMatchObject({
      collector: { shape: "round", widthMm: 38, depthMm: 38 },
      bar: { shape: "round", heightMm: 38, depthMm: 38 },
      collectorPair: { interaxisMm: 50, firstCenterMm: 19, side: "left" },
      tubeGroups: {
        groupSize: 4,
        intraPitchMm: 56,
        groupModuleMm: 336,
        firstCenterMm: 19,
        frontOffsetMm: 38,
      },
    });
    // Fabiana: profilo simmetrico misurato da OBJ (niente coppia SX come Federica).
    expect(TOWEL_PROFILES.Fabiana.collectorPair).toBeUndefined();
    expect(TOWEL_PROFILES.Fabiana.tubeGroups).toBeUndefined();
    expect(TOWEL_PROFILES.Fabiana.layout).toMatchObject({
      pitchMm: 53,
      firstCenterMm: 19,
      frontOffsetMm: 38,
    });
    // Layout misurati da OBJ ufficiali (conteggi e centri nei test di device-detail).
    expect(TOWEL_PROFILES["Alessandra CL 50"].layout).toMatchObject({
      pitchMm: 130,
      firstCenterMm: 30,
      frontOffsetMm: 20,
    });
    expect(TOWEL_PROFILES.Belen.collector).toMatchObject({
      shape: "ellipse",
      widthMm: 40,
      depthMm: 30,
    });
    expect(TOWEL_PROFILES["Lisa 22"].layout?.pitchMm).toBe(44);
    expect(TOWEL_PROFILES["Lisa 22 Curvo"].layout).toBeUndefined();
    expect(TOWEL_PROFILES["Gloria 22"].double).toBe(false);
    expect(TOWEL_PROFILES["Gloria 22 Plus"].double).toBe(true);
    expect(TOWEL_PROFILES["Lucy 18"].double).toBe(false);
    expect(TOWEL_PROFILES["Lucy 25 Plus"].double).toBe(true);
  });

  it("disegna barre, collettori e lo specchio di Rosy Mirror", () => {
    const expected: [string, number][] = [
      // Prima variante in catalogo: Alessandra 580 (passo misurato 130) e Claudia 763 (formula a fasce).
      ["Alessandra CL 50", 5],
      ["Claudia", 17],
      ["Samira", 11],
    ];
    for (const [family, bars] of expected) {
      const variant = radiatorProducts.find(
        (p) => p.manufacturer === "Cordivari" && p.family === family,
      )!;
      const item = {
        manufacturer: variant.manufacturer,
        family: variant.family,
        elements: 1,
        widthMm: variant.pitchMm + variant.widthAdditionMm,
        heightMm: variant.heightMm,
        depthMm: variant.depthMm,
      } as Project["radiators"][number];
      const detail = radiatorDetail(item, variant);
      const count =
        detail.bars.length + detail.tubes.filter((t) => t.rotation).length;
      expect(count, family).toBe(bars);
    }
    const mirror = radiatorProducts.find(
      (p) =>
        p.manufacturer === "Cordivari" &&
        p.family === "Rosy Mirror" &&
        p.heightMm === 1800,
    )!;
    const item = {
      manufacturer: mirror.manufacturer,
      family: mirror.family,
      elements: 1,
      widthMm: mirror.pitchMm + mirror.widthAdditionMm,
      heightMm: mirror.heightMm,
      depthMm: mirror.depthMm,
    } as Project["radiators"][number];
    const detail = radiatorDetail(item, mirror);
    expect(detail.bars).toHaveLength(10);
    expect(detail.mirrors).toHaveLength(1);
  });
});
