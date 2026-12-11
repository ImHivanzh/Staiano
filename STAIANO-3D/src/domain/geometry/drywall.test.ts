import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  addGuidedTerminal,
} from "../../../tests/guided-fixture";
import { setWallDrywall, drywallGeometry, roomNetPolygon } from "./drywall";
import { roomWallSpan } from "./placement";
import { area, distance, onSegment } from "./primitives";
import { duplicateSelection } from "./selection";
import { recomputeProject } from "../project";
import {
  projectSchema,
  CURRENT_SCHEMA_VERSION,
  type Project,
  type Room,
} from "@/schemas/project";
import { parseProject } from "@/services/project/format";
import { addRectangle, addWall, createProject } from "../project";
import { drywallSideForRoom, drywallSides } from "./drywall-sides";

it.each([0.3, -0.3])(
  "preserves the reference wall and creates the signed hollow depth %s",
  (offsetM) => {
    const base = guidedProjectFixture(),
      room = base.rooms[0],
      wall = base.walls.find((w) => w.id === room.wallIds[0])!;
    const before = roomWallSpan(room, wall)!;
    const p = setWallDrywall(base, wall.id, { roomId: room.id, offsetM });
    const saved = p.walls.find((w) => w.id === wall.id)!,
      geometry = drywallGeometry(p, saved)!;
    expect(saved.start).toEqual(wall.start);
    expect(saved.end).toEqual(wall.end);
    expect(geometry.depthM).toBeCloseTo(0.3);
    expect(distance(geometry.front.start, geometry.back.start)).toBeCloseTo(
      0.3,
    );
    expect(area(geometry.polygon)).toBeCloseTo(before.lengthM * 0.3);
    const face = roomWallSpan(p.rooms[0], saved)!;
    expect(distance(face.start, before.start)).toBeCloseTo(
      offsetM > 0 ? 0.3 : 0,
    );
    expect(p.rooms[0].netAreaM2).toBeCloseTo(
      room.netAreaM2 - (offsetM > 0 ? before.lengthM * 0.3 : 0),
    );
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(recomputeProject(p).rooms[0].netAreaM2).toBeCloseTo(
      p.rooms[0].netAreaM2,
    );
  },
);

it("keeps independent linings on both sides of a shared partition", () => {
  let project = createProject("Controparete su due lati", 35);
  project.projectSettings.externalWallThicknessM = 0.3;
  project = addRectangle(project, project.floors[0].id, {
    width: 4.2,
    length: 3.8,
    height: 2.7,
    name: "Stanza A",
  });
  project = addWall(
    project,
    project.floors[0].id,
    { x: 2, y: 0 },
    { x: 2, y: 4.1 },
  );
  expect(project.rooms).toHaveLength(2);
  const [a, b] = project.rooms,
    wall = project.walls.find(
      (candidate) =>
        a.wallIds.includes(candidate.id) && b.wallIds.includes(candidate.id),
    )!;
  const before = new Map(
    project.rooms.map((room) => [room.id, room.netAreaM2]),
  );
  project = setWallDrywall(project, wall.id, { roomId: a.id, offsetM: 0.3 });
  project = setWallDrywall(project, wall.id, { roomId: b.id, offsetM: 0.45 });
  const configured = project.walls.find(
    (candidate) => candidate.id === wall.id,
  )!;
  const sideA = drywallGeometry(project, configured, a.id)!,
    sideB = drywallGeometry(project, configured, b.id)!;
  expect(drywallSides(configured)).toHaveLength(2);
  expect(drywallSideForRoom(configured, a.id)?.offsetM).toBe(0.3);
  expect(drywallSideForRoom(configured, b.id)?.offsetM).toBe(0.45);
  expect(sideA.normal.x).toBeCloseTo(-sideB.normal.x);
  expect(sideA.normal.y).toBeCloseTo(-sideB.normal.y);
  for (const room of [a, b]) {
    const side = room.id === a.id ? sideA : sideB;
    expect(
      project.rooms.find((item) => item.id === room.id)!.netAreaM2,
    ).toBeCloseTo(before.get(room.id)! - side.reference.lengthM * side.depthM);
  }
  expect(projectSchema.safeParse(project).success).toBe(true);

  const restored = setWallDrywall(project, wall.id, undefined, b.id),
    restoredWall = restored.walls.find(
      (candidate) => candidate.id === wall.id,
    )!;
  expect(drywallSideForRoom(restoredWall, a.id)?.offsetM).toBe(0.3);
  expect(drywallSideForRoom(restoredWall, b.id)).toBeUndefined();

  const copy = duplicateSelection(
    project,
    [
      { kind: "room", id: a.id },
      { kind: "room", id: b.id },
    ],
    { x: 12, y: 0 },
  );
  const copiedRooms = copy.rooms.filter(
      (room) => !project.rooms.some((source) => source.id === room.id),
    ),
    copiedWall = copy.walls.find(
      (candidate) =>
        !project.walls.some((source) => source.id === candidate.id) &&
        candidate.drywall?.otherSide,
    )!;
  expect(copiedRooms).toHaveLength(2);
  expect(
    [copiedWall.drywall!.roomId, copiedWall.drywall!.otherSide!.roomId].every(
      (roomId) => copiedRooms.some((room) => room.id === roomId),
    ),
  ).toBe(true);
  expect(projectSchema.safeParse(copy).success).toBe(true);
});

