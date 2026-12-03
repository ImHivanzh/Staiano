import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { AirTerminalSolution } from "@/domain/air-terminals/size";
import {
  acousticUpperBound,
  sizeAirTerminal,
} from "@/domain/air-terminals/size";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { TerminalSolutionChoices } from "./TerminalSizeChoices";
import {
  defaultTerminalNoise,
  preferredTerminalSolution,
  terminalNoiseLevels,
} from "./TerminalSizeChoices";

const operatingPoints: object[] = [];
const variant = { id: "edsc-c-100", nominalDiameterMm: 100, operatingPoints };
const solution = (
  settingCode: string,
  noiseLabel: string,
  airflowM3h: number,
) => {
  const operatingPoint = {
    settingCode,
    noiseLabel,
    noiseDbA: Number(noiseLabel),
    airflowM3h,
  };
  operatingPoints.push(operatingPoint);
  return { variant, operatingPoint } as unknown as AirTerminalSolution;
};

const solutions = [
  solution("D0", "30", 40),
  solution("D0", "35", 55),
  solution("D3", "30", 31),
  solution("D3", "35", 42),
];

const render = (value: AirTerminalSolution) =>
  renderToStaticMarkup(
    createElement(TerminalSolutionChoices, {
      solutions,
      value,
      onChange: () => {},
      linear: false,
      circular: true,
    }),
  );

it("le portate EDSC-C sono divise per apertura, non in un elenco unico", () => {
  const html = render(solutions[0]);
  const split = html.indexOf('aria-label="Apertura D3"');
  expect(html).toContain('aria-label="Apertura D0"');
  expect(split).toBeGreaterThan(0);
  expect(html.slice(split)).toContain("42 m³/h");
  expect(html.slice(0, split)).not.toContain("42 m³/h");
});

it("in evidenza solo D0; le altre aperture stanno dentro «Altre aperture»", () => {
  const html = render(solutions[0]);
  const details = html.indexOf("<details");
  expect(details).toBeGreaterThan(0);
  expect(html.indexOf('aria-label="Apertura D0"')).toBeLessThan(details);
  expect(html.indexOf('aria-label="Apertura D3"')).toBeGreaterThan(details);
  expect(html).toContain("<summary>Altre aperture</summary>");
});

it("il punto scelto resta visibile anche se non è D0", () => {
  const html = render(solutions[2]);
  expect(html).toContain('aria-label="Apertura D3"');
  expect(html).not.toContain("<summary>Altre aperture</summary>");
});

it("il rumore predefinito è il minimo fra 32 e 39 dB(A)", () => {
  expect(terminalNoiseLevels(solutions)).toEqual([30, 35]);
  expect(defaultTerminalNoise([20, 22, 32, 37])).toBe(32);
  expect(defaultTerminalNoise([20, 22])).toBe(20);
  expect(defaultTerminalNoise([])).toBeNull();
});

it("EDSC parte da 30 dB(A) ed EDLS da 37 dB(A), il resto resta com'era", () => {
  expect(defaultTerminalNoise([20, 25, 30, 35], "EDSC-C")).toBe(30);
  expect(defaultTerminalNoise([20, 25, 30, 35], "EDSC-Q")).toBe(30);
  expect(defaultTerminalNoise([20, 30, 37], "EDLS")).toBe(37);
  expect(defaultTerminalNoise([20, 30, 37], "EGA6")).toBe(37);
  // Famiglia richiesta ma livello assente: si ricade sulla regola generale.
  expect(defaultTerminalNoise([20, 25, 35], "EDSC-C")).toBe(35);
});

it("a parità di rumore l'apertura predefinita è D0", () => {
  expect(
    preferredTerminalSolution(solutions, 30)?.operatingPoint.settingCode,
  ).toBe("D0");
  expect(
    preferredTerminalSolution(solutions, 35)?.operatingPoint.settingCode,
  ).toBe("D0");
  // Nessun D0 a 35 dB: resta il primo punto disponibile a quel livello.
  const noD0 = [solution("D2", "30", 31), solution("D3", "30", 42)];
  expect(preferredTerminalSolution(noD0, 30)).toBe(noD0[0]);
});

it("ogni misura consigliata di ripresa copre la portata al rumore mostrato", () => {
  for (const family of airTerminalCatalog.families) {
    if (!family.use.includes("return")) continue;
    for (const flow of [300, 446, 627, 900]) {
      const choices = sizeAirTerminal(flow, 1, family, "return");
      if (!choices.length) continue;
      const noise = defaultTerminalNoise(
        terminalNoiseLevels(choices),
        family.familyCode,
      );
      const recommended = preferredTerminalSolution(choices, noise)!;
      expect(
        recommended.availableAirflowPerPointM3h + 1e-7,
      ).toBeGreaterThanOrEqual(recommended.requiredAirflowPerPointM3h);
      expect(acousticUpperBound(recommended.operatingPoint)).toBe(noise);
    }
  }
});
