import { expect, it } from "vitest";
import {
  DEFAULT_SEASONAL_ASSUMPTIONS,
  type Project,
} from "@/schemas/project";
import { addRectangle, createProject } from "../project";
import { estimateSeasonal, type SeasonalAssumptions } from "./estimate";
import { heatPumpCatalog } from "../catalogs/heat-pumps";
import { splitCatalog } from "../catalogs/splits";
import { fanCoilCatalog } from "../catalogs/fan-coils";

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

it("pavimento radiante con PdC collegata: termico/elettrico/costo dal ramo PdC", () => {
  const project = fixture();
  const [r1] = project.rooms;
  const productId = "chaffoteaux-arianext-lite-35-m-r32";
  const product = heatPumpCatalog.products.find((p) => p.id === productId)!;
  project.installations = [
    {
      id: "inst-floor",
      name: "Pavimento radiante",
      type: "floorHeating",
      roomIds: [r1.id],
    },
  ];
  project.floorHeatingSystems = [
    { id: "fh-1", installationId: "inst-floor", roomId: r1.id },
  ];
  project.hydronicSystems = [
    {
      id: "hydro-floor",
      installationId: "inst-floor",
      name: "PdC",
      productId,
      catalogVersion: heatPumpCatalog.version,
      roomIds: [r1.id],
      fanCoilIds: [],
      operatingPointIndex: 1,
      outdoorUnit: {
        id: "hp-out-floor",
        floorId: project.floors[0].id,
        position: { x: 0, y: 0 },
        rotation: 0,
        widthMm: product.widthMm,
        heightMm: product.heightMm,
        depthMm: product.depthMm,
        elevationM: 0,
        locked: false,
      },
    },
  ];
  const estimate = estimateSeasonal(project, assumptions);
  const floor = estimate.installations.find(
    (i) => i.installationId === "inst-floor",
  )!;
  expect(floor.roomIds).toEqual([r1.id]);
  expect(floor.designLoadW).toBe(r1.designLoadW);
  expect(floor.thermalHeatingKwh).toBeGreaterThan(0);
  expect(floor.cop).toBe(product.seasonal?.scopMediumTempW55);
  expect(floor.electricHeatingKwh).toBeCloseTo(
    floor.thermalHeatingKwh / floor.cop!,
  );
  expect(floor.electricTotalKwh).not.toBeNull();
  expect(floor.costEuro).toBeCloseTo(
    floor.electricTotalKwh! * assumptions.energyPriceEuroPerKwh,
  );
});

