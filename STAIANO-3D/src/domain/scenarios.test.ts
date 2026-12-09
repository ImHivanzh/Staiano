import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { addRectangle, createProject } from "./project";
import {
  assignInstallationScenario,
  createScenario,
  deleteScenario,
  renameScenario,
  resolveDossierScenarioId,
  scenarioProject,
  setFinalScenario,
} from "./scenarios";
import { createInstallation } from "./installations";
import { useProjectStore } from "@/stores/project-store";

const cast = <T,>(value: unknown): T => value as T;

function fixture(): Project {
  let project = createProject("Scenari");
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Sala",
  });
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Camera",
    origin: { x: 8, y: 0 },
  });
  const [r1, r2] = project.rooms;
  const floorId = project.floors[0].id;
  project.scenarios = [
    { id: "scen-a", label: "Scenario A" },
    { id: "scen-b", label: "Scenario B" },
  ];
  project.installations = [
    {
      id: "inst-rad-a",
      scenarioId: "scen-a",
      name: "Radiatori A",
      type: "radiator",
      roomIds: [r1.id],
    },
    {
      id: "inst-rad-b",
      scenarioId: "scen-b",
      name: "Radiatori B",
      type: "radiator",
      roomIds: [r1.id],
    },
    {
      id: "inst-legacy",
      name: "Split legacy",
      type: "split",
      roomIds: [r2.id],
    },
    {
      id: "inst-duct-b",
      scenarioId: "scen-b",
      name: "Canalizzato B",
      type: "ducted",
      roomIds: [r2.id],
    },
  ];
  const placement = (id: string, roomId: string, extra: object = {}) => ({
    id,
    roomId,
    floorId,
    wallId: null,
    position: { x: 1, y: 1 },
    rotation: 0,
    widthMm: 600,
    heightMm: 600,
    depthMm: 100,
    productId: "prod",
    catalogVersion: "v1",
    locked: false,
    ...extra,
  });
  project.radiators = [
    cast({
      ...placement("rad-a", r1.id, { installationId: "inst-rad-a" }),
      elements: 5,
      outputW: 1000,
      deltaTK: 50,
      family: "VIP",
      manufacturer: "Global",
    }),
    cast({
      ...placement("rad-b", r1.id, { installationId: "inst-rad-b" }),
      elements: 5,
      outputW: 1000,
      deltaTK: 50,
      family: "VIP",
      manufacturer: "Global",
    }),
    cast({
      ...placement("rad-senza-impianto", r1.id),
      elements: 5,
      outputW: 1000,
      deltaTK: 50,
      family: "VIP",
      manufacturer: "Global",
    }),
  ];
  project.hvacSystems = [
    cast({
      id: "split-legacy",
      type: "split",
      installationId: "inst-legacy",
      manufacturer: "Daikin",
      productId: "split-1",
      roomIds: [r2.id],
      capacityW: 3000,
      airflowM3h: null,
      catalogVersion: "v1",
      indoorUnits: [placement("ind-1", r2.id)],
      outdoorUnit: null,
      compatibilityStatus: "verified",
      linearPlan: null,
    }),
    cast({
      id: "duct-b",
      type: "ducted",
      installationId: "inst-duct-b",
      manufacturer: "Daikin",
      productId: "duct-1",
      roomIds: [r2.id],
      capacityW: 5000,
      airflowM3h: 1000,
      catalogVersion: "v1",
      indoorUnits: [placement("ind-2", r2.id)],
      outdoorUnit: null,
      compatibilityStatus: "verified",
      linearPlan: null,
    }),
  ];
  project.airTerminals = [
    cast({
      ...placement("term-b", r2.id),
      use: "supply",
      requiredAirflowM3h: 100,
      availableAirflowM3h: 100,
      noiseDbA: null,
      theoreticalLengthM: null,
      family: "EGA",
      depthMm: null,
      systemId: "duct-b",
      mounting: "ceiling",
      shape: "unknown",
      elevationM: null,
      operatingPointIndex: null,
      noiseUpperBoundDbA: null,
      noiseLabel: "",
      pressureDropPa: null,
      throwM: null,
      openingMm: null,
      pointIndex: null,
      unitIndex: null,
      legacyUnverified: false,
      decisionOrigin: "calculated",
      style: "",
      color: "",
      finish: "",
      productCode: "",
      plenumId: null,
    }),
    cast({
      ...placement("term-libero", r2.id),
      use: "supply",
      requiredAirflowM3h: 100,
      availableAirflowM3h: 100,
      noiseDbA: null,
      theoreticalLengthM: null,
      family: "EGA",
      depthMm: null,
      systemId: null,
      mounting: "ceiling",
      shape: "unknown",
      elevationM: null,
      operatingPointIndex: null,
      noiseUpperBoundDbA: null,
      noiseLabel: "",
      pressureDropPa: null,
      throwM: null,
      openingMm: null,
      pointIndex: null,
      unitIndex: null,
      legacyUnverified: false,
      decisionOrigin: "calculated",
      style: "",
      color: "",
      finish: "",
      productCode: "",
      plenumId: null,
    }),
  ];
  project.hydronicSystems = [
    cast({
      id: "hydro-b",
      name: "PdC B",
      productId: "hp-1",
      catalogVersion: "v1",
      roomIds: [r1.id],
      fanCoilIds: [],
      terminalIds: ["rad-b"],
      operatingPointIndex: 0,
      outdoorUnit: placement("hp-out-b", r1.id),
    }),
    cast({
      id: "hydro-vuoto",
      name: "PdC senza terminali",
      productId: "hp-1",
      catalogVersion: "v1",
      roomIds: [r2.id],
      fanCoilIds: [],
      terminalIds: [],
      operatingPointIndex: 0,
      outdoorUnit: placement("hp-out-v", r2.id),
    }),
  ];
  project.plenums = [
    cast({ id: "pl-b", systemId: "duct-b", floorId, position: { x: 1, y: 1 } }),
    cast({ id: "pl-null", systemId: null, floorId, position: { x: 2, y: 2 } }),
  ];
  project.ducts = [
    cast({ id: "duct-1", systemId: "duct-b", plenumId: "pl-b" }),
  ];
  project.equipmentDrafts = [
    cast({
      id: "draft-b",
      scenarioId: "scen-b",
      roomId: r1.id,
      floorId,
      position: { x: 1, y: 1 },
      type: "radiator",
    }),
    cast({
      id: "draft-legacy",
      roomId: r1.id,
      floorId,
      position: { x: 1, y: 1 },
      type: "split",
    }),
  ];
  project.ductedDrafts = [
    cast({
      id: "ddraft-b",
      scenarioId: "scen-b",
      installationId: "inst-legacy",
      roomId: r2.id,
      floorId,
      position: { x: 1, y: 1 },
      kind: "terminal",
      use: "supply",
    }),
  ];
  return project;
}

