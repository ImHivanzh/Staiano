import { expect, it } from "vitest";
import { updateAvailable } from "./UpdateControl";

it("segnala l'aggiornamento solo con build diverse e note", () => {
  expect(updateAvailable("a", "b")).toBe(true);
  expect(updateAvailable("a", "a")).toBe(false);
  expect(updateAvailable("a", null)).toBe(false);
  expect(updateAvailable("development", "b")).toBe(false);
  expect(updateAvailable("a", "development")).toBe(false);
});