it("pavimento radiante senza generatore: solo termico, elettrico null", () => {
  const project = fixture();
  const [r1] = project.rooms;
  project.installations = [
    {
      id: "inst-floor",
      name: "Pavimento radiante",
      type: "floorHeating",
      roomIds: [r1.id],
    },
  ];
  project.floorHeatingSystems = [
    { id: "fh-1", installationId: "inst-floor", roomId: r1.id },
  ];
  project.hydronicSystems = [];
  const estimate = estimateSeasonal(project, assumptions);
  const floor = estimate.installations.find(
    (i) => i.installationId === "inst-floor",
  )!;
  expect(floor.roomIds).toEqual([r1.id]);
  expect(floor.thermalHeatingKwh).toBeGreaterThan(0);
  expect(floor.electricHeatingKwh).toBeNull();
  expect(floor.electricTotalKwh).toBeNull();
  expect(floor.costEuro).toBeNull();
  expect(floor.efficiencyNote).toContain("non determinabile");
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

it("pompa di calore: SCOP stagionale W55 da seasonal (non COP puntuale), EER dal punto", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  const productId = "chaffoteaux-arianext-lite-35-m-r32";
  // Punto 1 (45 °C): COP 3,74 al punto, ma seasonal ora ha lo SCOP W55 da GSE
  // (3,43): l'elettrico di riscaldamento usa lo SCOP stagionale, non il COP.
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
  const product = heatPumpCatalog.products.find((p) => p.id === productId)!;
  expect(product.seasonal?.scopMediumTempW55).toBe(3.43);
  expect(pdc.cop).toBe(product.seasonal?.scopMediumTempW55);
  expect(pdc.eer).toBe(3.4);
  expect(pdc.electricHeatingKwh).toBeCloseTo(
    pdc.thermalHeatingKwh / 3.43,
  );
  expect(pdc.efficiencySource).toContain("SCOP stagionale (W55)");
  expect(pdc.electricCoolingKwh).toBeCloseTo(pdc.thermalCoolingKwh / 3.4);
  expect(pdc.costEuro).toBeCloseTo(
    pdc.electricTotalKwh! * assumptions.energyPriceEuroPerKwh,
  );
  expect(estimate.totals.electricComplete).toBe(true);
  expect(estimate.notes.join(" ")).toContain("approssimato");
});

it("pompa di calore Chaffoteaux W35: elettrico da SCOP seasonal dichiarato, efficiencySource lo dichiara", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  const productId = "chaffoteaux-arianext-lite-35-m-r32";
  const product = heatPumpCatalog.products.find((p) => p.id === productId)!;
  // seasonal popolato da GSE in integrazione CT: SCOP W35 4,89 (punto 0 a 35 °C
  // ha COP puntuale 5,1: vince lo SCOP seasonal, non il COP né il fallback).
  expect(product.seasonal?.scopLowTempW35).toBe(4.89);
  expect(product.operatingPoints[0].cop).toBe(5.1);
  project.installations = [
    {
      id: "inst-pdc-w35",
      name: "Fan-coil con PdC",
      type: "fanCoil",
      roomIds: [r2.id],
    },
  ];
  project.hydronicSystems = [
    {
      id: "hydro-w35",
      installationId: "inst-pdc-w35",
      name: "PdC",
      productId,
      catalogVersion: heatPumpCatalog.version,
      roomIds: [r2.id],
      fanCoilIds: [],
      operatingPointIndex: 0,
      outdoorUnit: {
        id: "hp-out-w35",
        floorId: project.floors[0].id,
        position: { x: 0, y: 0 },
        rotation: 0,
        widthMm: product.widthMm,
        heightMm: product.heightMm,
        depthMm: product.depthMm,
        elevationM: 0,
        locked: false,
      },
    },
  ];
  const estimate = estimateSeasonal(project, assumptions);
  const pdc = estimate.installations[0];
  expect(pdc.cop).toBe(product.seasonal?.scopLowTempW35);
  expect(pdc.electricHeatingKwh).toBeCloseTo(
    pdc.thermalHeatingKwh / product.seasonal!.scopLowTempW35!,
  );
  expect(pdc.efficiencySource).toContain("SCOP stagionale (W35)");
  expect(pdc.efficiencySource).not.toContain("COP al punto operativo");
  expect(estimate.totals.electricComplete).toBe(true);
});

function splitSystem(
  project: Project,
  roomId: string,
  comboId: string,
  manufacturer: string,
): Project["hvacSystems"][number] {
  return {
    id: "sys-split-1",
    type: "split",
    installationId: "inst-split-real",
    manufacturer,
    productId: comboId,
    roomIds: [roomId],
    capacityW: null,
    airflowM3h: null,
    catalogVersion: splitCatalog.version,
    indoorUnits: [],
    outdoorUnit: null,
    compatibilityStatus: "verified",
    linearPlan: null,
  };
}

it("split combo con SCOP/SEER di catalogo: elettrico = termico/SCOP", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  const combo = splitCatalog.combinations.find(
    (c) => c.id === "daikin-mono-20",
  )!;
  expect(combo.scop).not.toBeNull();
  expect(combo.seer).not.toBeNull();
  project.installations = [
    { id: "inst-split-real", name: "Split reale", type: "split", roomIds: [r2.id] },
  ];
  project.hvacSystems = [
    splitSystem(project, r2.id, combo.id, combo.manufacturer),
  ];
  const estimate = estimateSeasonal(project, assumptions);
  const split = estimate.installations[0];
  expect(split.cop).toBe(combo.scop);
  expect(split.eer).toBe(combo.seer);
  expect(split.electricHeatingKwh).toBeCloseTo(
    split.thermalHeatingKwh / combo.scop!,
  );
  expect(split.electricCoolingKwh).toBeCloseTo(
    split.thermalCoolingKwh / combo.seer!,
  );
  expect(split.efficiencySource).toContain("SCOP");
  expect(split.efficiencySource).toContain("combo");
});

