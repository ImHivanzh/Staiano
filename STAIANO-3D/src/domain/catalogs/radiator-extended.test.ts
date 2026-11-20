import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  radiatorCatalogs,
  radiatorProducts,
  radiatorProductAtVersion,
  radiatorProductPhoto,
} from "./radiators";
import { radiatorCatalogSchema } from "./radiator-schema";
import {
  elementOutputAtDeltaT,
  radiatorWidth,
  sizeRadiators,
} from "../radiators/size";

const product = (id: string) => radiatorProducts.find((p) => p.id === id)!;

describe("cataloghi radiatori aggiuntivi su schede originali", () => {
  it("mantiene cataloghi storici e integra le varianti documentate", () => {
    expect(radiatorCatalogs.map((c) => c.products.length)).toEqual([
      135, 19, 2776, 473, 629, 63,
    ]);
    for (const name of ["cordivari", "global"]) {
      const legacy = radiatorCatalogSchema.parse(
        JSON.parse(readFileSync(`catalog-data/generated/${name}.json`, "utf8")),
      );
      expect(
        radiatorCatalogs.find((c) => c.version === legacy.version),
      ).toEqual(legacy);
      for (const p of legacy.products)
        expect(radiatorProductAtVersion(p.id, legacy.version)).toEqual(p);
    }
  });

  it("Lisa 22 700×750 è prodotto completo: interasse orizzontale 700, resa427W", () => {
    const p = product("cordivari-lisa22-3551646101133");
    expect(p.construction).toBe("fixed");
    expect(p.commercialElementCounts).toEqual([1]);
    expect(p.interaxisMm).toBe(700);
    expect(radiatorWidth(p, 1)).toBe(750);
    expect(p.elementOutputW).toBe(427);
    expect(p.exponentN).toBe(1.22623);
    const constraints = {
      numberOfRadiators: 1,
      manufacturer: "Cordivari",
      family: "Lisa 22",
    };
    expect(sizeRadiators(400, [p], 50, constraints)[0].totalPowerW).toBe(427);
    expect(sizeRadiators(500, [p], 50, constraints)).toEqual([]);
  });

  it("Charleston 2060 usa altezza esatta592, interasse534 e n pubblicato1.25", () => {
    const p = product("zehnder-charleston-2060");
    expect([p.heightMm, p.interaxisMm, p.depthMm, p.exponentN]).toEqual([
      592, 534, 62, 1.25,
    ]);
    expect(p.elementOutputW).toBe(45.3);
    expect(radiatorWidth(p, 10)).toBe(481);
    expect(elementOutputAtDeltaT(p, 30)).toBeCloseTo(45.3 * 0.6 ** 1.25);
    expect(p.commercialElementCounts[0]).toBe(3);
    expect(
      product("zehnder-charleston-6300").commercialElementCounts.at(-1),
    ).toBe(14);
  });

  it("Nova Easy distingue prodotto completo, alettatura, profondità e resa", () => {
    const single = product("zehnder-nova-znv-180-005-3570-9016");
    const double = product("zehnder-nova-znvlv-200-007-3570-9016");
    expect([single.elementOutputW, single.pitchMm, single.depthMm]).toEqual([
      625, 361, 47,
    ]);
    expect([
      double.elementOutputW,
      double.elementOutput30W,
      double.depthMm,
      double.exponentN,
    ]).toEqual([1932, 969, 110, 1.35]);
    expect(double.commercialElementCounts).toEqual([1]);
  });

  it("Sanremo mantiene rese specifiche bianco/cromato, senza moltiplicare tubi", () => {
    const white = product("lazzarini-sanremo-386483"),
      chrome = product("lazzarini-sanremo-386500");
    expect([
      white.heightMm,
      white.pitchMm,
      white.elementOutputW,
      white.exponentN,
    ]).toEqual([1703, 500, 802, 1.24973]);
    expect(chrome.elementOutputW).toBe(544);
    expect(chrome.commercialElementCounts).toEqual([1]);
    expect(chrome.geometryAccuracy).toBe("schematic");
  });

  it("Tamara Tandem e Arianna Tandem: larghezza per elemento, rese e prodotti completi", () => {
    const vertical = product("cordivari-tamara-tandem-verticale-1800");
    expect([vertical.pitchMm, vertical.elementOutputW, vertical.elementOutput30W]).toEqual([60, 188, 96.6]);
    expect([vertical.commercialElementCounts[0], vertical.commercialElementCounts.at(-1)]).toEqual([5, 19]);
    expect(radiatorWidth(vertical, 10)).toBe(600);
    // 634 mm è una misura di ricambio non catalogata.
    expect(radiatorProducts.some((p) => p.id === "cordivari-tamara-tandem-verticale-634")).toBe(false);

    const horizontal = product("cordivari-tamara-tandem-orizzontale-1000x360");
    expect(horizontal.construction).toBe("fixed");
    expect([horizontal.heightMm, horizontal.pitchMm, horizontal.elementOutputW, horizontal.elementOutput30W]).toEqual([360, 1000, 629, 348]);
    expect(horizontal.commercialElementCounts).toEqual([1]);
    expect(radiatorWidth(horizontal, 1)).toBe(1000);
    expect(horizontal.weightKg).toBe(14.5);
    // Peso troncato nella scheda per n = 10: vale quello per elemento.
    expect(product("cordivari-tamara-tandem-orizzontale-1000x600").weightKg).toBe(24.15);

    const arianna = product("cordivari-arianna-tandem-1830");
    expect([arianna.heightMm, arianna.interaxisMm, arianna.depthMm]).toEqual([1830, 1800, 71]);
    expect(arianna.widthAdditionMm).toBe(-18);
    expect(radiatorWidth(arianna, 6)).toBe(318);
    expect(radiatorWidth(arianna, 30)).toBe(1662);
    expect(arianna.elementOutputW).toBe(195.5);
    expect(arianna.commercialElementCounts[0]).toBe(6);
  });

  it("Rosy e Rosy Tandem: righe per elemento, conteggi e righe scartate della scheda", () => {
    const rosy = product("cordivari-rosy-verticale-1500");
    expect([rosy.pitchMm, rosy.elementOutputW, rosy.elementOutput30W, rosy.interaxisMm, rosy.depthMm]).toEqual([56, 96.5, 50.1, 1442, 55]);
    expect([rosy.commercialElementCounts[0], rosy.commercialElementCounts.at(-1)]).toEqual([4, 32]);
    expect(radiatorWidth(rosy, 12)).toBe(672);
    const tandem = product("cordivari-rosy-tandem-verticale-1000");
    expect([tandem.elementOutputW, tandem.depthMm, tandem.commercialElementCounts.at(-1)]).toEqual([99.7, 84, 18]);
    expect(radiatorProducts.some((p) => p.id === "cordivari-rosy-tandem-verticale-558")).toBe(true);

    const horizontal = product("cordivari-rosy-orizzontale-1000x392");
    expect(horizontal.construction).toBe("fixed");
    expect([horizontal.heightMm, horizontal.pitchMm, horizontal.elementOutputW, horizontal.elementOutput30W]).toEqual([392, 1000, 467, 248]);
    expect(radiatorWidth(horizontal, 1)).toBe(1000);
    // Rosy Tandem orizzontale 504×1800: la scheda stampa 1978 W nella tabella dettagliata e 1809 W in quella di resa, riga non importata.
    expect(radiatorProducts.some((p) => p.id === "cordivari-rosy-tandem-orizzontale-1800x504")).toBe(false);
    expect(radiatorProducts.some((p) => p.id === "cordivari-rosy-tandem-orizzontale-1900x504")).toBe(true);
  });

  it("scaldasalviette Cordivari a misura fissa: resa dell'intero radiatore, altezza per gruppo di righe", () => {
    const belen = product("cordivari-belen-3551650000100");
    expect([belen.heightMm, belen.pitchMm, belen.interaxisMm, belen.elementOutputW, belen.elementOutput30W, belen.exponentN]).toEqual([700, 400, 350, 258, 140, 1.1841]);
    expect(belen.construction).toBe("fixed");
    expect(belen.commercialElementCounts).toEqual([1]);
    expect(radiatorWidth(belen, 1)).toBe(400);
    // Elen 18 Wide: la larghezza (1200) precede l'altezza, stampata a parte nella cella unita.
    const wide = product("cordivari-elen18-wide-inox-lucido-3551440130205");
    expect([wide.heightMm, wide.pitchMm, wide.interaxisMm, wide.elementOutputW]).toEqual([400, 1200, 1170, 387]);
    // Ottone e rame antico condividono i numeri ma sono due tabelle, quindi due famiglie.
    expect(product("cordivari-laura-ottone-rame-3551570400007").family).toBe("Laura ottone");
    expect(product("cordivari-laura-ottone-rame-3551570400013").family).toBe("Laura rame antico");
    // Le varianti colore di Lisa 22/25 hanno la stessa tabella del bianco: nessun prodotto duplicato.
    expect(radiatorProducts.filter((p) => p.family === "Lisa 25").length).toBe(42);
    // Schede senza tabella leggibile (Kelly 5010, allacci centrali) non sono importate.
    expect(radiatorProducts.some((p) => p.family.startsWith("Kelly 5010"))).toBe(false);
    for (const p of radiatorProducts.filter((p) => p.id.startsWith("cordivari-") && p.geometryAccuracy === "schematic" && p.geometryNote?.includes("La scheda non riporta la profondità")))
      expect(p.depthMm).toBeGreaterThan(0);
  });

  it("radiatori living Cordivari: offset di larghezza, orizzontali a misura fissa, righe incoerenti scartate", () => {
    const alice = product("cordivari-alice-25-verticale-1000");
    expect([alice.pitchMm, alice.widthAdditionMm, alice.interaxisMm, alice.elementOutputW, alice.depthMm]).toEqual([37, -9, 970, 49.9, 65]);
    expect(radiatorWidth(alice, 10)).toBe(361);
    expect(product("cordivari-doriana-verticale-1600").widthAdditionMm).toBe(9);
    const rosy70 = product("cordivari-rosy-70-orizzontale-1500x912");
    expect([rosy70.construction, rosy70.pitchMm, rosy70.heightMm, rosy70.elementOutputW, rosy70.elementOutput30W]).toEqual(["fixed", 1500, 912, 1444, null]);
    expect(product("cordivari-tamara-orizzontale-1200x480").elementOutput30W).toBe(348);
    expect(radiatorProducts.some((p) => p.id === "cordivari-rosy-mirror-1800x560")).toBe(true);
    // Righe con valori contraddittori nella scheda (cifra in più nella resa, altezza assente dalla tabella) non importate.
    expect(radiatorProducts.some((p) => p.id.startsWith("cordivari-alice-22-orizzontale-420x2500"))).toBe(false);
    expect(radiatorProducts.some((p) => p.id === "cordivari-karin-vx-verticale-1000")).toBe(false);
    // Rosy Picture, Pro/Frame/Baden (ventilati) e Kelly 5010 non fanno parte del catalogo idronico.
    expect(radiatorProducts.some((p) => /rosy-picture|rosy-pro|frame-pro|baden|kelly/.test(p.id))).toBe(false);
  });

  it("ogni nuova variante risolve nello snapshot; foto locali con hash verificato", () => {
    for (const c of radiatorCatalogs.slice(2))
      for (const p of c.products) {
        expect(radiatorProductAtVersion(p.id, c.version)).toEqual(p);
        expect(p.exponentMethod).toBe("manufacturer");
        const photo = p.productPhoto!;
        const digest = createHash("sha256")
          .update(readFileSync(`public${photo.localPath}`))
          .digest("hex");
        expect(digest).toBe(photo.sha256);
      }
  });

  it("foto ufficiali anche per famiglie storiche senza mutare gli snapshot", () => {
    for (const p of radiatorProducts.slice(0, 154)) {
      expect(p.productPhoto).toBeUndefined();
      const photo = radiatorProductPhoto(p)!;
      expect(photo).not.toBeNull();
      expect(
        createHash("sha256")
          .update(readFileSync(`public${photo.localPath}`))
          .digest("hex"),
      ).toBe(photo.sha256);
    }
  });
});