it("migrates a saved single-sided schema 9 lining without changing its room or offset", () => {
  const project = guidedProjectFixture(),
    wall = project.walls[0],
    room = project.rooms[0];
  const old = setWallDrywall(project, wall.id, {
    roomId: room.id,
    offsetM: -0.25,
  });
  const restored = parseProject({ ...old, schemaVersion: 9 });
  const side = drywallSideForRoom(
    restored.walls.find((item) => item.id === wall.id)!,
    room.id,
  );
  expect(restored.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  expect(side).toEqual({ roomId: room.id, offsetM: -0.25 });
});

it.each([0.3, -0.3])(
  "joins side-wall cavities at an open mitred corner (%s)",
  (offsetM) => {
    let p = guidedProjectFixture();
    const room = p.rooms[0];
    p = setWallDrywall(p, room.wallIds[0], { roomId: room.id, offsetM });
    p = setWallDrywall(p, room.wallIds[1], { roomId: room.id, offsetM });
    const a = drywallGeometry(
        p,
        p.walls.find((w) => w.id === room.wallIds[0])!,
      )!,
      b = drywallGeometry(
        p,
        p.walls.find((w) => w.id === room.wallIds[1])!,
      )!;
    expect(a.joinedStart || a.joinedEnd).toBe(true);
    expect(b.joinedStart || b.joinedEnd).toBe(true);
    expect(
      [b.front.start, b.front.end].some(
        (point) =>
          distance(point, a.front.end) < 1e-7 ||
          distance(point, a.front.start) < 1e-7,
      ),
    ).toBe(true);
    expect(
      [b.back.start, b.back.end].some(
        (point) =>
          distance(point, a.back.end) < 1e-7 ||
          distance(point, a.back.start) < 1e-7,
      ),
    ).toBe(true);
    const copy = duplicateSelection(p, [{ kind: "room", id: room.id }], {
      x: 12,
      y: 0,
    });
    expect(projectSchema.safeParse(copy).success).toBe(true);
    expect(copy.walls.filter((w) => w.drywall)).toHaveLength(4);
  },
);

it("preserves terminal offset on a new front and restores it when removing the lining", () => {
  let p = addGuidedTerminal(guidedProjectFixture(), 1000, "EDLH", "wall");
  const t = p.airTerminals[0],
    old = { ...t.position };
  const next = setWallDrywall(p, t.wallId!, { roomId: t.roomId, offsetM: 0.3 });
  expect(distance(old, next.airTerminals[0].position)).toBeCloseTo(0.3);
  p = setWallDrywall(next, t.wallId!, undefined);
  expect(distance(old, p.airTerminals[0].position)).toBeCloseTo(0);
});

it("rejects an unrelated room or locked wall", () => {
  const p = guidedProjectFixture(),
    wall = p.walls[0];
  expect(() =>
    setWallDrywall(p, wall.id, { roomId: "missing", offsetM: 0.3 }),
  ).toThrow(/adiacente/);
  wall.locked = true;
  expect(() =>
    setWallDrywall(p, wall.id, { roomId: p.rooms[0].id, offsetM: 0.3 }),
  ).toThrow(/sbloccata/);
});

it("keeps a grille clear of the adjoining lining when a side wall is added", () => {
  let p = addGuidedTerminal(guidedProjectFixture(), 1000, "EDLH", "wall");
  const t = p.airTerminals[0],
    room = p.rooms[0],
    wall = p.walls.find((w) => w.id === t.wallId)!;
  const span = roomWallSpan(room, wall)!,
    dx = (span.end.x - span.start.x) / span.lengthM,
    dy = (span.end.y - span.start.y) / span.lengthM;
  t.position = {
    x: span.start.x + dx * 0.53 - dy * 0.08,
    y: span.start.y + dy * 0.53 + dx * 0.08,
  };
  const adjacent = p.walls.find(
    (w) =>
      w.id !== wall.id &&
      room.wallIds.includes(w.id) &&
      [roomWallSpan(room, w)?.start, roomWallSpan(room, w)?.end].some(
        (point) => point && distance(point, span.start) < 1e-5,
      ),
  )!;
  p = setWallDrywall(p, wall.id, { roomId: room.id, offsetM: 0.3 });
  p = setWallDrywall(p, adjacent.id, { roomId: room.id, offsetM: 0.3 });
  const front = drywallGeometry(
    p,
    p.walls.find((w) => w.id === wall.id)!,
  )!.front;
  const along =
    (p.airTerminals[0].position.x - front.start.x) * dx +
    (p.airTerminals[0].position.y - front.start.y) * dy;
  expect(along).toBeGreaterThanOrEqual(t.widthMm / 2000 + 0.02 - 1e-7);
});

it("counts a pillar overlapping a lining only once in usable area", () => {
  let p = guidedProjectFixture();
  const room = p.rooms[0],
    wall = p.walls.find((w) => w.id === room.wallIds[0])!,
    span = roomWallSpan(room, wall)!;
  const dx = (span.end.x - span.start.x) / span.lengthM,
    dy = (span.end.y - span.start.y) / span.lengthM;
  p.pillars = [
    {
      id: crypto.randomUUID(),
      floorId: room.floorId,
      position: {
        x: (span.start.x + span.end.x) / 2 - dy * 0.3,
        y: (span.start.y + span.end.y) / 2 + dx * 0.3,
      },
      rotation: Math.atan2(dy, dx),
      widthMm: 400,
      depthMm: 400,
      heightMm: 2700,
      locked: false,
    },
  ];
  p = setWallDrywall(p, wall.id, { roomId: room.id, offsetM: 0.3 });
  expect(p.rooms[0].netAreaM2).toBeCloseTo(
    room.netAreaM2 - span.lengthM * 0.3 - 0.16 + 0.08,
  );
});

it("il controsoffitto esclude l'intercapedine della controparete (vuoto a L)", () => {
  const base = guidedProjectFixture(),
    room = base.rooms[0],
    wall = base.walls.find((w) => w.id === room.wallIds[0])!;
  expect(roomNetPolygon(base, room)).toEqual(room.polygon);
  const p = setWallDrywall(base, wall.id, { roomId: room.id, offsetM: 0.3 });
  const net = roomNetPolygon(p, p.rooms[0]);
  expect(Math.abs(area(net))).toBeCloseTo(
    Math.abs(area(room.polygon)) -
      0.3 * roomWallSpan(room, wall)!.lengthM,
  );
});

function closedPolygonProject(
  name: string,
  vertices: { x: number; y: number }[],
): Project {
  let project = createProject(name, 35);
  const floorId = project.floors[0].id;
  vertices.forEach(
    (vertex, i) =>
      (project = addWall(
        project,
        floorId,
        vertex,
        vertices[(i + 1) % vertices.length],
      )),
  );
  expect(project.rooms).toHaveLength(1);
  return project;
}

function extremePolygonVertex(room: Room, mode: "min" | "max") {
  return room.polygon
    .map((point, i, polygon) => {
      const prev = polygon[(i + polygon.length - 1) % polygon.length],
        next = polygon[(i + 1) % polygon.length],
        a = { x: prev.x - point.x, y: prev.y - point.y },
        b = { x: next.x - point.x, y: next.y - point.y };
      const angleDeg =
        (Math.acos(
          (a.x * b.x + a.y * b.y) /
            (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y)),
        ) *
          180) /
        Math.PI;
      return { point, angleDeg };
    })
    .toSorted((a, b) =>
      mode === "min" ? a.angleDeg - b.angleDeg : b.angleDeg - a.angleDeg,
    )[0];
}

