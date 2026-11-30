import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { AirTerminalSolution } from "@/domain/air-terminals/size";
import { TerminalSolutionChoices } from "./TerminalSizeChoices";
import { defaultTerminalNoise, terminalNoiseLevels } from "./TerminalSizeChoices";

const operatingPoints: object[] = [];
const variant = { id: "edsc-c-100", nominalDiameterMm: 100, operatingPoints };
const solution = (settingCode: string, noiseLabel: string, airflowM3h: number) => {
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