it("Mitsubishi MXZ multi: nessun valore per-combo, efficienze outdoor di serie via join", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  const combo = splitCatalog.combinations.find(
    (c) =>
      c.manufacturer === "Mitsubishi Electric" &&
      c.mode === "multi" &&
      c.outdoorModel === "MXZ-2F33VF4",
  )!;
  // Premessa dati: la combo multi non ha campi energetici propri.
  expect(combo.scop).toBeNull();
  expect(combo.cop).toBeNull();
  const outdoor = splitCatalog.outdoorUnits.find(
    (u) => u.manufacturer === "Mitsubishi Electric" && u.model === combo.outdoorModel,
  )!;
  expect(outdoor.energyConfidence).toBe("series");
  expect(outdoor.scop).not.toBeNull();
  project.installations = [
    { id: "inst-split-real", name: "Multi MXZ", type: "split", roomIds: [r2.id] },
  ];
  project.hvacSystems = [
    splitSystem(project, r2.id, combo.id, combo.manufacturer),
  ];
  const estimate = estimateSeasonal(project, assumptions);
  const split = estimate.installations[0];
  expect(split.cop).toBe(outdoor.scop);
  expect(split.eer).toBe(outdoor.seer);
  expect(split.electricHeatingKwh).toBeCloseTo(
    split.thermalHeatingKwh / outdoor.scop!,
  );
  expect(split.efficiencySource).toContain("outdoor di serie");
});

it("fan-coil senza PdC: solo ventilazione da inputW a velocità max", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  const product = fanCoilCatalog.products.find(
    (p) => p.id === "innova-airleaf-sl-200-2t",
  )!;
  const maxPoint = product.operatingPoints.reduce((best, point) =>
    (point.airflowM3h ?? -1) > (best.airflowM3h ?? -1) ? point : best,
  );
  expect(maxPoint.inputW).not.toBeNull();
  project.installations = [
    { id: "inst-fc", name: "Fan-coil", type: "fanCoil", roomIds: [r2.id] },
  ];
  project.fanCoils = [
    {
      id: "fc-1",
      installationId: "inst-fc",
      roomId: r2.id,
      floorId: project.floors[0].id,
      wallId: null,
      mounting: "wall",
      position: { x: 0, y: 0 },
      rotation: 0,
      widthMm: product.widthMm,
      heightMm: product.heightMm,
      depthMm: product.depthMm,
      elevationM: 1,
      productId: product.id,
      catalogVersion: fanCoilCatalog.version,
      operatingPointIndex: 0,
      locked: false,
      controllerId: null,
      controllerBoard: null,
      panelType: null,
      coverType: null,
    },
  ];
  const estimate = estimateSeasonal(project, assumptions);
  const fc = estimate.installations[0];
  const inputKw = maxPoint.inputW! / 1000;
  expect(fc.cop).toBeNull();
  expect(fc.eer).toBeNull();
  expect(fc.electricHeatingKwh).toBeCloseTo(
    inputKw * assumptions.heatingEquivalentHours * assumptions.heatingLoadFactor,
  );
  expect(fc.electricCoolingKwh).toBeCloseTo(
    inputKw * assumptions.coolingEquivalentHours * assumptions.coolingLoadFactor,
  );
  expect(fc.electricTotalKwh).toBeCloseTo(
    fc.electricHeatingKwh! + fc.electricCoolingKwh!,
  );
  expect(fc.efficiencyNote.toLowerCase()).toContain("solo ventilazione");
  expect(fc.efficiencySource).toContain("solo ventilazione");
});

