import { describe, expect, it } from "vitest";
import type { WallCandidate } from "./plan-analysis";
import { addWallOpenings } from "./wall-openings";

const size = 400;

/** Foglio bianco con linee nere orizzontali o verticali di 2 px. */
function sheet(lines: [number, number, number, number][], arc?: { x: number; y: number; r: number }) {
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  const dot = (x: number, y: number) => {
    const i = (Math.round(y) * size + Math.round(x)) * 4;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
  };
  for (const [x1, y1, x2, y2] of lines)
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++)
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
        dot(x, y);
        dot(x1 === x2 ? x + 1 : x, y1 === y2 ? y + 1 : y);
      }
  if (arc)
    for (let a = 0; a <= 90; a += 0.25) {
      const t = (a * Math.PI) / 180;
      dot(arc.x + Math.cos(t) * arc.r, arc.y - Math.sin(t) * arc.r);
    }
  return pixels;
}

const wall = (id: string, x1: number, x2: number, y = 100): WallCandidate => ({
  id,
  layer: "test",
  kind: "raster-wall-region",
  start: { x: x1, y },
  end: { x: x2, y },
  thicknessUnits: 10,
  confidence: 0.9,
  reason: "test",
});

describe("addWallOpenings a doppia linea", () => {
  it("ricuce i tronconi quando le facce continuano nel varco", () => {
    const pixels = sheet([
      [20, 95, 380, 95],
      [20, 105, 380, 105],
    ]);
    const { walls, openings } = addWallOpenings(
      [wall("a", 20, 150), wall("b", 230, 380)],
      pixels,
      size,
      size,
    );
    expect(openings).toHaveLength(0);
    expect(walls).toHaveLength(1);
    expect(walls[0].start.x).toBeCloseTo(20, 0);
    expect(walls[0].end.x).toBeCloseTo(380, 0);
  });

  it("misura la porta fra gli stipiti, non fra i capi dei tronconi", () => {
    const pixels = sheet(
      [
        [20, 95, 160, 95],
        [20, 105, 160, 105],
        [220, 95, 380, 95],
        [220, 105, 380, 105],
        [160, 95, 160, 105],
        [220, 95, 220, 105],
        [220, 45, 220, 95],
      ],
      { x: 220, y: 95, r: 60 },
    );
    const { openings } = addWallOpenings(
      [wall("a", 20, 140), wall("b", 240, 380)],
      pixels,
      size,
      size,
    );
    expect(openings).toHaveLength(1);
    const xs = [openings[0].start.x, openings[0].end.x].sort((a, b) => a - b);
    expect(xs[0]).toBeGreaterThan(156);
    expect(xs[1]).toBeLessThan(224);
  });
});
