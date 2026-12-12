import { describe, expect, it } from "vitest";
import { radiatorPointCount } from "./point-count";
import { addRectangle, createProject } from "@/domain/project";
import { placeEquipmentDraft } from "@/domain/geometry/equipment-draft";
import { scenarioProject } from "@/domain/scenarios";

const saved = (id: string, roomId = "room-1") => ({ id, roomId });
const draft = (id: string, roomId = "room-1", type = "radiator") => ({
  id,
  roomId,
  type,
});

describe("radiatorPointCount", () => {
  it("due draft nella stanza: il divisore è 2 per entrambi i punti", () => {
    const project = {
      radiators: [],
      equipmentDrafts: [draft("d1"), draft("d2")],
    };
    expect(radiatorPointCount(project, "room-1", undefined, "d1")).toBe(2);
    expect(radiatorPointCount(project, "room-1", undefined, "d2")).toBe(2);
  });

  it("un solo draft: divisore 1", () => {
    const project = { radiators: [], equipmentDrafts: [draft("d1")] };
    expect(radiatorPointCount(project, "room-1", undefined, "d1")).toBe(1);
  });

  it("un salvato + un draft: 2 sia aprendo il salvato sia il draft", () => {
    const project = {
      radiators: [saved("r1")],
      equipmentDrafts: [draft("d1")],
    };
    expect(radiatorPointCount(project, "room-1", "r1")).toBe(2);
    expect(radiatorPointCount(project, "room-1", undefined, "d1")).toBe(2);
  });

  it("due salvati: comportamento precedente invariato", () => {
    const project = {
      radiators: [saved("r1"), saved("r2")],
      equipmentDrafts: [],
    };
    expect(radiatorPointCount(project, "room-1", "r1")).toBe(2);
  });

  it("punto non ancora salvato né draft: conta come +1", () => {
    expect(
      radiatorPointCount(
        { radiators: [saved("r1")], equipmentDrafts: [draft("d1")] },
        "room-1",
      ),
    ).toBe(3);
    expect(
      radiatorPointCount({ radiators: [], equipmentDrafts: [] }, "room-1"),
    ).toBe(1);
  });

  it("composizione pannello: conta solo i punti dello scenario attivo", () => {
    // Il RadiatorPanel conta su scenarioProject(project, activeScenarioId):
    // un draft dell'altra alternativa nella stessa stanza non deve
    // dimezzare il default (senza fix il conteggio sarebbe 2).
    let p = createProject();
    p = addRectangle(p, p.floors[0].id, {
      width: 8,
      length: 6,
      height: 2.7,
      name: "Stanza",
    });
    const roomId = p.rooms[0].id;
    const scenarios = [
      { id: "scen-a", label: "Alternativa 1" },
      { id: "scen-b", label: "Alternativa 2" },
    ];
    p = { ...p, scenarios, activeScenarioId: "scen-a" };
    p = placeEquipmentDraft(p, roomId, { x: 3, y: 3 }, "radiator");
    const draftA = p.equipmentDrafts!.at(-1)!;
    expect(draftA.scenarioId).toBe("scen-a");
    p = { ...p, activeScenarioId: "scen-b" };
    p = placeEquipmentDraft(p, roomId, { x: 5, y: 3 }, "radiator");
    const draftB = p.equipmentDrafts!.at(-1)!;
    expect(draftB.scenarioId).toBe("scen-b");

    const panelProject = { ...p, activeScenarioId: "scen-a" };
    expect(
      radiatorPointCount(
        scenarioProject(panelProject, panelProject.activeScenarioId),
        roomId,
        undefined,
        draftA.id,
      ),
    ).toBe(1);
    expect(
      radiatorPointCount(
        scenarioProject(panelProject, "scen-b"),
        roomId,
        undefined,
        draftB.id,
      ),
    ).toBe(1);
    // Due punti nella stessa alternativa contano 2 (controllo positivo).
    const twoA = placeEquipmentDraft(
      panelProject,
      roomId,
      { x: 4, y: 3 },
      "radiator",
    );
    expect(
      radiatorPointCount(
        scenarioProject(twoA, twoA.activeScenarioId),
        roomId,
        undefined,
        twoA.equipmentDrafts!.at(-1)!.id,
      ),
    ).toBe(2);
  });

  it("esclude altre stanze e draft di altro tipo", () => {
    const project = {
      radiators: [saved("r1", "room-2")],
      equipmentDrafts: [
        draft("d1"),
        draft("d2", "room-2"),
        draft("d3", "room-1", "fanCoil"),
      ],
    };
    expect(radiatorPointCount(project, "room-1", undefined, "d1")).toBe(1);
  });
});
