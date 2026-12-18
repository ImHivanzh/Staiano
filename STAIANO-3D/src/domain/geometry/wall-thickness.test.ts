import { describe, expect, it } from "vitest";
import type { Wall } from "@/schemas/project";
import {
  addRectangle,
  addWall,
  createProject,
  newId,
  recomputeProject,
} from "@/domain/project";
import { validateProject } from "@/domain/validation";
import { roomRectSides } from "./dimensions";
import { saveOpening } from "./openings";
import { area, bounds, distance } from "./primitives";
import {
  applyWallThicknessPreservingInterior,
  growWallThickness,
  setWallsThickness,
  WALL_THICKNESS_STEP_M,
} from "./wall-thickness";
import { splitWall } from "./wall-commands";

const rectangle = () => {
  const empty = createProject();
  empty.projectSettings.externalWallThicknessM = 0.3;
  return addRectangle(empty, empty.floors[0].id, {
    width: 4.2,
    length: 3.8,
    height: 2.7,
    name: "Soggiorno",
  });
};
const axisBox = (
  walls: { start: { x: number; y: number }; end: { x: number; y: number } }[],
) => bounds(walls.flatMap((wall) => [wall.start, wall.end]));

describe("spessore di tutti i muri con quote interne invariate", () => {
  it("il passo Numpad cresce e riduce i muri esterni senza toccare la stanza", () => {
    const project = rectangle();
    const areaBefore = project.rooms[0].netAreaM2;
    const grown = growWallThickness(project, WALL_THICKNESS_STEP_M);
    expect(grown.projectSettings.externalWallThicknessM).toBeCloseTo(
      project.projectSettings.externalWallThicknessM + WALL_THICKNESS_STEP_M,
      9,
    );
    expect(grown.rooms[0].netAreaM2).toBeCloseTo(areaBefore, 6);
    const shrunk = growWallThickness(grown, -WALL_THICKNESS_STEP_M);
    expect(shrunk.projectSettings.externalWallThicknessM).toBeCloseTo(
      project.projectSettings.externalWallThicknessM,
      9,
    );
    expect(
      growWallThickness(project, 10).projectSettings.externalWallThicknessM,
    ).toBe(2);
    expect(
      growWallThickness(project, -10).projectSettings.externalWallThicknessM,
    ).toBe(0.01);
  });

  it("i muri esterni crescono verso l'esterno e la stanza non cambia", () => {
    const project = rectangle();
    const before = project.rooms[0];
    const next = applyWallThicknessPreservingInterior(project, {
      internalWallThicknessM: 0.1,
      externalWallThicknessM: 0.4,
    });
    expect(next.walls).toHaveLength(4);
    expect(
      next.walls.every(
        (wall) => wall.thickness === 0.4 && wall.type === "ESTERNO",
      ),
    ).toBe(true);
    expect(next.rooms).toHaveLength(1);
    const room = next.rooms.find((item) => item.id === before.id)!;
    expect(room.netAreaM2).toBeCloseTo(before.netAreaM2, 6);
    const sides = roomRectSides(room)!;
    expect(sides.width).toBeCloseTo(4.2, 6);
    expect(sides.length).toBeCloseTo(3.8, 6);
    const previous = axisBox(project.walls),
      current = axisBox(next.walls);
    expect(current.minX).toBeCloseTo(previous.minX - 0.05, 6);
    expect(current.maxX).toBeCloseTo(previous.maxX + 0.05, 6);
    expect(current.minY).toBeCloseTo(previous.minY - 0.05, 6);
    expect(current.maxY).toBeCloseTo(previous.maxY + 0.05, 6);
    expect(next.projectSettings.externalWallThicknessM).toBe(0.4);
  });

  it("cambia solo i muri esterni in blocco e conserva superfici e muri interni", () => {
    const base = rectangle();
    const project = addWall(
      base,
      base.floors[0].id,
      { x: 2.1, y: 0 },
      { x: 2.1, y: 3.8 },
    );
    const internal = project.walls.filter((wall) => wall.type === "INTERNO"),
      roomAreas = new Map(
        project.rooms.map((room) => [room.id, area(room.polygon)]),
      );
    const next = applyWallThicknessPreservingInterior(
      project,
      { internalWallThicknessM: 0.1, externalWallThicknessM: 0.6 },
      "ESTERNO",
    );
    expect(
      next.walls
        .filter((wall) => wall.type === "ESTERNO")
        .every((wall) => wall.thickness === 0.6),
    ).toBe(true);
    for (const wall of next.walls.filter((item) => item.type === "INTERNO")) {
      const previous = internal.find((item) => item.id === wall.id)!;
      expect(wall.thickness).toBe(previous.thickness);
      expect(wall.start.x).toBeCloseTo(previous.start.x, 10);
      // Il capo appoggiato segue l'asse del perimetrale, cresciuto in fuori.
      expect(wall.start.y).toBeCloseTo(previous.start.y - 0.15, 10);
      expect(wall.end.x).toBeCloseTo(previous.end.x, 10);
      expect(wall.end.y).toBeCloseTo(previous.end.y, 10);
    }
    // Il tramezzo non chiude il lato opposto: la stanza resta una sola.
    expect(next.rooms).toHaveLength(1);
    for (const room of next.rooms)
      expect(area(room.polygon)).toBeCloseTo(roomAreas.get(room.id)!, 6);
  });

  it("l'apertura resta nella stessa posizione della faccia interna", () => {
    const project = rectangle();
    const withOpening = saveOpening(project, project.walls[0].id, {
      type: "door",
      offsetM: 1,
      widthM: 0.9,
      heightM: 2.1,
      sillHeightM: 0,
    });
    const next = applyWallThicknessPreservingInterior(withOpening, {
      internalWallThicknessM: 0.1,
      externalWallThicknessM: 0.4,
    });
    const wall = next.walls.find(
      (item) => item.id === withOpening.walls[0].id,
    )!;
    const opening = next.openings[0];
    expect(opening.offsetM).toBeCloseTo(1.05, 6);
    expect(wall.start.x + opening.offsetM).toBeCloseTo(1, 6);
  });

  it("i muri interni allontanano gli ambienti senza ridurne le quote", () => {
    const project = rectangle();
    const divided = addWall(
      project,
      project.floors[0].id,
      { x: 2, y: 0 },
      { x: 2, y: 4.1 },
    );
    expect(divided.rooms).toHaveLength(2);
    const previous = new Map(divided.rooms.map((room) => [room.id, room]));
    const next = applyWallThicknessPreservingInterior(divided, {
      internalWallThicknessM: 0.2,
      externalWallThicknessM: 0.3,
    });
    expect(next.rooms).toHaveLength(2);
    for (const room of next.rooms) {
      const old = previous.get(room.id);
      expect(old).toBeDefined();
      expect(area(room.polygon)).toBeCloseTo(area(old!.polygon), 6);
      const oldSides = roomRectSides(old!)!,
        sides = roomRectSides(room)!;
      expect(sides.width).toBeCloseTo(oldSides.width, 6);
      expect(sides.length).toBeCloseTo(oldSides.length, 6);
    }
    const partition = next.walls.find(
      (wall) =>
        Math.abs(wall.start.x - wall.end.x) < 1e-9 && wall.thickness === 0.2,
    );
    expect(partition).toBeDefined();
    const left = next.rooms.toSorted(
        (a, b) => bounds(a.polygon).maxX - bounds(b.polygon).maxX,
      )[0],
      right = next.rooms.find((room) => room.id !== left.id)!;
    expect(bounds(right.polygon).minX - bounds(left.polygon).maxX).toBeCloseTo(
      0.2,
      6,
    );
    expect(
      validateProject(next).find((check) => check.code === "overlap")?.status,
    ).toBe("valid");
    expect(
      validateProject(next).find((check) => check.code === "walls")?.status,
    ).toBe("valid");
    expect(
      next.rooms.reduce((sum, room) => sum + room.netAreaM2, 0),
    ).toBeCloseTo(
      divided.rooms.reduce((sum, room) => sum + room.netAreaM2, 0),
      6,
    );
  });

  it("ridurre lo spessore mantiene le quote e restringe l'ingombro", () => {
    const project = rectangle();
    const before = project.rooms[0];
    const next = applyWallThicknessPreservingInterior(project, {
      internalWallThicknessM: 0.1,
      externalWallThicknessM: 0.2,
    });
    expect(
      next.walls.every(
        (wall) =>
          wall.thickness === 0.2 && distance(wall.start, wall.end) > 0.05,
      ),
    ).toBe(true);
    expect(next.rooms[0].netAreaM2).toBeCloseTo(before.netAreaM2, 6);
    const previous = axisBox(project.walls),
      current = axisBox(next.walls);
    expect(current.minX).toBeCloseTo(previous.minX + 0.05, 6);
    expect(current.maxY).toBeCloseTo(previous.maxY - 0.05, 6);
  });

  it("una griglia di quattro ambienti resta in quota", () => {
    const project = rectangle();
    const floorId = project.floors[0].id;
    const divided = addWall(
      addWall(project, floorId, { x: 2, y: 0 }, { x: 2, y: 4.1 }),
      floorId,
      { x: 0, y: 2 },
      { x: 4.5, y: 2 },
    );
    expect(divided.rooms).toHaveLength(4);
    const previous = new Map(divided.rooms.map((room) => [room.id, room]));
    const next = applyWallThicknessPreservingInterior(divided, {
      internalWallThicknessM: 0.2,
      externalWallThicknessM: 0.4,
    });
    expect(next.rooms).toHaveLength(4);
    for (const room of next.rooms) {
      const old = previous.get(room.id);
      expect(old).toBeDefined();
      expect(area(room.polygon)).toBeCloseTo(area(old!.polygon), 6);
      expect(room.netAreaM2).toBeCloseTo(old!.netAreaM2, 6);
    }
    expect(
      validateProject(next).find((check) => check.code === "overlap")?.status,
    ).toBe("valid");
    expect(
      validateProject(next).find((check) => check.code === "closure")?.status,
    ).not.toBe("warning");
  });

  it("conserva la connessione di un lato diviso in segmenti collineari", () => {
    const project = rectangle();
    const split = splitWall(project, project.walls[0].id, 2.65);
    expect(split.walls).toHaveLength(5);
    const before = split.rooms[0];
    const next = applyWallThicknessPreservingInterior(split, {
      internalWallThicknessM: 0.1,
      externalWallThicknessM: 0.4,
    });
    expect(next.walls).toHaveLength(5);
    expect(next.rooms).toHaveLength(1);
    expect(next.rooms[0].netAreaM2).toBeCloseTo(before.netAreaM2, 6);
    expect(
      validateProject(next).find((check) => check.code === "closure")?.status,
    ).not.toBe("warning");
  });

  it("non unisce i nodi di piani sovrapposti in pianta", () => {
    const project = rectangle();
    const first = project.floors[0];
    const upper = { ...first, id: crypto.randomUUID(), name: "Primo piano" };
    const stacked = addRectangle(
      { ...project, floors: [...project.floors, upper] },
      upper.id,
      { width: 4.2, length: 3.8, height: 2.7, name: "Camera" },
    );
    const before = new Map(
      stacked.rooms.map((room) => [room.id, area(room.polygon)] as const),
    );
    const next = applyWallThicknessPreservingInterior(stacked, {
      internalWallThicknessM: 0.1,
      externalWallThicknessM: 0.4,
    });
    expect(next.rooms).toHaveLength(2);
    for (const room of next.rooms) {
      const previous = before.get(room.id);
      expect(previous).toBeDefined();
      expect(area(room.polygon)).toBeCloseTo(previous!, 6);
    }
    for (const floor of next.floors) {
      expect(
        next.walls
          .filter((wall) => wall.floorId === floor.id)
          .every((wall) => wall.thickness === 0.4),
      ).toBe(true);
    }
  });

  it("una lunga fila di ambienti converge senza scostamenti", () => {
    const count = 20,
      step = 3,
      depth = 4;
    const empty = createProject(),
      floorId = empty.floors[0].id;
    const walls: Wall[] = [];
    for (let i = 0; i <= count; i++)
      walls.push({
        id: newId(),
        floorId,
        start: { x: i * step, y: 0 },
        end: { x: i * step, y: depth },
        thickness: i === 0 || i === count ? 0.3 : 0.1,
        type:
          i === 0 || i === count ? ("ESTERNO" as const) : ("INTERNO" as const),
        height: null,
        locked: false,
      });
    for (const y of [0, depth])
      walls.push({
        id: newId(),
        floorId,
        start: { x: 0, y },
        end: { x: count * step, y },
        thickness: 0.3,
        type: "ESTERNO" as const,
        height: null,
        locked: false,
      });
    const project = recomputeProject({ ...empty, walls });
    expect(project.rooms).toHaveLength(count);
    const before = new Map(
      project.rooms.map((room) => [room.id, area(room.polygon)]),
    );
    const next = applyWallThicknessPreservingInterior(project, {
      internalWallThicknessM: 0.2,
      externalWallThicknessM: 0.4,
    });
    expect(next.rooms).toHaveLength(count);
    for (const room of next.rooms)
      expect(area(room.polygon)).toBeCloseTo(before.get(room.id)!, 6);
  });

  it("rifiuta di spostare muri bloccati e spessori fuori scala", () => {
    const project = rectangle();
    const locked = {
      ...project,
      walls: project.walls.map((wall) => ({ ...wall, locked: true })),
    };
    expect(() =>
      applyWallThicknessPreservingInterior(locked, {
        internalWallThicknessM: 0.1,
        externalWallThicknessM: 0.4,
      }),
    ).toThrow(/Sbloccare/);
    expect(() =>
      applyWallThicknessPreservingInterior(project, {
        internalWallThicknessM: 0.1,
        externalWallThicknessM: 0,
      }),
    ).toThrow(/Spessore/);
  });
});

