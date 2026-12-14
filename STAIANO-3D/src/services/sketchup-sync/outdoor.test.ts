import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { applySplitSystem } from "@/domain/air-conditioning/apply";
import { applyOutdoorEdit, outdoorSnapshot } from "./outdoor";

describe("SketchUp outdoor sync", () => {
  function project() {
    const p = createProject();
    const room = addRectangle(p, p.floors[0].id, {
      width: 4.2,
      length: 3.8,
      height: 2.7,
      name: "Stanza",
    });
    return applySplitSystem(room, [room.rooms[0].id], "Daikin", null);
  }
  it("round-trips an elevation change and accepts an echoed edit", () => {
    const p = project();
    const unit = outdoorSnapshot(p)[0];
    const edit = {
      id: unit.id,
      baseRevision: unit.revision,
      base: unit.pose,
      pose: { ...unit.pose, z: unit.pose.z + 0.3 },
    };
    const updated = applyOutdoorEdit(p, edit);
    expect(outdoorSnapshot(updated)[0].pose.z).toBeCloseTo(edit.pose.z);
    expect(applyOutdoorEdit(updated, edit)).toBe(updated);
  });
  it("rejects concurrent edits, deleted units and invalid values", () => {
    const p = project();
    const unit = outdoorSnapshot(p)[0];
    expect(() =>
      applyOutdoorEdit(p, {
        id: unit.id,
        baseRevision: unit.revision,
        base: { ...unit.pose, x: unit.pose.x + 1 },
        pose: { ...unit.pose, z: unit.pose.z + 1 },
      }),
    ).toThrow(/Conflitto/);
    expect(() =>
      applyOutdoorEdit(p, {
        id: "missing",
        baseRevision: unit.revision,
        base: unit.pose,
        pose: unit.pose,
      }),
    ).toThrow(/non trovata/);
    expect(() =>
      applyOutdoorEdit(p, {
        id: unit.id,
        baseRevision: unit.revision,
        base: unit.pose,
        pose: { ...unit.pose, z: -1 },
      }),
    ).toThrow(/non valida/);
  });
  it("honours locked components and collision validation", () => {
    const p = project();
    const unit = outdoorSnapshot(p)[0];
    const locked = {
      ...p,
      hvacSystems: p.hvacSystems.map((s) => ({
        ...s,
        outdoorUnit: s.outdoorUnit && { ...s.outdoorUnit, locked: true },
      })),
    };
    expect(() =>
      applyOutdoorEdit(locked, {
        id: unit.id,
        baseRevision: outdoorSnapshot(locked)[0].revision,
        base: unit.pose,
        pose: { ...unit.pose, z: unit.pose.z + 1 },
      }),
    ).toThrow(/Sbloccare/);
    expect(() =>
      applyOutdoorEdit(p, {
        id: unit.id,
        baseRevision: unit.revision,
        base: unit.pose,
        pose: { ...unit.pose, x: 2, y: 1 },
      }),
    ).toThrow(/fuori dagli ambienti/);
  });
  it("uses scenarioProject membership, including shared installations and exclusions", () => {
    const p = project();
    const system = p.hvacSystems[0];
    const installationId = "installation-test";
    p.scenarios = [
      { id: "a", label: "Prima" },
      { id: "b", label: "Seconda" },
      { id: "c", label: "Terza" },
    ];
    p.activeScenarioId = "a";
    p.installations = [
      {
        id: installationId,
        name: "Split",
        type: "split",
        roomIds: [p.rooms[0].id],
        scenarioId: null,
        scenarioExclusions: ["c"],
      },
    ];
    p.hvacSystems = [{ ...system, installationId }];
    expect(outdoorSnapshot(p)[0].scenarioIds).toEqual(["a", "b"]);
    p.installations[0].scenarioId = "c";
    p.installations[0].scenarioExclusions = [];
    expect(outdoorSnapshot(p)[0].scenarioIds).toEqual(["c"]);
  });
  it("round-trips color and rejects concurrent color changes", () => {
    const p = project();
    const unit = outdoorSnapshot(p)[0];
    const edit = { id: unit.id, baseRevision: unit.revision, base: unit.pose,
      pose: unit.pose, baseColor: unit.color, color: "#010203" };
    const next = applyOutdoorEdit(p, edit);
    expect(next.componentColors?.[unit.id]).toBe("#010203");
    expect(applyOutdoorEdit(next, edit)).toBe(next);
    const conflict = { ...p, componentColors: { [unit.id]: "#abcdef" } };
    expect(() => applyOutdoorEdit(conflict, edit)).toThrow(/Conflitto/);
    expect(() => applyOutdoorEdit(p, { ...edit, color: "red" })).toThrow(/Colore/);
  });

  it("includes indoor equipment with stable variant membership and rejects unconstrained rotation", () => {
    const p = project();
    p.scenarios = [{id: "a", label: "Prima"}, {id: "b", label: "Seconda"}];
    p.activeScenarioId = "a";
    const indoor = p.hvacSystems[0].indoorUnits[0];
    const unit = outdoorSnapshot(p).find(item => item.id === indoor.id)!;
    expect(unit.kind).toBe("device");
    expect(unit.scenarioIds).toEqual(["a", "b"]);
    expect(() => applyOutdoorEdit(p, {id: unit.id, baseRevision: unit.revision, base: unit.pose,
      pose: { ...unit.pose, rotation: unit.pose.rotation + 1 }})).toThrow(/spostare solo/);
  });

  it("maps floor-relative outdoor heights to world coordinates and back", () => {
    const p = project();
    p.floors[0].elevationM = -4;
    const unit = outdoorSnapshot(p)[0];
    expect(unit.pose.z).toBeCloseTo(p.hvacSystems[0].outdoorUnit!.elevationM - 4);
    const changed = applyOutdoorEdit(p, {id: unit.id, baseRevision: unit.revision, base: unit.pose,
      pose: {...unit.pose, z: unit.pose.z + 0.3}});
    expect(changed.hvacSystems[0].outdoorUnit!.elevationM).toBeCloseTo(p.hvacSystems[0].outdoorUnit!.elevationM + 0.3);
  });

  it("rejects SketchUp color changes for every locked component family", () => {
    const p = project();
    const original = p.hvacSystems[0];
    const indoor = { ...original.indoorUnits[0], locked: true };
    p.hvacSystems = [{ ...original, indoorUnits: [indoor], outdoorUnit: { ...original.outdoorUnit!, locked: true } }];
    p.radiators = [{ ...indoor, id: "radiator-locked" } as typeof p.radiators[number]];
    p.fanCoils = [{ ...indoor, id: "fancoil-locked", mounting: "wall", elevationM: 1 } as typeof p.fanCoils extends (infer T)[] | undefined ? T : never];
    p.airTerminals = [{ ...indoor, id: "terminal-locked", mounting: "wall", elevationM: 2, depthMm: 100 } as typeof p.airTerminals[number]];
    p.wallControls = [{ ...indoor, id: "control-locked", name: "Control", elevationM: 1.4, installationId: "installation", systemId: null, on: true, mode: "auto", setpointC: 21 } as typeof p.wallControls[number]];
    p.plenums = [{ ...indoor, id: "plenum-locked", systemId: null, status: "manual", elevationM: 2, use: "supply", designSettings: null } as typeof p.plenums[number]];
    p.hydronicSystems = [{ id: "pump-system", name: "Heat pump", productId: "pump", outdoorUnit: { ...original.outdoorUnit!, id: "pump-locked", locked: true } } as NonNullable<typeof p.hydronicSystems>[number]];
    const units = outdoorSnapshot(p);
    expect(units.length).toBe(8);
    for (const unit of units) {
      expect(unit.locked, unit.id).toBe(true);
      expect(() => applyOutdoorEdit(p, { id: unit.id, baseRevision: unit.revision, base: unit.pose,
        pose: unit.pose, baseColor: unit.color, color: "#010203" }), unit.id).toThrow(/Sblocca/i);
      expect(p.componentColors?.[unit.id]).toBeUndefined();
    }
  });

});
