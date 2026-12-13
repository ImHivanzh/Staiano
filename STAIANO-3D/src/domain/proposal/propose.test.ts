import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { addRectangle, createProject } from "../project";
import { applyProposal, buildProposal } from "./propose";
import { footprintCorners } from "../geometry/footprint";
import { pointInPolygon } from "../geometry/primitives";

function fixture(loads: number[] = [1200, 1200]): Project {
  let project = createProject("Proposta");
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
  project.rooms = project.rooms.map((room, i) => ({
    ...room,
    designLoadW: loads[i] ?? room.designLoadW,
  }));
  return project;
}

function multiRoomFixture(count: number, loadW: number): Project {
  let project = createProject("Proposta più stanze");
  for (let i = 0; i < count; i++)
    project = addRectangle(project, project.floors[0].id, {
      width: 4,
      length: 3,
      height: 2.7,
      name: `Stanza ${i + 1}`,
      origin: { x: i * 8, y: 0 },
    });
  project.rooms = project.rooms.map((room) => ({
    ...room,
    designLoadW: loadW,
  }));
  return project;
}

function twoFloorFixture(): Project {
  let project = createProject("Proposta due piani");
  const floor1 = project.floors[0].id;
  project = addRectangle(project, floor1, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Sala",
  });
  project = {
    ...project,
    floors: [
      ...project.floors,
      {
        id: "floor-2",
        name: "Primo piano",
        elevationM: 3,
        scaleVerified: true,
        background: null,
        importAnalysis: null,
      },
    ],
  };
  project = addRectangle(project, "floor-2", {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Camera",
    origin: { x: 0, y: 0 },
  });
  project.rooms = project.rooms.map((room) => ({
    ...room,
    designLoadW: 1200,
  }));
  return project;
}

it("split: unità con capacità maggiore o uguale al carico, senza mutare il progetto", () => {
  const project = fixture();
  const before = JSON.stringify(project);
  const proposal = buildProposal(project, { typology: "split" });
  expect(JSON.stringify(project)).toBe(before);
  expect(proposal.typology).toBe("split");
  expect(proposal.items).toHaveLength(2);
  expect(proposal.skipped).toEqual([]);
  expect(proposal.warnings).toEqual([]);
  expect(proposal.coveredLoadW).toBe(2400);
  for (const item of proposal.items) {
    expect(item.kind).toBe("split");
    expect(item.nominalW).toBeGreaterThanOrEqual(item.loadW);
    expect(item.note).toContain("pannello Split");
  }
  expect(proposal.heatPumps).toEqual([]);
  expect(proposal.ductedMachines).toEqual([]);
});

it("vrv: unità interne con capacità maggiore o uguale al carico", () => {
  const project = fixture();
  const proposal = buildProposal(project, { typology: "vrv" });
  expect(proposal.items).toHaveLength(2);
  expect(proposal.skipped).toEqual([]);
  expect(proposal.warnings).toEqual([]);
  for (const item of proposal.items) {
    expect(item.kind).toBe("vrv");
    expect(item.nominalW).toBeGreaterThanOrEqual(item.loadW);
  }
  expect(proposal.heatPumps).toEqual([]);
  expect(proposal.ductedMachines).toEqual([]);
});

it("vrv oltre 6 stanze: due gruppi, warning con il conteggio sistemi", () => {
  const project = multiRoomFixture(7, 1200);
  const proposal = buildProposal(project, { typology: "vrv" });
  expect(proposal.items).toHaveLength(7);
  expect(proposal.skipped).toEqual([]);
  expect(proposal.warnings).toEqual([
    "Sistemi VRV: 2 gruppi da altrettante unità esterne.",
  ]);
  for (const item of proposal.items)
    expect(item.nominalW).toBeGreaterThanOrEqual(item.loadW);
});

it("vrv stanza non copribile: saltata con motivo specifico, le altre del chunk coperte", () => {
  const project = fixture([1200, 20000]);
  const proposal = buildProposal(project, { typology: "vrv" });
  expect(proposal.items.map((i) => i.label)).toEqual(["Sala"]);
  expect(proposal.items[0].kind).toBe("vrv");
  expect(proposal.items[0].nominalW).toBeGreaterThanOrEqual(1200);
  expect(proposal.skipped).toEqual([
    {
      roomLabel: "Camera",
      reason: "Nessuna unità interna VRV copre il carico",
    },
  ]);
});

