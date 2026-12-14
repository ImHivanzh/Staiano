import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import type { Duct, Project, Wall } from "@/schemas/project";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { wallPanels } from "./architecture-geometry";
import { isRecessedWallTerminal, isSlotOnlyTerminal, recessedTerminalOpenings, shiftPenetrations, wallPenetrations } from "./wall-penetrations";

it("apre solo la lastra della stanza che ospita la bocchetta incassata", () => {
  const { project: base, wall: original } = setup();
  const room = { ...base.rooms[0], polygon: [{ x: 0, y: 0.05 }, { x: 4, y: 0.05 }, { x: 4, y: 3 }, { x: 0, y: 3 }] };
  const wall = { ...original, drywall: { roomId: room.id, offsetM: 0.1 } };
  const terminal = {
    wallId: wall.id, roomId: room.id, mounting: "wall", shape: "rectangle",
    position: { x: 2, y: 0.122 }, elevationM: 2.2, depthMm: 60,
    widthMm: 1000, heightMm: 60, family: "EDLS", catalogVersion: "unknown",
  } as Project["airTerminals"][number];
  const project = { ...base, rooms: [room], walls: [wall], airTerminals: [terminal] };
  const holes = recessedTerminalOpenings(project, wall, room.id);
  expect(holes).toHaveLength(1);
  expect(holes[0].left).toBeCloseTo(1.503);
  expect(holes[0].right).toBeCloseTo(2.497);
  expect(holes[0].bottom).toBeCloseTo(2.173);
  expect(recessedTerminalOpenings(project, wall, "other-room")).toEqual([]);
  expect(recessedTerminalOpenings({ ...project, airTerminals: [{ ...terminal, position: { x: 2, y: 1 } }] }, wall, room.id)).toEqual([]);
  expect(recessedTerminalOpenings({ ...project, airTerminals: [{ ...terminal, legacyUnverified: true }] }, wall, room.id)).toEqual([]);
  const circular = recessedTerminalOpenings({ ...project, airTerminals: [{ ...terminal, shape: "circle", widthMm: 200, heightMm: 200 }] }, wall, room.id);
  // 48 strisce da disegno, le due estreme a corda nulla filtrate: 46 fori.
  expect(circular).toHaveLength(46);
  expect(Math.max(...circular.map((hole) => hole.right - hole.left))).toBeCloseTo(0.194);
});

it("foro a misura di feritoia per la lineare EDLS incassata a parete", () => {
  const { project: base, wall: original } = setup();
  const room = { ...base.rooms[0], polygon: [{ x: 0, y: 0.05 }, { x: 4, y: 0.05 }, { x: 4, y: 3 }, { x: 0, y: 3 }] };
  const wall = { ...original, drywall: { roomId: room.id, offsetM: 0.1 } };
  const edls = {
    wallId: wall.id, roomId: room.id, mounting: "wall", shape: "rectangle",
    position: { x: 2, y: 0.122 }, elevationM: 2.2, depthMm: 60,
    widthMm: 1000, heightMm: 80, family: "EDLS", catalogVersion: airTerminalCatalog.version,
    productId: "ecoclima-edls-1f-20",
  } as Project["airTerminals"][number];
  const project = { ...base, rooms: [room], walls: [wall], airTerminals: [edls] };
  expect(isRecessedWallTerminal(project, edls)).toBe(true);
  // Applique: controparete più sottile della profondità del corpo.
  const appliqueWall = { ...wall, drywall: { roomId: room.id, offsetM: 0.05 } };
  const applique = { ...project, walls: [appliqueWall] };
  expect(isRecessedWallTerminal(applique, edls)).toBe(false);
  expect(recessedTerminalOpenings(applique, appliqueWall, room.id)).toEqual([]);
  // 1F-20: frame 8 mm (altezza 80), larghezza feritoia 1000-16, altezza 20 centrata.
  const holes = recessedTerminalOpenings(project, wall, room.id);
  expect(holes).toHaveLength(1);
  expect(holes[0].left).toBeCloseTo(1.508);
  expect(holes[0].right).toBeCloseTo(2.492);
  expect(holes[0].bottom).toBeCloseTo(2.19);
  expect(holes[0].top).toBeCloseTo(2.21);
  // 2F-20: due strisce separate.
  const two = { ...edls, productId: "ecoclima-edls-2f-20", heightMm: 120 };
  const twoHoles = recessedTerminalOpenings({ ...project, airTerminals: [two] }, wall, room.id);
  expect(twoHoles).toHaveLength(2);
  expect(twoHoles[0].right - twoHoles[0].left).toBeCloseTo(0.976);
  expect(twoHoles[0].bottom).toBeCloseTo(2.166);
  expect(twoHoles[0].top).toBeCloseTo(2.186);
  expect(twoHoles[1].bottom).toBeCloseTo(2.214);
  expect(twoHoles[1].top).toBeCloseTo(2.234);
  // Verticale: lunghezza feritoia in quota, altezza feritoia lungo il muro.
  const vertical = recessedTerminalOpenings({ ...project, airTerminals: [{ ...edls, wallVertical: true }] }, wall, room.id);
  expect(vertical).toHaveLength(1);
  expect(vertical[0].left).toBeCloseTo(1.99);
  expect(vertical[0].right).toBeCloseTo(2.01);
  expect(vertical[0].bottom).toBeCloseTo(2.2 - 0.492);
  expect(vertical[0].top).toBeCloseTo(2.2 + 0.492);
});

