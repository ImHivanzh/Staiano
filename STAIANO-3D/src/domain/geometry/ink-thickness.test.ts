import { expect, it } from "vitest";
import { measureInkThickness } from "./ink-thickness";

function image(
  width: number,
  height: number,
  draw: (x: number, y: number) => boolean,
) {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (draw(x, y))
        pixels.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
  return pixels;
}

it("misura lo spessore di un muro pieno anche con l'asse spostato di 2 px", () => {
  const pixels = image(400, 300, (_, y) => y >= 40 && y < 52);
  expect(
    measureInkThickness(pixels, 400, 300, { x: 10, y: 48 }, { x: 190, y: 48 }),
  ).toBe(12);
});

it("ignora il varco di una porta", () => {
  const pixels = image(
    200,
    100,
    (x, y) => y >= 40 && y < 50 && (x < 80 || x > 110),
  );
  expect(
    measureInkThickness(pixels, 200, 100, { x: 10, y: 45 }, { x: 190, y: 45 }),
  ).toBe(10);
});

it("lascia stare le linee sottili: la misura resta a chi legge le due facce", () => {
  const pixels = image(200, 100, (_, y) => y === 40 || y === 41);
  expect(
    measureInkThickness(pixels, 200, 100, { x: 10, y: 40 }, { x: 190, y: 40 }),
  ).toBeNull();
});

it("non misura dove non c'è inchiostro", () => {
  expect(
    measureInkThickness(
      image(200, 100, () => false),
      200,
      100,
      { x: 10, y: 40 },
      { x: 190, y: 40 },
    ),
  ).toBeNull();
});
