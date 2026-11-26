import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import {
  quoteLineFor,
  withoutQuoteLine,
  withQuoteLine,
} from "./lines";

it("salva, aggiorna e rimuove la quotazione di una riga", () => {
  const project = guidedProjectFixture();
  const quoted = withQuoteLine(project, "air:1", {
    description: "BOCCHETTA PROVA",
    unitPriceCents: 12345,
  });
  expect(quoteLineFor(quoted, "air:1")).toMatchObject({
    description: "BOCCHETTA PROVA",
    unitPriceCents: 12345,
  });
  const updated = withQuoteLine(quoted, "air:1", { unitPriceCents: 10000 });
  expect(quoteLineFor(updated, "air:1")?.description).toBe("BOCCHETTA PROVA");
  expect(quoteLineFor(updated, "air:1")?.unitPriceCents).toBe(10000);
  const cleared = withQuoteLine(updated, "air:1", {
    description: "  ",
    unitPriceCents: undefined,
  });
  expect(quoteLineFor(cleared, "air:1")).toBeUndefined();
  expect(withoutQuoteLine(quoted, "air:1").quoteLines).toEqual([]);
  // Una voce senza prezzo resta un prezzo nullo esplicito, non un listino.
  expect(
    quoteLineFor(
      withQuoteLine(project, "air:1", { unitPriceCents: null }),
      "air:1",
    )?.unitPriceCents,
  ).toBeNull();
});
