import { expect, it } from "vitest";
import { MIN_TRACE_SCALE, traceScale } from "./photo-scale";

it("traccia 1:1 quello che il canvas mostra, senza ingrandire la fotografia", () => {
  expect(traceScale(1280, 720)).toBe(1);
  expect(traceScale(1920, 1080)).toBe(1);
  expect(traceScale(2000, 2000)).toBe(1);
});

it("scende solo quando il canvas supera il tetto di pixel", () => {
  expect(traceScale(3000, 2000)).toBeCloseTo(Math.sqrt(4 / 6), 5);
  expect(traceScale(4000, 2000)).toBeCloseTo(Math.SQRT1_2, 5);
});

it("non scende sotto il limite utile, nemmeno su un canvas vuoto", () => {
  expect(traceScale(5000, 4000)).toBe(MIN_TRACE_SCALE);
  expect(traceScale(16000, 9000)).toBe(MIN_TRACE_SCALE);
  expect(traceScale(0, 0)).toBe(1);
});
