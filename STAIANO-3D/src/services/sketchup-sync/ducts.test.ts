import { describe, expect, it } from "vitest";
import { addGuidedTerminal, guidedProjectFixture } from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { connectPlenum, insertPlenum } from "@/domain/ducted/attached-plenums";
import { placeSupplyPlenum } from "@/domain/ducted/placement";
import { freezeComputedRoutes } from "@/domain/ducted/freeze-routes";
import { applyDuctColorEdit, applyDuctWaypointEdit, ductSnapshot } from "./ducts";

function fixture() {
  let p = guidedProjectFixture();
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 2000);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  return freezeComputedRoutes(placeSupplyPlenum(p, p.hvacSystems[0].id));
}

describe("SketchUp duct waypoint sync", () => {
  it("round-trips the display color and rejects concurrent color changes", () => {
    const p = fixture();
    const duct = ductSnapshot(p)[0];
    const edit = { id: duct.id, baseColor: duct.color, color: "#123456" };
    const next = applyDuctColorEdit(p, edit);
    expect(ductSnapshot(next).find((d) => d.id === duct.id)!.color).toBe("#123456");
    expect(applyDuctColorEdit(next, edit)).toBe(next);
    expect(() => applyDuctColorEdit({ ...p, componentColors: { [duct.id]: "#ffffff" } }, edit)).toThrow(/Conflitto/);
    expect(() => applyDuctColorEdit(p, { ...edit, color: "red" })).toThrow(/non valido/);
  });
  it("exports routes with stable ID and scenario membership", () => {
    const p = fixture();
    p.scenarios = [{ id: "a", label: "A" }, { id: "b", label: "B" }];
    const first = ductSnapshot(p);
    expect(first.length).toBeGreaterThan(0);
    expect(first[0].points.length).toBeGreaterThan(1);
    expect(first[0].scenarioIds).toEqual(["a", "b"]);
    expect(ductSnapshot(p).map((d) => d.id)).toEqual(first.map((d) => d.id));
  });
  it("moves an existing waypoint through the domain command and accepts an echo", () => {
    const p = fixture();
    const duct = ductSnapshot(p).find((d) => d.waypoints.length)!;
    const index = Math.floor(duct.waypoints.length / 2);
    const edit = { id: duct.id, index, baseRevision: duct.revision,
      baseWaypoints: duct.waypoints,
      baseEndpoints: [duct.points[0], duct.points.at(-1)!] as [typeof duct.points[0], typeof duct.points[0]],
      position: { ...duct.waypoints[index], x: duct.waypoints[index].x + 0.02 } };
    const next = applyDuctWaypointEdit(p, edit);
    expect(next.ducts!.find((d) => d.id === duct.id)!.waypoints[index].x).toBeCloseTo(edit.position.x);
    expect(applyDuctWaypointEdit(next, edit)).toBe(next);
  });
  it("converts floor-relative heights to world coordinates and back, including basement floors", () => {
    const p = fixture();
    const original = ductSnapshot(p).find((d) => d.waypoints.length)!;
    const lower = { ...p, floors: p.floors.map((floor) => ({ ...floor, elevationM: -4 })) };
    const duct = ductSnapshot(lower).find((d) => d.id === original.id)!;
    const index = Math.floor(duct.waypoints.length / 2);
    expect(duct.waypoints[index].z).toBeCloseTo(original.waypoints[index].z - 4);
    const edit = { id: duct.id, index, baseRevision: duct.revision,
      baseWaypoints: duct.waypoints,
      baseEndpoints: [duct.points[0], duct.points.at(-1)!] as [typeof duct.points[0], typeof duct.points[0]],
      position: { ...duct.waypoints[index], x: duct.waypoints[index].x + .02 } };
    const next = applyDuctWaypointEdit(lower, edit);
    expect(next.ducts!.find((d) => d.id === duct.id)!.waypoints[index].elevationM)
      .toBeCloseTo(edit.position.z + 4);
  });
  it("rejects stale endpoints and concurrent waypoint edits without changing project", () => {
    const p = fixture();
    const duct = ductSnapshot(p).find((d) => d.waypoints.length)!;
    expect(duct).toBeDefined();
    const edit = { id: duct.id, index: 0, baseRevision: duct.revision,
      baseWaypoints: duct.waypoints, baseEndpoints: [duct.points[0], duct.points.at(-1)!] as [typeof duct.points[0], typeof duct.points[0]],
      position: { ...duct.waypoints[0], x: duct.waypoints[0].x + 0.02 } };
    expect(() => applyDuctWaypointEdit(p, { ...edit, baseEndpoints: [{ ...edit.baseEndpoints[0], x: -9 }, edit.baseEndpoints[1]] })).toThrow(/estremi/);
    const changed = { ...p, ducts: p.ducts!.map((d) => d.id === duct.id ?
      { ...d, waypoints: d.waypoints.map((w, i) => i === 0 ? { ...w, y: w.y + 0.1 } : w) } : d) };
    expect(() => applyDuctWaypointEdit(changed, edit)).toThrow(/Conflitto/);
    const changedMode = { ...p, ducts: p.ducts!.map((d) => d.id === duct.id ?
      { ...d, decisionOrigin: "suggested" as const } : d) };
    expect(() => applyDuctWaypointEdit(changedMode, edit)).toThrow(/Conflitto/);
    expect(p.ducts!.find((d) => d.id === duct.id)!.waypoints[0].x).toBe(duct.waypoints[0].x);
  });
  it("rejects non-finite, out-of-bounds and locked edits", () => {
    const p = fixture();
    const d = ductSnapshot(p).find((item) => item.waypoints.length)!;
    const edit = { id: d.id, index: 0, baseRevision: d.revision, baseWaypoints: d.waypoints,
      baseEndpoints: [d.points[0], d.points.at(-1)!] as [typeof d.points[0], typeof d.points[0]], position: { ...d.waypoints[0], z: 31 } };
    expect(() => applyDuctWaypointEdit(p, edit)).toThrow(/non valido/);
    expect(() => applyDuctWaypointEdit(p, { ...edit, position: { ...edit.position, z: NaN } })).toThrow(/non valido/);
    const locked = { ...p, ducts: p.ducts!.map((item) => item.id === d.id ? { ...item, locked: true } : item) };
    const lockedDuct = ductSnapshot(locked).find((item) => item.id === d.id)!;
    expect(() => applyDuctWaypointEdit(locked, { ...edit, baseRevision: lockedDuct.revision, position: { ...d.waypoints[0], x: d.waypoints[0].x + .1 } })).toThrow(/Sblocca/);
  });
  it("rejects SketchUp color changes on locked ducts", () => {
    const p = fixture();
    const id = p.ducts![0].id;
    const locked = { ...p, ducts: p.ducts!.map(d => d.id === id ? { ...d, locked: true } : d) };
    const duct = ductSnapshot(locked).find(d => d.id === id)!;
    expect(() => applyDuctColorEdit(locked, { id, baseColor: duct.color, color: "#123456" })).toThrow(/Sblocca/);
    expect(locked.componentColors?.[id]).toBeUndefined();
  });

});