it("ducted: una macchina per piano e bocchette per stanza; apply crea installazione e bozze", () => {
  const base = fixture();
  const project: Project = {
    ...base,
    scenarios: [{ id: "scen-a", label: "Scenario A" }],
    activeScenarioId: "scen-a",
  };
  const proposal = buildProposal(project, { typology: "ducted" });
  expect(proposal.ductedMachines).toHaveLength(1);
  const totalLoad = proposal.items.reduce((s, i) => s + i.loadW, 0);
  expect(totalLoad).toBe(2400);
  expect(proposal.ductedMachines[0].capacityW).toBeGreaterThanOrEqual(totalLoad);
  expect(proposal.ductedMachines[0].loadW).toBe(totalLoad);
  expect(proposal.items.map((i) => i.kind)).toEqual([
    "ductedTerminal",
    "ductedTerminal",
  ]);
  expect(proposal.skipped).toEqual([]);
  expect(proposal.warnings).toEqual([]);
  expect(proposal.heatPumps).toEqual([]);

  const before = JSON.stringify(project);
  const result = applyProposal(project, proposal);
  expect(JSON.stringify(project)).toBe(before);
  expect(result.created).toBe(result.createdLabels.length);
  expect(result.created).toBe(3);
  expect(result.ductedMachinesPlaced).toBe(1);
  expect(result.failures).toEqual([]);
  const installations = result.project.installations.filter(
    (inst) => inst.type === "ducted",
  );
  expect(installations).toHaveLength(1);
  expect(installations[0].scenarioId).toBe("scen-a");
  const drafts = result.project.ductedDrafts ?? [];
  expect(drafts).toHaveLength(3);
  expect(drafts.filter((d) => d.kind === "machine")).toHaveLength(1);
  expect(drafts.filter((d) => d.kind === "terminal")).toHaveLength(2);
  for (const draft of drafts) expect(draft.scenarioId).toBe("scen-a");
  // Macchina e bocchetta della stessa stanza non condividono il punto.
  const machine = drafts.find((d) => d.kind === "machine")!;
  const sameRoomTerminal = drafts.find(
    (d) => d.kind === "terminal" && d.roomId === machine.roomId,
  )!;
  expect(sameRoomTerminal.position).not.toEqual(machine.position);
});

it("ducted stanza piccola: bozze macchina e bocchetta della stessa stanza non si sovrappongono", () => {
  let project = createProject("Proposta stanza piccola");
  project = addRectangle(project, project.floors[0].id, {
    width: 3,
    length: 3,
    height: 2.7,
    name: "Piccola",
  });
  project.rooms = project.rooms.map((room) => ({
    ...room,
    designLoadW: 1200,
  }));
  const proposal = buildProposal(project, { typology: "ducted" });
  expect(proposal.ductedMachines).toHaveLength(1);
  const { widthMm, depthMm } = proposal.ductedMachines[0];
  expect(widthMm).toBeGreaterThan(0);
  expect(depthMm).toBeGreaterThan(0);
  const result = applyProposal(project, proposal);
  expect(result.failures).toEqual([]);
  const drafts = result.project.ductedDrafts ?? [];
  const machine = drafts.find((d) => d.kind === "machine")!;
  const terminal = drafts.find(
    (d) => d.kind === "terminal" && d.roomId === machine.roomId,
  )!;
  expect(terminal).toBeTruthy();
  const footprint = footprintCorners(
    machine.position,
    widthMm! / 1000,
    depthMm! / 1000,
    0,
  );
  expect(pointInPolygon(terminal.position, footprint)).toBe(false);
});

it("ducted piano oltre il campo di catalogo: warning e piano saltato", () => {
  const project = fixture([10000, 10000]);
  const proposal = buildProposal(project, { typology: "ducted" });
  expect(proposal.ductedMachines).toEqual([]);
  expect(proposal.items).toEqual([]);
  expect(proposal.coveredLoadW).toBe(0);
  expect(proposal.skipped).toEqual([]);
  expect(proposal.warnings).toEqual([
    `${project.floors[0].name}: nessuna macchina canalizzata di catalogo copre 20000 W — piano saltato.`,
  ]);
});

