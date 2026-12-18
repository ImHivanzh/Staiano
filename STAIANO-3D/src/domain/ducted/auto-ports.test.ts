import { describe, expect, it } from "vitest";
import { bestSides, crossingPairs, optimizeOrder, portCost } from "./auto-ports";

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

it("lo stacco girato verso la bocchetta costa meno di quello opposto", () => {
  const mouth = { x: 0, y: 0, elevationM: 2 };
  const end = { x: 2, y: 0.5, elevationM: 2 };
  const toward = portCost({ mouth, dir: { x: 1, y: 0 } }, end).cost;
  const sideways = portCost({ mouth, dir: { x: 0, y: 1 } }, end).cost;
  const away = portCost({ mouth, dir: { x: -1, y: 0 } }, end).cost;
  expect(toward).toBeLessThan(sideways);
  expect(sideways).toBeLessThan(away);
});

it("gira ogni stacco verso la sua bocchetta, e lascia stare guadagni minimi", () => {
  // Stacco 0 con la bocchetta a sinistra, stacco 1 a destra: il fronte costa un'inversione.
  const want = ["left", "right"];
  const cost = (sides: readonly string[]) => sides.reduce((sum, side, i) => sum + (side === want[i] ? 1 : side === "front" ? 2 : 3), 0);
  expect(bestSides(["front", "front"], cost)).toEqual(["left", "right"]);
  expect(bestSides(["front", "front"], (sides) => (sides[0] === "left" ? 0.95 : 1))).toBeNull();
});