it("pompa di calore Daikin: SCOP stagionale di prodotto preferito al COP puntuale", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  const product = heatPumpCatalog.products.find(
    (p) => p.id === "daikin-altherma-3m-ebla04ev3",
  )!;
  const scopLow = product.seasonal?.scopLowTempW35!;
  expect(scopLow).toBeGreaterThan(0);
  const pointIndex = product.operatingPoints.findIndex(
    (point) => point.heatingWaterSupplyC === 35,
  );
  expect(pointIndex).toBeGreaterThanOrEqual(0);
  project.installations = [
    { id: "inst-pdc", name: "Fan-coil con PdC", type: "fanCoil", roomIds: [r2.id] },
  ];
  project.hydronicSystems = [
    {
      id: "hydro-1",
      installationId: "inst-pdc",
      name: "PdC",
      productId: product.id,
      catalogVersion: heatPumpCatalog.version,
      roomIds: [r2.id],
      fanCoilIds: [],
      operatingPointIndex: pointIndex,
      outdoorUnit: {
        id: "hp-out",
        floorId: project.floors[0].id,
        position: { x: 0, y: 0 },
        rotation: 0,
        widthMm: product.widthMm,
        heightMm: product.heightMm,
        depthMm: product.depthMm,
        elevationM: 0,
        locked: false,
      },
    },
  ];
  const estimate = estimateSeasonal(project, assumptions);
  const pdc = estimate.installations[0];
  expect(pdc.cop).toBe(scopLow);
  expect(pdc.electricHeatingKwh).toBeCloseTo(pdc.thermalHeatingKwh / scopLow);
  expect(pdc.efficiencySource).toContain("SCOP stagionale");
  expect(pdc.efficiencySource).toContain("W35");
});

it("m1: prodotto solo-ηs (Chaffoteaux Pigma Hybrid) — SCOP derivato da ηs prima del COP puntuale", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  // Arianext lite-35 ha ora seasonal completo da GSE (caso W35 sopra); il
  // Pigma Hybrid resta solo-ηs in catalogo e copre ancora la derivazione m1.
  const product = heatPumpCatalog.products.find(
    (p) => p.id === "chaffoteaux-pigma-advance-hybrid-flex-in-25-35-r32",
  )!;
  expect(product.seasonal?.scopLowTempW35 ?? null).toBeNull();
  const eta = product.seasonal?.etaLowTempPercent!;
  expect(eta).toBe(134);
  const expectedScop = ((eta + 3) * 2.5) / 100; // (134+3)×2,5/100 = 3,425
  project.installations = [
    { id: "inst-pdc", name: "Fan-coil con PdC", type: "fanCoil", roomIds: [r2.id] },
  ];
  project.hydronicSystems = [
    {
      id: "hydro-1",
      installationId: "inst-pdc",
      name: "PdC",
      productId: product.id,
      catalogVersion: heatPumpCatalog.version,
      roomIds: [r2.id],
      fanCoilIds: [],
      operatingPointIndex: 0, // 35 °C → classe bassa W35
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
  expect(pdc.cop).toBeCloseTo(expectedScop, 6);
  expect(pdc.electricHeatingKwh).toBeCloseTo(
    pdc.thermalHeatingKwh / expectedScop,
  );
  expect(pdc.efficiencySource).toContain("SCOP derivato da ηs");
});

it("F1: split con snapshot storico senza campi energetici — SCOP/SEER dal corrente annotati", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  const version = "split-53035a43d1e114cd"; // fixture realistic-home
  const current = splitCatalog.combinations.find(
    (c) => c.id === "daikin-mono-20",
  )!;
  project.installations = [
    { id: "inst-split-real", name: "Split storico", type: "split", roomIds: [r2.id] },
  ];
  project.hvacSystems = [
    {
      ...splitSystem(project, r2.id, "daikin-mono-20", current.manufacturer),
      catalogVersion: version,
    },
  ];
  const estimate = estimateSeasonal(project, assumptions);
  const split = estimate.installations[0];
  expect(split.cop).toBe(current.scop); // 5,2 dal corrente
  expect(split.eer).toBe(current.seer);
  expect(split.electricHeatingKwh).toBeCloseTo(
    split.thermalHeatingKwh / current.scop!,
  );
  expect(split.efficiencySource).toContain("catalogo corrente");
});

/* ------------------------- F3: fan-coil canalizzato ------------------------- */