it("filtra per tipo tenendo gli impianti legacy sempre visibili", () => {
  const project = fixture();
  const viewA = scenarioProject(project, "scen-a");
  expect(viewA.installations.map((i) => i.id)).toEqual([
    "inst-rad-a",
    "inst-legacy",
  ]);
  expect(viewA.radiators.map((d) => d.id)).toEqual([
    "rad-a",
    "rad-senza-impianto",
  ]);
  expect(viewA.hvacSystems.map((s) => s.id)).toEqual(["split-legacy"]);
  expect(viewA.airTerminals.map((t) => t.id)).toEqual(["term-libero"]);
  // Hydronic senza installationId: tenuto solo se un terminalId è visibile;
  // con terminalIds vuoti resta visibile (legacy).
  expect(viewA.hydronicSystems?.map((s) => s.id)).toEqual(["hydro-vuoto"]);
  expect(viewA.plenums.map((p) => p.id)).toEqual(["pl-null"]);
  expect(viewA.ducts).toEqual([]);
  expect(viewA.equipmentDrafts?.map((d) => d.id)).toEqual(["draft-legacy"]);
  // Draft canalizzato dello scenario B ma su impianto legacy tenuto: visibile.
  expect(viewA.ductedDrafts?.map((d) => d.id)).toEqual(["ddraft-b"]);

  const viewB = scenarioProject(project, "scen-b");
  expect(viewB.radiators.map((d) => d.id)).toEqual([
    "rad-b",
    "rad-senza-impianto",
  ]);
  expect(viewB.hvacSystems.map((s) => s.id)).toEqual([
    "split-legacy",
    "duct-b",
  ]);
  expect(viewB.hydronicSystems?.map((s) => s.id).sort()).toEqual([
    "hydro-b",
    "hydro-vuoto",
  ]);
  expect(viewB.plenums.map((p) => p.id).sort()).toEqual(["pl-b", "pl-null"]);
  expect(viewB.ducts?.map((d) => d.id)).toEqual(["duct-1"]);
});