it("ducted apply: un terminale fallito non scarta installazione, macchina e altre bocchette", () => {
  const project = fixture();
  const proposal = buildProposal(project, { typology: "ducted" });
  const broken: Project = {
    ...project,
    rooms: project.rooms.filter((r) => r.name !== "Camera"),
  };
  const before = JSON.stringify(broken);
  const result = applyProposal(broken, proposal);
  expect(JSON.stringify(broken)).toBe(before);
  expect(result.failures).toEqual([
    { label: "Camera", reason: "Stanza non più presente" },
  ]);
  expect(result.ductedMachinesPlaced).toBe(1);
  expect(result.created).toBe(2);
  expect(result.createdLabels).toHaveLength(2);
  expect(
    result.project.installations.filter((inst) => inst.type === "ducted"),
  ).toHaveLength(1);
  const drafts = result.project.ductedDrafts ?? [];
  expect(drafts.filter((d) => d.kind === "machine")).toHaveLength(1);
  expect(drafts.filter((d) => d.kind === "terminal")).toHaveLength(1);
});

it("radiatori-pdc: solo riscaldamento in warnings e una PdC per edificio", () => {
  const project = fixture();
  const proposal = buildProposal(project, { typology: "radiatori-pdc" });
  expect(proposal.items).toHaveLength(2);
  expect(proposal.skipped).toEqual([]);
  for (const item of proposal.items) {
    expect(item.kind).toBe("radiator");
    expect(item.nominalW).toBeGreaterThanOrEqual(item.loadW);
  }
  expect(proposal.warnings).toEqual([
    "Solo riscaldamento: raffrescamento non coperto.",
  ]);
  expect(proposal.heatPumps).toHaveLength(1);
  expect(proposal.heatPumps[0].loadW).toBe(2400);
  expect(proposal.heatPumps[0].capacityW).toBeGreaterThanOrEqual(2400);
  expect(proposal.heatPumps[0].floorId).toBe(project.floors[0].id);
  expect(proposal.ductedMachines).toEqual([]);
});

it("nessuna PdC di catalogo copre il totale idronico: heatPumps vuoto e warning", () => {
  // Totale 60000 W sopra il massimo di catalogo al punto di calcolo (51000 W);
  // i radiatori invece coprono i singoli ambienti.
  const project = multiRoomFixture(6, 10000);
  const proposal = buildProposal(project, { typology: "radiatori-pdc" });
  expect(proposal.items).toHaveLength(6);
  for (const item of proposal.items)
    expect(item.nominalW).toBeGreaterThanOrEqual(item.loadW);
  expect(proposal.heatPumps).toEqual([]);
  expect(proposal.warnings).toContain(
    "Nessuna pompa di calore aria-acqua di catalogo copre 60000 W di carico totale: genera/posiziona il generatore a mano.",
  );
});

it("fan-coil-pdc: ventilconvettore con caldo e freddo maggiori o uguali al carico", () => {
  const project = fixture();
  const proposal = buildProposal(project, { typology: "fan-coil-pdc" });
  expect(proposal.items).toHaveLength(2);
  expect(proposal.skipped).toEqual([]);
  for (const item of proposal.items) {
    expect(item.kind).toBe("fanCoil");
    expect(item.nominalW).toBeGreaterThanOrEqual(item.loadW);
  }
  expect(proposal.heatPumps).toHaveLength(1);
  expect(proposal.heatPumps[0].loadW).toBe(2400);
  expect(proposal.ductedMachines).toEqual([]);
});

it("fan-coil-pdc: a carico più alto vince il punto buono in caldo e freddo, non il solo caldo", () => {
  // A questi carichi esistono punti con solo il caldo sopra il carico:
  // nominalW = min(caldo, freddo) >= carico prova il punto entrambi-ok.
  const project = fixture([4000, 4000]);
  const proposal = buildProposal(project, { typology: "fan-coil-pdc" });
  expect(proposal.items).toHaveLength(2);
  for (const item of proposal.items)
    expect(item.nominalW).toBeGreaterThanOrEqual(item.loadW);
  expect(proposal.heatPumps).toHaveLength(1);
  expect(proposal.heatPumps[0].loadW).toBe(8000);
});

it("una stanza esclusa finisce in skipped con il motivo", () => {
  const project = fixture();
  project.rooms = project.rooms.map((room, i) =>
    i === 0 ? { ...room, conditioningExclusion: { reason: "Cantina" } } : room,
  );
  const proposal = buildProposal(project, { typology: "split" });
  expect(proposal.skipped).toEqual([
    { roomLabel: "Sala", reason: "Stanza esclusa dal condizionamento" },
  ]);
  expect(proposal.items.map((i) => i.label)).toEqual(["Camera"]);
});

