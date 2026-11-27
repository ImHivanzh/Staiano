import { expect, it } from "vitest";
import { layeredPath, planGrid, planPath } from "./grid-router";
import { segmentInsideFloor } from "./indoor-route";
import type { Point } from "@/schemas/project";

const rectangle = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
];

it("gira attorno a una rientranza invece di attraversarla", () => {
  const room: Point[] = [
    { x: 0, y: 0 },
    { x: 3, y: 0 },
    { x: 3, y: 2.5 },
    { x: 6, y: 2.5 },
    { x: 6, y: 4 },
    { x: 0, y: 4 },
  ];
  const polygons = [room];
  const start = { x: 1, y: 0.5 },
    end = { x: 5, y: 2.6 };
  expect(segmentInsideFloor(start, end, polygons)).toBe(false);
  const path = planPath(polygons, start, end, {
    inside: (a, b) => segmentInsideFloor(a, b, polygons),
  });
  expect(path).not.toBeNull();
  expect(path!.length).toBeGreaterThanOrEqual(3);
  expect(Math.max(...path!.map((point) => point.y))).toBeGreaterThan(2.4);
  for (let i = 1; i < path!.length; i++)
    expect(segmentInsideFloor(path![i - 1], path![i], polygons)).toBe(true);
});

it("sale di quota sopra un ostacolo che occupa la corsia bassa", () => {
  const room = rectangle(0, 0, 8, 4);
  const polygons = [room];
  const start = { x: 0.5, y: 2, elevationM: 2.4 },
    end = { x: 7.5, y: 2, elevationM: 2.4 };
  // In pianta il percorso diretto è libero: solo la quota può risolverlo.
  const flat = planPath(polygons, start, end, {
    inside: (a, b) => segmentInsideFloor(a, b, polygons),
  });
  expect(flat).toHaveLength(2);
  const path = layeredPath({
    polygons,
    start,
    end,
    spanAt: () => [2.4, 2.8],
    obstacles: [
      { minX: 3.5, minY: 0, minZ: 2.3, maxX: 4.5, maxY: 4, maxZ: 2.55 },
    ],
    radius: 0.08,
  });
  expect(path).not.toBeNull();
  expect(path![0].elevationM).toBeCloseTo(2.4, 6);
  // La quota esatta di sicurezza (2,55 + 0,08 + 0,01) è un livello valido:
  // prima il bordo dell'intervallo veniva scartato e il percorso saliva a 2,8.
  expect(Math.max(...path!.map((point) => point.elevationM))).toBeGreaterThanOrEqual(
    2.64 - 1e-6,
  );
  for (const point of path!)
    if (point.x > 3.5 && point.x < 4.5)
      expect(point.elevationM).toBeGreaterThan(2.63);
  for (const point of path!) {
    expect(point.x).toBeGreaterThanOrEqual(0);
    expect(point.x).toBeLessThanOrEqual(8);
    expect(point.y).toBeGreaterThanOrEqual(0);
    expect(point.y).toBeLessThanOrEqual(4);
  }
});

it("sale prima di entrare nella stanza con il controsoffitto più alto", () => {
  const polygons = [rectangle(0, 0, 8, 4)];
  // Metà stanza con controsoffitto basso (2,3 m), metà alta (2,6 m).
  const path = layeredPath({
    polygons,
    start: { x: 1, y: 2, elevationM: 2.35 },
    end: { x: 7, y: 2, elevationM: 2.7 },
    spanAt: (point) =>
      point.x < 4 ? [2.3, 2.9] : [2.6, 3.1],
    obstacles: [],
    radius: 0.08,
  });
  expect(path).not.toBeNull();
  for (const point of path!) {
    const floor = point.x < 4 ? 2.3 : 2.6;
    expect(point.elevationM).toBeGreaterThanOrEqual(floor - 1e-6);
  }
  // Il tratto che attraversa il confine deve arrivare già sopra 2,6 m.
  const crossing = path!.find((point) => point.x >= 4);
  expect(crossing!.elevationM).toBeGreaterThanOrEqual(2.6 - 1e-6);
});

it("trova un percorso su una pianta grande in pochi millisecondi", () => {
  const polygons = [rectangle(0, 0, 40, 40)];
  const started = performance.now();
  for (let i = 0; i < 10; i++) {
    const path = planPath(polygons, { x: 1, y: 1 }, { x: 39, y: 39 - i }, {
      inside: (a, b) => segmentInsideFloor(a, b, polygons),
    });
    expect(path).not.toBeNull();
  }
  expect(performance.now() - started).toBeLessThan(2000);
});

/** Ogni tratta del percorso resta dentro l'unione dei poligoni del piano. */
function expectValid(path: Point[] | null, polygons: Point[][]) {
  expect(path).not.toBeNull();
  expect(path!.length).toBeGreaterThanOrEqual(2);
  for (let i = 1; i < path!.length; i++)
    expect(segmentInsideFloor(path![i - 1], path![i], polygons)).toBe(true);
}