function wallsTouchingVertex(
  project: Project,
  room: Room,
  point: { x: number; y: number },
) {
  return room.wallIds
    .map((id) => project.walls.find((w) => w.id === id)!)
    .map((wall) => ({ wall, span: roomWallSpan(room, wall)! }))
    .filter(({ span }) =>
      [span.start, span.end].some((p) => distance(p, point) < 1e-4),
    )
    .toSorted((a, b) => b.span.lengthM - a.span.lengthM);
}

it("aggancia la controparete alla parete adiacente senza cartongesso in un angolo acuto", () => {
  // Trapezoidale: l'angolo in basso a destra e' ~80,5 gradi, gli altri >= 90.
  // Altezza 1,8 m perche' lo schema limita offsetM a 2: un rientro da 2 m
  // supera davvero la stanza, 0,3 no.
  const p = closedPolygonProject("Angolo acuto", [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 3.7, y: 1.8 },
    { x: 0, y: 1.8 },
  ]);
  const room = p.rooms[0];
  const acute = extremePolygonVertex(room, "min");
  expect(acute.angleDeg).toBeLessThan(90);
  expect(acute.angleDeg).toBeCloseTo(80.5, 0);
  const touching = wallsTouchingVertex(p, room, acute.point);
  expect(touching).toHaveLength(2);
  const [main, adjacent] = touching;
  expect(() =>
    setWallDrywall(p, main.wall.id, { roomId: room.id, offsetM: 2 }),
  ).toThrow(/supera lo spazio della stanza/);
  const withLining = setWallDrywall(p, main.wall.id, {
    roomId: room.id,
    offsetM: 0.3,
  });
  const geometry = drywallGeometry(
    withLining,
    withLining.walls.find((w) => w.id === main.wall.id)!,
    room.id,
  )!;
  expect(geometry.depthM).toBeCloseTo(0.3);
  expect(geometry.joinedStart).toBe(false);
  expect(geometry.joinedEnd).toBe(false);
  const acuteEnd = [geometry.front.start, geometry.front.end].toSorted(
    (a, b) => distance(a, acute.point) - distance(b, acute.point),
  )[0];
  expect(onSegment(acuteEnd, adjacent.span.start, adjacent.span.end)).toBe(
    true,
  );
});