it("due piani idronici: una sola PdC per edificio sul carico totale, bozze coerenti", () => {
  const project = twoFloorFixture();
  const proposal = buildProposal(project, { typology: "radiatori-pdc" });
  expect(proposal.items).toHaveLength(2);
  expect(proposal.heatPumps).toHaveLength(1);
  expect(proposal.heatPumps[0].loadW).toBe(2400);
  expect(proposal.heatPumps[0].loadW).toBe(proposal.coveredLoadW);
  expect(proposal.heatPumps[0].floorId).toBe(project.floors[0].id);
  expect(proposal.heatPumps[0].capacityW).toBeGreaterThanOrEqual(2400);

  const result = applyProposal(project, proposal);
  expect(result.heatPumpsPlaced).toBe(1);
  const drafts = result.project.heatPumpDrafts ?? [];
  expect(drafts).toHaveLength(1);
  expect(drafts[0].floorId).toBe(project.floors[0].id);
  expect(result.createdLabels).toContain(
    `Pompa di calore (${project.floors[0].name})`,
  );
  expect(result.created).toBe(result.createdLabels.length);
});

it("PdC proposta sul piano a elevationM minima, anche se secondo in floors", () => {
  const base = twoFloorFixture();
  const project: Project = {
    ...base,
    floors: base.floors.map((floor) =>
      floor.id === "floor-2"
        ? { ...floor, elevationM: 0 }
        : { ...floor, elevationM: 3 },
    ),
  };
  const proposal = buildProposal(project, { typology: "radiatori-pdc" });
  expect(proposal.heatPumps).toHaveLength(1);
  expect(proposal.heatPumps[0].floorId).toBe("floor-2");

  const result = applyProposal(project, proposal);
  expect(result.heatPumpsPlaced).toBe(1);
  expect(result.project.heatPumpDrafts?.[0].floorId).toBe("floor-2");
});

it("ambito: floorIds limita la proposta e il piano fuori ambito non è in skipped", () => {
  const project = twoFloorFixture();
  const floor1 = project.floors[0].id;
  const proposal = buildProposal(project, {
    typology: "radiatori-pdc",
    floorIds: [floor1],
  });
  expect(proposal.items).toHaveLength(1);
  expect(proposal.items[0].floorId).toBe(floor1);
  expect(proposal.skipped).toEqual([]);
  expect(proposal.coveredLoadW).toBe(1200);
});

it("applyProposal con una stanza rimossa: fallisce solo quella, le altre bozze nascono", () => {
  const project = fixture();
  const proposal = buildProposal(project, { typology: "split" });
  const broken: Project = {
    ...project,
    rooms: project.rooms.filter((r) => r.name !== "Camera"),
  };
  const before = JSON.stringify(broken);
  const result = applyProposal(broken, proposal);
  expect(JSON.stringify(broken)).toBe(before);
  expect(result.failures).toEqual([
    { label: "Camera", reason: "Stanza non più presente" },
  ]);
  expect(result.createdLabels).toEqual(["Sala"]);
  expect(result.created).toBe(1);
  const drafts = result.project.equipmentDrafts ?? [];
  expect(drafts).toHaveLength(1);
  expect(drafts[0].roomId).toBe(proposal.items[0].roomId);
  expect(project.equipmentDrafts ?? []).toHaveLength(0);
});

it("applyProposal crea bozze al centroide, assegna lo scenario attivo e non muta l'originale", () => {
  const base = fixture();
  const project: Project = {
    ...base,
    scenarios: [{ id: "scen-a", label: "Scenario A" }],
    activeScenarioId: "scen-a",
  };
  const proposal = buildProposal(project, { typology: "radiatori-pdc" });
  const before = JSON.stringify(project);
  const result = applyProposal(project, proposal);
  expect(JSON.stringify(project)).toBe(before);
  expect(result.created).toBe(result.createdLabels.length);
  // 2 radiatori + etichetta della PdC posizionata.
  expect(result.created).toBe(3);
  expect(result.createdLabels).toEqual([
    "Sala",
    "Camera",
    `Pompa di calore (${project.floors[0].name})`,
  ]);
  expect(project.equipmentDrafts ?? []).toHaveLength(0);
  const drafts = result.project.equipmentDrafts ?? [];
  expect(drafts).toHaveLength(2);
  expect(drafts).toHaveLength(result.created - result.heatPumpsPlaced);
  for (const draft of drafts) expect(draft.scenarioId).toBe("scen-a");
  expect(result.heatPumpsPlaced).toBe(1);
  expect(result.project.heatPumpDrafts ?? []).toHaveLength(1);
  expect(result.project.heatPumpDrafts?.[0].scenarioId).toBe("scen-a");
});