describe("spessore scelto mentre si traccia il muro", () => {
  it("il nuovo tratto usa la misura del Numpad invece di quella del progetto", () => {
    const project = rectangle();
    const added = addWall(
      project,
      project.floors[0].id,
      { x: 10, y: 10 },
      { x: 12, y: 10 },
      "INTERNO",
      0.25,
    );
    expect(added.walls.at(-1)!.thickness).toBe(0.25);
  });

  it("senza scelta resta la misura interna del progetto", () => {
    const project = rectangle();
    const added = addWall(
      project,
      project.floors[0].id,
      { x: 10, y: 10 },
      { x: 12, y: 10 },
    );
    expect(added.walls.at(-1)!.thickness).toBe(
      project.projectSettings.internalWallThicknessM,
    );
  });
});

describe("spessore di un solo muro", () => {
  it("cresce verso l'esterno: la stanza resta uguale", () => {
    const project = rectangle();
    const wall = project.walls[0];
    const next = setWallsThickness(project, new Set([wall.id]), 0.5);
    expect(next.walls.find((w) => w.id === wall.id)!.thickness).toBe(0.5);
    expect(next.walls.filter((w) => w.thickness === 0.3)).toHaveLength(3);
    expect(next.rooms[0].netAreaM2).toBeCloseTo(project.rooms[0].netAreaM2, 6);
    const before = axisBox(project.walls),
      after = axisBox(next.walls);
    // Un solo lato si sposta, di mezzo incremento, verso fuori.
    expect(
      before.minX -
        after.minX +
        (after.maxX - before.maxX) +
        (before.minY - after.minY) +
        (after.maxY - before.maxY),
    ).toBeCloseTo(0.1, 6);
    expect(project.projectSettings.externalWallThicknessM).toBe(
      next.projectSettings.externalWallThicknessM,
    );
  });

  it("un tratto di un lato diviso: cresce tutto il lato", () => {
    const project = rectangle();
    const split = splitWall(project, project.walls[0].id, 2.65);
    const half = split.walls.find(
      (w) => !project.walls.some((o) => o.id === w.id),
    )!;
    const next = setWallsThickness(split, new Set([half.id]), 0.5);
    expect(next.walls.filter((w) => w.thickness === 0.5)).toHaveLength(2);
    expect(next.rooms[0].netAreaM2).toBeCloseTo(split.rooms[0].netAreaM2, 6);
  });
});
