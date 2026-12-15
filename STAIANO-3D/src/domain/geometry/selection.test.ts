import { describe, expect, it } from "vitest";
import {
  createProject,
  addRectangle,
  recomputeProject,
} from "@/domain/project";
import { radiatorProducts } from "@/domain/catalogs/radiators";
import { sizeRadiators } from "@/domain/radiators/size";
import { applyRadiatorSolution } from "@/domain/radiators/apply";
import {
  duplicateSelection,
  removeSelection,
  translateSelection,
} from "./selection";
import { validateProject } from "@/domain/validation";
import { decodeProject, encodeProject } from "@/services/project/format";
import { createInstallation } from "../installations";
import { applyDuctedSystem } from "@/domain/ducted/apply";
import {
  addWallControl,
  connectWallControlToSystem,
} from "@/domain/wall-controls/apply";
import { applyHydronicSystem } from "@/domain/hydronic/apply";
import { heatPumpCatalog } from "@/domain/catalogs/heat-pumps";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";

/** Impianto canalizzato su due stanze con comando a parete collegabile. */
function wallControlFixture() {
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    name: "Camera",
    origin: { x: 0, y: 0 },
  });
  p = addRectangle(p, p.floors[0].id, {
    width: 6,
    length: 5,
    height: 2.7,
    name: "Soggiorno",
    origin: { x: 8, y: 0 },
  });
  p = createInstallation(p, "ducted", p.rooms[0].id);
  const installationId = p.installations.at(-1)!.id;
  p = {
    ...p,
    installations: p.installations.map((item) =>
      item.id === installationId
        ? { ...item, roomIds: p.rooms.map((r) => r.id) }
        : item,
    ),
  };
  return { project: p, installationId };
}

function fixture() {
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, {
    width: 5,
    length: 4,
    height: 3,
    name: "Studio",
  });
  const room = p.rooms[0];
  const solution = sizeRadiators(
    room.designLoadW,
    radiatorProducts.filter(
      (v) => v.manufacturer === "Global" && v.family === "VIP",
    ),
    50,
    { manufacturer: "Global", family: "VIP", numberOfRadiators: 2 },
  )[0];
  return applyRadiatorSolution(p, room.id, solution, null);
}

