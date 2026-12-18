import { describe, expect, it } from "vitest";
import type { PlanAnalysis, WallCandidate } from "./plan-analysis";
import { bridgeGaps } from "./wall-gaps";

const wall = (id: string, x0: number, y0: number, x1: number, y1: number) =>
  ({
    id,
    start: { x: x0, y: y0 },
    end: { x: x1, y: y1 },
    thicknessUnits: 10,
  }) as WallCandidate;

/** Foglio bianco 300×200 con due linee orizzontali da x=100 a x=250. */
function sheet(lines: number[]) {
  const pixels = new Uint8ClampedArray(300 * 200 * 4).fill(255);
  for (const y of lines)
    for (let x = 100; x <= 250; x++)
      pixels.fill(0, (y * 300 + x) * 4, (y * 300 + x) * 4 + 3);
  return pixels;
}

function bridge(lines: number[]) {
  const walls = [wall("a", 20, 50, 100, 50), wall("b", 250, 20, 250, 180)];
  const openings: PlanAnalysis["openings"] = [];
  bridgeGaps(walls, openings, sheet(lines), 300, 200, 40);
  return { end: walls[0].end.x, types: openings.map((o) => o.type) };
}

describe("chiusura dei varchi", () => {
  it("prolunga il muro fino a quello di fronte se c'è il vetro", () => {
    expect(bridge([47, 53])).toEqual({ end: 250, types: ["window"] });
  });
  it("lascia aperto un varco largo senza nulla di disegnato", () => {
    expect(bridge([])).toEqual({ end: 100, types: [] });
  });
});
