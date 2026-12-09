import { expect, it } from "vitest";
import {
  DEFAULT_SEASONAL_ASSUMPTIONS,
  type Project,
} from "@/schemas/project";
import { addRectangle, createProject } from "../project";
import { estimateSeasonal, type SeasonalAssumptions } from "./estimate";
import { heatPumpCatalog } from "../catalogs/heat-pumps";

const assumptions: SeasonalAssumptions = {
  energyPriceEuroPerKwh: 0.3,
  heatingEquivalentHours: 1000,
  coolingEquivalentHours: 500,
  heatingLoadFactor: 0.5,
  coolingLoadFactor: 0.4,
  fallbackCop: 3.2,
  fallbackEer: 3.0,
};

function fixture(): Project {
  let project = createProject("Consumi");
  for (const [index, name] of ["Sala", "Camera", "Studio"].entries())
    project = addRectangle(project, project.floors[0].id, {
      width: 4,
      length: 3,
      height: 2.7,
      name,
      origin: { x: index * 6, y: 0 },
    });
  const [r1, r2, r3] = project.rooms;
  // Impianto 1 (radiatori, stanza 1 e 3) — primo in ordine array.
  // Impianto 2 (split, stanza 1 e 2): la stanza 1 è coperta due volte.
  // Impianto 3 (fan-coil con PdC, stanza 2) — qui la 2 è già coperta dal 2,
  // quindi sta in coda: per il test PdC si usa un quarto impianto dedicato.
  project.installations = [
    { id: "inst-rad", name: "Radiatori", type: "radiator", roomIds: [r1.id, r3.id] },
    { id: "inst-split", name: "Split", type: "split", roomIds: [r1.id, r2.id] },
  ];
  return project;
}

it("radiatori senza generatore: solo termico, elettrico non determinabile", () => {
  const project = fixture();
  const [r1, , r3] = project.rooms;
  const estimate = estimateSeasonal(project, assumptions);
  const radiator = estimate.installations.find(
    (i) => i.installationId === "inst-rad",
  )!;
  expect(radiator.roomIds.sort()).toEqual([r1.id, r3.id].sort());
  const expectedKw = (r1.designLoadW + r3.designLoadW) / 1000;
  expect(radiator.thermalHeatingKwh).toBeCloseTo(expectedKw * 1000 * 0.5);
  expect(radiator.thermalCoolingKwh).toBeCloseTo(expectedKw * 500 * 0.4);
  expect(radiator.electricTotalKwh).toBeNull();
  expect(radiator.costEuro).toBeNull();
  expect(radiator.efficiencyNote).toContain("non determinabile");
});

it("la stanza coperta da due impianti è conteggiata una volta sola", () => {
  const project = fixture();
  const estimate = estimateSeasonal(project, assumptions);
  const split = estimate.installations.find(
    (i) => i.installationId === "inst-split",
  )!;
  const [, r2] = project.rooms;
  // Sala (r1) va al primo impianto che la copre: i radiatori.
  expect(split.roomIds).toEqual([r2.id]);
  const totalKw = project.rooms.reduce((n, r) => n + r.designLoadW, 0) / 1000;
  expect(estimate.totals.designLoadKw).toBeCloseTo(totalKw);
});

it("split senza dati di catalogo usa COP/EER di riserva e il costo è kWh × prezzo", () => {
  const project = fixture();
  const estimate = estimateSeasonal(project, assumptions);
  const split = estimate.installations.find(
    (i) => i.installationId === "inst-split",
  )!;
  expect(split.cop).toBe(assumptions.fallbackCop);
  expect(split.eer).toBe(assumptions.fallbackEer);
  expect(split.electricHeatingKwh).toBeCloseTo(
    split.thermalHeatingKwh / assumptions.fallbackCop,
  );
  expect(split.costEuro).toBeCloseTo(
    split.electricTotalKwh! * assumptions.energyPriceEuroPerKwh,
  );
});

it("fallback COP/EER non validi (0, NaN) non dividono mai: si usa il default di schema", () => {
  const project = fixture();
  // Input diretto al dominio, fuori schema: la UI non li lascerebbe passare.
  const broken: SeasonalAssumptions = {
    ...assumptions,
    fallbackCop: 0,
    fallbackEer: Number.NaN,
  };
  const estimate = estimateSeasonal(project, broken);
  const split = estimate.installations.find(
    (i) => i.installationId === "inst-split",
  )!;
  expect(split.cop).toBe(DEFAULT_SEASONAL_ASSUMPTIONS.fallbackCop);
  expect(split.eer).toBe(DEFAULT_SEASONAL_ASSUMPTIONS.fallbackEer);
  expect(split.electricHeatingKwh).toBeCloseTo(
    split.thermalHeatingKwh / DEFAULT_SEASONAL_ASSUMPTIONS.fallbackCop,
  );
  expect(Number.isFinite(split.electricTotalKwh)).toBe(true);
});

it("pompa di calore: COP/EER reali dal punto operativo selezionato", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  const productId = "chaffoteaux-arianext-lite-35-m-r32";
  // Punto 1 (45 °C): COP 3,74 ed EER 3,4 pubblicati (hydronic.test.ts).
  project.installations = [
    {
      id: "inst-pdc",
      name: "Fan-coil con PdC",
      type: "fanCoil",
      roomIds: [r2.id],
    },
  ];
  project.hydronicSystems = [
    {
      id: "hydro-1",
      installationId: "inst-pdc",
      name: "PdC",
      productId,
      catalogVersion: heatPumpCatalog.version,
      roomIds: [r2.id],
      fanCoilIds: [],
      operatingPointIndex: 1,
      outdoorUnit: {
        id: "hp-out",
        floorId: project.floors[0].id,
        position: { x: 0, y: 0 },
        rotation: 0,
        widthMm: 1016,
        heightMm: 756,
        depthMm: 383,
        elevationM: 0,
        locked: false,
      },
    },
  ];
  const estimate = estimateSeasonal(project, assumptions);
  const pdc = estimate.installations[0];
  expect(pdc.cop).toBe(3.74);
  expect(pdc.eer).toBe(3.4);
  expect(pdc.electricHeatingKwh).toBeCloseTo(
    pdc.thermalHeatingKwh / 3.74,
  );
  expect(pdc.electricCoolingKwh).toBeCloseTo(pdc.thermalCoolingKwh / 3.4);
  expect(pdc.costEuro).toBeCloseTo(
    pdc.electricTotalKwh! * assumptions.energyPriceEuroPerKwh,
  );
  expect(estimate.totals.electricComplete).toBe(true);
  expect(estimate.notes.join(" ")).toContain("approssimato");
});
