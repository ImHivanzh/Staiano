import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import {
  architecturalWallHeight,
  cameraInsideWall,
  measuredOpenings,
  roomWallSpan,
  wallPanels,
  type ArchitecturalOpening,
} from "./architecture-geometry";

function setup() {
  const project = createProject();
  return addRectangle(project, project.floors[0].id, {
    width: 4.2,
    length: 3.8,
    height: 2.7,
    name: "Soggiorno",
  });
}
const openingFor = (
  p: ReturnType<typeof setup>,
  values: Partial<ArchitecturalOpening> = {},
): ArchitecturalOpening => ({
  id: "opening",
  wallId: p.walls[0].id,
  floorId: p.floors[0].id,
  offsetM: 0.5,
  widthM: 1.2,
  heightM: 1.3,
  type: "window",
  sillHeightM: null,
  ...values,
});

describe("realistic architecture uses measured geometry", () => {
  it("leaves windows with unknown sill uncut, but cuts doors from floor", () => {
    const p = setup();
    expect(measuredOpenings(p.walls[0], [openingFor(p)], 2.7)).toEqual([]);
    const door = measuredOpenings(
      p.walls[0],
      [openingFor(p, { type: "door", heightM: 2.1 })],
      2.7,
    )[0];
    expect(door.bottom).toBe(0);
    expect(door.top).toBe(2.1);
    expect(door.headClipped).toBe(false);
  });
  it("removes exact measured window area and keeps its sill masonry", () => {
    const p = setup();
    const holes = measuredOpenings(
      p.walls[0],
      [openingFor(p, { sillHeightM: 0.9 })],
      2.7,
    );
    const panels = wallPanels(4.2, 2.7, holes);
    const area = panels.reduce(
      (sum, panel) =>
        sum + (panel.right - panel.left) * (panel.top - panel.bottom),
      0,
    );
    expect(area).toBeCloseTo(4.2 * 2.7 - 1.2 * 1.3, 10);
    expect(
      panels.some((r) => r.left === 0.5 && r.bottom === 0 && r.top === 0.9),
    ).toBe(true);
  });
  it("cutaway clips door geometry, never draws a false lowered lintel", () => {
    const p = setup();
    const holes = measuredOpenings(
      p.walls[0],
      [openingFor(p, { type: "door", heightM: 2.1 })],
      0.72,
    );
    expect(holes[0].top).toBe(0.72);
    expect(holes[0].headClipped).toBe(true);
    const panels = wallPanels(4.2, 0.72, holes);
    expect(
      panels.reduce(
        (sum, r) => sum + (r.right - r.left) * (r.top - r.bottom),
        0,
      ),
    ).toBeCloseTo((4.2 - 1.2) * 0.72, 10);
  });
  it("keeps longest shared-room height and only clips isolated wall span", () => {
    const p = setup();
    expect(
      architecturalWallHeight(
        p.walls[0],
        [...p.rooms, { ...p.rooms[0], heightM: 3.1 }],
        2.6,
      ),
    ).toBe(3.1);
    expect(
      architecturalWallHeight({ ...p.walls[0], height: 2.2 }, p.rooms, 2.6),
    ).toBe(2.2);
    const wall = { ...p.walls[0], end: { x: 10, y: 0 }, thickness: 0.2 };
    const room = {
      ...p.rooms[0],
      polygon: [
        { x: 0.1, y: 0.1 },
        { x: 4.1, y: 0.1 },
        { x: 4.1, y: 3.7 },
        { x: 0.1, y: 3.7 },
      ],
    };
    const span = roomWallSpan(wall, room);
    expect(span.start).toBeCloseTo(0);
    expect(span.end).toBeCloseTo(4.2);
  });
  it("detects a camera inside a wall, not beside it or above it", () => {
    const p = setup();
    const wall = p.walls[0];
    const mid = {
      x: (wall.start.x + wall.end.x) / 2,
      y: (wall.start.y + wall.end.y) / 2,
    };
    // Sul filo del muro, sotto la sua altezza (2.7 dal progetto di setup).
    expect(cameraInsideWall(mid, 1.5, p.walls, p.rooms, 2.7)).toBe(true);
    expect(
      cameraInsideWall(
        { x: mid.x, y: mid.y + wall.thickness / 2 + 0.01 },
        1.5,
        p.walls,
        p.rooms,
        2.7,
      ),
    ).toBe(false);
    // Sopra il muro non è più «dentro» anche stando sul suo filo.
    expect(cameraInsideWall(mid, 2.7, p.walls, p.rooms, 2.7)).toBe(false);
    expect(cameraInsideWall(mid, 3.1, p.walls, p.rooms, 2.7)).toBe(false);
    // Altezza esplicita del muro vince su quella della stanza.
    const low = { ...wall, height: 1.2 };
    expect(cameraInsideWall(mid, 1.5, [low], p.rooms, 2.7)).toBe(false);
    expect(cameraInsideWall(mid, 1.1, [low], p.rooms, 2.7)).toBe(true);
  });
  it("does not flag a camera standing in a measured doorway or window", () => {
    const p = setup();
    const wall = p.walls[0];
    // Porta da 1.2 m a partire da 0.5 m lungo il muro, alta 2.1 m.
    const pointInDoor = { x: wall.start.x + 1.1, y: wall.start.y };
    const door = openingFor(p, { type: "door", heightM: 2.1 });
    expect(
      cameraInsideWall(pointInDoor, 1.5, p.walls, p.rooms, 2.7, [door]),
    ).toBe(false);
    // Sopra il falso telaio della porta il pieno ricomincia.
    expect(
      cameraInsideWall(pointInDoor, 2.3, p.walls, p.rooms, 2.7, [door]),
    ).toBe(true);
    // Finestra con davanzale noto: dentro lo span e sopra il davanzale è vano.
    const win = openingFor(p, { sillHeightM: 0.9, heightM: 1.3 });
    expect(
      cameraInsideWall(pointInDoor, 1.5, p.walls, p.rooms, 2.7, [win]),
    ).toBe(false);
    // Sotto il davanzale c'è il muretto: avviso giusto.
    expect(
      cameraInsideWall(pointInDoor, 0.5, p.walls, p.rooms, 2.7, [win]),
    ).toBe(true);
    // Finestra senza davanzale misurato: nessun vano presunto.
    const unknown = openingFor(p, { sillHeightM: null });
    expect(
      cameraInsideWall(pointInDoor, 1.5, p.walls, p.rooms, 2.7, [unknown]),
    ).toBe(true);
  });
  it("keeps a 1cm jitter margin at the inner wall face (F8)", () => {
    const p = setup();
    // Muro sintetico lungo 4 m esatti (aritmetica esatta in virgola mobile).
    const wall = {
      ...p.walls[0],
      start: { x: 0, y: 0 },
      end: { x: 4, y: 0 },
      thickness: 0.25,
    };
    // Esattamente al filo interno (thickness/2): appoggiata, non dentro.
    expect(
      cameraInsideWall({ x: 2, y: 0.125 }, 1.5, [wall], p.rooms, 2.7),
    ).toBe(false);
    // 2 cm dentro il filo: dentro.
    expect(
      cameraInsideWall({ x: 2, y: 0.105 }, 1.5, [wall], p.rooms, 2.7),
    ).toBe(true);
    expect(
      cameraInsideWall({ x: 2, y: 0 }, 1.5, [wall], p.rooms, 2.7),
    ).toBe(true);
  });
  it("treats opening span as half-open and door head as solid (F8)", () => {
    const p = setup();
    const wall = {
      ...p.walls[0],
      start: { x: 0, y: 0 },
      end: { x: 4, y: 0 },
      thickness: 0.25,
    };
    const door = openingFor(p, {
      type: "door",
      offsetM: 0.5,
      widthM: 1.5,
      heightM: 2.1,
    });
    const at = (x: number, y = 1.5) =>
      cameraInsideWall({ x, y: 0 }, y, [wall], p.rooms, 2.7, [door]);
    expect(at(1.99)).toBe(false); // dentro il vano, prima dello stipite
    expect(at(2)).toBe(true); // bordo fine: stipite finale = pieno
    expect(at(1, 2.1)).toBe(true); // cameraY al falso telaio: pieno
    expect(at(1, 2.09)).toBe(false);
  });
  it("detects inside a diagonal wall by perpendicular distance (F8)", () => {
    const p = setup();
    const wall = {
      ...p.walls[0],
      start: { x: 0, y: 0 },
      end: { x: 3, y: 3 },
      thickness: 0.25,
    };
    const mid = { x: 1.5, y: 1.5 };
    const n = { x: -Math.SQRT1_2, y: Math.SQRT1_2 };
    const at = (d: number) =>
      cameraInsideWall(
        { x: mid.x + n.x * d, y: mid.y + n.y * d },
        1.5,
        [wall],
        p.rooms,
        2.7,
      );
    expect(at(0)).toBe(true);
    expect(at(0.25 / 2 - 0.02)).toBe(true);
    expect(at(0.25 / 2 + 0.05)).toBe(false);
  });
  it("unites overlapping holes without duplicate removed area", () => {
    const p = setup();
    const holes = measuredOpenings(
      p.walls[0],
      [
        openingFor(p, { type: "door", widthM: 1, heightM: 2 }),
        openingFor(p, {
          id: "b",
          type: "door",
          offsetM: 1,
          widthM: 1,
          heightM: 2,
        }),
      ],
      2.7,
    );
    const panels = wallPanels(4.2, 2.7, holes);
    expect(
      panels.reduce(
        (sum, r) => sum + (r.right - r.left) * (r.top - r.bottom),
        0,
      ),
    ).toBeCloseTo(4.2 * 2.7 - 1.5 * 2, 10);
  });
});