describe("selection geometry and data preservation", () => {
  it("removes an installation only after its last member is deleted, preserving unrelated empty definitions", () => {
    let project = recomputeProject(fixture());
    const installationId = project.radiators[0].installationId!;
    project = createInstallation(project, "radiator", project.rooms[0].id);
    const emptyId = project.installations.at(-1)!.id;
    const first = removeSelection(project, [
      { kind: "device", id: project.radiators[0].id },
    ]);
    expect(first.installations.some((item) => item.id === installationId)).toBe(
      true,
    );
    const last = removeSelection(first, [
      { kind: "device", id: first.radiators[0].id },
    ]);
    expect(last.installations.some((item) => item.id === installationId)).toBe(
      false,
    );
    expect(last.installations.some((item) => item.id === emptyId)).toBe(true);
  });
  it("preserves opening metadata on copy and round-trip and validates impossible dimensions", () => {
    const p = fixture();
    p.openings = [
      {
        id: "door-copy",
        floorId: p.floors[0].id,
        wallId: p.walls[0].id,
        offsetM: 1,
        widthM: 0.8,
        heightM: 2.1,
        type: "door",
        sillHeightM: null,
      },
    ];
    const copied = duplicateSelection(p, [{ kind: "room", id: p.rooms[0].id }]);
    expect(copied.openings).toHaveLength(2);
    const restored = decodeProject(encodeProject(copied));
    expect(restored.openings).toEqual(copied.openings);
    expect(
      validateProject(restored)
        .filter((check) => check.code === "openingDimensions")
        .every((check) => check.status === "valid"),
    ).toBe(true);
    restored.openings[0].widthM = 100;
    expect(
      validateProject(restored).find((check) => check.entityId === "door-copy")
        ?.status,
    ).toBe("invalid");
  });
  it("copies complete rooms with names, height and physical devices into free space", () => {
    const p = fixture();
    const next = duplicateSelection(p, [{ kind: "room", id: p.rooms[0].id }]);
    expect(next.rooms).toHaveLength(2);
    expect(next.walls).toHaveLength(8);
    expect(next.radiators).toHaveLength(4);
    const room = next.rooms.find((r) => r.id !== p.rooms[0].id)!;
    expect(room.name).toBe("Studio — copia");
    expect(room.heightM).toBe(3);
    expect(room.designLoadW).toBeCloseTo(p.rooms[0].designLoadW);
    expect(
      next.radiators
        .filter((d) => d.roomId === room.id)
        .map((d) => d.productId),
    ).toEqual(p.radiators.map((d) => d.productId));
    expect(
      validateProject(next).filter((check) => check.status === "invalid"),
    ).toEqual([]);
    expect(decodeProject(encodeProject(next)).radiators).toHaveLength(4);
  });

  it("translates a room plus selected attached devices exactly once", () => {
    const p = fixture();
    const next = translateSelection(
      p,
      [
        { kind: "room", id: p.rooms[0].id },
        { kind: "device", id: p.radiators[0].id },
      ],
      { x: 2, y: 1 },
    );
    expect(next.rooms[0].centroid.x).toBeCloseTo(p.rooms[0].centroid.x + 2);
    expect(next.rooms[0].designLoadW).toBeCloseTo(p.rooms[0].designLoadW);
    for (const before of p.radiators) {
      const after = next.radiators.find((d) => d.id === before.id)!;
      expect(after.position.x).toBeCloseTo(before.position.x + 2);
      expect(after.position.y).toBeCloseTo(before.position.y + 1);
    }
  });

  it("P3/N1: followWallTransforms parte dalla posa base, non da quella del project", () => {
    const base = fixture();
    const radiator = base.radiators[0];
    // Project con posa diversa simulata (baseline): radiatore spostato di
    // 0,3 m lungo la normale rispetto alla base visualizzata.
    const project = structuredClone(base);
    project.radiators = project.radiators.map((r) =>
      r.id === radiator.id ? { ...r, position: { x: r.position.x + 0.3, y: r.position.y } } : r,
    );
    const next = translateSelection(
      project,
      [{ kind: "room", id: base.rooms[0].id }],
      { x: 2, y: 1 },
      base,
    );
    const after = next.radiators.find((r) => r.id === radiator.id)!;
    // Parete traslata rigidamente: posa = base + delta, senza lo scostamento
    // simulato della baseline.
    expect(after.position.x).toBeCloseTo(radiator.position.x + 2, 6);
    expect(after.position.y).toBeCloseTo(radiator.position.y + 1, 6);
  });

  it("preserves devices when a contour opens, removes them only on explicit room deletion", () => {
    const p = fixture();
    const opened = removeSelection(p, [{ kind: "wall", id: p.walls[0].id }]);
    expect(opened.rooms[0].geometryStatus).toBe("unresolved");
    expect(opened.radiators.map((d) => d.id)).toEqual(
      p.radiators.map((d) => d.id),
    );
    expect(
      validateProject(opened).find((check) => check.code === "geometry")
        ?.status,
    ).toBe("invalid");
    const restored = recomputeProject({ ...opened, walls: p.walls });
    expect(restored.rooms[0].geometryStatus).toBe("closed");
    expect(restored.radiators.map((d) => d.id)).toEqual(
      p.radiators.map((d) => d.id),
    );
    const removed = removeSelection(p, [{ kind: "room", id: p.rooms[0].id }]);
    expect(removed.rooms).toHaveLength(0);
    expect(removed.radiators).toHaveLength(0);
  });

  it("device-only copy creates a new identity and leaves original data unchanged", () => {
    const p = fixture();
    const next = duplicateSelection(p, [
      { kind: "device", id: p.radiators[0].id },
    ]);
    expect(next.radiators).toHaveLength(3);
    expect(
      next.radiators.find((d) => d.id === p.radiators[0].id),
    ).toMatchObject(p.radiators[0]);
    expect(new Set(next.radiators.map((d) => d.id)).size).toBe(3);
  });

  it("removeSelection: macchina HVAC collegata eliminata → systemIds filtrati, l'altra resta", () => {
    const { project, installationId } = wallControlFixture();
    let p = applyDuctedSystem(
      project,
      project.rooms.map((r) => r.id),
      "Daikin",
      null,
      null,
      installationId,
    );
    p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 2, y: 2 });
    const firstSystem = p.hvacSystems[0];
    p = applyDuctedSystem(
      p,
      [p.rooms[0].id],
      "Daikin",
      null,
      null,
      installationId,
    );
    const secondSystem = p.hvacSystems.at(-1)!;
    p = addWallControl(p, installationId);
    const control = p.wallControls[0];
    p = connectWallControlToSystem(p, control.id, firstSystem.id);
    p = connectWallControlToSystem(p, control.id, secondSystem.id);
    expect(p.wallControls[0].systemIds).toEqual([
      firstSystem.id,
      secondSystem.id,
    ]);
    const next = removeSelection(p, [
      { kind: "device", id: firstSystem.indoorUnits[0].id },
    ]);
    expect(next.wallControls).toHaveLength(1);
    expect(next.wallControls[0].systemIds).toEqual([secondSystem.id]);
  });

  it("removeSelection: pompa idronica collegata eliminata → id rimosso da systemIds", () => {
    const { project, installationId } = wallControlFixture();
    let p = addWallControl(project, installationId);
    const control = p.wallControls[0];
    p = applyHydronicSystem(p, {
      productId: heatPumpCatalog.products[0].id,
      roomIds: [p.rooms[0].id],
      fanCoilIds: [],
      operatingPointIndex: 0,
    });
    const hydronic = p.hydronicSystems![0];
    p = connectWallControlToSystem(p, control.id, hydronic.id);
    expect(p.wallControls[0].systemIds).toEqual([hydronic.id]);
    const next = removeSelection(p, [
      { kind: "device", id: hydronic.outdoorUnit.id },
    ]);
    expect(next.wallControls).toHaveLength(1);
    expect(next.wallControls[0].systemIds).toEqual([]);
  });
});
