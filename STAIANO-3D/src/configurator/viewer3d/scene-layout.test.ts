import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { cameraCutWalls, sceneFrame } from "./scene-layout";
import { applySplitSystem } from "@/domain/air-conditioning/apply";
import { projectOutdoorUnits } from "@/domain/hydronic/placement";

describe("realistic scene framing and directional section", () => {
  it("include le esterne split lontane e rialzate nell’inquadratura condivisa col PDF", () => {
    const empty = createProject();
    let p = addRectangle(empty, empty.floors[0].id, {
      width: 4,
      length: 3,
      height: 3,
      name: "Stanza",
    });
    p = applySplitSystem(p, [p.rooms[0].id], "Daikin", null);
    const unit = p.hvacSystems[0].outdoorUnit!;
    unit.position = { x: 28, y: -12 };
    unit.elevationM = 7;
    unit.rotation = Math.PI / 4;
    const frame = sceneFrame(p.walls, p.rooms, 3, projectOutdoorUnits(p));
    expect(frame.maxX).toBeGreaterThan(28 + unit.widthMm / 2000);
    expect(frame.minZ).toBeLessThan(-12 - unit.depthMm / 2000);
    expect(frame.height).toBe(7 + unit.heightMm / 2000);
  });
  it("preserves rear height and changes the foreground after orbiting to the opposite side", () => {
    const empty = createProject();
    const p = addRectangle(empty, empty.floors[0].id, {
      width: 4,
      length: 3,
      height: 3.1,
      name: "Ambiente",
    });
    const first = cameraCutWalls(p.walls, p.rooms, { x: 20, z: 20 }, false);
    const opposite = cameraCutWalls(
      p.walls,
      p.rooms,
      { x: -20, z: -20 },
      false,
    );
    expect(first.size).toBe(2);
    expect(opposite.size).toBe(2);
    expect([...first].filter((id) => opposite.has(id))).toEqual([]);
    expect(cameraCutWalls(p.walls, p.rooms, { x: 20, z: 20 }, true).size).toBe(
      4,
    );
  });
  it("keeps the near wall cut until the camera clears its inner face", () => {
    const empty = createProject();
    const p = addRectangle(empty, empty.floors[0].id, {
      width: 4,
      length: 3,
      height: 3,
      name: "Ambiente",
    });
    const wall = p.walls.reduce((a, b) =>
      a.start.y + a.end.y > b.start.y + b.end.y ? a : b,
    );
    const midline = (wall.start.y + wall.end.y) / 2;
    const innerFace = midline - wall.thickness / 2;
    const cut = (z: number) =>
      cameraCutWalls(
        p.walls,
        p.rooms,
        { x: (wall.start.x + wall.end.x) / 2, z },
        false,
      ).has(wall.id);
    // Rotella in avvicinamento: il muro resta tagliato finché la camera è
    // davanti o dentro il corpo del muro, non solo davanti alla linea media.
    expect(cut(midline + 0.4)).toBe(true);
    expect(cut(midline)).toBe(true);
    expect(cut(innerFace + 0.02)).toBe(true);
    expect(cut(innerFace - 0.1)).toBe(false);
  });
  it("keeps a reentrant wall cut on its outer side in an L-shaped room", () => {
    const empty = createProject();
    const p = addRectangle(empty, empty.floors[0].id, {
      width: 6,
      length: 6,
      height: 3,
      name: "L",
    });
    const room = p.rooms[0];
    // Locale a L: la costa (3,3)-(3,6) ha la stanza a ovest. Il baricentro
    // finto in basso rendeva "interna" la faccia esterna e il muro compariva
    // intero girando attorno allo spigolo.
    room.polygon = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 3 },
      { x: 3, y: 3 },
      { x: 3, y: 6 },
      { x: 0, y: 6 },
    ];
    room.centroid = { x: 2.25, y: 1.5 };
    const wall: (typeof p.walls)[number] = {
      ...p.walls[0],
      id: "costa-l",
      start: { x: 3, y: 3 },
      end: { x: 3, y: 6 },
    };
    p.walls.push(wall);
    room.wallIds = [...room.wallIds, wall.id];
    const cut = cameraCutWalls(p.walls, p.rooms, { x: 3.5, z: 3.5 }, false);
    expect(cut.has(wall.id)).toBe(true);
  });
  it("fits tall measured walls rather than using a fixed default height", () => {
    const empty = createProject();
    const p = addRectangle(empty, empty.floors[0].id, {
      width: 2,
      length: 2,
      height: 9,
      name: "Vano alto",
    });
    p.walls[0].height = 10;
    const frame = sceneFrame(p.walls, p.rooms, 2.7);
    expect(frame.height).toBe(10);
    expect(frame.minX).toBeLessThan(Math.min(...p.walls.map((w) => w.start.x)));
    expect(frame.maxX).toBeGreaterThan(
      Math.max(...p.walls.map((w) => w.start.x)),
    );
  });
});
