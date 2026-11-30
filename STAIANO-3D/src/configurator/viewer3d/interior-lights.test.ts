import { describe, expect, it } from "vitest";
import type { Point, Room } from "@/schemas/project";
import { pointInPolygon } from "@/domain/geometry/primitives";
import {
  interiorLightCorners,
  interiorLightPositions,
  interiorLightStrips,
} from "./interior-lights";

const room = (overrides: Partial<Room> & { polygon: Point[] }): Room =>
  ({
    id: "room",
    netAreaM2: 0,
    heightM: 2.7,
    ceilingHeightM: null,
    centroid: { x: 0, y: 0 },
    ...overrides,
  }) as Room;

const rect = (width: number, depth: number): Point[] => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width, y: depth },
  { x: 0, y: depth },
];

const inside = (points: Point[], polygon: Point[]) =>
  points.every((point) => pointInPolygon(point, polygon));

describe("interiorLightPositions", () => {
  it("mette un faretto al centro di una stanza piccola, alla quota di soffitto", () => {
    const polygon = rect(4, 3);
    const lights = interiorLightPositions([
      room({ polygon, netAreaM2: 12, heightM: 2.7 }),
    ]);

    expect(lights).toHaveLength(1);
    expect(lights[0]?.ceilingM).toBe(2.7);
    expect(
      inside(
        lights.map((light) => ({ x: light.x, y: light.z })),
        polygon,
      ),
    ).toBe(true);
  });

  it("distribuisce da 2 a 4 faretti in una stanza da 30 m², tutti dentro", () => {
    const polygon = rect(6, 5);
    const lights = interiorLightPositions([room({ polygon, netAreaM2: 30 })]);

    expect(lights.length).toBeGreaterThanOrEqual(2);
    expect(lights.length).toBeLessThanOrEqual(4);
    expect(
      inside(
        lights.map((light) => ({ x: light.x, y: light.z })),
        polygon,
      ),
    ).toBe(true);
  });

  it("non supera il tetto globale di dieci luci fra dodici stanze", () => {
    const polygons = Array.from({ length: 12 }, (_, index) => {
      const polygon = rect(5, 4).map((point) => ({
        x: point.x + index * 6,
        y: point.y,
      }));
      return room({ id: `room-${index}`, polygon, netAreaM2: 20 });
    });

    const lights = interiorLightPositions(polygons, 10);

    expect(lights.length).toBeLessThanOrEqual(10);
    // Almeno una luce per stanza finché il tetto lo consente.
    expect(new Set(lights.map((light) => light.roomId)).size).toBe(10);
  });

  it("usa la controsoffittatura quando è definita", () => {
    const lights = interiorLightPositions([
      room({ polygon: rect(4, 3), netAreaM2: 12, ceilingHeightM: 2.4 }),
    ]);

    expect(lights[0]?.ceilingM).toBe(2.4);
  });

  it("tiene i faretti dentro una stanza a L", () => {
    const polygon: Point[] = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 3 },
      { x: 3, y: 3 },
      { x: 3, y: 6 },
      { x: 0, y: 6 },
    ];
    const lights = interiorLightPositions([room({ polygon, netAreaM2: 27 })]);

    expect(lights.length).toBeGreaterThan(0);
    expect(
      inside(
        lights.map((light) => ({ x: light.x, y: light.z })),
        polygon,
      ),
    ).toBe(true);
  });

  it("mette le strisce LED lungo il perimetro interno, sotto il soffitto", () => {
    const polygon = rect(4, 3);
    const strips = interiorLightStrips([
      room({ polygon, netAreaM2: 12, ceilingHeightM: 2.7 }),
    ]);

    expect(strips).toHaveLength(4);
    expect(strips.map((strip) => Math.round(strip.length))).toEqual([4, 3, 4, 3]);
    expect(
      strips.every((strip) => Math.abs(strip.y - 2.675) < 1e-9),
    ).toBe(true);
    expect(
      strips.every((strip) =>
        pointInPolygon({ x: strip.x, y: strip.z }, polygon),
      ),
    ).toBe(true);

    const corners = interiorLightCorners([
      room({ polygon, netAreaM2: 12, ceilingHeightM: 2.7 }),
    ]);
    expect(corners).toHaveLength(4);
    expect(
      corners.every((corner) =>
        pointInPolygon({ x: corner.x, y: corner.z }, polygon),
      ),
    ).toBe(true);
    expect(
      corners.every((corner) => Math.abs(corner.y - 2.675) < 1e-9),
    ).toBe(true);
  });
});
