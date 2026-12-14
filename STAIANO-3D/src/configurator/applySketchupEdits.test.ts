import { beforeEach, describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { applySplitSystem } from "@/domain/air-conditioning/apply";
import { outdoorSnapshot } from "@/services/sketchup-sync/outdoor";
import { useProjectStore } from "@/stores/project-store";
import { applyBridgeEdits } from "./applySketchupEdits";

describe("risposta SketchUp ritardata", () => {
  beforeEach(() => {
    let p = createProject();
    p = addRectangle(p, p.floors[0].id, {
      width: 4.2,
      length: 3.8,
      height: 2.7,
      name: "Stanza",
    });
    p = applySplitSystem(p, [p.rooms[0].id], "Daikin", null);
    useProjectStore.setState({ readOnly: false, busy: null });
    useProjectStore.getState().loadStored(p);
  });
  it("preserva le modifiche apportate nel browser durante la richiesta", async () => {
    const before = useProjectStore.getState().project!;
    const unit = outdoorSnapshot(before)[0];
    let resolve!: () => void;
    const response = new Promise<void>((done) => {
      resolve = done;
    });
    const receiving = response.then(() =>
      applyBridgeEdits(before.id, [
        {
          id: unit.id,
          baseRevision: unit.revision,
          base: unit.pose,
          pose: { ...unit.pose, z: unit.pose.z + 0.3 },
        },
      ]),
    );
    useProjectStore
      .getState()
      .commit((p) => ({ ...p, name: "Modificato durante la richiesta" }));
    resolve();
    await receiving;
    const after = useProjectStore.getState().project!;
    expect(after.name).toBe("Modificato durante la richiesta");
    expect(outdoorSnapshot(after)[0].pose.z).toBeCloseTo(unit.pose.z + 0.3);
  });
  it("rileva un conflitto se la stessa unità è stata modificata", () => {
    const before = useProjectStore.getState().project!;
    const unit = outdoorSnapshot(before)[0];
    useProjectStore
      .getState()
      .commit((p) => ({
        ...p,
        hvacSystems: p.hvacSystems.map((s) => ({
          ...s,
          outdoorUnit: s.outdoorUnit && {
            ...s.outdoorUnit,
            elevationM: unit.pose.z + 0.2,
          },
        })),
      }));
    expect(() =>
      applyBridgeEdits(before.id, [
        {
          id: unit.id,
          baseRevision: unit.revision,
          base: unit.pose,
          pose: { ...unit.pose, z: unit.pose.z + 0.3 },
        },
      ]),
    ).toThrow(/Conflitto/);
    expect(
      outdoorSnapshot(useProjectStore.getState().project!)[0].pose.z,
    ).toBeCloseTo(unit.pose.z + 0.2);
  });
});