it("slot-only: lineare a soffitto solo con controsoffitto modellato; applique a parete esclusa", () => {
  const { project: base, wall } = setup();
  const roomId = base.rooms[0].id;
  const ceiling = {
    roomId, floorId: base.floors[0].id, mounting: "ceiling", shape: "rectangle",
    position: { x: 2, y: 1.5 }, elevationM: 2.4, depthMm: 60,
    widthMm: 2000, heightMm: 90, family: "EDLS", catalogVersion: airTerminalCatalog.version,
    productId: "ecoclima-edls-1f-30", legacyUnverified: false,
  } as Project["airTerminals"][number];
  const withCeilingRoom = { ...base.rooms[0], ceilingHeightM: 2.4 };
  const noCeilingRoom = { ...base.rooms[0], ceilingHeightM: null };

  // Soffitto + controsoffitto → solo feritoie a filo.
  expect(isSlotOnlyTerminal({ ...base, rooms: [withCeilingRoom], airTerminals: [ceiling] }, ceiling)).toBe(true);
  // Soffitto senza controsoffitto modellato → telaio visibile.
  expect(isSlotOnlyTerminal({ ...base, rooms: [noCeilingRoom], airTerminals: [ceiling] }, ceiling)).toBe(false);
  // Quota stantia (≠ piano del controsoffitto) o assente: feritoie che
  // fluttuano/scompaiono rispetto ai fori → si ricade sul telaio.
  const staleElevation = { ...ceiling, elevationM: 2.2 };
  expect(isSlotOnlyTerminal({ ...base, rooms: [withCeilingRoom], airTerminals: [staleElevation] }, staleElevation)).toBe(false);
  // Diretta sul fondo sopra il controsoffitto: quota salvata stantia sul
  // fondo plenum, ma la quota effettiva è il piano soffitto → slot-only.
  const directStale = { ...ceiling, id: "direct-edls", mounting: "wall" as const, elevationM: 2.55 };
  const directProject = {
    ...base,
    rooms: [withCeilingRoom],
    airTerminals: [directStale],
    plenums: [{ id: "direct-plenum", directTerminalId: directStale.id } as unknown as Project["plenums"][number]],
  };
  expect(isSlotOnlyTerminal(directProject as Project, directStale)).toBe(true);
  const noElevation = { ...ceiling, elevationM: null };
  expect(isSlotOnlyTerminal({ ...base, rooms: [withCeilingRoom], airTerminals: [noElevation] }, noElevation)).toBe(false);
  // Sulla fascia (ceilingBandId): fuori scope, regola della fascia.
  expect(isSlotOnlyTerminal({ ...base, rooms: [withCeilingRoom], airTerminals: [{ ...ceiling, ceilingBandId: "band-1" }] }, { ...ceiling, ceilingBandId: "band-1" })).toBe(false);
  // Parete applique (cartongesso più sottile della profondità): invariata, telaio visibile.
  const wallRoom = { ...base.rooms[0], polygon: [{ x: 0, y: 0.05 }, { x: 4, y: 0.05 }, { x: 4, y: 3 }, { x: 0, y: 3 }] };
  const appliqueWall = { ...wall, drywall: { roomId, offsetM: 0.05 } };
  const wallTerminal = {
    wallId: wall.id, roomId, mounting: "wall", shape: "rectangle",
    position: { x: 2, y: 0.122 }, elevationM: 2.2, depthMm: 60,
    widthMm: 1000, heightMm: 80, family: "EDLS", catalogVersion: airTerminalCatalog.version,
    productId: "ecoclima-edls-1f-20", legacyUnverified: false,
  } as Project["airTerminals"][number];
  expect(isSlotOnlyTerminal({ ...base, rooms: [wallRoom], walls: [appliqueWall], airTerminals: [wallTerminal] }, wallTerminal)).toBe(false);
  // Parete incassata resta slot-only (ramo esistente).
  const recessedWall = { ...wall, drywall: { roomId, offsetM: 0.1 } };
  expect(isSlotOnlyTerminal({ ...base, rooms: [wallRoom], walls: [recessedWall], airTerminals: [wallTerminal] }, wallTerminal)).toBe(true);
});

