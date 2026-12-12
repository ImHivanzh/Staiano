import { describe, expect, it } from "vitest";
import {
  addRectangle,
  createProject,
  recomputeProject,
} from "@/domain/project";
import {
  addDrywallFromOutline,
  drywallOutline,
  drywallWallClosure,
} from "./drywall-outline";
import { casingPanels, pillarFootprint } from "./pillars";
import { area, distance, pointInPolygon, projection } from "./primitives";

const onBoundary = (
  point: { x: number; y: number },
  polygon: { x: number; y: number }[],
) =>
  polygon.some(
    (a, i) =>
      distance(point, projection(point, a, polygon[(i + 1) % polygon.length])) <
      0.02,
  );

function base() {
  let p = createProject("Finto pilastro");
  p = addRectangle(p, p.floors[0].id, {
    width: 10,
    length: 8,
    height: 3,
    name: "Sala",
  });
  p.rooms[0].ceilingHeightM = 2.7;
  return p;
}

describe("contorno del finto pilastro", () => {
  it("si chiude solo con almeno tre vertici e una superficie", () => {
    expect(drywallOutline([])).toBeNull();
    expect(
      drywallOutline([
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
      ]),
    ).toBeNull();
    expect(
      drywallOutline([
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ]),
    ).toHaveLength(4);
  });

  it("scarta i contorni che si incrociano o si chiudono su sé stessi", () => {
    expect(
      drywallOutline([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
      ]),
    ).toBeNull();
  });

  it("si chiude contro il muro con due segmenti, seguendo la faccia", () => {
    const p = base();
    const floorId = p.floors[0].id;
    const wall = p.walls[0];
    const a = { x: wall.start.x + 1, y: wall.start.y };
    const b = { x: wall.start.x + 3, y: wall.start.y };
    const outline = drywallWallClosure(p, floorId, [
      a,
      { x: (a.x + b.x) / 2, y: a.y + 1.5 },
      b,
    ]);
    expect(outline).not.toBeNull();
    expect(area(outline!)).toBeGreaterThan(1);
    // Tutto il contorno sta nell'ambiente, appoggiato alla faccia del muro.
    expect(
      outline!.every(
        (point) =>
          pointInPolygon(point, p.rooms[0].polygon) ||
          onBoundary(point, p.rooms[0].polygon),
      ),
    ).toBe(true);
  });

  it("si chiude contro due muri adiacenti passando dall'angolo condiviso", () => {
    const p = base();
    const [bottom, right] = p.walls;
    expect(distance(bottom.end, right.start)).toBeLessThan(1e-9);
    // Vertice condiviso sul filo interno della stanza (insettato da walls[0].end).
    const corner = p.rooms[0].polygon.reduce((best, point) =>
      distance(point, bottom.end) < distance(best, bottom.end) ? point : best,
    );
    const a = { x: bottom.end.x - 2, y: bottom.end.y };
    const c = { x: right.start.x, y: right.start.y + 1.5 };
    const outline = drywallWallClosure(p, p.floors[0].id, [
      a,
      { x: a.x, y: c.y },
      c,
    ]);
    expect(outline).not.toBeNull();
    expect(outline).toHaveLength(4);
    expect(outline!.some((point) => distance(point, corner) < 1e-6)).toBe(true);
    // Rettangolo dei due muri, non il triangolo con diagonale verso l'angolo.
    expect(area(outline!)).toBeCloseTo(
      distance({ x: a.x, y: corner.y }, corner) *
        distance(corner, { x: corner.x, y: c.y }),
      6,
    );
  });

  it("accetta anche i clic sul filo interno del muro, non solo sulla mezzeria", () => {
    const p = base();
    const face = Math.min(...p.rooms[0].polygon.map((point) => point.y));
    expect(
      drywallWallClosure(p, p.floors[0].id, [
        { x: 2, y: face },
        { x: 3.5, y: 1.5 },
        { x: 5, y: face },
      ]),
    ).not.toBeNull();
  });

  it("non chiude se un estremo è staccato dai muri", () => {
    const p = base();
    const wall = p.walls[0];
    expect(
      drywallWallClosure(p, p.floors[0].id, [
        { x: wall.start.x + 1, y: wall.start.y },
        { x: 5, y: 4 },
        { x: wall.start.x + 3, y: 4 },
      ]),
    ).toBeNull();
  });

  it("crea un solo finto pilastro con l'impronta disegnata", () => {
    const p = base();
    const floorId = p.floors[0].id;
    const ring = [
      { x: 3, y: 3 },
      { x: 4.2, y: 3 },
      { x: 4.2, y: 4 },
      { x: 3, y: 4 },
    ];
    const next = recomputeProject(addDrywallFromOutline(p, floorId, ring));
    expect(next.pillars).toHaveLength(1);
    const [pillar] = next.pillars!;
    expect(pillar.kind).toBe("drywall");
    expect(pillar.profile).toHaveLength(4);
    expect(pillar.heightMm).toBe(2700);
    expect(area(pillarFootprint(pillar))).toBeCloseTo(area(ring), 6);
    expect(casingPanels(pillar)).toHaveLength(4);
    // I pannelli stanno dentro il contorno, uno per lato.
    expect(
      casingPanels(pillar).every(
        (panel) =>
          Math.abs(panel.rotation ?? 0) >= 0 &&
          pointInPolygon(
            {
              x: pillar.position.x + panel.x,
              y: pillar.position.y + panel.y,
            },
            pillarFootprint(pillar),
          ),
      ),
    ).toBe(true);
    expect(next.rooms[0].netAreaM2).toBeLessThan(p.rooms[0].netAreaM2);
  });
});
