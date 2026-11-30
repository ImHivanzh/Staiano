import { expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { pdfQaFixture } from "../../../scripts/verification/pdf-fixture";
import { ductRoute } from "@/domain/ducted/routes";
import { validateProject } from "@/domain/validation";
import { hydronicPipeRoute } from "@/domain/hydronic/routes";
import {
  floorRoutingPolygons,
  indoorRoute,
  nearestIndoorPoint,
  segmentInsideFloor,
} from "./indoor-route";
import {
  routeRoomPolygons,
  sameRoomRoutingPolygons,
} from "@/domain/ducted/routes";

function fixture() {
  const empty = createProject();
  const project = addRectangle(empty, empty.floors[0].id, {
    width: 6,
    length: 6,
    height: 2.7,
    name: "Casa",
  });
  project.walls = [];
  project.rooms[0].polygon = [
    { x: 0, y: 0 },
    { x: 6, y: 0 },
    { x: 6, y: 6 },
    { x: 4, y: 6 },
    { x: 4, y: 2 },
    { x: 2, y: 2 },
    { x: 2, y: 6 },
    { x: 0, y: 6 },
  ];
  return project;
}

it("routes around a courtyard when both automatic elbows would leave the house", () => {
  const p = fixture(),
    floorId = p.floors[0].id;
  const start = { x: 1, y: 5 },
    end = { x: 5, y: 5 };
  const polygons = floorRoutingPolygons(p, floorId);
  expect(segmentInsideFloor(start, end, polygons)).toBe(false);
  const path = indoorRoute(p, floorId, start, end);
  expect(path[0]).toEqual(start);
  expect(path.at(-1)).toEqual(end);
  expect(path.some((point) => point.y <= 2)).toBe(true);
  expect(
    path
      .slice(1)
      .every((point, i) => segmentInsideFloor(path[i], point, polygons)),
  ).toBe(true);
});

it("connects through undrawn areas when part of the plan is missing", () => {
  const p = fixture(),
    floorId = p.floors[0].id;
  p.rooms.push({
    ...p.rooms[0],
    id: "separate",
    polygon: [
      { x: 10, y: 0 },
      { x: 12, y: 0 },
      { x: 12, y: 2 },
      { x: 10, y: 2 },
    ],
  });
  const start = { x: 1, y: 1 },
    end = { x: 11, y: 1 };
  expect(indoorRoute(p, floorId, start, end)).toEqual([start, end]);
  expect(nearestIndoorPoint(p, floorId, { x: 1, y: -1 })).toEqual({
    x: 1,
    y: 0,
  });
  // A collinear boundary must not bridge the outdoor gap.
  expect(
    segmentInsideFloor(
      { x: 0, y: 0 },
      { x: 12, y: 0 },
      floorRoutingPolygons(p, floorId),
    ),
  ).toBe(false);
});

it("connects devices when no plan geometry is drawn at all", () => {
  const p = createProject(),
    floorId = p.floors[0].id;
  const start = { x: 0, y: 0 },
    end = { x: 3, y: 2 };
  expect(indoorRoute(p, floorId, start, end)).toEqual([start, end]);
});

it("restricts the routing polygons to one room when asked", () => {
  const p = fixture(),
    floorId = p.floors[0].id;
  p.walls = [];
  const roomA = {
    ...p.rooms[0],
    id: "a",
    polygon: [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 4 },
      { x: 0, y: 4 },
    ],
  };
  p.rooms = [
    roomA,
    {
      ...p.rooms[0],
      id: "b",
      polygon: [
        { x: 0, y: 4 },
        { x: 6, y: 4 },
        { x: 6, y: 8 },
        { x: 0, y: 8 },
      ],
    },
  ];
  // Stanza assente o non chiusa: il chiamante resta sul comportamento normale.
  expect(sameRoomRoutingPolygons(p, floorId, "missing")).toBeNull();
  expect(routeRoomPolygons(p, floorId, ["a", "missing"])).toBeNull();
  const restricted = sameRoomRoutingPolygons(p, floorId, "a")!;
  expect(restricted[0]).toBe(roomA.polygon);
  expect(restricted).toHaveLength(1);
  // Dentro la stanza il percorso c'è e resta nel poligono.
  const start = { x: 1, y: 1 },
    end = { x: 5, y: 1 };
  expect(indoorRoute(p, floorId, start, end, restricted)).toEqual([start, end]);
  expect(segmentInsideFloor(start, end, restricted)).toBe(true);
  // Verso l'altra stanza non si scorcia: il segmento esce dal poligono, quindi
  // il tentativo vincolato non risulta pulito e il chiamante ripiega.
  const away = { x: 5, y: 7 };
  expect(indoorRoute(p, floorId, start, away, restricted)).toEqual([start, away]);
  expect(segmentInsideFloor(start, away, restricted)).toBe(false);
  // Più stanze contigue: il percorso può attraversarle entrambe.
  const both = routeRoomPolygons(p, floorId, ["a", "b"])!;
  expect(segmentInsideFloor(start, away, both)).toBe(true);
  const across = indoorRoute(p, floorId, start, away, both);
  expect(across.length).toBeGreaterThanOrEqual(2);
  for (let index = 1; index < across.length; index++)
    expect(segmentInsideFloor(across[index - 1], across[index], both)).toBe(
      true,
    );
});

it("keeps generated ducts and the interior part of hydronic pipes inside the actual floor", () => {
  const p = pdfQaFixture();
  for (const system of p.hydronicSystems!) {
    system.pipeWaypoints = [];
    // The PDF fixture deliberately saves an exterior manual route across separate buildings.
    const coil = p.fanCoils!.find((unit) => unit.id === system.fanCoilIds[0])!;
    system.outdoorUnit.position = { x: coil.position.x, y: -1 };
  }
  const polygons = floorRoutingPolygons(p, p.floors[0].id);
  const checks = validateProject(p);
  const routes = p.ducts!.flatMap((duct) => {
    const route = ductRoute(p, duct);
    // If the collar has no indoor bending clearance, flag it instead of drawing a hose outside.
    if (!route.length) {
      expect(
        checks.some(
          (check) =>
            check.code === "ductConnection" && check.entityId === duct.id,
        ),
      ).toBe(true);
      return [];
    }
    return [route];
  });
  for (const system of p.hydronicSystems!)
    for (const id of system.fanCoilIds) {
      const pipe = hydronicPipeRoute(p, system, id);
      expect(pipe[0]).toMatchObject(system.outdoorUnit.position);
      // Only the connection from the outdoor pump to the building is exterior.
      routes.push(pipe.slice(1));
    }
  for (const route of routes) {
    expect(route.length).toBeGreaterThan(1);
    expect(
      route
        .slice(1)
        .every((point, i) => segmentInsideFloor(route[i], point, polygons)),
    ).toBe(true);
  }
});
