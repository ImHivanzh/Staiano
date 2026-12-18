import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { detectWallRegions } from "./wall-regions";
import { distance, projection } from "./primitives";
import { detectRoomFaces } from "./rooms";

const SIZE = 600;

/** Stanza 400×300 px: perimetro 20 px, tramezzo 8 px, più un "mobile" al tratto. */
function plan(fill: number, outline: boolean) {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4).fill(255);
  const box = (x: number, y: number, w: number, h: number, value: number) => {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++)
        pixels.set([value, value, value, 255], (j * SIZE + i) * 4);
  };
  const walls = [
    [100, 100, 400, 20],
    [100, 380, 400, 20],
    [100, 100, 20, 300],
    [480, 100, 20, 300],
    [300, 100, 8, 300],
  ];
  if (outline)
    for (const [x, y, w, h] of walls) box(x - 2, y - 2, w + 4, h + 4, 0);
  for (const [x, y, w, h] of walls) box(x, y, w, h, fill);
  for (const [x, y, w, h] of [
    [150, 160, 90, 2],
    [150, 230, 90, 2],
    [150, 160, 2, 72],
    [238, 160, 2, 72],
  ])
    box(x, y, w, h, 0);
  return pixels;
}

describe("detectWallRegions", () => {
  it.each([
    ["campitura grigia", 225, true],
    ["pieno nero", 0, false],
    ["doppia linea", 255, true],
  ])("misura assi e spessori: %s", (_, fill, outline) => {
    const { walls } = detectWallRegions(plan(fill, outline), SIZE, SIZE);
    const at = (x: number, y: number) =>
      walls.find(
        (w) => distance({ x, y }, projection({ x, y }, w.start, w.end)) < 3,
      );
    for (const [x, y, thickness] of [
      [200, 110, 20],
      [200, 390, 20],
      [110, 250, 20],
      [490, 250, 20],
      [304, 250, 8],
    ]) {
      const wall = at(x, y);
      expect(wall, `muro in ${x},${y}`).toBeDefined();
      expect(Math.abs(wall!.thicknessUnits! - thickness)).toBeLessThanOrEqual(
        2,
      );
    }
    // Il mobile al tratto non è un muro.
    expect(at(195, 161)).toBeUndefined();
    expect(at(151, 195)).toBeUndefined();
    // Angolo chiuso: l'asse orizzontale arriva a quello verticale.
    expect(
      Math.min(
        distance(at(200, 110)!.start, { x: 110, y: 110 }),
        distance(at(200, 110)!.end, { x: 110, y: 110 }),
      ),
    ).toBeLessThan(3);
  });

  it("unisce i tronconi e importa porta e finestra", () => {
    const pixels = plan(225, true);
    const paint = (x: number, y: number, w: number, h: number, v: number) => {
      for (let j = y; j < y + h; j++)
        for (let i = x; i < x + w; i++)
          pixels.set([v, v, v, 255], (j * SIZE + i) * 4);
    };
    // Porta da 60 px nel perimetro basso, finestra da 80 px in quello destro.
    paint(180, 378, 60, 24, 255);
    paint(478, 200, 24, 80, 255);
    paint(482, 200, 1, 80, 0);
    paint(496, 200, 1, 80, 0);
    const { walls, openings } = detectWallRegions(pixels, SIZE, SIZE);
    for (const [type, x, y, width] of [
      ["door", 210, 390, 60],
      ["window", 490, 240, 80],
    ] as const) {
      const found = openings.find((o) => o.type === type)!;
      expect(found, type).toBeDefined();
      expect(Math.abs(distance(found.start, found.end) - width)).toBeLessThan(
        8,
      );
      expect((found.start.x + found.end.x) / 2).toBeCloseTo(x, -1);
      expect((found.start.y + found.end.y) / 2).toBeCloseTo(y, -1);
      const wall = walls.find((w) => w.id === found.wallCandidateId)!;
      expect(distance(wall.start, wall.end)).toBeGreaterThan(250);
    }
  });

  it("copre le pareti annotate delle planimetrie reali", () => {
    const folder = "tests/fixtures/plan-recognition/";
    const manifest = JSON.parse(readFileSync(folder + "manifest.json", "utf8"));
    const report: Record<string, number> = {};
    for (const sample of manifest) {
      const { walls } = detectWallRegions(
        new Uint8ClampedArray(gunzipSync(readFileSync(folder + sample.file))),
        sample.width,
        sample.height,
      );
      let hit = 0,
        total = 0;
      for (const [x1, y1, x2, y2] of sample.wallProbes)
        for (let i = 0; i <= 20; i++) {
          const p = {
            x: x1 + ((x2 - x1) * i) / 20,
            y: y1 + ((y2 - y1) * i) / 20,
          };
          total++;
          if (
            walls.some(
              (w) =>
                distance(p, projection(p, w.start, w.end)) <=
                sample.tolerancePx,
            )
          )
            hit++;
        }
      report[sample.id] = Math.round((hit / total) * 100) / 100;
    }
    console.log(report);
    for (const [id, coverage] of Object.entries(report))
      expect(coverage, id).toBeGreaterThanOrEqual(0.6);
  });
});

