import { expect, it } from "vitest";
import { addRectangle, createProject } from "../project";
import type { Point } from "@/schemas/project";
import { ceilingBandPolygon } from "./ceilings";
import { ceilingShellPositions } from "./ceiling-shell";
import { roomWallSpan } from "./placement";

function fixture() {
  let project = createProject("Nuovo progetto", 35);
  project = addRectangle(project, project.floors[0].id, {
    width: 8,
    length: 12,
    height: 3,
    name: "Sala",
  });
  const room = project.rooms[0];
  const wall = project.walls.find((w) => w.id === room.wallIds[1])!;
  room.ceilingHeightM = 2.8;
  room.ceilingBands = [
    {
      id: "band",
      name: "Fascia",
      wallId: wall.id,
      offsetM: 0,
      lengthM: roomWallSpan(room, wall)!.lengthM,
      depthM: 0.8,
      elevationM: 2.4,
    },
  ];
  return { project, room, band: room.ceilingBands[0] };
}

/** Area dei triangoli a quota costante (una faccia del guscio). */
function faceArea(positions: number[], y: number) {
  let area = 0;
  for (let i = 0; i < positions.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.slice(i, i + 9);
    if (ay !== y || by !== y || cy !== y) continue;
    area += Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) / 2;
  }
  return area;
}

function squareHole(center: Point, half: number): Point[] {
  return [
    { x: center.x - half, y: center.y - half },
    { x: center.x + half, y: center.y - half },
    { x: center.x + half, y: center.y + half },
    { x: center.x - half, y: center.y + half },
  ];
}

function centroidOf(polygon: Point[]): Point {
  return {
    x: polygon.reduce((sum, p) => sum + p.x, 0) / polygon.length,
    y: polygon.reduce((sum, p) => sum + p.y, 0) / polygon.length,
  };
}

function bandFixture() {
  const { project, room, band } = fixture();
  const polygon = ceilingBandPolygon(project, room, band);
  const plain = ceilingShellPositions(
    project,
    room,
    polygon,
    band.elevationM,
    band.id,
  );
  return { project, room, band, polygon, plain };
}

it("apre il foro terminale solo nella faccia inferiore della fascia", () => {
  const { project, room, band, polygon, plain } = bandFixture();
  const hole = squareHole(centroidOf(polygon), 0.15);
  const holed = ceilingShellPositions(project, room, polygon, band.elevationM, band.id, [hole]);
  const plainBottom = faceArea(plain, band.elevationM);
  expect(plainBottom).toBeGreaterThan(1);
  expect(faceArea(holed, band.elevationM)).toBeCloseTo(plainBottom - 0.3 ** 2, 2);
  // La faccia superiore resta piena: il foro è solo sotto.
  expect(faceArea(holed, room.ceilingHeightM!)).toBeCloseTo(
    faceArea(plain, room.ceilingHeightM!),
    6,
  );
});

it("ritaglia nel piano un foro a cavallo del bordo fascia invece di scartarlo", () => {
  const { project, room, band, polygon, plain } = bandFixture();
  const centroid = centroidOf(polygon);
  const edgeMid = {
    x: (polygon[0].x + polygon[1].x) / 2,
    y: (polygon[0].y + polygon[1].y) / 2,
  };
  const dx = centroid.x - edgeMid.x,
    dy = centroid.y - edgeMid.y,
    length = Math.hypot(dx, dy);
  // Centro appena dentro il bordo: il foro esce dal piano di ~10 cm.
  const center = { x: edgeMid.x + (dx / length) * 0.05, y: edgeMid.y + (dy / length) * 0.05 };
  const hole = squareHole(center, 0.15);
  const holed = ceilingShellPositions(project, room, polygon, band.elevationM, band.id, [hole]);
  const plainBottom = faceArea(plain, band.elevationM);
  const holedBottom = faceArea(holed, band.elevationM);
  expect(Number.isFinite(holedBottom)).toBe(true);
  // Foro parziale ritagliato: area inferiore ridotta ma non dell'intero foro.
  expect(holedBottom).toBeLessThan(plainBottom - 1e-4);
  expect(holedBottom).toBeGreaterThan(plainBottom - 0.3 ** 2);
});

it("apre più fori terminali nella stessa fascia", () => {
  const { project, room, band, polygon, plain } = bandFixture();
  const centroid = centroidOf(polygon);
  const dx = polygon[1].x - polygon[0].x,
    dy = polygon[1].y - polygon[0].y,
    length = Math.hypot(dx, dy);
  const ux = dx / length,
    uy = dy / length;
  const holes = [0.8, -0.8].map((offset) =>
    squareHole({ x: centroid.x + ux * offset, y: centroid.y + uy * offset }, 0.12),
  );
  const holed = ceilingShellPositions(project, room, polygon, band.elevationM, band.id, holes);
  expect(faceArea(holed, band.elevationM)).toBeCloseTo(
    faceArea(plain, band.elevationM) - 2 * 0.24 ** 2,
    2,
  );
});

it("tiene gli indici con poligoni chiusi (punto di chiusura duplicato)", () => {
  const { project, room, band, polygon, plain } = bandFixture();
  const hole = squareHole(centroidOf(polygon), 0.15);
  const closedPolygon = [...polygon, polygon[0]];
  const closedHole = [...hole, hole[0]];
  const holedOpen = ceilingShellPositions(project, room, polygon, band.elevationM, band.id, [hole]);
  const holedClosed = ceilingShellPositions(
    project,
    room,
    closedPolygon,
    band.elevationM,
    band.id,
    [closedHole],
  );
  expect(faceArea(holedClosed, band.elevationM)).toBeCloseTo(
    faceArea(holedOpen, band.elevationM),
    4,
  );
  expect(faceArea(holedClosed, room.ceilingHeightM!)).toBeCloseTo(
    faceArea(plain, room.ceilingHeightM!),
    4,
  );
});

it("stanza piatta senza misure: piano unico a heightM", () => {
  let project = createProject("Nuovo progetto", 35);
  project = addRectangle(project, project.floors[0].id, {
    width: 8,
    length: 12,
    height: 3,
    name: "Sala",
  });
  const room = project.rooms[0];
  room.ceilingHeightM = null;
  room.roof = undefined;
  room.ceilingBands = undefined;
  const positions = ceilingShellPositions(project, room, room.polygon);
  expect(positions.length).toBeGreaterThan(0);
  // Ogni vertice sta alla quota soffitto strutturale: niente falde, niente
  // controsoffitto misurato, è la chiusura piatta di default del viewer.
  for (let i = 1; i < positions.length; i += 3)
    expect(positions[i]).toBeCloseTo(room.heightM, 9);
  expect(faceArea(positions, room.heightM)).toBeGreaterThan(1);
});

it("faccia inferiore con normale opposta a quella superiore", () => {
  const { project, room, band, polygon } = bandFixture();
  const positions = ceilingShellPositions(
    project,
    room,
    polygon,
    band.elevationM,
    band.id,
    [squareHole(centroidOf(polygon), 0.15)],
  );
  const normalY = (y: number) => {
    const signs = new Set<number>();
    for (let i = 0; i < positions.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.slice(i, i + 9);
      if (ay !== y || by !== y || cy !== y) continue;
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (Math.abs(ny) > 1e-12) signs.add(Math.sign(ny));
    }
    return signs;
  };
  const bottom = normalY(band.elevationM);
  const top = normalY(room.ceilingHeightM!);
  expect(bottom.size).toBe(1);
  expect(top.size).toBe(1);
  expect([...bottom][0]).toBe(-[...top][0]);
});
