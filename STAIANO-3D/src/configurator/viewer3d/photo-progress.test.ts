import { expect, it } from "vitest";
import { photoProgressValue } from "./Viewer3D";

// Il ramo photoComplete con campioni frazionari sotto target (render chiuso
// a tempo) non è raggiungibile in modo deterministico dal test e2e su
// hardware veloce: qui il calcolo della barra è coperto come funzione pura.
it("photoProgressValue: piena a render completo, interi tappati al target altrimenti", () => {
  expect(photoProgressValue(92.3, 100, true)).toBe(100);
  expect(photoProgressValue(92.3, 100, false)).toBe(92);
  expect(photoProgressValue(240, 256, true)).toBe(256);
  expect(photoProgressValue(240, 256, false)).toBe(240);
  expect(photoProgressValue(300, 256, false)).toBe(256);
});