describe("detectWallRegions con la rete dei muri", () => {
  it("prende le fasce dalla maschera e chiude le stanze", () => {
    const pixels = plan(225, true);
    const wallMask = new Uint8Array(SIZE * SIZE);
    for (let i = 0; i < wallMask.length; i++)
      wallMask[i] = pixels[i * 4] === 225 ? 1 : 0;
    const { walls } = detectWallRegions(pixels, SIZE, SIZE, { wallMask });
    const rooms = detectRoomFaces(
      walls.map((w) => ({
        id: w.id,
        floorId: "f",
        start: { x: w.start.x / 60, y: w.start.y / 60 },
        end: { x: w.end.x / 60, y: w.end.y / 60 },
        thickness: w.thicknessUnits! / 60,
        type: "INTERNO" as const,
        height: null,
        locked: false,
      })),
    );
    expect(rooms).toHaveLength(2);
  });
});

describe("detectWallRegions sul bordo del foglio", () => {
  const SIDE = 400;
  /** Pixel grigi e maschera dai rettangoli dati. */
  const draw = (boxes: number[][]) => {
    const pixels = new Uint8ClampedArray(SIDE * SIDE * 4).fill(255);
    const wallMask = new Uint8Array(SIDE * SIDE);
    for (const [x, y, w, h] of boxes)
      for (let j = y; j < y + h; j++)
        for (let i = x; i < x + w; i++) {
          pixels.set([120, 120, 120, 255], (j * SIDE + i) * 4);
          wallMask[j * SIDE + i] = 1;
        }
    return detectWallRegions(pixels, SIDE, SIDE, { wallMask }).walls;
  };
  const near = (walls: ReturnType<typeof draw>, x: number, y: number) =>
    walls.some(
      (w) => distance({ x, y }, projection({ x, y }, w.start, w.end)) < 4,
    );

  it("tiene il perimetro di una pianta ritagliata stretta", () => {
    const walls = draw([
      [0, 0, 400, 12],
      [0, 388, 400, 12],
      [0, 0, 12, 400],
      [388, 0, 12, 400],
      [196, 0, 8, 400],
    ]);
    expect(near(walls, 100, 6), "perimetro in alto").toBe(true);
    expect(near(walls, 6, 200), "perimetro a sinistra").toBe(true);
  });

  it("scarta la cornice isolata del foglio", () => {
    const walls = draw([
      [0, 0, 400, 6],
      [0, 394, 400, 6],
      [0, 0, 6, 400],
      [394, 0, 6, 400],
      [80, 80, 240, 12],
      [80, 308, 240, 12],
      [80, 80, 12, 240],
      [308, 80, 12, 240],
      [196, 80, 8, 240],
    ]);
    expect(near(walls, 200, 86), "edificio").toBe(true);
    expect(near(walls, 200, 3), "cornice").toBe(false);
  });
});
