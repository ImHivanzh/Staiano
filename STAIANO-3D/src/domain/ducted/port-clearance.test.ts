import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { routeSegmentBody } from "./duct-bodies";
import { clearanceHint, collarClearance } from "./port-clearance";

// Parete sottile lungo x, con la faccia a y (pianta) = 0,05.
const wall = routeSegmentBody(
  "muro",
  "p",
  "parete",
  new Vector3(-2, 3, 0),
  new Vector3(2, 3, 0),
  // Per un tratto lungo x il primo lato è quello verticale.
  0.5,
  0.1,
)!;
const from = (z: number) => [new Vector3(0, 3, z), new Vector3(0, 3, z - 0.3)];

describe("collarClearance", () => {
  it("misura lo spazio davanti allo stacco e propone lo spostamento", () => {
    const found = collarClearance(from(0.12), 0.2, [wall], new Set())!;
    expect(found.freeM).toBeCloseTo(0.06, 2);
    expect(clearanceHint(found, 0.2, 145)).toContain("di almeno 14 cm");
  });
  it("tace se c'è posto o se l'ostacolo è il proprio corpo", () => {
    expect(collarClearance(from(0.5), 0.2, [wall], new Set())).toBeNull();
    expect(collarClearance(from(0.12), 0.2, [wall], new Set(["muro"]))).toBeNull();
  });
});