it("non passa per un varco di 0,10 m fra due muri paralleli", () => {
  // Due muri paralleli (assi a y=9,35 e y=9,55, spessore 0,10) lasciano un varco
  // di 0,10 m che nessun poligono copre. I centri delle caselle a 0,15 m cadono
  // uno dentro un muro (y=9,375) e uno dentro l'altro (y=9,525): entrambi
  // "liberi", ma il segmento che li unisce taglia il vuoto fra i due.
  const polygons = [
    rectangle(0, 0, 6, 9.3),
    rectangle(0, 9.6, 6, 12),
    rectangle(1, 9.3, 5, 9.4),
    rectangle(1, 9.5, 5, 9.6),
    // Raccordi laterali: il piano è percorribile girando attorno ai muri.
    rectangle(0, 9.2, 1, 9.7),
    rectangle(5, 9.2, 6, 9.7),
  ];
  const lower = { x: 3, y: 9.375 },
    upper = { x: 3, y: 9.525 };
  // La tratta che la griglia vorrebbe usare è davvero fuori dal piano.
  expect(segmentInsideFloor(lower, upper, polygons)).toBe(false);
  const path = planPath(polygons, { x: 3, y: 5 }, { x: 3, y: 11 }, {
    inside: (a, b) => segmentInsideFloor(a, b, polygons),
  });
  expectValid(path, polygons);
  // Nessuna tratta entra nel varco (fascia 9,40-9,50 lontano dai raccordi).
  for (let i = 1; i < path!.length; i++) {
    const a = path![i - 1],
      b = path![i];
    for (let step = 1; step < 40; step++) {
      const point = {
        x: a.x + ((b.x - a.x) * step) / 40,
        y: a.y + ((b.y - a.y) * step) / 40,
      };
      const inSlot =
        point.x > 1.001 && point.x < 4.999 && point.y > 9.4 && point.y < 9.5;
      expect(inSlot).toBe(false);
    }
  }
  // Il giro passa necessariamente oltre l'estremità dei muri.
  expect(path!.some((point) => point.x < 1 || point.x > 5)).toBe(true);
});

it("ripiego esatto: collega un passaggio più stretto di una casella", () => {
  // Le due stanze comunicano solo da una fessura alta 1,5 cm: nessuna casella
  // della griglia cade al suo interno, quindi l'A* non può attraversarla. Il
  // ripiego sul grafo di visibilità deve comunque trovare il percorso.
  const polygons = [
    rectangle(0, 0, 4, 4),
    rectangle(6, 0, 10, 4),
    rectangle(4, 1.995, 6, 2.01),
  ];
  const inFessura = (x: number, y: number) =>
    x > 4 && x < 6 && y > 1.99 && y < 2.015;
  // Nemmeno raddoppiando la risoluzione la fessura viene campionata: la griglia
  // resta divisa in due e il percorso può arrivare solo dal ripiego esatto.
  for (const cell of [0.15, 0.075]) {
    const grid = planGrid(polygons, cell);
    for (let iy = 0; iy < grid.rows; iy++)
      for (let ix = 0; ix < grid.cols; ix++) {
        if (!grid.free[iy * grid.cols + ix]) continue;
        const x = grid.minX + (ix + 0.5) * grid.cell;
        const y = grid.minY + (iy + 0.5) * grid.cell;
        expect(inFessura(x, y)).toBe(false);
      }
  }
  const path = planPath(polygons, { x: 2, y: 2 }, { x: 8, y: 2 }, {
    inside: (a, b) => segmentInsideFloor(a, b, polygons),
  });
  expectValid(path, polygons);
  // La fessura è l'unico collegamento e la griglia non la campiona: il percorso
  // può venire solo dal grafo di visibilità, che la attraversa in linea retta.
  expect(path).toHaveLength(2);
});

it("passa sopra un tubo flessibile invece di aggirarlo in pianta", () => {
  const path = layeredPath({
    polygons: [rectangle(0, 0, 10, 4)],
    start: { x: 0.5, y: 2, elevationM: 2.5 },
    end: { x: 9.5, y: 2, elevationM: 2.5 },
    spanAt: () => [2.4, 2.9],
    obstacles: [],
    tubes: [
      {
        points: Array.from({ length: 31 }, (_, index) => ({
          x: 5,
          y: 2.5,
          z: 0.5 + index * 0.1,
        })),
        radius: 0.08,
      },
    ],
    radius: 0.08,
    cell: 0.2,
  });
  expect(path).not.toBeNull();
  const crossing = path!.filter((point) => Math.abs(point.x - 5) < 0.6);
  expect(crossing.length).toBeGreaterThan(0);
  // Il tubo passa sopra (o sotto) l'altro: la quota cambia, la pianta resta dritta.
  expect(
    crossing.every((point) => Math.abs(point.elevationM - 2.5) > 0.15),
  ).toBe(true);
  expect(Math.max(...path!.map((point) => Math.abs(point.y - 2)))).toBeLessThan(
    0.8,
  );
});
