import { describe, expect, it } from "vitest";
import type { Wall } from "@/schemas/project";
import { wallJointExtensionM } from "./wall-runs";

const wall = (
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
  thickness: number,
): Wall =>
  ({
    id,
    floorId: "f",
    start,
    end,
    thickness,
    type: "INTERNO",
    locked: false,
    height: null,
  }) as Wall;

describe("spessore del muro e lunghezza alla giunzione", () => {
  it("allunga di mezzo spessore del vicino, non del proprio", () => {
    const thick = wall("a", { x: 0, y: 0 }, { x: 3, y: 0 }, 0.5);
    const thin = wall("b", { x: 3, y: 0 }, { x: 3, y: 2 }, 0.1);
    const walls = [thick, thin];
    expect(wallJointExtensionM(thick, walls, thick.start)).toBe(0);
    expect(wallJointExtensionM(thick, walls, thick.end)).toBeCloseTo(0.05, 6);
    expect(wallJointExtensionM(thin, walls, thin.start)).toBeCloseTo(0.25, 6);
  });
});
