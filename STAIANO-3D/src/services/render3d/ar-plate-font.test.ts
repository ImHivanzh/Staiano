import { describe, expect, it } from "vitest";
import { plateFont } from "./ar-plate-font";

// Misura finta lineare: ogni carattere largo 0,6 × il font.
const measure = (text: string, px: number) => text.length * px * 0.6;

describe("font targhetta AR", () => {
  it("nome corto: 118 px invariati", () => {
    expect(plateFont("Soggiorno", measure)).toEqual({
      px: 118,
      label: "Soggiorno",
    });
  });

  it("nome lungo 30 caratteri: font ridotto calcolato a mano", () => {
    const name = "AppartamentoBilocaleNordEst123"; // 30 caratteri
    expect(name).toHaveLength(30);
    // a 118 px: 30×118×0,6 = 2124 > 920; scala: floor(118×920/2124) = 51
    expect(plateFont(name, measure)).toEqual({ px: 51, label: name });
  });

  it("oltre il floor 28 px: tronca con ellipsis solo come ultima istanza", () => {
    const name = "x".repeat(80);
    const fit = plateFont(name, measure);
    expect(fit.px).toBe(28);
    expect(fit.label.endsWith("…")).toBe(true);
    expect(measure(fit.label, 28)).toBeLessThanOrEqual(920);
    expect(fit.label.length).toBeLessThan(name.length);
  });

  it("vuoto: ripiega su «Stanza» a 118 px", () => {
    expect(plateFont("  ", measure)).toEqual({ px: 118, label: "Stanza" });
  });
});
