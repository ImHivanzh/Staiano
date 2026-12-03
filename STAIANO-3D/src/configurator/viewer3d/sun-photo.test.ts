import { expect, it } from "vitest";
import {
  DEFAULT_SUN_SETTINGS,
  photoSunLight,
  solarPosition,
  type SunSettings,
} from "./sun";

const noon: SunSettings = { ...DEFAULT_SUN_SETTINGS, hour: 12, northDeg: 210 };

it("abbassa il sole tenendo l'azimuth del progetto", () => {
  const before = solarPosition(noon);
  const photo = photoSunLight(noon, 18);
  expect(photo.elevationDeg).toBeLessThan(before.elevationDeg);
  expect(photo.elevationDeg).toBeCloseTo(18, 5);
  // Stessa direzione orizzontale: il lato illuminato non cambia.
  const azimuth =
    Math.atan2(photo.direction[0], -photo.direction[2]) * (180 / Math.PI);
  const expected = (((before.azimuthDeg + noon.northDeg) % 360) + 360) % 360;
  const delta = Math.abs(((azimuth - expected + 540) % 360) - 180);
  expect(delta).toBeLessThan(0.5);
  // Un sole basso è più caldo e più debole di quello di mezzogiorno.
  expect(photo.intensity).toBeLessThan(photoSunLight(noon, 60).intensity);
});

it("non alza un sole già basso e lascia stare la notte", () => {
  const low: SunSettings = { ...noon, hour: 19.5 };
  expect(photoSunLight(low, 18).elevationDeg).toBeCloseTo(
    solarPosition(low).elevationDeg,
    5,
  );
  const night: SunSettings = { ...noon, hour: 23.5 };
  expect(photoSunLight(night, 18).elevationDeg).toBeCloseTo(
    solarPosition(night).elevationDeg,
    5,
  );
});
