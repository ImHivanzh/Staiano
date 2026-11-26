import { expect, it } from "vitest";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { compactTerminalDescription } from "./article-description";

const family = (code: string) =>
  airTerminalCatalog.families.find((item) => item.familyCode === code)!;

it("descrive la bocchetta lineare per i gestionali: tipologia, serie, feritoie, lunghezza e colore", () => {
  const edls = family("EDLS");
  expect(
    compactTerminalDescription({
      familyCode: "EDLS",
      familyName: edls.name,
      use: "supply",
      modelCode: "EDLSB20-FB",
      slotCount: 1,
      slotWidthMm: 20,
      lengthMm: 2000,
      color: "RAL9016",
    }),
  ).toBe(
    "ECOCLIMA EDLSB20-FB BOCCHETTA A SCOMPARSA DI MANDATA FER.1 20MM L.2000 BIANCO RAL9016",
  );
  expect(
    compactTerminalDescription({
      familyCode: "EDLS",
      familyName: edls.name,
      use: "return",
      modelCode: "EDLS10-FA",
      slotCount: 1,
      slotWidthMm: 20,
      lengthMm: 1000,
      color: "RAL9005",
    }),
  ).toBe(
    "ECOCLIMA EDLS10-FA BOCCHETTA A SCOMPARSA DI RIPRESA FER.1 20MM L.1000 NERO RAL9005",
  );
});

it("scrive la tipologia di catalogo (a scomparsa, a maglia quadra, forellinata)", () => {
  expect(
    compactTerminalDescription({
      familyCode: "EDSC-C",
      familyName: family("EDSC-C").name,
      use: "supply",
      modelCode: "EDSC-C",
      diameterMm: 100,
      circular: true,
    }),
  ).toContain("DIFFUSORE A SCOMPARSA DI MANDATA Ø100MM");
  expect(
    compactTerminalDescription({
      familyCode: "EGQ",
      familyName: family("EGQ").name,
      use: "return",
      widthMm: 300,
      heightMm: 200,
    }),
  ).toContain("GRIGLIA A MAGLIA QUADRA DI RIPRESA 300X200MM");
  expect(
    compactTerminalDescription({
      familyCode: "EGF",
      familyName: family("EGF").name,
      use: "return",
      widthMm: 300,
      heightMm: 200,
    }),
  ).toContain("GRIGLIA FORELLINATA DI RIPRESA 300X200MM");
});

it("scrive colore e chiusura PUSH quando scelti", () => {
  expect(
    compactTerminalDescription({
      familyCode: "EGA6",
      familyName: family("EGA6").name,
      use: "return",
      modelCode: "EGA6",
      widthMm: 600,
      heightMm: 600,
      color: "RAL9005",
      push: true,
    }),
  ).toBe(
    "ECOCLIMA EGA6 GRIGLIA DI RIPRESA 600X600MM CHIUSURA PUSH NERO RAL9005",
  );
});

it("copre circolari, griglie e diffusori con le misure reali del catalogo", () => {
  for (const [code, expected] of [
    ["EDSC-C", "DIFFUSORE A SCOMPARSA DI MANDATA"],
    ["EGA6", "GRIGLIA DI MANDATA"],
    ["EGQ", "GRIGLIA A MAGLIA QUADRA DI MANDATA"],
    ["EGF", "GRIGLIA FORELLINATA DI MANDATA"],
    ["EDE1", "DIFFUSORE DI MANDATA"],
  ] as const) {
    const item = family(code).variants[0],
      text = compactTerminalDescription({
        familyCode: code,
        familyName: family(code).name,
        use: "supply",
        modelCode: code,
        widthMm: item.widthMm,
        heightMm: item.heightMm,
        diameterMm: item.nominalDiameterMm,
        circular: family(code).shape === "circle",
        color: "RAL9016",
      });
    expect(text).toContain(expected);
    expect(text).toContain("BIANCO RAL9016");
    expect(text).toBe(text.toLocaleUpperCase("it-IT"));
  }
});

