import { expect, it } from "vitest";
import { flipFloatRows } from "./photo-oidn";

it("ribalta le righe RGBA dal buffer WebGL all'ordine di OIDN e ritorno", () => {
  // Due righe da due pixel: la prima riga del buffer WebGL è il basso.
  const bottomUp = new Float32Array([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
  ]);
  const topDown = flipFloatRows(bottomUp, 2, 2);
  expect([...topDown]).toEqual([
    9, 10, 11, 12, 13, 14, 15, 16, 1, 2, 3, 4, 5, 6, 7, 8,
  ]);
  expect([...flipFloatRows(topDown, 2, 2)]).toEqual([...bottomUp]);
});
