import { expect, it } from "vitest";
import {
  MAX_PHOTO_PIXELS,
  PHOTO_LONG_EDGE,
  photoRenderScale,
} from "./photo-scale";

it("ingrandisce la traccia fino al lato lungo della fotografia", () => {
  expect(photoRenderScale(1280, 720)).toBe(2);
  expect(photoRenderScale(1920, 1080)).toBeCloseTo(4 / 3, 5);
});

it("scende sotto 1:1 solo se il canvas da solo supera la memoria", () => {
  expect(photoRenderScale(3840, 2160)).toBeCloseTo(2 / 3, 5);
  expect(photoRenderScale(1920, 1080)).toBeGreaterThan(1);
});

it("su un canvas minuscolo si ferma a quattro volte, non a 2560", () => {
  expect(photoRenderScale(500, 400)).toBe(4);
  expect(photoRenderScale(640, 360)).toBe(4);
});

it("resta dentro il tetto di memoria e non ingrandisce un canvas minuscolo", () => {
  for (const [w, h] of [
    [6000, 4000],
    [2000, 2000],
    [1, 1],
    [0, 0],
  ]) {
    const scale = photoRenderScale(w, h);
    expect(scale).toBeLessThanOrEqual(4);
    expect(Math.round(w * h * scale * scale)).toBeLessThanOrEqual(
      MAX_PHOTO_PIXELS,
    );
  }
});

it("il lato lungo tracciato è quello della fotografia", () => {
  const scale = photoRenderScale(1280, 720);
  expect(Math.floor(1280 * scale)).toBe(PHOTO_LONG_EDGE);
});
