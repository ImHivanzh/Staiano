import { describe, expect, it } from "vitest";
import { nudgeRoute, shortcutRoute } from "./route-nudge";

const line = [0, 1, 2, 3, 4, 5, 6].map((x) => ({ x, y: 0, elevationM: 3 }));

describe("nudgeRoute", () => {
  it("scosta solo il tratto interno, del minimo che libera", () => {
    const fixed = nudgeRoute(line, (route) => route[3].y >= 0.03)!;
    expect(fixed[3].y).toBeCloseTo(0.04);
    expect([...fixed.slice(0, 2), ...fixed.slice(-2)]).toEqual([
      ...line.slice(0, 2),
      ...line.slice(-2),
    ]);
  });
  it("sale al massimo di 5 cm e rinuncia se nulla libera", () => {
    expect(nudgeRoute(line, (r) => r[3].elevationM > 3.06)).toBeNull();
  });
});

describe("shortcutRoute", () => {
  const detour = [
    [0, 0],
    [1, 0],
    [2, 1],
    [3, 1],
    [4, 0],
    [5, 0],
  ].map(([x, y]) => ({ x, y, elevationM: 3 }));
  it("taglia la gobba libera e tiene i raccordi", () => {
    const short = shortcutRoute(detour, () => true)!;
    expect(short.map((p) => p.x)).toEqual([0, 1, 4, 5]);
  });
  it("lascia il giro se la corda urta", () => {
    expect(shortcutRoute(detour, () => false)).toBeNull();
  });
});
