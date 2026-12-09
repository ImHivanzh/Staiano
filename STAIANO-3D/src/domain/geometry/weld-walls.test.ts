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
  it("dopo uno snap a T riallinea la box: la coppia successiva non viene potata sulla geometria vecchia", () => {
    // m si inclina quando il suo estremo si appoggia a d (y=0.03); l'estremo
    // di t a y=0.06 è oltre la vecchia box di m (+tolleranza) ma vicino al
    // segmento inclinato: senza riallineo verrebbe potato in questa passata.
    const out = weldWalls(
      project([
        wall("m", [0, 0], [2, 0]),
        wall("d", [1, 0.03], [3, 0.03]),
        wall("t", [1.9, 0.06], [1.9, 2]),
      ]),
    );
    expect(out.walls.find((w) => w.id === "m")!.end).toEqual({ x: 2, y: 0.03 });
    const t = out.walls.find((w) => w.id === "t")!;
    expect(t.start.x).toBeCloseTo(1.9005, 3);
    expect(t.start.y).toBeCloseTo(0.0285, 3);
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
