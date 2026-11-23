import { describe, expect, it } from "vitest";
import { createProject, recomputeProject } from "@/domain/project";
import { wallRun } from "./wall-runs";
import { weldWalls } from "./weld-walls";
import type { Wall } from "@/schemas/project";

const base = createProject();
const floorId = base.floors[0].id;
const wall = (id: string, a: [number, number], b: [number, number]): Wall => ({
  ...(base.walls[0] ?? ({} as Wall)),
  id,
  floorId,
  start: { x: a[0], y: a[1] },
  end: { x: b[0], y: b[1] },
  thickness: 0.1,
});
const project = (walls: Wall[]) => ({ ...base, walls });

describe("saldatura dei muri quasi coincidenti", () => {
  it("porta sullo stesso nodo estremi a 1-3 cm e toglie i muri ridotti a un punto", () => {
    const out = weldWalls(
      project([
        wall("a", [0, 0], [4, 0]),
        wall("b", [4.01, 0], [4, 3]),
        wall("c", [4, 3], [4.03, 3]),
        wall("z", [4, 3], [4, 3]),
      ]),
    );
    const b = out.walls.find((w) => w.id === "b")!;
    expect(b.start).toEqual({ x: 4, y: 0 });
    expect(out.walls.map((w) => w.id)).toEqual(["a", "b"]);
  });
  it("appoggia un estremo quasi a contatto con un altro muro", () => {
    const out = weldWalls(
      project([wall("a", [0, 0], [6, 0]), wall("t", [3, 0.02], [3, 4])]),
    );
    expect(out.walls[1].start).toEqual({ x: 3, y: 0 });
  });
  it("non tocca muri distanti e restituisce lo stesso progetto", () => {
    const p = project([wall("a", [0, 0], [4, 0]), wall("b", [4, 0.2], [4, 3])]);
    expect(weldWalls(p)).toBe(p);
  });
  it("richiude una stanza con giunti sfalsati di 1-3 cm e unisce i muri sullo stesso asse", () => {
    const out = recomputeProject(
      project([
        wall("n1", [0, 0], [3, 0]),
        wall("n2", [3.02, 0.01], [6, 0]),
        wall("e", [6, 0], [6.01, 4]),
        wall("s", [6.01, 4], [0, 4]),
        wall("w", [0, 4], [0, 0]),
        wall("d", [3, 0], [3, 4]),
      ]),
    );
    expect(out.rooms.every((r) => r.geometryStatus === "closed")).toBe(true);
    expect(out.rooms).toHaveLength(2);
    expect(wallRun(out, "n1")!.walls).toHaveLength(2);
    expect(wallRun(out, "e")!.walls).toHaveLength(1);
    expect(out.walls.find((w) => w.id === "e")!.end.x).toBe(
      out.walls.find((w) => w.id === "e")!.start.x,
    );
  });
});