it("aggancia la controparete alla parete adiacente senza cartongesso in un angolo ottuso", () => {
  const p = closedPolygonProject("Angolo ottuso", [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4.4, y: 1.8 },
    { x: 0, y: 1.8 },
  ]);
  const room = p.rooms[0];
  const obtuse = extremePolygonVertex(room, "max");
  expect(obtuse.angleDeg).toBeGreaterThan(90);
  expect(obtuse.angleDeg).toBeCloseTo(102.5, 0);
  const touching = wallsTouchingVertex(p, room, obtuse.point);
  expect(touching).toHaveLength(2);
  const [main, adjacent] = touching;
  const withLining = setWallDrywall(p, main.wall.id, {
    roomId: room.id,
    offsetM: 0.3,
  });
  const linedRoom = withLining.rooms.find((r) => r.id === room.id)!;
  const geometry = drywallGeometry(
    withLining,
    withLining.walls.find((w) => w.id === main.wall.id)!,
    room.id,
  )!;
  expect(geometry.depthM).toBeCloseTo(0.3);
  expect(geometry.joinedStart).toBe(false);
  expect(geometry.joinedEnd).toBe(false);
  const obtuseEnd = [geometry.front.start, geometry.front.end].toSorted(
    (a, b) => distance(a, obtuse.point) - distance(b, obtuse.point),
  )[0];
  expect(onSegment(obtuseEnd, adjacent.span.start, adjacent.span.end)).toBe(
    true,
  );
  expect(area(roomNetPolygon(withLining, linedRoom))).toBeCloseTo(
    area(linedRoom.polygon) - area(geometry.polygon),
  );
  expect(linedRoom.netAreaM2).toBeCloseTo(
    area(linedRoom.polygon) - area(geometry.polygon),
  );
});

it("lascia scoperto l'estremo su un'adiacente corta all'angolo acuto", () => {
  const p = closedPolygonProject("Adiacente corta", [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 3.97, y: 0.12 },
    { x: 3.7, y: 1.8 },
    { x: 0, y: 1.8 },
  ]);
  const room = p.rooms[0];
  const acute = extremePolygonVertex(room, "min");
  expect(acute.angleDeg).toBeLessThan(90);
  expect(acute.angleDeg).toBeCloseTo(76, 0);
  const touching = wallsTouchingVertex(p, room, acute.point);
  expect(touching).toHaveLength(2);
  const [main, adjacent] = touching;
  const alongAdjacent = 0.3 / Math.sin((acute.angleDeg * Math.PI) / 180);
  expect(adjacent.span.lengthM).toBeLessThan(alongAdjacent);
  // Limite noto multi-bordo: l'hit cade oltre l'adiacente corta, la guardia
  // onSegment lo rifiuta e la validazione respinge il rientro.
  expect(() =>
    setWallDrywall(p, main.wall.id, { roomId: room.id, offsetM: 0.3 }),
  ).toThrow(/supera lo spazio della stanza/);
  const wall = p.walls.find((w) => w.id === main.wall.id)!;
  wall.drywall = { roomId: room.id, offsetM: 0.3 };
  const geometry = drywallGeometry(p, wall)!;
  expect(geometry.depthM).toBeCloseTo(0.3);
  expect(geometry.joinedStart).toBe(false);
  expect(geometry.joinedEnd).toBe(false);
  const acuteEnd = [geometry.front.start, geometry.front.end].toSorted(
    (a, b) => distance(a, acute.point) - distance(b, acute.point),
  )[0];
  expect(
    distance(acuteEnd, {
      x: acute.point.x + geometry.normal.x * 0.3,
      y: acute.point.y + geometry.normal.y * 0.3,
    }),
  ).toBeLessThan(1e-9);
});
