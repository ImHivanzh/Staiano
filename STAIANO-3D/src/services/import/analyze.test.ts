import { describe, expect, it } from "vitest";
import { recognitionArea } from "./analyze";
import type { WallCandidate } from "@/domain/geometry/plan-analysis";

function wall(
  start: [number, number],
  end: [number, number],
  layer = "Muri riconosciuti",
): WallCandidate {
  return {
    id: `${start}-${end}`,
    layer,
    kind: "raster-axis",
    start: { x: start[0], y: start[1] },
    end: { x: end[0], y: end[1] },
    thicknessUnits: 8,
    confidence: 0.7,
    reason: "",
  };
}

describe("area di riconoscimento AI", () => {
  it("ritaglia il foglio attorno ai muri più lunghi", () => {
    const walls = [
      wall([400, 200], [1200, 200]),
      wall([1200, 200], [1200, 900]),
      wall([1200, 900], [400, 900]),
      wall([400, 900], [400, 200]),
      wall([400, 500], [1200, 500]),
      wall([600, 200], [600, 900]),
      wall([800, 200], [800, 900]),
      wall([1000, 200], [1000, 900]),
    ];
    expect(recognitionArea(walls, 2000, 1500)).toEqual({
      x: 320,
      y: 120,
      width: 960,
      height: 860,
    });
  });
  it("usa anche i contorni da verificare quando i muri principali sono pochi", () => {
    const walls = [
      wall([400, 200], [1200, 200], "Contorni da verificare"),
      wall([1200, 200], [1200, 900], "Contorni da verificare"),
      wall([1200, 900], [400, 900], "Contorni da verificare"),
      wall([400, 900], [400, 200], "Contorni da verificare"),
    ];
    expect(recognitionArea(walls, 2000, 1500)).not.toBeNull();
  });
  it("non ritaglia quando i muri coprono quasi tutto il foglio", () => {
    const walls = [
      wall([20, 20], [1980, 20]),
      wall([1980, 20], [1980, 1480]),
      wall([1980, 1480], [20, 1480]),
      wall([20, 1480], [20, 20]),
    ];
    expect(recognitionArea(walls, 2000, 1500)).toBeNull();
  });
});