function setup() {
  const base = createProject("Fori nei muri");
  const floorId = base.floors[0].id;
  const added = addRectangle(base, floorId, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Sala",
  });
  const wall: Wall = {
    id: "wall-through",
    floorId,
    start: { x: 0, y: 0 },
    end: { x: 4, y: 0 },
    type: "ESTERNO",
    thickness: 0.1,
    height: null,
    locked: false,
  };
  const project: Project = {
    ...added,
    walls: [wall],
    rooms: added.rooms.map((room) => ({ ...room, wallIds: [wall.id] })),
  };
  return { project, wall };
}

/** Canale rigido a waypoint: macchina e plenum stanno ai lati opposti del muro. */
function withDuct(
  project: Project,
  wall: Wall,
  waypoints: Duct["waypoints"],
  diameterMm: number | null = 200,
  plenumPosition = { x: 1, y: -2 },
  extra: Partial<Duct> = {},
): Project {
  const room = project.rooms[0];
  const duct: Duct = {
    id: "duct",
    systemId: "system",
    plenumId: "plenum",
    terminalId: null,
    branchId: null,
    kind: "rigid",
    shape: "circle",
    diameterMm,
    widthMm: null,
    heightMm: null,
    routing: "manual",
    waypoints,
    decisionOrigin: "manual",
    locked: false,
    ...extra,
  };
  return {
    ...project,
    hvacSystems: [
      {
        id: "system",
        manufacturer: "Test",
        productId: "test-product",
        roomIds: [],
        capacityW: null,
        airflowM3h: null,
        catalogVersion: "test",
        compatibilityStatus: "unverifiable",
        linearPlan: null,
        indoorUnits: [
          {
            id: "indoor",
            roomId: room.id,
            floorId: wall.floorId,
            wallId: null,
            position: { x: 3, y: 1.5 },
            rotation: 0,
            widthMm: 900,
            heightMm: 300,
            depthMm: 200,
            productId: "test-product",
            catalogVersion: "test",
            locked: false,
          },
        ],
        outdoorUnit: null,
        type: "ducted",
      },
    ],
    plenums: [
      {
        id: "plenum",
        systemId: null,
        position: plenumPosition,
        rotation: 0,
        widthMm: 600,
        heightMm: 250,
        depthMm: 400,
        status: "manual",
        use: "supply",
        floorId: wall.floorId,
        roomId: room.id,
        locked: false,
        designSettings: null,
      },
    ],
    ducts: [duct],
  };
}

