import { expect, it } from "vitest";
import { compactTerminalDescription } from "./article-description";

it("descrive la bocchetta lineare per i gestionali: modello, serie, feritoie, lunghezza", () => {
  expect(
    compactTerminalDescription({
      familyCode: "EDLS",
      use: "supply",
      modelCode: "EDLSB20-FB",
      slotCount: 1,
      slotWidthMm: 20,
      lengthMm: 2000,
    }),
  ).toBe("ECOCLIMA EDLSB20-FB BOCCHETTA DI MANDATA FER.1 20MM L.2000");
  expect(
    compactTerminalDescription({
      familyCode: "EDLS",
      use: "return",
      modelCode: "EDLS10-FA",
      slotCount: 1,
      slotWidthMm: 20,
      lengthMm: 1000,
    }),
  ).toBe("ECOCLIMA EDLS10-FA BOCCHETTA DI RIPRESA FER.1 20MM L.1000");
});

it("usa griglia e diffusore per le altre famiglie, senza modello inventato", () => {
  expect(
    compactTerminalDescription({
      familyCode: "EGA6",
      use: "return",
      widthMm: 300,
      heightMm: 400,
    }),
  ).toBe("ECOCLIMA EGA6 GRIGLIA DI RIPRESA 300X400MM");
  expect(
    compactTerminalDescription({
      familyCode: "EDSC-C",
      use: "supply",
      modelCode: "EDSC-C",
      diameterMm: 160,
    }),
  ).toBe("ECOCLIMA EDSC-C DIFFUSORE DI MANDATA Ø160MM");
});
