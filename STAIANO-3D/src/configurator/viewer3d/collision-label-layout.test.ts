import { describe, expect, it } from "vitest";
import { stackCollisionLabels } from "./collision-label-layout";

describe("stackCollisionLabels", () => {
  it("lascia invariate le etichette lontane", () => {
    expect(
      stackCollisionLabels(
        [
          { x: 10, y: 10, width: 100, height: 40 },
          { x: 300, y: 200, width: 100, height: 40 },
        ],
        800,
        600,
      ),
    ).toEqual([
      { x: 10, y: 10 },
      { x: 300, y: 200 },
    ]);
  });

  it("impila in verticale le etichette quasi coincidenti (cluster)", () => {
    const out = stackCollisionLabels(
      [
        { x: 100, y: 100, width: 200, height: 50 },
        { x: 105, y: 102, width: 200, height: 50 },
        { x: 98, y: 99, width: 200, height: 50 },
      ],
      800,
      600,
    );
    // ordine di piazzamento per y crescente: terza, prima, seconda
    expect(out[2]).toEqual({ x: 98, y: 99 });
    expect(out[0]).toEqual({ x: 100, y: 99 + 50 + 6 });
    expect(out[1]).toEqual({ x: 105, y: 99 + 50 + 6 + 50 + 6 });
  });

  it("se la pila esce dal basso prova sopra l'ancoraggio", () => {
    const out = stackCollisionLabels(
      [
        { x: 10, y: 520, width: 100, height: 50 },
        { x: 12, y: 522, width: 100, height: 50 },
      ],
      800,
      600,
    );
    expect(out[0]).toEqual({ x: 10, y: 520 });
    expect(out[1].y).toBeLessThan(out[0].y);
    expect(out[1].y + 50).toBeLessThanOrEqual(out[0].y);
  });

  it("clampa x dentro il viewport", () => {
    const out = stackCollisionLabels(
      [{ x: 900, y: 10, width: 200, height: 40 }],
      800,
      600,
    );
    expect(out[0].x).toBe(600);
  });
});
