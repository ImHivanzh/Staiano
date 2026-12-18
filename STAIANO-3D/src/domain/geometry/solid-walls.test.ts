import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import {
  drillsSolidWall,
  indoorRoute,
  segmentInsideFloor,
  floorRoutingPolygons,
} from "./indoor-route";

/** Due stanze 4×4 divise dal muro x=4; porta facoltativa a y 1…2. */
function project(drillable: boolean | undefined, door = false) {
  const room = (id: string, x: number) => ({
    id,
    floorId: "f",
    geometryStatus: "closed",
    wallIds: ["w"],
    polygon: [
      { x, y: 0 },
      { x: x + 4, y: 0 },
      { x: x + 4, y: 4 },
      { x, y: 4 },
    ],
  });
  return {
    rooms: [room("a", 0), room("b", 4)],
    walls: [
      {
        id: "w",
        floorId: "f",
        start: { x: 4, y: 0 },
        end: { x: 4, y: 4 },
        thickness: 0.1,
        drillable,
      },
    ],
    openings: door
      ? [{ wallId: "w", type: "door", offsetM: 1, widthM: 1 }]
      : [],
  } as unknown as Project;
}
const a = { x: 2, y: 3 },
  b = { x: 6, y: 3 };

it("forabile di default", () => {
  const p = project(undefined);
  expect(drillsSolidWall(p, "f", [a, b])).toBe(false);
  expect(segmentInsideFloor(a, b, floorRoutingPolygons(p, "f"))).toBe(true);
  expect(indoorRoute(p, "f", a, b).length).toBeGreaterThan(1);
});

it("non forabile: nessun percorso attraverso il muro", () => {
  const p = project(false);
  expect(segmentInsideFloor(a, b, floorRoutingPolygons(p, "f"))).toBe(false);
  expect(indoorRoute(p, "f", a, b)).toEqual([]);
});

it("non forabile con porta: si passa dal vano", () => {
  const p = project(false, true);
  const route = indoorRoute(p, "f", a, b);
  expect(route.length).toBeGreaterThan(2);
  expect(drillsSolidWall(p, "f", route)).toBe(false);
});