describe("a duct crossing a wall cuts its panels", () => {
  it("opens one square hole where the route crosses the wall axis", () => {
    const { project, wall } = setup();
    const holes = wallPenetrations(
      withDuct(project, wall, [
        { x: 2, y: 1, elevationM: 2.4 },
        { x: 2, y: -1, elevationM: 2.4 },
      ]),
      wall,
    );
    expect(holes).toHaveLength(1);
    const [hole] = holes;
    expect((hole.left + hole.right) / 2).toBeCloseTo(2, 6);
    expect((hole.bottom + hole.top) / 2).toBeCloseTo(2.4, 6);
    expect(hole.right - hole.left).toBeGreaterThanOrEqual(0.23);
    expect(hole.top - hole.bottom).toBeCloseTo(0.23, 6);
  });

  it("leaves the wall whole for a parallel route or one that never crosses", () => {
    const { project, wall } = setup();
    expect(
      wallPenetrations(
        withDuct(
          project,
          wall,
          [
            { x: 1, y: 2, elevationM: 2.4 },
            { x: 3, y: 2, elevationM: 2.4 },
          ],
          200,
          { x: 1, y: 0.5 },
        ),
        wall,
      ),
    ).toEqual([]);
  });

  it("clips a hole at the floor to the wall height without losing the partition", () => {
    const { project, wall } = setup();
    const holes = wallPenetrations(
      withDuct(
        project,
        wall,
        [
          { x: 2, y: 1, elevationM: 0.02 },
          { x: 2, y: -1, elevationM: 0.02 },
        ],
        10,
      ),
      wall,
    );
    expect(holes).toHaveLength(1);
    expect((holes[0].bottom + holes[0].top) / 2).toBeCloseTo(0.02, 6);
    // Clipping come in ArchitecturalWall: il foro scende a filo pavimento.
    const clipped = holes.flatMap((hole) => {
      const bottom = Math.max(0, hole.bottom),
        top = Math.min(2.7, hole.top);
      return top > bottom ? [{ ...hole, bottom, top }] : [];
    });
    const panels = wallPanels(4, 2.7, clipped);
    expect(clipped[0].bottom).toBe(0);
    expect(
      panels.some(
        (p) =>
          2 > p.left && 2 < p.right && 0.02 > p.bottom && 0.02 < p.top,
      ),
    ).toBe(false);
    expect(panels.every((p) => p.bottom >= 0 && p.top <= 2.7)).toBe(true);
  });

  it("still opens one hole when a waypoint rests exactly on the wall", () => {
    const { project, wall } = setup();
    const holes = wallPenetrations(
      withDuct(project, wall, [{ x: 2, y: 0, elevationM: 2.4 }], 200, {
        x: 1,
        y: -1.5,
      }),
      wall,
    );
    expect(holes).toHaveLength(1);
    expect((holes[0].left + holes[0].right) / 2).toBeCloseTo(2, 6);
    expect((holes[0].bottom + holes[0].top) / 2).toBeCloseTo(2.4, 6);
  });

  it("fora il flessibile con la calza isolata, non col solo diametro nominale", () => {
    const { project, wall } = setup();
    const holes = wallPenetrations(
      withDuct(
        project,
        wall,
        [
          { x: 2, y: 1, elevationM: 2.4 },
          { x: 2, y: -1, elevationM: 2.4 },
        ],
        145,
        { x: 1, y: -2 },
        { kind: "flexible" },
      ),
      wall,
    );
    expect(holes).toHaveLength(1);
    // 145 nominale + 25 di calza per lato + 30 di gioco.
    expect(holes[0].right - holes[0].left).toBeCloseTo(0.225, 6);
    expect(holes[0].top - holes[0].bottom).toBeCloseTo(0.225, 6);
  });

  it("allunga il foro per un flessibile obliquo o in salita", () => {
    const { project, wall } = setup();
    // Obliquo in pianta: (2,1) → (4,-1) attraversa il muro a 45°.
    const slanted = wallPenetrations(
      withDuct(
        project,
        wall,
        [
          { x: 2, y: 1, elevationM: 1.6 },
          { x: 4, y: -1, elevationM: 1.6 },
        ],
        145,
        { x: 1, y: -2 },
        { kind: "flexible" },
      ),
      wall,
    );
    expect(slanted).toHaveLength(1);
    expect(slanted[0].right - slanted[0].left).toBeGreaterThan(0.225 * 1.4);
    expect(slanted[0].top - slanted[0].bottom).toBeCloseTo(0.225, 6);
    // In salita: la sezione si apre in quota, non in pianta.
    const climbing = wallPenetrations(
      withDuct(
        project,
        wall,
        [
          { x: 2, y: 0.5, elevationM: 1.6 },
          { x: 2, y: -0.5, elevationM: 2.6 },
        ],
        145,
        { x: 1, y: -2 },
        { kind: "flexible" },
      ),
      wall,
    );
    expect(climbing).toHaveLength(1);
    expect(climbing[0].right - climbing[0].left).toBeCloseTo(0.225, 6);
    expect(climbing[0].top - climbing[0].bottom).toBeGreaterThan(0.225 * 1.4);
  });

  it("cuts a rectangular duct with its own width and height", () => {
    const { project, wall } = setup();
    const holes = wallPenetrations(
      withDuct(
        project,
        wall,
        [
          { x: 2, y: 1, elevationM: 2.4 },
          { x: 2, y: -1, elevationM: 2.4 },
        ],
        null,
        { x: 1, y: -2 },
        { shape: "rectangle", widthMm: 800, heightMm: 200 },
      ),
      wall,
    );
    expect(holes).toHaveLength(1);
    expect(holes[0].right - holes[0].left).toBeCloseTo(0.83, 6);
    expect(holes[0].top - holes[0].bottom).toBeCloseTo(0.23, 6);
  });
});

describe("shiftPenetrations aligns holes with shifted wall copies", () => {
  it("moves left and right by the copy offset, leaving the elevation", () => {
    const shifted = shiftPenetrations(
      [{ left: 1, right: 1.23, bottom: 2, top: 2.23 }],
      0.5,
    );
    expect(shifted).toEqual([
      { left: 0.5, right: 0.73, bottom: 2, top: 2.23 },
    ]);
  });
});