it("sistema idronico agganciato solo via fanCoilId segue lo scenario del fan-coil", () => {
  const project = fixture();
  const [r1] = project.rooms;
  const floorId = project.floors[0].id;
  const fanCoil = (
    id: string,
    installationId: string,
  ): NonNullable<Project["fanCoils"]>[number] =>
    cast({
      id,
      installationId,
      roomId: r1.id,
      floorId,
      wallId: null,
      position: { x: 1, y: 1 },
      rotation: 0,
      widthMm: 600,
      heightMm: 600,
      depthMm: 200,
      productId: "fc-1",
      catalogVersion: "v1",
      locked: false,
      mounting: "wall",
      elevationM: 2,
      operatingPointIndex: 0,
    });
  project.fanCoils = [
    fanCoil("fc-a", "inst-rad-a"),
    fanCoil("fc-b", "inst-rad-b"),
  ];
  const placement = (id: string, roomId: string) => ({
    id,
    roomId,
    floorId,
    position: { x: 1, y: 1 },
    rotation: 0,
    widthMm: 600,
    heightMm: 600,
    depthMm: 100,
    elevationM: 0,
    locked: false,
  });
  project.hydronicSystems = [
    ...project.hydronicSystems!,
    cast({
      id: "hydro-fc-a",
      name: "PdC solo fan-coil A",
      productId: "hp-1",
      catalogVersion: "v1",
      roomIds: [r1.id],
      fanCoilIds: ["fc-a"],
      terminalIds: [],
      operatingPointIndex: 0,
      outdoorUnit: placement("hp-out-fca", r1.id),
    }),
    cast({
      id: "hydro-fc-b",
      name: "PdC solo fan-coil B",
      productId: "hp-1",
      catalogVersion: "v1",
      roomIds: [r1.id],
      fanCoilIds: ["fc-b"],
      terminalIds: [],
      operatingPointIndex: 0,
      outdoorUnit: placement("hp-out-fcb", r1.id),
    }),
    cast({
      id: "hydro-legacy",
      name: "PdC aggancio non risolvibile",
      productId: "hp-1",
      catalogVersion: "v1",
      roomIds: [r1.id],
      fanCoilIds: ["fc-inesistente"],
      terminalIds: [],
      operatingPointIndex: 0,
      outdoorUnit: placement("hp-out-leg", r1.id),
    }),
  ];
  const viewA = scenarioProject(project, "scen-a");
  const idsA = viewA.hydronicSystems?.map((s) => s.id) ?? [];
  expect(idsA).toContain("hydro-fc-a");
  expect(idsA).not.toContain("hydro-fc-b");
  // Nessun aggancio risolvibile: sistema legacy, tenuto in ogni scenario.
  expect(idsA).toContain("hydro-legacy");
  const viewB = scenarioProject(project, "scen-b");
  const idsB = viewB.hydronicSystems?.map((s) => s.id) ?? [];
  expect(idsB).toContain("hydro-fc-b");
  expect(idsB).not.toContain("hydro-fc-a");
  expect(idsB).toContain("hydro-legacy");
});

it("ricalcola systemType dai soli impianti tenuti", () => {
  const project = fixture();
  const [r1, r2] = project.rooms;
  const viewA = scenarioProject(project, "scen-a");
  expect(viewA.rooms.find((r) => r.id === r1.id)?.systemType).toBe("radiator");
  expect(viewA.rooms.find((r) => r.id === r2.id)?.systemType).toBe("split");
  const viewB = scenarioProject(project, "scen-b");
  // In B la stanza ha sia lo split legacy (tenuto) sia il canalizzato B:
  // il pattern removeInstallation prende il primo hvac che la copre.
  expect(viewB.rooms.find((r) => r.id === r2.id)?.systemType).toBe("split");
});

it("non muta mai l'originale e null/ignoto restituisce lo stesso progetto", () => {
  const project = fixture();
  const snapshot = JSON.stringify(project);
  scenarioProject(project, "scen-a");
  scenarioProject(project, "scen-b");
  expect(JSON.stringify(project)).toBe(snapshot);
  expect(scenarioProject(project, null)).toBe(project);
  expect(scenarioProject(project, "non-esiste")).toBe(project);
});

