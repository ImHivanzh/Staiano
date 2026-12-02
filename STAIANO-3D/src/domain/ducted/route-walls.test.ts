import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { pointInPolygon } from "../geometry/primitives";
import { routeRoomPolygons } from "./routes";

/**
 * Due stanze affiancate divise da un muro da 20 cm (asse a x = 4): il muro va
 * da 3,90 a 4,10. La stanza scelta è solo la prima.
 */
function project() {
  const wall = {
    id: "w",
    floorId: "f",
    start: { x: 4, y: 0 },
    end: { x: 4, y: 4 },
    thickness: 0.2,
    type: "INTERNO" as const,
    height: null,
    locked: false,
  };
  return {
    floors: [{ id: "f" }],
    walls: [wall],
    rooms: [
      {
        id: "a",
        floorId: "f",
        name: "Salone",
        polygon: [
          { x: 0, y: 0 },
          { x: 3.9, y: 0 },
          { x: 3.9, y: 4 },
          { x: 0, y: 4 },
        ],
        wallIds: ["w"],
        geometryStatus: "closed" as const,
        centroid: { x: 1.95, y: 2 },
      },
      {
        id: "b",
        floorId: "f",
        name: "Camera 2",
        polygon: [
          { x: 4.1, y: 0 },
          { x: 8, y: 0 },
          { x: 8, y: 4 },
          { x: 4.1, y: 4 },
        ],
        wallIds: ["w"],
        geometryStatus: "closed" as const,
        centroid: { x: 6.05, y: 2 },
      },
    ],
  } as unknown as Project;
}

it("il muro condiviso con una stanza non scelta vale solo dalla parte scelta", () => {
  const polygons = routeRoomPolygons(project(), "f", ["a"])!;
  const inside = (x: number, y: number) =>
    polygons.some((polygon) => pointInPolygon({ x, y }, polygon));
  // Metà della stanza scelta: percorso ammesso.
  expect(inside(3.95, 2)).toBe(true);
  // Metà della stanza accanto: il tubo non ci cammina.
  expect(inside(4.05, 2)).toBe(false);
  expect(inside(6, 2)).toBe(false);
});

it("fra due stanze scelte il muro è percorso per intero", () => {
  const polygons = routeRoomPolygons(project(), "f", ["a", "b"])!;
  const inside = (x: number, y: number) =>
    polygons.some((polygon) => pointInPolygon({ x, y }, polygon));
  expect(inside(3.95, 2)).toBe(true);
  expect(inside(4.05, 2)).toBe(true);
});

it("la stanza non chiusa annulla il vincolo", () => {
  const p = project();
  p.rooms[1].geometryStatus = "unresolved";
  expect(routeRoomPolygons(p, "f", ["a", "b"])).toBeNull();
});
