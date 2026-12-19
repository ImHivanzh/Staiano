import { describe, expect, it } from "vitest";
import { luminaireById, luminaireCatalog } from "./luminaires";

describe("catalogo apparecchi FAN Europe", () => {
  const { products } = luminaireCatalog;

  it("ha articoli con id unici e la stessa fonte del PDF", () => {
    expect(products.length).toBeGreaterThan(150);
    expect(new Set(products.map((item) => item.id)).size).toBe(products.length);
    expect(
      products.every(
        (item) => item.sourceMetadata.sha256 === luminaireCatalog.sourceSha256,
      ),
    ).toBe(true);
  });

  it("flusso e potenza coerenti: efficacia tra 30 e 200 lm/W", () => {
    for (const item of products)
      expect(item.lumens / item.watts, item.code).toBeGreaterThanOrEqual(30);
    for (const item of products)
      expect(item.lumens / item.watts, item.code).toBeLessThanOrEqual(200);
  });

  it("valori noti dalla pagina 90 del catalogo (INC-SINKRO)", () => {
    expect(luminaireById("FANEU00027515")).toMatchObject({
      code: "INC-SINKRO-1X2",
      lumens: 300,
      watts: 2,
      beamDeg: 45,
      category: "recessed",
    });
    expect(luminaireById("FANEU00027516")).toMatchObject({
      lumens: 1425,
      watts: 10,
    });
  });
});
