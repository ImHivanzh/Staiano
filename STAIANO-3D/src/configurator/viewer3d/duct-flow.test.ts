import { expect, it } from "vitest";
import { flowPhase } from "./duct-flow";

it("la fase della ripresa va dalla bocchetta alla macchina", () => {
  const rate = 0.1;
  const supply = (t: number) => flowPhase(t, rate, 0, 6);
  const returning = (t: number) => flowPhase(t, rate, 0, 6, true);
  // Mandata: il percorso va macchina→bocchetta, la fase cresce nel tempo.
  expect(supply(0)).toBe(0);
  expect(supply(2)).toBeCloseTo(0.2);
  // Ripresa: stesso percorso, verso opposto, dalla bocchetta verso la macchina.
  expect(returning(0)).toBe(1);
  expect(returning(2)).toBeCloseTo(0.8);
  expect(returning(2)).toBeLessThan(returning(0));
});
