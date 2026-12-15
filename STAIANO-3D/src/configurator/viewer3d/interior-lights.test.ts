import { describe, expect, it } from "vitest";
import type { Point, Room } from "@/schemas/project";
import { centroid, pointInPolygon } from "@/domain/geometry/primitives";
import { roomLabelPoint } from "@/domain/geometry/room-label";
import { interiorLightPositions } from "./interior-lights";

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

  it("ricade sul centroide quando l'arretramento esce da un braccio sottile", () => {
    // L stretta e lunga: il lato più lungo è la base (spessore 0,6 m), ma
    // l'arretramento calcolato sul bounding box (0,9 m) scavallerebbe il
    // braccio e cadrebbe nella rientranza. Il centroide è nel braccio verticale.
    const polygon: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 0.6 },
      { x: 1, y: 0.6 },
      { x: 1, y: 6 },
      { x: 0, y: 6 },
    ];
    const centroid = { x: 0.5, y: 3 };
    // Il punto da arretramento (5, 0.9) è fuori: la fallback deve scattare.
    expect(pointInPolygon({ x: 5, y: 0.9 }, polygon)).toBe(false);
    expect(pointInPolygon(centroid, polygon)).toBe(true);

    const lights = interiorLightPositions([
      room({ polygon, netAreaM2: 12, centroid }),
    ]);

    expect(lights).toHaveLength(1);
    expect(lights[0]).toMatchObject({ x: centroid.x, z: centroid.y });
    expect(
      inside(
        lights.map((light) => ({ x: light.x, y: light.z })),
        polygon,
      ),
    ).toBe(true);
  });

  it("ricade sul punto etichetta quando anche il centroide areale è fuori", () => {
    // Stessa L sottile: il centroide areale (2,87; 1,72) cade nella
    // rientranza, fuori dal poligono; il punto etichetta è dentro.
    const polygon: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 0.6 },
      { x: 1, y: 0.6 },
      { x: 1, y: 6 },
      { x: 0, y: 6 },
    ];
    const areaCentroid = centroid(polygon);
    const label = roomLabelPoint(polygon);
    expect(pointInPolygon(areaCentroid, polygon)).toBe(false);
    expect(pointInPolygon(label, polygon)).toBe(true);
    // Il punto da arretramento (5, 0.9) è fuori: entrambe le fallback
    // ordinarie sono inutilizzabili e resta solo il punto etichetta.
    expect(pointInPolygon({ x: 5, y: 0.9 }, polygon)).toBe(false);

    const lights = interiorLightPositions([
      room({ polygon, netAreaM2: 12, centroid: areaCentroid }),
    ]);

    expect(lights).toHaveLength(1);
    expect(lights[0]).toMatchObject({ x: label.x, z: label.y });
    expect(
      inside(
        lights.map((light) => ({ x: light.x, y: light.z })),
        polygon,
      ),
    ).toBe(true);
  });

  it("deduplica i punti di fallback ripetuti nella stessa stanza", () => {
    // Con 4 faretti: base e lato interno orizzontale scavallano entrambi e
    // ricadono sullo stesso punto etichetta; deve restarne uno solo.
    const polygon: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 0.6 },
      { x: 1, y: 0.6 },
      { x: 1, y: 6 },
      { x: 0, y: 6 },
    ];
    const label = roomLabelPoint(polygon);

    const lights = interiorLightPositions([
      room({ polygon, netAreaM2: 35, centroid: centroid(polygon) }),
    ]);

    expect(
      lights.filter((light) => light.x === label.x && light.z === label.y),
    ).toHaveLength(1);
    // Nessuna posizione ripetuta nella stanza.
    expect(
      new Set(lights.map((light) => `${light.x}|${light.z}`)).size,
    ).toBe(lights.length);
    expect(
      inside(
        lights.map((light) => ({ x: light.x, y: light.z })),
        polygon,
      ),
    ).toBe(true);
  });
});
