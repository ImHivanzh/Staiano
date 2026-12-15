import { expect, it } from "vitest";
import { projectSchema, type Project } from "@/schemas/project";
import { addRectangle, clearProjectSystems, createProject } from "./project";
import {
  assignInstallationScenario,
  createScenario,
  deleteScenario,
  normalizeScenarioCategories,
  renameScenario,
  resolveDossierScenarioId,
  scenarioProject,
  setFinalScenario,
} from "./scenarios";
import { parseProject } from "@/services/project/parse";
import { createInstallation, ensureInstallations } from "./installations";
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

it("la vista esportata in AR (scenario attivo) tiene solo impianti attivi e legacy", () => {
  // Contratto usato da Configurator per ArModes/VR/AR:
  // scenarioProject(p, p.activeScenarioId).
  const project = fixture();
  project.activeScenarioId = "scen-b";
  const view = scenarioProject(project, project.activeScenarioId);
  expect(view.installations.map((i) => i.id)).toEqual([
    "inst-rad-b",
    "inst-legacy",
    "inst-duct-b",
  ]);
  expect(view.installations.map((i) => i.scenarioId)).not.toContain("scen-a");
  expect(view.radiators.map((d) => d.id)).toEqual([
    "rad-b",
    "rad-senza-impianto",
  ]);
  expect(view.hvacSystems.map((s) => s.id)).toEqual([
    "split-legacy",
    "duct-b",
  ]);
  expect(view.ducts?.map((d) => d.id)).toEqual(["duct-1"]);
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

it("filtra le righe a pavimento radiante per scenario e ricalcola systemType", () => {
  let project = createProject("Scenari radiante");
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Sala",
  });
  const [r1] = project.rooms;
  project = {
    ...project,
    scenarios: [
      { id: "scen-a", label: "Scenario A" },
      { id: "scen-b", label: "Scenario B" },
    ],
    activeScenarioId: "scen-a",
    installations: [
      {
        id: "inst-floor-a",
        scenarioId: "scen-a",
        name: "Pavimento radiante A",
        type: "floorHeating",
        roomIds: [r1.id],
      },
    ],
    floorHeatingSystems: [
      {
        id: "fh-a",
        installationId: "inst-floor-a",
        roomId: r1.id,
        supplyTempC: 35,
        returnTempC: 30,
      },
    ],
  };
  const viewA = scenarioProject(project, "scen-a");
  expect(viewA.floorHeatingSystems.map((row) => row.id)).toEqual(["fh-a"]);
  expect(viewA.rooms.find((r) => r.id === r1.id)?.systemType).toBe(
    "floorHeating",
  );
  const viewB = scenarioProject(project, "scen-b");
  expect(viewB.floorHeatingSystems).toEqual([]);
  expect(viewB.installations).toEqual([]);
  expect(viewB.rooms.find((r) => r.id === r1.id)?.systemType).toBe("none");
  // Il filtro è solo in lettura: l'originale resta intatto.
  expect(project.floorHeatingSystems).toHaveLength(1);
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
  // «Nessuno» esplicito: null presente, distinto dal legacy assente.
  expect(
    project.installations.find((i) => i.id === "inst-legacy")?.scenarioId,
  ).toBeNull();

  project = { ...project, activeScenarioId: "scen-a" };
  const afterDelete = deleteScenario(project, "scen-a");
  expect(afterDelete.scenarios.map((s) => s.id)).not.toContain("scen-a");
  // Attivo eliminato: fallback al primo residuo, mai null con scenari>0.
  expect(afterDelete.activeScenarioId).toBe("scen-b");
  expect(
    afterDelete.installations.find((i) => i.id === "inst-rad-a")?.scenarioId,
  ).toBeNull();
  // Gli impianti restano nel progetto completo, con null esplicito
  // («sempre visibile»): la normalizzazione non li migra.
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

it("resolveDossierScenarioId: override > attivo > finale > primo, mai completo con scenari", () => {
  const base = fixture();
  const withFinalAndActive: Project = {
    ...base,
    activeScenarioId: "scen-a",
    finalScenarioId: "scen-b",
  };
  // Nuova precedenza: l'attivo vince sul finale di default.
  expect(resolveDossierScenarioId(withFinalAndActive)).toBe("scen-a");
  expect(resolveDossierScenarioId(withFinalAndActive, undefined)).toBe(
    "scen-a",
  );
  expect(resolveDossierScenarioId(withFinalAndActive, "scen-b")).toBe(
    "scen-b",
  );
  // Override null non è più «completo»: ricade sul default (attivo).
  expect(resolveDossierScenarioId(withFinalAndActive, null)).toBe("scen-a");
  expect(() =>
    resolveDossierScenarioId(withFinalAndActive, "non-esiste"),
  ).toThrow(/Scenario/);
  expect(
    resolveDossierScenarioId({ ...base, activeScenarioId: "scen-a" }),
  ).toBe("scen-a");
  // Nessun attivo: finale risolvibile, altrimenti il primo scenario.
  expect(resolveDossierScenarioId(base)).toBe("scen-a");
  expect(
    resolveDossierScenarioId({ ...base, finalScenarioId: "scen-b" }),
  ).toBe("scen-b");
  expect(
    resolveDossierScenarioId({
      ...base,
      activeScenarioId: "inesistente",
      finalScenarioId: "scen-b",
    }),
  ).toBe("scen-b");
  // Senza scenari il dossier resta sul progetto intero.
  expect(resolveDossierScenarioId({ ...base, scenarios: [] })).toBeNull();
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

it("uno scenario creato parte vuoto rispetto agli impianti preesistenti", () => {
  const base = fixture();
  const created = createScenario(base, "Nuovo");
  const nuovoId = created.scenarios.at(-1)!.id;
  // Il dominio attiva subito lo scenario creato (copre anche ProjectSettings).
  expect(created.activeScenarioId).toBe(nuovoId);

  const viewNuovo = scenarioProject(created, nuovoId);
  expect(viewNuovo.installations).toEqual([]);
  expect(viewNuovo.equipmentDrafts).toEqual([]);
  expect(viewNuovo.hvacSystems.map((s) => s.id)).not.toContain("split-legacy");

  // Completo invariato.
  expect(scenarioProject(created, null).installations.map((i) => i.id)).toContain(
    "inst-legacy",
  );
  expect(created.equipmentDrafts?.map((d) => d.id)).toContain("draft-legacy");

  // Scenario A invariato: quella assegnata ad A e quella senza scenarioId.
  const viewA = scenarioProject(created, "scen-a");
  expect(viewA.installations.map((i) => i.id)).toEqual(
    expect.arrayContaining(["inst-rad-a", "inst-legacy"]),
  );
  expect(viewA.equipmentDrafts?.map((d) => d.id)).toEqual(["draft-legacy"]);

  // L'assegnazione esplicita rende l'impianto visibile nel nuovo scenario.
  const assigned = assignInstallationScenario(created, "inst-legacy", nuovoId);
  expect(
    scenarioProject(assigned, nuovoId).installations.map((i) => i.id),
  ).toEqual(["inst-legacy"]);

  // L'eliminazione ripulisce le esclusioni di nascita.
  const afterDelete = deleteScenario(created, nuovoId);
  expect(
    afterDelete.installations.every(
      (i) => !i.scenarioExclusions?.includes(nuovoId),
    ),
  ).toBe(true);
  expect(
    afterDelete.equipmentDrafts?.every(
      (d) => !d.scenarioExclusions?.includes(nuovoId),
    ),
  ).toBe(true);
  expect(
    scenarioProject(afterDelete, "scen-a").installations.map((i) => i.id),
  ).toContain("inst-legacy");
});

it("cascata completa del nuovo scenario vuoto, con pool orfani legacy visibile", () => {
  const base = fixture();
  const [r1, r2] = base.rooms;
  const floorId = base.floors[0].id;
  const fanCoil = (
    id: string,
    installationId?: string,
  ): NonNullable<Project["fanCoils"]>[number] =>
    cast({
      id,
      ...(installationId ? { installationId } : {}),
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
  base.fanCoils = [
    fanCoil("fc-a", "inst-rad-a"),
    fanCoil("fc-b", "inst-rad-b"),
    fanCoil("fc-libero"),
  ];
  base.airTerminals = [
    ...base.airTerminals,
    cast({ ...base.airTerminals[1], id: "term-inst-legacy", installationId: "inst-legacy" }),
  ];
  base.hvacSystems = [
    ...base.hvacSystems,
    cast({
      id: "split-orfa",
      type: "split",
      manufacturer: "Daikin",
      productId: "split-1",
      roomIds: [r2.id],
      capacityW: 3000,
      airflowM3h: null,
      catalogVersion: "v1",
      indoorUnits: [],
      outdoorUnit: null,
      compatibilityStatus: "verified",
      linearPlan: null,
    }),
  ];
  base.heatPumpDrafts = [
    cast({ id: "hp-draft-legacy", floorId, position: { x: 1, y: 1 } }),
    cast({
      id: "hp-draft-b",
      scenarioId: "scen-b",
      floorId,
      position: { x: 1, y: 1 },
    }),
  ];
  base.ductedDrafts = [
    ...base.ductedDrafts!,
    cast({
      id: "ddraft-legacy",
      installationId: "inst-legacy",
      roomId: r2.id,
      floorId,
      position: { x: 1, y: 1 },
      kind: "terminal",
      use: "supply",
    }),
  ];
  const created = createScenario(base, "Nuovo");
  const nuovoId = created.scenarios.at(-1)!.id;
  const view = scenarioProject(created, nuovoId);
  expect(view.installations).toEqual([]);
  // Solo il pool orfano legacy resta visibile: agganciati tutti esclusi.
  expect(view.hvacSystems.map((s) => s.id)).toEqual(["split-orfa"]);
  expect(view.radiators.map((d) => d.id)).toEqual(["rad-senza-impianto"]);
  expect(view.fanCoils?.map((d) => d.id)).toEqual(["fc-libero"]);
  expect(view.airTerminals.map((t) => t.id)).toEqual(["term-libero"]);
  expect(view.hydronicSystems?.map((s) => s.id)).toEqual(["hydro-vuoto"]);
  expect(view.plenums.map((p) => p.id)).toEqual(["pl-null"]);
  expect(view.ducts).toEqual([]);
  expect(view.equipmentDrafts).toEqual([]);
  expect(view.heatPumpDrafts).toEqual([]);
  expect(view.ductedDrafts).toEqual([]);

  const viewA = scenarioProject(created, "scen-a");
  expect(viewA.fanCoils?.map((d) => d.id)).toEqual(
    expect.arrayContaining(["fc-a", "fc-libero"]),
  );
  expect(viewA.fanCoils?.map((d) => d.id)).not.toContain("fc-b");
  expect(viewA.airTerminals.map((t) => t.id)).toEqual(
    expect.arrayContaining(["term-inst-legacy", "term-libero"]),
  );
  expect(viewA.airTerminals.map((t) => t.id)).not.toContain("term-b");
  expect(viewA.hydronicSystems?.map((s) => s.id)).not.toContain("hydro-b");
  expect(viewA.heatPumpDrafts?.map((d) => d.id)).toEqual(["hp-draft-legacy"]);
  expect(viewA.ductedDrafts?.map((d) => d.id)).toEqual(
    expect.arrayContaining(["ddraft-b", "ddraft-legacy"]),
  );
});

it("create/assign/delete non mutano l'originale; assign null libera ovunque; impianto nuovo visibile solo nel suo scenario", () => {
  const base = fixture();
  const baseClone = structuredClone(base);
  const created = createScenario(base, "Nuovo");
  expect(base).toEqual(baseClone);
  const nuovoId = created.scenarios.at(-1)!.id;

  const createdClone = structuredClone(created);
  const freed = assignInstallationScenario(created, "inst-legacy", null);
  expect(created).toEqual(createdClone);
  const freedInst = freed.installations.find((i) => i.id === "inst-legacy")!;
  expect(freedInst.scenarioId).toBeNull();
  expect(freedInst).not.toHaveProperty("scenarioExclusions");
  for (const scenario of freed.scenarios)
    expect(
      scenarioProject(freed, scenario.id).installations.map((i) => i.id),
    ).toContain("inst-legacy");

  const deleted = deleteScenario(created, nuovoId);
  expect(created).toEqual(createdClone);
  expect(deleted.scenarios.map((s) => s.id)).not.toContain(nuovoId);

  // withExclusion: deduplica la lista sporca e non sfora mai 20.
  const dirty: Project = {
    ...base,
    installations: base.installations.map((i) =>
      i.id === "inst-legacy"
        ? { ...i, scenarioExclusions: ["scen-a", "scen-a", "scen-b"] }
        : i.id === "inst-rad-a"
          ? {
              ...i,
              scenarioExclusions: Array.from({ length: 20 }, (_, n) => `x-${n}`),
            }
          : i,
    ),
  };
  const deduped = createScenario(dirty, "Altro");
  const altroId = deduped.scenarios.at(-1)!.id;
  expect(
    deduped.installations.find((i) => i.id === "inst-legacy")
      ?.scenarioExclusions,
  ).toEqual(["scen-a", "scen-b", altroId]);
  expect(
    deduped.installations.find((i) => i.id === "inst-rad-a")
      ?.scenarioExclusions,
  ).toHaveLength(20);
  expect(
    deduped.installations
      .find((i) => i.id === "inst-rad-a")
      ?.scenarioExclusions,
  ).not.toContain(altroId);

  // Impianto creato DOPO lo scenario, con scenario attivo = nuovo.
  const active = { ...created, activeScenarioId: nuovoId };
  const withNew = createInstallation(active, "radiator", created.rooms[0].id);
  const newInst = withNew.installations.at(-1)!;
  expect(newInst.scenarioId).toBe(nuovoId);
  expect(newInst).not.toHaveProperty("scenarioExclusions");
  expect(
    scenarioProject(withNew, nuovoId).installations.map((i) => i.id),
  ).toContain(newInst.id);
  expect(
    scenarioProject(withNew, "scen-a").installations.map((i) => i.id),
  ).not.toContain(newInst.id);
  expect(
    scenarioProject(withNew, "scen-b").installations.map((i) => i.id),
  ).not.toContain(newInst.id);
});

it("il progetto da createScenario supera projectSchema; schema rifiuta duplicati e auto-esclusioni", () => {
  let project = createProject("Parse scenari");
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Sala",
  });
  const roomId = project.rooms[0].id;
  project = {
    ...project,
    scenarios: [{ id: "scen-a", label: "Scenario A" }],
    installations: [
      { id: "inst-1", name: "Impianto 1", type: "radiator", roomIds: [roomId] },
    ],
    equipmentDrafts: [
      {
        id: "draft-1",
        roomId,
        floorId: project.floors[0].id,
        position: { x: 1, y: 1 },
        type: "radiator",
      },
    ],
  };
  const created = createScenario(project, "Nuovo");
  const nuovoId = created.scenarios.at(-1)!.id;
  expect(() => projectSchema.parse(created)).not.toThrow();

  const withExclusions = (
    patch: (item: Project["installations"][number]) => Project["installations"][number],
  ): Project => ({
    ...created,
    installations: created.installations.map(patch),
  });
  expect(() =>
    projectSchema.parse(
      withExclusions((i) => ({ ...i, scenarioExclusions: [nuovoId, nuovoId] })),
    ),
  ).toThrow();
  expect(() =>
    projectSchema.parse(
      withExclusions((i) => ({
        ...i,
        scenarioId: "scen-a",
        scenarioExclusions: ["scen-a"],
      })),
    ),
  ).toThrow();

  const draftPatch = (draft: NonNullable<Project["equipmentDrafts"]>[number]): Project => ({
    ...created,
    equipmentDrafts: created.equipmentDrafts?.map(() => draft),
  });
  const baseDraft = created.equipmentDrafts![0];
  expect(() =>
    projectSchema.parse(
      draftPatch({ ...baseDraft, scenarioExclusions: [nuovoId, nuovoId] }),
    ),
  ).toThrow();
  expect(() =>
    projectSchema.parse(
      draftPatch({
        ...baseDraft,
        scenarioId: "scen-a",
        scenarioExclusions: ["scen-a"],
      }),
    ),
  ).toThrow();
});

it("prima creazione (0→1): il legacy è promosso ad Alternativa 1, il nuovo parte vuoto e attivo; la seconda non tocca la prima", () => {
  let project = createProject("Promozione");
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Sala",
  });
  const roomId = project.rooms[0].id;
  const floorId = project.floors[0].id;
  project = {
    ...project,
    scenarios: [],
    activeScenarioId: null,
    installations: [
      {
        id: "inst-legacy",
        name: "Legacy",
        type: "split",
        roomIds: [roomId],
        scenarioExclusions: ["scen-inesistente"],
      },
    ],
    equipmentDrafts: [
      {
        id: "draft-legacy",
        roomId,
        floorId,
        position: { x: 1, y: 1 },
        type: "split",
      },
    ],
    heatPumpDrafts: [
      cast({ id: "hp-legacy", floorId, position: { x: 1, y: 1 } }),
    ],
    ductedDrafts: [
      {
        id: "dd-legacy",
        installationId: "inst-legacy",
        roomId,
        floorId,
        position: { x: 1, y: 1 },
        kind: "terminal",
        use: "supply",
      },
    ],
  };
  const created = createScenario(project, "Alternativa 2");
  const [first, second] = created.scenarios;
  expect(created.scenarios.map((s) => s.label)).toEqual([
    "Alternativa 1",
    "Alternativa 2",
  ]);
  expect(created.activeScenarioId).toBe(second.id);
  const inst = created.installations[0];
  expect(inst.scenarioId).toBe(first.id);
  expect(inst.scenarioExclusions).not.toContain(first.id);
  expect(created.equipmentDrafts?.[0].scenarioId).toBe(first.id);
  expect(created.heatPumpDrafts?.[0].scenarioId).toBe(first.id);
  expect(created.ductedDrafts?.[0].scenarioId).toBe(first.id);

  const viewSecond = scenarioProject(created, second.id);
  expect(viewSecond.installations).toEqual([]);
  expect(viewSecond.equipmentDrafts).toEqual([]);
  expect(viewSecond.heatPumpDrafts).toEqual([]);
  expect(viewSecond.ductedDrafts).toEqual([]);
  const viewFirst = scenarioProject(created, first.id);
  expect(viewFirst.installations.map((i) => i.id)).toEqual(["inst-legacy"]);
  expect(viewFirst.equipmentDrafts?.map((d) => d.id)).toEqual([
    "draft-legacy",
  ]);

  // Seconda creazione (attiva Alternativa 3): le assegnazioni alla prima
  // alternativa restano intatte.
  const third = createScenario(created, "Alternativa 3");
  expect(third.scenarios).toHaveLength(3);
  expect(third.activeScenarioId).toBe(third.scenarios.at(-1)!.id);
  expect(third.installations[0].scenarioId).toBe(first.id);
  expect(third.equipmentDrafts?.[0].scenarioId).toBe(first.id);
  expect(
    scenarioProject(third, first.id).installations.map((i) => i.id),
  ).toEqual(["inst-legacy"]);
});

it("normalizeScenarioCategories al load: attivo mai null, legacy alla prima alternativa, idempotente", () => {
  const base = fixture();
  const saved: Project = {
    ...base,
    activeScenarioId: null,
    finalScenarioId: null,
    installations: base.installations.map((i) =>
      i.id === "inst-legacy"
        ? { ...i, scenarioExclusions: ["scen-a", "scen-b"] }
        : i,
    ),
  };
  const normalized = normalizeScenarioCategories(saved);
  expect(normalized.activeScenarioId).toBe("scen-a");
  const legacy = normalized.installations.find(
    (i) => i.id === "inst-legacy",
  )!;
  expect(legacy.scenarioId).toBe("scen-a");
  // Esclusione verso la prima alternativa rimossa, le altre restano.
  expect(legacy.scenarioExclusions).toEqual(["scen-b"]);
  // Assegnazioni esplicite invariate.
  expect(
    normalized.installations.find((i) => i.id === "inst-rad-b")?.scenarioId,
  ).toBe("scen-b");
  expect(
    normalized.equipmentDrafts?.find((d) => d.id === "draft-legacy")
      ?.scenarioId,
  ).toBe("scen-a");
  // Doppia applicazione: no-op sul valore.
  expect(normalizeScenarioCategories(normalized)).toEqual(normalized);
  // Attivo ignoto: finale risolvibile vince sul primo; attivo valido resta.
  expect(
    normalizeScenarioCategories({
      ...saved,
      activeScenarioId: "inesistente",
      finalScenarioId: "scen-b",
    }).activeScenarioId,
  ).toBe("scen-b");
  expect(
    normalizeScenarioCategories({ ...saved, activeScenarioId: "scen-b" })
      .activeScenarioId,
  ).toBe("scen-b");
  // Senza scenari: stesso oggetto, nessun cambiamento.
  const empty: Project = { ...saved, scenarios: [], activeScenarioId: null };
  expect(normalizeScenarioCategories(empty)).toBe(empty);
});

it("parseProject normalizza gli scenari al caricamento del file", () => {
  let project = createProject("Load scenari");
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Sala",
  });
  const roomId = project.rooms[0].id;
  project = {
    ...project,
    scenarios: [
      { id: "scen-a", label: "Alternativa 1" },
      { id: "scen-b", label: "Alternativa 2" },
    ],
    activeScenarioId: null,
    installations: [
      {
        id: "inst-1",
        name: "Impianto 1",
        type: "radiator",
        roomIds: [roomId],
        scenarioExclusions: ["scen-a"],
      },
    ],
    equipmentDrafts: [
      {
        id: "draft-1",
        roomId,
        floorId: project.floors[0].id,
        position: { x: 1, y: 1 },
        type: "radiator",
      },
    ],
  };
  const parsed = parseProject(JSON.parse(JSON.stringify(project)));
  expect(parsed.activeScenarioId).toBe("scen-a");
  expect(parsed.installations[0].scenarioId).toBe("scen-a");
  expect(parsed.installations[0]).not.toHaveProperty("scenarioExclusions");
  expect(parsed.equipmentDrafts?.[0].scenarioId).toBe("scen-a");
  // Roundtrip del normalizzato: idempotente.
  expect(parseProject(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
});

it("deleteScenario dell'attivo ricade sul primo residuo, mai null con scenari>0", () => {
  const base = fixture();
  const deletedA = deleteScenario(
    { ...base, activeScenarioId: "scen-a", finalScenarioId: null },
    "scen-a",
  );
  expect(deletedA.activeScenarioId).toBe("scen-b");
  const only = deleteScenario(deletedA, "scen-b");
  expect(only.scenarios).toEqual([]);
  expect(only.activeScenarioId).toBeNull();
});

it("percorso UI reale: hvac orfano materializzato da ensureInstallations nasce escluso dal nuovo scenario", () => {
  const base = fixture();
  const [, r2] = base.rooms;
  base.hvacSystems = [
    ...base.hvacSystems,
    cast({
      id: "split-orfa-ui",
      type: "split",
      manufacturer: "Daikin",
      productId: "split-1",
      roomIds: [r2.id],
      capacityW: 3000,
      airflowM3h: null,
      catalogVersion: "v1",
      indoorUnits: [],
      outdoorUnit: null,
      compatibilityStatus: "verified",
      linearPlan: null,
    }),
  ];
  // Il pool legacy dichiarato in scenarios.ts vale solo per agganci non
  // risolvibili: finché l'impianto materializzato non esiste, il sistema
  // orfano è tenuto in ogni scenario. Ma il percorso UI reale passa da
  // ensureInstallations, che materializza `installation-<id>` agganciandolo:
  // da lì in poi è un sistema agganciato a tutti gli effetti e, alla nascita
  // di un nuovo scenario, viene escluso come gli altri impianti.
  expect(
    scenarioProject(base, "scen-a").hvacSystems.map((s) => s.id),
  ).toContain("split-orfa-ui");

  const materialized = ensureInstallations(base);
  expect(
    materialized.hvacSystems.find((s) => s.id === "split-orfa-ui")
      ?.installationId,
  ).toBe("installation-split-orfa-ui");
  expect(materialized.installations.map((i) => i.id)).toContain(
    "installation-split-orfa-ui",
  );

  const created = createScenario(materialized, "Nuovo");
  const nuovoId = created.scenarios.at(-1)!.id;
  const viewNuovo = scenarioProject(created, nuovoId);
  expect(viewNuovo.installations.map((i) => i.id)).not.toContain(
    "installation-split-orfa-ui",
  );
  expect(viewNuovo.hvacSystems.map((s) => s.id)).not.toContain(
    "split-orfa-ui",
  );
  // Nel progetto completo il sistema materializzato resta.
  expect(scenarioProject(created, null).hvacSystems.map((s) => s.id)).toContain(
    "split-orfa-ui",
  );
});

it("null esplicito «Nessuno» resta condiviso: normalize, promozione e delete non lo migrano", () => {
  const base = fixture();
  const [r1, r2] = base.rooms;
  const withNone: Project = {
    ...base,
    installations: [
      ...base.installations,
      {
        id: "inst-nessuno",
        scenarioId: null,
        name: "Sempre visibile",
        type: "split",
        roomIds: [r2.id],
      },
    ],
    equipmentDrafts: [
      ...base.equipmentDrafts!,
      cast({
        id: "draft-nessuno",
        scenarioId: null,
        roomId: r1.id,
        floorId: base.floors[0].id,
        position: { x: 1, y: 1 },
        type: "split",
      }),
    ],
  };
  // Normalize al load: il legacy assente va ad Alternativa 1, il null no.
  const normalized = normalizeScenarioCategories(withNone);
  expect(
    normalized.installations.find((i) => i.id === "inst-nessuno")
      ?.scenarioId,
  ).toBeNull();
  expect(
    normalized.installations.find((i) => i.id === "inst-legacy")?.scenarioId,
  ).toBe("scen-a");
  expect(
    normalized.equipmentDrafts?.find((d) => d.id === "draft-nessuno")
      ?.scenarioId,
  ).toBeNull();
  // Visibile in entrambe le alternative (senza esclusioni).
  for (const id of ["scen-a", "scen-b"]) {
    expect(
      scenarioProject(normalized, id).installations.map((i) => i.id),
    ).toContain("inst-nessuno");
    expect(
      scenarioProject(normalized, id).equipmentDrafts?.map((d) => d.id),
    ).toContain("draft-nessuno");
  }
  // Delete dello scenario A: i suoi elementi diventano null esplicito e
  // una successiva normalize NON li sposta su B (senza fix: Alt1/B).
  const afterDelete = normalizeScenarioCategories(
    deleteScenario({ ...normalized, activeScenarioId: "scen-a" }, "scen-a"),
  );
  expect(afterDelete.scenarios.map((s) => s.id)).toEqual(["scen-b"]);
  expect(
    afterDelete.installations.find((i) => i.id === "inst-rad-a")?.scenarioId,
  ).toBeNull();
  expect(
    afterDelete.installations.find((i) => i.id === "inst-nessuno")
      ?.scenarioId,
  ).toBeNull();
  expect(
    scenarioProject(afterDelete, "scen-b").installations.map((i) => i.id),
  ).toContain("inst-rad-a");

  // Promozione 0→1: il null resta null, il legacy assente va ad Alt1;
  // lo schema ammette il null esplicito.
  let zero = createProject("Promozione null");
  zero = addRectangle(zero, zero.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Sala",
  });
  const zeroRoom = zero.rooms[0].id;
  const promoted = createScenario(
    {
      ...zero,
      scenarios: [],
      activeScenarioId: null,
      installations: [
        {
          id: "inst-none-zero",
          scenarioId: null,
          name: "Nessuno",
          type: "split",
          roomIds: [zeroRoom],
        },
        {
          id: "inst-legacy-zero",
          name: "Legacy",
          type: "radiator",
          roomIds: [zeroRoom],
        },
      ],
    },
    "Alternativa 2",
  );
  const [first] = promoted.scenarios;
  expect(
    promoted.installations.find((i) => i.id === "inst-none-zero")
      ?.scenarioId,
  ).toBeNull();
  expect(
    promoted.installations.find((i) => i.id === "inst-legacy-zero")
      ?.scenarioId,
  ).toBe(first.id);
  expect(() => projectSchema.parse(promoted)).not.toThrow();
});

it("clearProjectSystems con scenario attivo svuota solo quella variante, l'altra resta completa", () => {
  const base = fixture();
  const cleared = clearProjectSystems(base, "scen-a");
  const [r1, r2] = base.rooms;

  // Array esatti sul completo: impianto A rimosso, condiviso escluso con
  // null esplicito, draft legacy escluso come gli impianti.
  expect(cleared.installations.map((i) => i.id)).toEqual([
    "inst-rad-b",
    "inst-legacy",
    "inst-duct-b",
  ]);
  expect(cleared.installations.find((i) => i.id === "inst-legacy")).toMatchObject({
    scenarioId: null,
    scenarioExclusions: ["scen-a"],
  });
  expect(cleared.radiators.map((d) => d.id)).toEqual([
    "rad-b",
    "rad-senza-impianto",
  ]);
  expect(cleared.hvacSystems.map((s) => s.id)).toEqual([
    "split-legacy",
    "duct-b",
  ]);
  expect(cleared.hydronicSystems?.map((s) => s.id)).toEqual([
    "hydro-b",
    "hydro-vuoto",
  ]);
  expect(cleared.airTerminals.map((t) => t.id)).toEqual([
    "term-b",
    "term-libero",
  ]);
  expect(cleared.plenums.map((p) => p.id)).toEqual(["pl-b", "pl-null"]);
  expect(cleared.ducts?.map((d) => d.id)).toEqual(["duct-1"]);
  expect(cleared.equipmentDrafts?.map((d) => d.id)).toEqual([
    "draft-b",
    "draft-legacy",
  ]);
  expect(
    cleared.equipmentDrafts?.find((d) => d.id === "draft-legacy"),
  ).toMatchObject({ scenarioId: null, scenarioExclusions: ["scen-a"] });
  expect(cleared.ductedDrafts?.map((d) => d.id)).toEqual(["ddraft-b"]);
  // Stanze toccate ricalcolate sulle residue del completo: r1 dai radiatori
  // B, r2 dallo split condiviso superstite.
  expect(cleared.rooms.find((room) => room.id === r1.id)?.systemType).toBe(
    "radiator",
  );
  expect(cleared.rooms.find((room) => room.id === r2.id)?.systemType).toBe(
    "split",
  );

  // Le viste passano dalla normalizzazione (reload): niente resuscitazioni.
  const reloaded = normalizeScenarioCategories(cleared);
  const viewA = scenarioProject(reloaded, "scen-a");
  expect(viewA.installations).toEqual([]);
  // rad-a rimosso con il suo impianto; resta solo l'orfano legacy senza
  // aggancio (pool visibile ovunque, escluso dal contratto di clear).
  expect(viewA.radiators.map((d) => d.id)).toEqual(["rad-senza-impianto"]);
  expect(viewA.hvacSystems).toEqual([]);
  expect(viewA.airTerminals.map((t) => t.id)).toEqual(["term-libero"]);
  expect(viewA.hydronicSystems?.map((s) => s.id)).toEqual(["hydro-vuoto"]);
  expect(viewA.plenums.map((p) => p.id)).toEqual(["pl-null"]);
  expect(viewA.ducts).toEqual([]);
  expect(viewA.equipmentDrafts).toEqual([]);
  expect(viewA.ductedDrafts).toEqual([]);

  const viewB = scenarioProject(reloaded, "scen-b");
  expect(viewB.installations.map((i) => i.id)).toEqual([
    "inst-rad-b",
    "inst-legacy",
    "inst-duct-b",
  ]);
  expect(viewB.radiators.map((d) => d.id)).toEqual([
    "rad-b",
    "rad-senza-impianto",
  ]);
  expect(viewB.hvacSystems.map((s) => s.id)).toEqual([
    "split-legacy",
    "duct-b",
  ]);
  expect(viewB.airTerminals.map((t) => t.id)).toEqual([
    "term-b",
    "term-libero",
  ]);
  expect(viewB.hydronicSystems?.map((s) => s.id)).toEqual([
    "hydro-b",
    "hydro-vuoto",
  ]);
  expect(viewB.plenums.map((p) => p.id)).toEqual(["pl-b", "pl-null"]);
  expect(viewB.ducts?.map((d) => d.id)).toEqual(["duct-1"]);
  expect(viewB.equipmentDrafts?.map((d) => d.id)).toEqual([
    "draft-b",
    "draft-legacy",
  ]);
  expect(viewB.ductedDrafts?.map((d) => d.id)).toEqual(["ddraft-b"]);
});

it("clearProjectSystems con id assente/null/ignoto e scenari presenti non svuota tutto", () => {
  const base = fixture();
  const byExplicit = clearProjectSystems(base, "scen-a");
  for (const cleared of [
    clearProjectSystems(base),
    clearProjectSystems(base, null),
    clearProjectSystems(base, "scen-inesistente"),
  ]) {
    // La fixture ha attivo null: il default ricade sulla prima variante.
    expect(cleared.installations.map((i) => i.id)).toEqual(
      byExplicit.installations.map((i) => i.id),
    );
    expect(cleared.hvacSystems.map((s) => s.id)).toEqual(
      byExplicit.hvacSystems.map((s) => s.id),
    );
    expect(cleared.radiators.map((d) => d.id)).toEqual(
      byExplicit.radiators.map((d) => d.id),
    );
  }
});

it("clearProjectSystems esclude l'impianto condiviso (scenarioId null) dalla sola variante attiva", () => {
  const base = fixture();
  base.installations = base.installations.map((item) =>
    item.id === "inst-legacy" ? { ...item, scenarioId: null } : item,
  );
  const cleared = clearProjectSystems(base, "scen-a");
  expect(cleared.installations.find((i) => i.id === "inst-legacy")).toMatchObject(
    { scenarioId: null, scenarioExclusions: ["scen-a"] },
  );
  expect(cleared.installations.map((i) => i.id)).toEqual([
    "inst-rad-b",
    "inst-legacy",
    "inst-duct-b",
  ]);
  // Stesse viste esatte del caso legacy, dopo la normalizzazione da reload.
  const reloaded = normalizeScenarioCategories(cleared);
  const viewA = scenarioProject(reloaded, "scen-a");
  expect(viewA.installations).toEqual([]);
  expect(viewA.hvacSystems).toEqual([]);
  expect(viewA.radiators.map((d) => d.id)).toEqual(["rad-senza-impianto"]);
  expect(viewA.equipmentDrafts).toEqual([]);
  const viewB = scenarioProject(reloaded, "scen-b");
  expect(viewB.installations.map((i) => i.id)).toEqual([
    "inst-rad-b",
    "inst-legacy",
    "inst-duct-b",
  ]);
  expect(viewB.hvacSystems.map((s) => s.id)).toEqual([
    "split-legacy",
    "duct-b",
  ]);
  expect(viewB.radiators.map((d) => d.id)).toEqual([
    "rad-b",
    "rad-senza-impianto",
  ]);
  expect(viewB.equipmentDrafts?.map((d) => d.id)).toEqual([
    "draft-b",
    "draft-legacy",
  ]);
});

it("clearProjectSystems con un solo scenario è totale come il comportamento legacy", () => {
  const base = fixture();
  base.scenarios = [{ id: "scen-a", label: "Scenario A" }];
  base.installations = base.installations.map((item) => {
    if (item.id === "inst-rad-b") return { ...item, scenarioId: "scen-a" };
    if (item.id === "inst-duct-b") return { ...item, scenarioId: null };
    return item;
  });
  for (const draft of base.equipmentDrafts ?? [])
    draft.scenarioId = draft.id === "draft-b" ? "scen-a" : draft.scenarioId;
  const cleared = clearProjectSystems(base, "scen-a");

  // Array esatti post-clear: restano solo gli orfani senza aggancio
  // (radiatore e terminale liberi, PdC senza terminali, plenum libero).
  expect(cleared.installations).toEqual([]);
  expect(cleared.hvacSystems).toEqual([]);
  expect(cleared.radiators.map((d) => d.id)).toEqual(["rad-senza-impianto"]);
  expect(cleared.airTerminals.map((t) => t.id)).toEqual(["term-libero"]);
  expect(cleared.hydronicSystems?.map((s) => s.id)).toEqual(["hydro-vuoto"]);
  expect(cleared.plenums.map((p) => p.id)).toEqual(["pl-null"]);
  expect(cleared.ducts).toEqual([]);
  expect(cleared.fanCoils).toEqual([]);
  expect(cleared.wallControls).toEqual([]);
  expect(cleared.equipmentDrafts).toEqual([]);
  expect(cleared.heatPumpDrafts).toEqual([]);
  expect(cleared.ductedDrafts).toEqual([]);
  for (const room of cleared.rooms) {
    expect(room.systemType).toBe("none");
    expect(room.supplyPoints).toBe(1);
    expect(room.returnPoints).toBe(1);
  }
  expect(scenarioProject(cleared, "scen-a").installations).toEqual([]);
});
