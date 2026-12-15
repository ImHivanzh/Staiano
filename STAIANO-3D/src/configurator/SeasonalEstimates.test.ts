import { expect, it } from "vitest";
import { contoTermicoCardState, groupByType } from "./SeasonalEstimates";
import type { SeasonalInstallationEstimate } from "@/domain/seasonal/estimate";

const row = (
  overrides: Partial<SeasonalInstallationEstimate>,
): SeasonalInstallationEstimate => ({
  installationId: "inst-1",
  name: "Impianto 1",
  type: "floorHeating",
  roomIds: ["room-1"],
  designLoadW: 1000,
  thermalHeatingKwh: 800,
  thermalCoolingKwh: 200,
  electricHeatingKwh: 250,
  electricCoolingKwh: 60,
  electricTotalKwh: 310,
  costEuro: 93,
  cop: 3.2,
  eer: 3,
  efficiencyNote: "nota",
  ...overrides,
});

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

it("groupByType (a): somma elettrico e costo di più impianti dello stesso tipo", () => {
  const groups = groupByType([
    row({ installationId: "a", electricTotalKwh: 100, costEuro: 30 }),
    row({
      installationId: "b",
      name: "Impianto 2",
      electricTotalKwh: 250,
      costEuro: 75,
    }),
    row({
      installationId: "c",
      name: "Radiatori",
      type: "radiator",
      electricTotalKwh: 50,
      costEuro: 15,
    }),
  ]);
  expect(groups).toHaveLength(2);
  const floor = groups.find((g) => g.type === "floorHeating")!;
  expect(floor.rows).toHaveLength(2);
  expect(floor.electricKwh).toBe(350);
  expect(floor.costEuro).toBe(105);
  expect(floor.electricPartial).toBe(false);
  expect(floor.costPartial).toBe(false);
  const radiator = groups.find((g) => g.type === "radiator")!;
  expect(radiator.electricKwh).toBe(50);
  expect(radiator.costEuro).toBe(15);
});

it("groupByType (b): elettrico null su riga con carico rende parziale solo l'elettrico; riga a carico zero ignorata", () => {
  const groups = groupByType([
    row({
      installationId: "a",
      electricTotalKwh: null,
      electricHeatingKwh: null,
      electricCoolingKwh: null,
      cop: null,
      costEuro: 10,
    }),
    row({ installationId: "b", electricTotalKwh: 100, costEuro: 20 }),
    row({
      installationId: "c",
      designLoadW: 0,
      electricTotalKwh: null,
      electricHeatingKwh: null,
      electricCoolingKwh: null,
      costEuro: null,
    }),
  ]);
  const [group] = groups;
  // La riga a carico >0 senza elettrico rende parziale il gruppo elettrico…
  expect(group.electricKwh).toBeNull();
  expect(group.electricPartial).toBe(true);
  // …ma il costo è presente su entrambe le righe con carico: somma piena.
  // La riga a carico zero (null/null) non contribuisce né rende parziale.
  expect(group.costEuro).toBe(30);
  expect(group.costPartial).toBe(false);
  // Gruppo di sole righe a carico zero: nessun valore, nessuna parzialità.
  const [zero] = groupByType([
    row({ designLoadW: 0, electricTotalKwh: null, costEuro: null }),
  ]);
  expect(zero.electricKwh).toBeNull();
  expect(zero.electricPartial).toBe(false);
  expect(zero.costEuro).toBeNull();
  expect(zero.costPartial).toBe(false);
});

it("groupByType (c): elettrico e costo nulli su righe con carico → gruppo parziale su entrambi", () => {
  const [group] = groupByType([
    row({
      installationId: "a",
      electricTotalKwh: null,
      electricHeatingKwh: null,
      electricCoolingKwh: null,
      costEuro: null,
    }),
    row({
      installationId: "b",
      electricTotalKwh: null,
      electricHeatingKwh: null,
      electricCoolingKwh: null,
      costEuro: null,
    }),
  ]);
  expect(group.electricKwh).toBeNull();
  expect(group.electricPartial).toBe(true);
  expect(group.costEuro).toBeNull();
  expect(group.costPartial).toBe(true);
});
