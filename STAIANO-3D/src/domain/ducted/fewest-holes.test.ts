import { describe, expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { fewestWallRooms, routeWithFewestHoles } from "./fewest-holes";

const room = (id: string, x: number, y: number, w: number, h: number) => ({
  id,
  floorId: "p",
  geometryStatus: "closed" as const,
  centroid: { x: x + w / 2, y: y + h / 2 },
  polygon: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ],
});
// Tre stanze in fila e un corridoio sopra che le tocca tutte.
const project = {
  rooms: [
    room("a", 0, 0, 3, 3),
    room("b", 3.1, 0, 3, 3),
    room("c", 6.2, 0, 3, 3),
    room("corridoio", 0, 3.1, 9.2, 1),
    room("isolata", 20, 0, 3, 3),
  ],
} as unknown as Project;

describe("fewestWallRooms", () => {
  it("passa dal corridoio solo quando fa meno fori, a parità il più corto", () => {
    expect(fewestWallRooms(project, "p", "a", "c")).toEqual(["a", "b", "c"]);
    expect(fewestWallRooms(project, "p", "a", "b")).toEqual(["a", "b"]);
  });
  it("null se non collegate", () => {
    expect(fewestWallRooms(project, "p", "a", "isolata")).toBeNull();
  });
});

describe("routeWithFewestHoles", () => {
  const walled = {
    walls: [1, 2].map((x) => ({
      floorId: "p",
      start: { x, y: -1 },
      end: { x, y: 1 },
    })),
  } as unknown as Project;
  const line = (to: number) => [
    { x: 0, y: 0 },
    { x: to, y: 0 },
  ];
  it("vincola solo se serve e solo se fora meno", () => {
    const run = (chain: string[], bound: number) =>
      routeWithFewestHoles(walled, "p", chain, (rooms) =>
        line(rooms ? bound : 3),
      )[1].x;
    expect(run(["a", "b"], 1.5)).toBe(1.5);
    expect(run(["a", "b"], 4)).toBe(3);
    expect(run(["a", "b", "c"], 1.5)).toBe(3);
  });
});
