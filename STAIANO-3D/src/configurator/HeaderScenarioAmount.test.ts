import { expect, it } from "vitest";
import { headerAmountState } from "./HeaderScenarioAmount";
import { createProject } from "@/domain/project";
import type { ContoTermicoMachineEstimate } from "@/domain/contotermico/estimate";

const scenario = (id: string) => ({ id, label: id.toUpperCase() });

const estimate = (totalEuro: number, generators = 1) => ({
  generators: Array.from(
    { length: generators },
    () => ({}) as unknown as ContoTermicoMachineEstimate,
  ),
  totalEuro,
});

// Contratto della funzione pura: con activeScenarioId null (o inesistente) resta placeholder,
// anche se via UI la normalizzazione scenari non lo rende più raggiungibile.
it("scenari presenti ma nessuno attivo → placeholder (anche con stima passata)", () => {
  expect(
    headerAmountState(
      { scenarios: [scenario("a"), scenario("b")], activeScenarioId: null },
      estimate(9999),
    ),
  ).toEqual({ kind: "placeholder", euro: null });
  expect(
    headerAmountState(
      { scenarios: [scenario("a")], activeScenarioId: "inesistente" },
      null,
    ),
  ).toEqual({ kind: "placeholder", euro: null });
});

it("nessun generatore → noGenerators", () => {
  expect(
    headerAmountState(
      { scenarios: [], activeScenarioId: null, comune: "Roma" },
      estimate(0, 0),
    ),
  ).toEqual({ kind: "noGenerators", euro: null });
  expect(
    headerAmountState(createProject("Nuovo progetto", 1, [], { comune: "Roma" }), null),
  ).toEqual({
    kind: "noGenerators",
    euro: null,
  });
});

it("generatori presenti ma nessuno eligible (totalEuro 0) → noneEligible", () => {
  expect(
    headerAmountState(
      { scenarios: [], activeScenarioId: null, comune: "Roma" },
      estimate(0, 2),
    ),
  ).toEqual({ kind: "noneEligible", euro: null });
});

it("stima disponibile → amount con totale", () => {
  expect(
    headerAmountState(
      { scenarios: [], activeScenarioId: null, comune: "Roma" },
      estimate(12345, 1),
    ),
  ).toEqual({ kind: "amount", euro: 12345 });
  expect(
    headerAmountState(
      {
        scenarios: [scenario("a"), scenario("b")],
        activeScenarioId: "b",
        comune: "Roma",
      },
      estimate(6789, 3),
    ),
  ).toEqual({ kind: "amount", euro: 6789 });
});

it("comune non impostato → noComune (niente importo anche con stima positiva)", () => {
  expect(
    headerAmountState(
      { scenarios: [], activeScenarioId: null },
      estimate(12345, 1),
    ),
  ).toEqual({ kind: "noComune", euro: null });
  expect(
    headerAmountState(
      { scenarios: [], activeScenarioId: null, comune: "   " },
      estimate(12345, 1),
    ),
  ).toEqual({ kind: "noComune", euro: null });
  expect(
    headerAmountState(
      { scenarios: [], activeScenarioId: null, comune: "Roma" },
      estimate(0, 2),
    ),
  ).toEqual({ kind: "noneEligible", euro: null });
  // noComune precede noGenerators: senza comune nè stima nè generatori.
  expect(
    headerAmountState({ scenarios: [], activeScenarioId: null }, null),
  ).toEqual({ kind: "noComune", euro: null });
  expect(
    headerAmountState(
      { scenarios: [], activeScenarioId: null },
      estimate(0, 0),
    ),
  ).toEqual({ kind: "noComune", euro: null });
});
