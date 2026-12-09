import { expect, it } from "vitest";
import { httpsUrlSchema, sourceMetadataSchema } from "./radiator-schema";
import { airTerminalFamilySchema } from "./air-terminal-schema";
import { airTerminalCatalog } from "./air-terminals";

it("le URL sorgente accettano solo https", () => {
  expect(httpsUrlSchema.safeParse("https://example.com/x.pdf").success).toBe(
    true,
  );
  expect(httpsUrlSchema.safeParse("http://example.com/x.pdf").success).toBe(
    false,
  );
  expect(
    httpsUrlSchema.safeParse("javascript:alert(1)").success,
  ).toBe(false);
});

it("i metadati sorgente rifiutano http nella sourceUrl", () => {
  const source = airTerminalCatalog.families[0].sourceMetadata;
  expect(sourceMetadataSchema.safeParse(source).success).toBe(true);
  expect(
    sourceMetadataSchema.safeParse({
      ...source,
      sourceUrl: "http://example.com/x.pdf",
    }).success,
  ).toBe(false);
});

it("l'immagine terminale e solo un path same-origin /catalog/", () => {
  const family = airTerminalCatalog.families[0];
  expect(
    airTerminalFamilySchema.safeParse({ ...family, image: null }).success,
  ).toBe(true);
  expect(
    airTerminalFamilySchema.safeParse({
      ...family,
      image: "/catalog/edls.png",
    }).success,
  ).toBe(true);
  expect(
    airTerminalFamilySchema.safeParse({
      ...family,
      image: "https://example.com/edls.png",
    }).success,
  ).toBe(false);
});
