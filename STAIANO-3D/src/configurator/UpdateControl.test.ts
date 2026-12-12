import { expect, it } from "vitest";
import { updateAvailable, versionLabel } from "./UpdateControl";

it("segnala l'aggiornamento solo con build diverse e note", () => {
  expect(updateAvailable("a", "b")).toBe(true);
  expect(updateAvailable("a", "a")).toBe(false);
  expect(updateAvailable("a", null)).toBe(false);
  expect(updateAvailable("development", "b")).toBe(false);
  expect(updateAvailable("a", "development")).toBe(false);
});

it("mostra in testata solo numeri: versione package.json e data del commit", () => {
  expect(versionLabel("0.1.0", "12/12/2026")).toBe("v0.1.0 · 12/12/2026");
  expect(versionLabel("v1.2.3", "")).toBe("v1.2.3");
});
