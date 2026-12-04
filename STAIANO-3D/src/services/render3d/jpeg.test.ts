import { expect, it } from "vitest";
import { flipRows } from "./jpeg";

it("porta in alto la riga che readPixels consegna per ultima", () => {
  // Due righe, un pixel ciascuna: basso = 1, alto = 2.
  const bottom = [1, 0, 0, 255];
  const top = [2, 0, 0, 255];
  expect([...flipRows(new Uint8Array([...bottom, ...top]), 1, 2)]).toEqual([
    ...top,
    ...bottom,
  ]);
});

it("lascia intatta una riga sola", () => {
  const row = new Uint8Array([9, 8, 7, 255]);
  expect([...flipRows(row, 1, 1)]).toEqual([...row]);
});
