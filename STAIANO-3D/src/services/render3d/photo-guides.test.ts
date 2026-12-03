import { expect, it } from "vitest";
import { flipBytesRows } from "./photo-guides";

it("porta le guide RGBA dall'ordine WebGL a quello di OIDN", () => {
  // Due righe da due pixel: la prima riga del buffer WebGL è il basso.
  const bottomUp = new Uint8Array(16);
  for (let i = 0; i < 16; i++) bottomUp[i] = i;
  expect([...flipBytesRows(bottomUp, 2, 2)]).toEqual([
    8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6, 7,
  ]);
  expect([...flipBytesRows(bottomUp, 2, 2)]).not.toEqual([...bottomUp]);
});
