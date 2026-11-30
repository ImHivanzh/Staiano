import { describe, expect, it } from "vitest";
import { crossingPairs, optimizeOrder } from "./auto-ports";

describe("ordine stacchi automatico", () => {
  it("trova l'ordine senza incroci", () => {
    const target = "a|c|b";
    const score = (order: readonly string[]) =>
      order.join("|") === target ? 0 : 10;
    expect(optimizeOrder(["a", "b", "c"], score)).toEqual(["a", "c", "b"]);
  });

  it("non cambia un ordine già pulito", () => {
    const score = (order: readonly string[]) =>
      order.join("|") === "a|b|c" ? 0 : 10;
    expect(optimizeOrder(["a", "b", "c"], score)).toEqual(["a", "b", "c"]);
  });

  it("conta un incrocio in pianta solo se coinvolge uno stacco del plenum", () => {
    const segments = [
      { key: "a", a: { x: 0, y: 0, elevationM: 2 }, b: { x: 1, y: 1, elevationM: 2 }, minZ: 2, maxZ: 2 },
      { key: "b", a: { x: 0, y: 1, elevationM: 2 }, b: { x: 1, y: 0, elevationM: 2 }, minZ: 2, maxZ: 2 },
      { key: "c", a: { x: 5, y: 5, elevationM: 2 }, b: { x: 6, y: 6, elevationM: 2 }, minZ: 2, maxZ: 2 },
    ];
    expect(crossingPairs(segments, new Set(["a"])).size).toBe(1);
    expect(crossingPairs(segments, new Set(["c"])).size).toBe(0);
  });
});