function innovaFanCoil(
  project: Project,
  roomId: string,
  extra: Partial<NonNullable<Project["fanCoils"]>[number]> = {},
): NonNullable<Project["fanCoils"]>[number] {
  const product = fanCoilCatalog.products.find(
    (p) => p.id === "innova-airleaf-sl-200-2t",
  )!;
  return {
    id: "fc-1",
    roomId,
    floorId: project.floors[0].id,
    wallId: null,
    mounting: "wall",
    position: { x: 0, y: 0 },
    rotation: 0,
    widthMm: product.widthMm,
    heightMm: product.heightMm,
    depthMm: product.depthMm,
    elevationM: 1,
    productId: product.id,
    catalogVersion: fanCoilCatalog.version,
    operatingPointIndex: 0,
    locked: false,
    controllerId: null,
    controllerBoard: null,
    panelType: null,
    coverType: null,
    ...extra,
  };
}

function fanCoilAirDucted(
  project: Project,
  roomId: string,
): Project["hvacSystems"][number] {
  return {
    id: "sys-fc-air",
    type: "ducted",
    manufacturer: "Innova",
    productId: "innova-airleaf-sl-200-2t",
    roomIds: [roomId],
    capacityW: null,
    airflowM3h: null,
    catalogVersion: fanCoilCatalog.version,
    indoorUnits: [],
    outdoorUnit: null,
    compatibilityStatus: "verified",
    linearPlan: null,
    fanCoilId: "fc-1",
    dataOrigin: "fanCoil",
  };
}

it("F3: fan-coil canalizzato senza PdC — solo ventilazione inputW, cop/eer null", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  const product = fanCoilCatalog.products.find(
    (p) => p.id === "innova-airleaf-sl-200-2t",
  )!;
  const maxPoint = product.operatingPoints.reduce((best, point) =>
    (point.airflowM3h ?? -1) > (best.airflowM3h ?? -1) ? point : best,
  );
  expect(maxPoint.inputW).not.toBeNull();
  project.installations = [
    { id: "inst-dc", name: "Canalizzato da fan-coil", type: "ducted", roomIds: [r2.id] },
  ];
  project.fanCoils = [innovaFanCoil(project, r2.id)];
  project.hvacSystems = [fanCoilAirDucted(project, r2.id)];
  const estimate = estimateSeasonal(project, assumptions);
  const inst = estimate.installations[0];
  expect(inst.cop).toBeNull();
  expect(inst.eer).toBeNull();
  const inputKw = maxPoint.inputW! / 1000;
  expect(inst.electricHeatingKwh).toBeCloseTo(
    inputKw * assumptions.heatingEquivalentHours * assumptions.heatingLoadFactor,
  );
  expect(inst.electricTotalKwh).not.toBeNull();
  expect(inst.efficiencyNote.toLowerCase()).toContain("solo ventilazione");
});

it("F3: fan-coil canalizzato con PdC collegata — termico/elettrico da PdC", () => {
  const project = fixture();
  const [, r2] = project.rooms;
  const product = heatPumpCatalog.products.find(
    (p) => p.id === "daikin-altherma-3m-ebla04ev3",
  )!;
  const scopLow = product.seasonal?.scopLowTempW35!;
  const pointIndex = product.operatingPoints.findIndex(
    (point) => point.heatingWaterSupplyC === 35,
  );
  project.installations = [
    { id: "inst-dc", name: "Canalizzato da fan-coil", type: "ducted", roomIds: [r2.id] },
  ];
  project.fanCoils = [innovaFanCoil(project, r2.id)];
  project.hvacSystems = [fanCoilAirDucted(project, r2.id)];
  project.hydronicSystems = [
    {
      id: "hydro-1",
      installationId: "inst-dc",
      name: "PdC",
      productId: product.id,
      catalogVersion: heatPumpCatalog.version,
      roomIds: [r2.id],
      fanCoilIds: ["fc-1"],
      operatingPointIndex: pointIndex,
      outdoorUnit: {
        id: "hp-out",
        floorId: project.floors[0].id,
        position: { x: 0, y: 0 },
        rotation: 0,
        widthMm: product.widthMm,
        heightMm: product.heightMm,
        depthMm: product.depthMm,
        elevationM: 0,
        locked: false,
      },
    },
  ];
  const estimate = estimateSeasonal(project, assumptions);
  const inst = estimate.installations[0];
  expect(inst.cop).toBe(scopLow);
  expect(inst.electricHeatingKwh).toBeCloseTo(
    inst.thermalHeatingKwh / scopLow,
  );
  expect(inst.efficiencySource).toContain("SCOP stagionale");
});
