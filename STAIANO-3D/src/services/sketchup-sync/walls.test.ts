import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { saveOpening } from "@/domain/geometry/openings";
import type { Project } from "@/schemas/project";
import { WALL_SYNC_CAP, applyWallEndpointEdit, wallSnapshot } from "./walls";

function project(): Project {
  const p = createProject();
  return addRectangle(p, p.floors[0].id, {
    width: 4.2,
    length: 3.8,
    height: 2.7,
    name: "Stanza",
  });
}

describe("SketchUp wall sync", () => {
  it("exports floor elevations, openings and fallback height", () => {
    let p = project();
    const wall = p.walls[0];
    p = saveOpening(p, wall.id, {
      type: "window", offsetM: 2.5, widthM: 1, heightM: 1.2, sillHeightM: 0.9,
    });
    p = saveOpening(p, wall.id, {
      type: "door", offsetM: 0.5, widthM: 0.9, heightM: 2.1, sillHeightM: 0.4,
    });
    const upper = { ...p.floors[0], id: "floor-upper", elevationM: 3.1 };
    p = {
      ...p,
      floors: [...p.floors, upper],
      walls: [
        ...p.walls,
        { ...wall, id: "wall-upper", floorId: upper.id, start: { x: 0, y: 9 }, end: { x: 3, y: 9 } },
        { ...wall, id: "wall-curve", curveId: "curve-1", start: { x: 0, y: 8 }, end: { x: 3, y: 8 } },
      ],
    };
    const snap = wallSnapshot(p);
    const first = snap.find((item) => item.id === wall.id)!;
    expect(first.start.z).toBe(p.floors[0].elevationM);
    expect(first.heightM).toBe(2.7);
    expect(first.openings.map((o) => o.type)).toEqual(["door", "window"]);
    expect(first.openings[0].sillHeightM).toBe(0);
    expect(first.openings[1].sillHeightM).toBeCloseTo(0.9);
    expect(snap.find((item) => item.id === "wall-upper")!.start.z).toBeCloseTo(3.1);
    expect(snap.some((item) => item.id === "wall-curve")).toBe(false);
  });

  it("caps the payload at WALL_SYNC_CAP walls in array order", () => {
    const base = project();
    const template = base.walls[0];
    const many = Array.from({ length: WALL_SYNC_CAP + 5 }, (_, i) => ({
      ...template,
      id: `wall-${i}`,
    }));
    const snap = wallSnapshot({ ...base, walls: many });
    expect(snap).toHaveLength(WALL_SYNC_CAP);
    expect(snap.at(-1)!.id).toBe(`wall-${WALL_SYNC_CAP - 1}`);
  });

  it("moves an endpoint through setWallEndpoints and the joint follows", () => {
    const p = project();
    const wall = p.walls[0];
    const current = wallSnapshot(p).find((item) => item.id === wall.id)!;
    const position = { x: wall.start.x + 0.1, y: wall.start.y + 0.05 };
    const edit = {
      id: wall.id, index: 0 as const, baseRevision: current.revision,
      baseStart: { x: wall.start.x, y: wall.start.y },
      baseEnd: { x: wall.end.x, y: wall.end.y },
      position,
    };
    const next = applyWallEndpointEdit(p, edit);
    const moved = next.walls.find((item) => item.id === wall.id)!;
    expect(moved.start).toEqual(position);
    const neighbour = p.walls.find((item) =>
      item.id !== wall.id &&
      ((item.start.x === wall.start.x && item.start.y === wall.start.y) ||
        (item.end.x === wall.start.x && item.end.y === wall.start.y)))!;
    const movedNeighbour = next.walls.find((item) => item.id === neighbour.id)!;
    expect([movedNeighbour.start, movedNeighbour.end]).toContainEqual(position);
    expect(applyWallEndpointEdit(next, edit)).toBe(next);
  });

  it("rejects revision conflicts, stale endpoints and locked walls", () => {
    const p = project();
    const wall = p.walls[0];
    const current = wallSnapshot(p).find((item) => item.id === wall.id)!;
    const edit = {
      id: wall.id, index: 1 as const, baseRevision: current.revision,
      baseStart: { x: wall.start.x, y: wall.start.y },
      baseEnd: { x: wall.end.x, y: wall.end.y },
      position: { x: wall.end.x + 0.2, y: wall.end.y },
    };
    const changed = {
      ...p,
      walls: p.walls.map((item) => item.id === wall.id ? { ...item, thickness: 0.3 } : item),
    };
    expect(() => applyWallEndpointEdit(changed, edit)).toThrow(/Conflitto/);
    expect(() => applyWallEndpointEdit(p, {
      ...edit, baseEnd: { x: wall.end.x + 1, y: wall.end.y },
    })).toThrow(/non valida/);
    const locked = {
      ...p,
      walls: p.walls.map((item) => item.id === wall.id ? { ...item, locked: true } : item),
    };
    const lockedCurrent = wallSnapshot(locked).find((item) => item.id === wall.id)!;
    expect(() => applyWallEndpointEdit(locked, {
      ...edit, baseRevision: lockedCurrent.revision,
    })).toThrow(/Sbloccare la parete/);
    expect(() => applyWallEndpointEdit(p, { ...edit, id: "missing" })).toThrow(/eliminata/);
  });
});
