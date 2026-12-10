import { expect, it } from "vitest";
import { contoTermicoCardState } from "./SeasonalEstimates";

const scenario = (id: string) => ({
  id,
  label: id.toUpperCase(),
});

it("F4: scenari presenti ma nessuno attivo → placeholder (nessuna somma A+B)", () => {
  expect(
    contoTermicoCardState({
      scenarios: [scenario("a"), scenario("b")],
      activeScenarioId: null,
    }),
  ).toEqual({ kind: "placeholder" });
  expect(
    contoTermicoCardState({
      scenarios: [scenario("a")],
      activeScenarioId: "inesistente",
    }),
  ).toEqual({ kind: "placeholder" });
});

it("F4: scenario attivo risolvibile → estimate su quello scenario", () => {
  expect(
    contoTermicoCardState({
      scenarios: [scenario("a"), scenario("b")],
      activeScenarioId: "b",
    }),
  ).toEqual({ kind: "estimate", scenarioId: "b" });
});

it("F4: nessun scenario → estimate sul progetto intero", () => {
  expect(
    contoTermicoCardState({ scenarios: [], activeScenarioId: null }),
  ).toEqual({ kind: "estimate", scenarioId: null });
});
