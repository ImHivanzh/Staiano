import { expect, it } from "vitest";
import * as THREE from "three";
import {
  foundationGeometry,
  groundDetailTexture,
  groundTexture,
} from "./site-geometry";

it("grounds the measured footprint without filling the courtyard", () => {
  const polygon = [
    { x: 2, y: 3 },
    { x: 8, y: 3 },
    { x: 8, y: 5 },
    { x: 4, y: 5 },
    { x: 4, y: 9 },
    { x: 2, y: 9 },
  ];
  const geometry = foundationGeometry(polygon);
  geometry.computeBoundingBox();
  expect(geometry.boundingBox!.min.toArray()).toEqual(
    expect.arrayContaining([2, 3]),
  );
  expect(geometry.boundingBox!.min.y).toBeCloseTo(-0.337);
  expect(geometry.boundingBox!.max.y).toBeCloseTo(-0.057);
  expect(geometry.boundingBox!.max.x).toBe(8);
  expect(geometry.boundingBox!.max.z).toBe(9);
  geometry.dispose();
  const texture = groundTexture();
  expect(texture.image.data!.length).toBe(256 * 256 * 4);
  expect([...texture.image.data!].every(Number.isFinite)).toBe(true);
  texture.dispose();
});

it("ripete il dettaglio del terreno senza cuciture e senza colori", () => {
  const detail = groundDetailTexture(64);
  const data = detail.image.data!;
  expect(data.length).toBe(128 * 128 * 4);
  expect(detail.colorSpace).toBe(THREE.NoColorSpace);
  expect(detail.wrapS).toBe(THREE.RepeatWrapping);
  expect(detail.wrapT).toBe(THREE.RepeatWrapping);
  expect(detail.repeat.toArray()).toEqual([64, 64]);
  // Altezze in scala di grigi: i tre canali coincidono e restano nel range.
  for (let i = 0; i < data.length; i += 4) {
    expect(data[i]).toBe(data[i + 1]);
    expect(data[i]).toBe(data[i + 2]);
    expect(data[i + 3]).toBe(255);
  }
  detail.dispose();
});
