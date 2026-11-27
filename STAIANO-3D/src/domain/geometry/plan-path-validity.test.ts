import { expect, it } from "vitest";
import type { Point } from "@/schemas/project";
import { planPath } from "./grid-router";
import { segmentInsideFloor } from "./indoor-route";

const rectangle = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
];

/** Due muri paralleli lasciano scoperto un varco più stretto di una casella. */
const parallelWalls = (): Point[][] => [
  rectangle(0, 0, 20, 12),
  // muro a y=4.00 spessore 0.20 → impronta 3.90..4.10
  rectangle(2, 3.9, 18, 4.1),
  // muro a y=4.20 spessore 0.20 → impronta 4.10..4.30: si toccano
  // e il varco reale è fra 4.30 e 4.40 (0.10 m scoperto)
  rectangle(2, 4.1, 18, 4.3),
  rectangle(0, 4.3, 20, 4.4),
];

it("planPath non restituisce mai una tratta fuori dal piano", () => {
  const polygons = parallelWalls();
  const inside = (a: Point, b: Point) => segmentInsideFloor(a, b, polygons);
  let seed = 20261127;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let found = 0;
  for (let i = 0; i < 300; i++) {
    const start = { x: rand() * 20, y: rand() * 12 };
    const end = { x: rand() * 20, y: rand() * 12 };
    if (!inside(start, start) || !inside(end, end)) continue;
    const path = planPath(polygons, start, end, { inside });
    if (!path) continue;
    found++;
    for (let at = 1; at < path.length; at++)
      expect(
        inside(path[at - 1], path[at]),
        `tratta ${at} fuori dal piano: (${path[at - 1].x.toFixed(2)},${path[at - 1].y.toFixed(2)}) → (${path[at].x.toFixed(2)},${path[at].y.toFixed(2)})`,
      ).toBe(true);
  }
  // Il piano è un unico blocco percorribile: quasi tutte le coppie devono trovarlo.
  expect(found).toBeGreaterThan(250);
});

it("planPath collega due stanze separate da un varco stretto", () => {
  // Stanza a sinistra, stanza a destra, collegate da un passaggio da 0.12 m:
  // meno di una casella (0.15 m), quindi la griglia da sola non lo vedrebbe.
  const polygons = [
    rectangle(0, 0, 4, 4),
    rectangle(4, 1.94, 6, 2.06),
    rectangle(6, 0, 10, 4),
  ];
  const inside = (a: Point, b: Point) => segmentInsideFloor(a, b, polygons);
  const start = { x: 1, y: 2 };
  const end = { x: 9, y: 2 };
  const path = planPath(polygons, start, end, { inside });
  expect(path).not.toBeNull();
  for (let at = 1; at < path!.length; at++)
    expect(inside(path![at - 1], path![at])).toBe(true);
});
