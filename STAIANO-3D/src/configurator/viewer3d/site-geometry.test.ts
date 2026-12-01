import { expect, it } from "vitest";
import * as THREE from "three";
import type { Room } from "@/schemas/project";
import {
  brandMarkPose,
  foundationGeometry,
  GROUND_EXTENT,
  groundDetailTexture,
  groundTexture,
  STREET,
  streetBands,
  streetFadeTexture,
  streetLength,
  streetMarkTexture,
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

it("mette la casa su una strada: marciapiede, carreggiata e mezzeria", () => {
  const room = {
    geometryStatus: "closed",
    polygon: [
      { x: 0, y: 0 },
      { x: 9.2, y: 0 },
      { x: 9.2, y: 8.4 },
      { x: 0, y: 8.4 },
    ],
  } as unknown as Room;
  const bands = streetBands([room], 9.2);
  expect(bands.map((band) => band.key)).toEqual([
    "near-sidewalk",
    "road",
    "far-sidewalk",
    "mark",
  ]);
  const [near, road, far] = bands;
  // Marciapiede attaccato al prospetto, carreggiata larga STREET.roadM, mezzeria al centro.
  expect(near.z - near.depth / 2).toBeCloseTo(8.4 + STREET.gapM);
  expect(road.depth).toBe(STREET.roadM);
  expect(road.z - road.depth / 2).toBeCloseTo(near.z + near.depth / 2);
  expect(far.z - far.depth / 2).toBeCloseTo(road.z + road.depth / 2);
  expect(bands[3].z).toBeCloseTo(road.z);
  expect(bands.every((band) => band.x === 4.6)).toBe(true);
  expect(streetBands([], 9.2)).toEqual([]);
});

it("ignora le stanze aperte e limita la lunghezza della strada", () => {
  const open = {
    geometryStatus: "open",
    polygon: [
      { x: 40, y: 40 },
      { x: 60, y: 40 },
      { x: 60, y: 60 },
    ],
  } as unknown as Room;
  const closed = {
    geometryStatus: "closed",
    polygon: [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 4 },
      { x: 0, y: 4 },
    ],
  } as unknown as Room;
  const [near] = streetBands([open, closed], 6);
  expect(near.z - near.depth / 2).toBeCloseTo(4 + STREET.gapM);
  expect(near.x).toBe(3);
  expect(streetLength(6)).toBe(30);
  expect(streetLength(500)).toBe(120);
  expect(streetLength(1)).toBe(12);
});

it("appoggia il marchio a terra, sul lato destro e dentro il terreno", () => {
  for (const span of [10, 40]) {
    const pose = brandMarkPose(3, -2, span);
    const dx = Math.abs(pose.x - 3);
    const dz = Math.abs(pose.z + 2);
    // Fuori dal rettangolo del modello, sul lato destro della casa...
    expect(dx > span / 2 || dz > span / 2).toBe(true);
    expect(pose.x).toBeGreaterThan(3);
    // ...quasi alla quota del centro del modello, quindi prima della strada.
    expect(dz).toBeLessThan(span * 0.1);
    // ...e dentro il terreno (mezzo lato = 8 * span).
    expect(dx).toBeLessThan(span * GROUND_EXTENT * 0.5);
    expect(dz).toBeLessThan(span * GROUND_EXTENT * 0.5);
    expect(pose.size).toBeGreaterThanOrEqual(1.6);
    expect(pose.size).toBeLessThanOrEqual(3.2);
  }
});

it("spegne le fasce della strada ai capi e disegna i trattini", () => {
  const fade = streetFadeTexture();
  const alpha = fade.image.data!;
  // alphaMap legge il canale verde: i capi devono essere spenti.
  expect(alpha[1]).toBe(0);
  expect(alpha[alpha.length - 3]).toBe(0);
  expect(alpha[(alpha.length / 4) * 2 + 1]).toBe(255);
  fade.dispose();
  const marks = streetMarkTexture();
  const data = marks.image.data!;
  expect(marks.wrapS).toBe(THREE.RepeatWrapping);
  expect(data[3]).toBe(255);
  expect(data[data.length - 1]).toBe(0);
  marks.dispose();
});