it("crea, rinomina, assegna e cancella scenari senza toccare gli impianti", () => {
  let project = fixture();
  project = createScenario(project, "Scenario C");
  expect(project.scenarios).toHaveLength(3);
  const createdId = project.scenarios.at(-1)!.id;
  project = renameScenario(project, createdId, "Alternativa");
  expect(project.scenarios.at(-1)?.label).toBe("Alternativa");

  project = assignInstallationScenario(project, "inst-legacy", "scen-a");
  expect(
    project.installations.find((i) => i.id === "inst-legacy")?.scenarioId,
  ).toBe("scen-a");
  project = assignInstallationScenario(project, "inst-legacy", null);
  expect(
    project.installations.find((i) => i.id === "inst-legacy"),
  ).not.toHaveProperty("scenarioId");

  project = { ...project, activeScenarioId: "scen-a" };
  const afterDelete = deleteScenario(project, "scen-a");
  expect(afterDelete.scenarios.map((s) => s.id)).not.toContain("scen-a");
  expect(afterDelete.activeScenarioId).toBeNull();
  expect(
    afterDelete.installations.find((i) => i.id === "inst-rad-a"),
  ).not.toHaveProperty("scenarioId");
  // Gli impianti restano nel progetto completo, diventano legacy.
  expect(afterDelete.installations.map((i) => i.id)).toContain("inst-rad-a");
  expect(afterDelete.installations).toHaveLength(project.installations.length);
});

it("gli impianti creati con scenario attivo lo ereditano, quelli esistenti no", () => {
  const base = fixture();
  const roomId = base.rooms[0].id;
  const active = { ...base, activeScenarioId: "scen-a" };
  const created = createInstallation(active, "radiator", roomId);
  expect(created.installations.at(-1)?.scenarioId).toBe("scen-a");
  const plain = createInstallation(base, "radiator", roomId);
  expect(plain.installations.at(-1)).not.toHaveProperty("scenarioId");
  // Nessuna riassegnazione degli impianti preesistenti.
  expect(
    created.installations.find((i) => i.id === "inst-rad-b")?.scenarioId,
  ).toBe("scen-b");
});

it("un commit con scenario attivo non perde gli impianti dell'altro scenario", () => {
  const base = fixture();
  base.radiators = [];
  base.hvacSystems = [];
  base.airTerminals = [];
  base.hydronicSystems = [];
  base.plenums = [];
  base.ducts = [];
  base.equipmentDrafts = [];
  base.ductedDrafts = [];
  base.heatPumpDrafts = [];
  const active = { ...base, activeScenarioId: "scen-a" };
  const store = useProjectStore;
  store.getState().loadStored(active);
  store.getState().commit((p) => ({ ...p, name: "Rinominato" }));
  const after = store.getState().project!;
  expect(after.name).toBe("Rinominato");
  expect(after.activeScenarioId).toBe("scen-a");
  expect(after.installations.map((i) => i.id)).toEqual(
    expect.arrayContaining(["inst-rad-a", "inst-rad-b", "inst-legacy"]),
  );
});

it("marca e toglie lo scenario finale, in modo idempotente", () => {
  const base = fixture();
  const marked = setFinalScenario(base, "scen-b");
  expect(marked.finalScenarioId).toBe("scen-b");
  expect(setFinalScenario(marked, "scen-b").finalScenarioId).toBe("scen-b");
  const cleared = setFinalScenario(marked, null);
  expect(cleared.finalScenarioId).toBeNull();
  expect(setFinalScenario(cleared, null).finalScenarioId).toBeNull();
  expect(base.finalScenarioId).toBeNull();
  expect(() => setFinalScenario(base, "non-esiste")).toThrow(/Scenario/);
});

it("resolveDossierScenarioId: override > finale > attivo > completo", () => {
  const base = fixture();
  const withFinalAndActive: Project = {
    ...base,
    activeScenarioId: "scen-a",
    finalScenarioId: "scen-b",
  };
  expect(resolveDossierScenarioId(withFinalAndActive)).toBe("scen-b");
  expect(resolveDossierScenarioId(withFinalAndActive, undefined)).toBe(
    "scen-b",
  );
  expect(resolveDossierScenarioId(withFinalAndActive, "scen-a")).toBe(
    "scen-a",
  );
  expect(resolveDossierScenarioId(withFinalAndActive, null)).toBeNull();
  expect(() =>
    resolveDossierScenarioId(withFinalAndActive, "non-esiste"),
  ).toThrow(/Scenario/);
  expect(
    resolveDossierScenarioId({ ...base, activeScenarioId: "scen-a" }),
  ).toBe("scen-a");
  expect(resolveDossierScenarioId(base)).toBeNull();
  expect(resolveDossierScenarioId(base, undefined)).toBeNull();
});

it("deleteScenario azzera anche il finale se lo elimina", () => {
  const base = fixture();
  const project: Project = {
    ...base,
    activeScenarioId: "scen-a",
    finalScenarioId: "scen-b",
  };
  const after = deleteScenario(project, "scen-b");
  expect(after.finalScenarioId).toBeNull();
  expect(after.activeScenarioId).toBe("scen-a");
  expect(after.scenarios.map((s) => s.id)).not.toContain("scen-b");
});
