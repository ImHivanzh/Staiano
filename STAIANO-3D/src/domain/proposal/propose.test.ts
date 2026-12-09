import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { addRectangle, createProject } from "../project";
import { applyProposal, buildProposal } from "./propose";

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

it("split: unità con capacità maggiore o uguale al carico, senza mutare il progetto", () => {
  const project = fixture();
  const before = JSON.stringify(project);
  const proposal = buildProposal(project, { strategy: "split" });
  expect(JSON.stringify(project)).toBe(before);
  expect(proposal.items.length).toBeGreaterThan(0);
  for (const item of proposal.items) {
    expect(item.kind).toBe("split");
    expect(item.nominalW).toBeGreaterThanOrEqual(item.loadW);
    expect(item.note).toContain("pannello Split");
  }
  expect(proposal.heatPump).toBeNull();
});

it("radiatori-pdc: item radiatore e PdC presente o assenza motivata in nota", () => {
  const project = fixture();
  const proposal = buildProposal(project, { strategy: "radiatori-pdc" });
  expect(proposal.items.length).toBeGreaterThan(0);
  for (const item of proposal.items) {
    expect(item.kind).toBe("radiator");
    expect(item.nominalW).toBeGreaterThanOrEqual(item.loadW);
  }
  // La PdC segue recommendedHeatPump: presente con capacità da catalogo,
  // oppure null se nessuna posa esterna è libera (mai valori inventati).
  if (proposal.heatPump) {
    expect(proposal.heatPump.capacityW).toBeGreaterThan(0);
    expect(proposal.heatPump.note).toContain("Piano terra");
  }
});

it("fan-coil-pdc: ventilconvettore con potenza caldo maggiore o uguale al carico", () => {
  const project = fixture();
  const proposal = buildProposal(project, { strategy: "fan-coil-pdc" });
  expect(proposal.items.length).toBeGreaterThan(0);
  for (const item of proposal.items) {
    expect(item.kind).toBe("fanCoil");
    expect(item.nominalW).toBeGreaterThanOrEqual(item.loadW);
  }
});

it("una stanza esclusa finisce in skipped con il motivo", () => {
  const project = fixture();
  project.rooms = project.rooms.map((room, i) =>
    i === 0 ? { ...room, conditioningExclusion: { reason: "Cantina" } } : room,
  );
  const proposal = buildProposal(project, { strategy: "split" });
  expect(proposal.skipped).toContainEqual({
    roomLabel: "Sala",
    reason: "Stanza esclusa dal condizionamento",
  });
  expect(proposal.items.map((i) => i.label)).not.toContain("Sala");
});

it("automatica: split fino a 4000 W, fan-coil oltre", () => {
  const project = fixture([3000, 5000]);
  const proposal = buildProposal(project, { strategy: "automatica" });
  const byLabel = new Map(proposal.items.map((i) => [i.label, i.kind]));
  expect(byLabel.get("Sala")).toBe("split");
  expect(byLabel.get("Camera")).toBe("fanCoil");
});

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

it("due piani idronici: PdC per piano (o piano scoperto motivato) e bozze sui floorId corretti", () => {
  const project = twoFloorFixture();
  const floorIds = project.floors.map((f) => f.id);
  const proposal = buildProposal(project, { strategy: "radiatori-pdc" });
  const covered = new Set([
    ...proposal.heatPumps.map((p) => p.floorId),
    ...proposal.uncoveredHeatPumpFloors.map((f) => f.floorId),
  ]);
  expect(covered).toEqual(new Set(floorIds));
  expect(
    proposal.heatPumps.some((p) => p.floorId === "floor-2") ||
      proposal.uncoveredHeatPumpFloors.some((f) => f.floorId === "floor-2"),
  ).toBe(true);

  const result = applyProposal(project, proposal);
  const drafts = result.project.heatPumpDrafts ?? [];
  expect(drafts).toHaveLength(result.heatPumpsPlaced);
  for (const draft of drafts)
    expect(proposal.heatPumps.some((p) => p.floorId === draft.floorId)).toBe(
      true,
    );
  expect(new Set(drafts.map((d) => d.floorId)).size).toBe(drafts.length);
  if (proposal.heatPumps.length === 2 && result.heatPumpsPlaced === 2)
    expect(new Set(drafts.map((d) => d.floorId))).toEqual(new Set(floorIds));
});

it("applyProposal crea bozze al centroide, assegna lo scenario attivo e non muta l'originale", () => {
  const base = fixture();
  const project: Project = {
    ...base,
    scenarios: [{ id: "scen-a", label: "Scenario A" }],
    activeScenarioId: "scen-a",
  };
  const proposal = buildProposal(project, { strategy: "radiatori-pdc" });
  const before = JSON.stringify(project);
  const result = applyProposal(project, proposal);
  expect(JSON.stringify(project)).toBe(before);
  expect(result.created).toBe(result.createdLabels.length);
  expect(project.equipmentDrafts ?? []).toHaveLength(0);
  const drafts = result.project.equipmentDrafts ?? [];
  expect(drafts).toHaveLength(result.created);
  for (const draft of drafts) expect(draft.scenarioId).toBe("scen-a");
  if (proposal.heatPump && result.heatPumpPlaced)
    expect(result.project.heatPumpDrafts).toHaveLength(1);
});
