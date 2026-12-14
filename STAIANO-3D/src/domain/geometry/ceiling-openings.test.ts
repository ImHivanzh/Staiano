import { describe, expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addRectangle, createProject } from "@/domain/project";
import { ceilingBandPolygon } from "./ceilings";
import { ceilingOpenings, measuredCeilingOpenings } from "./ceiling-openings";
import { isSlotOnlyAtCeiling } from "./slot-ceiling";
import { roomWallSpan } from "./placement";
import { ShapeUtils, Vector2 } from "three";
import { clipToConvex } from "./pillars";
import {
  area,
  distance,
  pointInPolygon,
  projection,
  selfIntersects,
} from "./primitives";

const catalogVersion = airTerminalCatalog.version;

const room = {
  id: "room",
  name: "Salone",
  polygon: [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ],
  geometryStatus: "closed",
} as Project["rooms"][number];

/** Stanza con controsoffitto modellato a 2,4 m: i lineari a feritoie sono a filo. */
const roomWithCeiling = { ...room, ceilingHeightM: 2.4 } as Project["rooms"][number];

function terminal(overrides: Partial<Project["airTerminals"][number]>) {
  return {
    id: `t-${Math.random()}`,
    roomId: room.id,
    floorId: "floor",
    family: "EDLS",
    catalogVersion: "2026",
    productId: "ecoclima-edls-1f-30",
    mounting: "ceiling",
    shape: "rectangle",
    elevationM: 2.4,
    rotation: 0,
    position: { x: 1, y: 1 },
    widthMm: 2000,
    heightMm: 90,
    legacyUnverified: false,
    operatingPointIndex: 0,
    pointIndex: 0,
    unitIndex: 0,
    ...overrides,
  } as Project["airTerminals"][number];
}

function project(
  terminals: Project["airTerminals"],
  roomForProject: Project["rooms"][number] = room,
  plenums: Project["plenums"] = [],
): Project {
  return { rooms: [roomForProject], airTerminals: terminals, plenums } as unknown as Project;
}

/** Sala 8×12 con controsoffitto misurato e una fascia a tutto perimetro parede. */
function bandedRoom() {
  let base = createProject("Nuovo progetto", 35);
  base = addRectangle(base, base.floors[0].id, {
    width: 8,
    length: 12,
    height: 3,
    name: "Sala",
  });
  const bandRoom = base.rooms[0];
  const wall = base.walls.find((w) => w.id === bandRoom.wallIds[1])!;
  bandRoom.ceilingHeightM = 2.8;
  bandRoom.ceilingBands = [
    {
      id: "band",
      name: "Fascia",
      wallId: wall.id,
      offsetM: 0,
      lengthM: roomWallSpan(bandRoom, wall)!.lengthM,
      depthM: 0.8,
      elevationM: 2.4,
    },
  ];
  const bandPolygon = ceilingBandPolygon(base, bandRoom, bandRoom.ceilingBands[0]);
  return { base, bandRoom, bandPolygon };
}

const centroidOf = (hole: { x: number; y: number }[]) => ({
  x: hole.reduce((sum, p) => sum + p.x, 0) / hole.length,
  y: hole.reduce((sum, p) => sum + p.y, 0) / hole.length,
});

const extent = (hole: { x: number; y: number }[], axis: "x" | "y") =>
  Math.max(...hole.map((p) => p[axis])) - Math.min(...hole.map((p) => p[axis]));

describe("fori nel controsoffitto", () => {
  it("senza controsoffitto modellato ricava il foro rettangolare sotto il telaio (70 mm per EDLS 1F-30)", () => {
    const [hole] = ceilingOpenings(project([terminal({})]), room);
    expect(hole).toHaveLength(4);
    // Larghezza 2 m meno la cornice, altezza 90 mm meno la cornice.
    expect(
      Math.max(...hole.map((p) => p.x)) - Math.min(...hole.map((p) => p.x)),
    ).toBeCloseTo(1.98, 6);
    expect(
      Math.max(...hole.map((p) => p.y)) - Math.min(...hole.map((p) => p.y)),
    ).toBeCloseTo(0.07, 6);
    expect(new Set(hole.map((p) => p.x.toFixed(3))).size).toBe(2);
  });

  it("a filo controsoffitto fora solo la feritoia EDLS 1F-30: 30 mm, niente rettangolo del telaio (70 mm)", () => {
    const holes = ceilingOpenings(project([terminal({ catalogVersion })], roomWithCeiling), roomWithCeiling);
    expect(holes).toHaveLength(1);
    expect(holes[0]).toHaveLength(4);
    expect(extent(holes[0], "y")).toBeCloseTo(0.03, 6);
    // Lunghezza feritoia: faccia 2 m meno cornice 9 mm/lato (10% di 90 mm).
    expect(extent(holes[0], "x")).toBeCloseTo(1.982, 6);
  });

  it("EDLS diretta con quota salvata sopra il controsoffitto: foro feritoia, non telaio", () => {
    // Progetto salvato prima della clamp in sync: elevationM è ancora sul
    // fondo del plenum (~150 mm sopra il pannello). La quota effettiva è il
    // piano del soffitto: il foro resta quello della sola feritoia.
    const t = terminal({
      catalogVersion,
      mounting: "wall",
      elevationM: 2.55,
    });
    const roomWithHeight = { ...roomWithCeiling, heightM: 3.5 } as Project["rooms"][number];
    const holes = ceilingOpenings(
      project([t], roomWithHeight, [
        { id: "direct-plenum", directTerminalId: t.id } as unknown as Project["plenums"][number],
      ]),
      roomWithHeight,
    );
    expect(holes).toHaveLength(1);
    expect(extent(holes[0], "y")).toBeCloseTo(0.03, 6);
  });

  it("diretta sul corpo: foro a misura del collo (faccia −12 mm), non del telaio", () => {
    const t = terminal({
      catalogVersion,
      family: "EGA6",
      productId: "ecoclima-ega6-600x400",
      widthMm: 600,
      heightMm: 400,
      position: { x: 2, y: 1.5 },
    });
    const roomWithHeight = { ...roomWithCeiling, heightM: 3.5 } as Project["rooms"][number];
    const [plain] = ceilingOpenings(project([t], roomWithHeight), roomWithHeight);
    expect(extent(plain, "x")).toBeCloseTo(0.58, 6);
    expect(extent(plain, "y")).toBeCloseTo(0.38, 6);
    const [direct] = ceilingOpenings(
      project([t], roomWithHeight, [
        { id: "direct-plenum", directTerminalId: t.id } as unknown as Project["plenums"][number],
      ]),
      roomWithHeight,
    );
    expect(extent(direct, "x")).toBeCloseTo(0.588, 6);
    expect(extent(direct, "y")).toBeCloseTo(0.388, 6);
  });

  it("a filo controsoffitto EDLS 1F-20 fora una feritoia da 20 mm", () => {
    const holes = ceilingOpenings(
      project([terminal({ catalogVersion, productId: "ecoclima-edls-1f-20", heightMm: 80 })], roomWithCeiling),
      roomWithCeiling,
    );
    expect(holes).toHaveLength(1);
    expect(extent(holes[0], "y")).toBeCloseTo(0.02, 6);
    expect(extent(holes[0], "x")).toBeCloseTo(1.984, 6);
  });

  it("fora solo la feritoia EDLS a filo della fascia e del soffitto piatto", () => {
    const { base, bandRoom, bandPolygon } = bandedRoom();
    const onBand = terminal({ catalogVersion, roomId: bandRoom.id, position: centroidOf(bandPolygon), elevationM: 2.4, widthMm: 300 });
    const bandProject = { ...base, airTerminals: [onBand] };
    const [bandHole] = ceilingOpenings(bandProject, bandRoom);
    expect(Math.min(extent(bandHole, "x"), extent(bandHole, "y"))).toBeCloseTo(0.03, 6);
    const flatRoom = { ...bandRoom, ceilingHeightM: null, ceilingBands: [] };
    const flatTerminal = { ...onBand, elevationM: flatRoom.heightM };
    const [flatHole] = ceilingOpenings({ ...base, rooms: [flatRoom], airTerminals: [flatTerminal] }, flatRoom);
    expect(Math.min(extent(flatHole, "x"), extent(flatHole, "y"))).toBeCloseTo(0.03, 6);
  });

  it("mantiene il foro del telaio su una falda inclinata senza controsoffitto", () => {
    const { base, bandRoom } = bandedRoom();
    const roofRoom = { ...bandRoom, ceilingHeightM: null, ceilingBands: [], roof: { ridgeWallId: bandRoom.wallIds[0], ridgeHeightM: 4 } } as Project["rooms"][number];
    const item = terminal({ catalogVersion, roomId: roofRoom.id, position: { x: 1, y: 1 }, elevationM: roofRoom.heightM, widthMm: 300 });
    const [hole] = ceilingOpenings({ ...base, rooms: [roofRoom], airTerminals: [item] }, roofRoom);
    expect(Math.min(extent(hole, "x"), extent(hole, "y"))).toBeCloseTo(0.07, 6);
  });

  it("non usa il fondo slot-only quando la feritoia attraversa il bordo della fascia", () => {
    const { base, bandRoom, bandPolygon } = bandedRoom();
    const a = bandPolygon[2], b = bandPolygon[3];
    const position = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const normal = { x: bandPolygon[3].x - bandPolygon[0].x, y: bandPolygon[3].y - bandPolygon[0].y };
    const item = terminal({ catalogVersion, roomId: bandRoom.id, position, rotation: Math.atan2(normal.y, normal.x), elevationM: 2.4, widthMm: 300 });
    expect(isSlotOnlyAtCeiling(base, bandRoom, item)).toBe(false);
    const [hole] = ceilingOpenings({ ...base, airTerminals: [item] }, bandRoom);
    expect(Math.min(extent(hole, "x"), extent(hole, "y"))).toBeCloseTo(0.07, 6);
  });

  it("non usa slot-only se due feritoie intere sono a quote diverse sui due lati della fascia", () => {
    const { base, bandRoom, bandPolygon } = bandedRoom();
    const a = bandPolygon[2], b = bandPolygon[3];
    const item = terminal({ catalogVersion, productId: "ecoclima-edls-2f-20", roomId: bandRoom.id, position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, rotation: Math.atan2(b.y - a.y, b.x - a.x), elevationM: 2.4, widthMm: 300, heightMm: 120 });
    expect(isSlotOnlyAtCeiling(base, bandRoom, item)).toBe(false);
    expect(ceilingOpenings({ ...base, airTerminals: [item] }, bandRoom)).toHaveLength(1);
  });

  it("a filo controsoffitto EDFL 3F fora tre feritoie da 20 mm (slotWidthMm null a catalogo → default 20)", () => {
    const holes = ceilingOpenings(
      project(
        [terminal({ catalogVersion, family: "EDFL-20", productId: "ecoclima-edfl-20-3f", widthMm: 1000, heightMm: 150 })],
        roomWithCeiling,
      ),
      roomWithCeiling,
    );
    expect(holes).toHaveLength(3);
    for (const hole of holes) {
      expect(hole).toHaveLength(4);
      expect(extent(hole, "y")).toBeCloseTo(0.02, 6);
      // Faccia 1050 mm (1000 + offset lineare 50) meno cornice 12 mm/lato.
      expect(extent(hole, "x")).toBeCloseTo(1.026, 6);
    }
    const centers = holes.map((h) => (Math.min(...h.map((p) => p.y)) + Math.max(...h.map((p) => p.y))) / 2);
    expect(new Set(centers.map((c) => c.toFixed(3))).size).toBe(3);
  });

  it("sulla fascia resta il foro del telaio anche con controsoffitto (fuori scope slot-only)", () => {
    const holes = ceilingOpenings(
      project([terminal({ catalogVersion, ceilingBandId: "band-1" })], roomWithCeiling),
      roomWithCeiling,
    );
    expect(holes).toHaveLength(1);
    expect(extent(holes[0], "y")).toBeCloseTo(0.07, 6);
  });

  it("gira il foro con la griglia", () => {
    const [hole] = ceilingOpenings(
      project([terminal({ rotation: Math.PI / 2 })]),
      room,
    );
    expect(
      Math.max(...hole.map((p) => p.x)) - Math.min(...hole.map((p) => p.x)),
    ).toBeCloseTo(0.07, 6);
    expect(
      Math.max(...hole.map((p) => p.y)) - Math.min(...hole.map((p) => p.y)),
    ).toBeCloseTo(1.98, 6);
  });

  it("usa un poligono per la bocchetta tonda", () => {
    const [hole] = ceilingOpenings(
      project([
        terminal({
          id: "round",
          family: "EDSC-C",
          shape: "circle",
          widthMm: 238,
          heightMm: 238,
          position: { x: 3, y: 2 },
        }),
      ]),
      room,
    );
    expect(hole).toHaveLength(24);
    const radius = Math.max(...hole.map((p) => Math.hypot(p.x - 3, p.y - 2)));
    expect(radius).toBeCloseTo(0.109, 6);
  });

  it("piano misurato: impronta fascia ritagliata dal piano, foro terminale in fascia escluso", () => {
    const { base, bandRoom, bandPolygon } = bandedRoom();
    const bandCenter = centroidOf(bandPolygon);
    const terminals = [
      terminal({
        roomId: bandRoom.id,
        ceilingBandId: "band",
        elevationM: 2.4,
        position: bandCenter,
      }),
      terminal({
        roomId: bandRoom.id,
        elevationM: 2.8,
        position: centroidOf(bandRoom.polygon),
      }),
    ];
    const banded = { ...base, airTerminals: terminals };
    const holes = measuredCeilingOpenings(banded, bandRoom);
    // Solo il foro del terminale fuori fascia e l'impronta fascia inset.
    expect(holes).toHaveLength(2);
    const bandHole = holes.find((hole) =>
      hole.every((p) => pointInPolygon(p, bandPolygon)),
    );
    expect(bandHole).toBeDefined();
    expect(bandHole).toHaveLength(bandPolygon.length);
    // Nessun foro terminale dentro la fascia: l'altro foro ha centroide fuori.
    const terminalHoles = holes.filter((hole) => hole !== bandHole);
    expect(terminalHoles).toHaveLength(1);
    expect(pointInPolygon(centroidOf(terminalHoles[0]), bandPolygon)).toBe(false);
    // Senza fasce il piano misurato coincide con i fori terminale.
    expect(
      measuredCeilingOpenings(
        project([terminal({})]),
        room,
      ),
    ).toEqual(ceilingOpenings(project([terminal({})]), room));
  });

  it("impronta fascia a perimetro: inset uniforme 2 mm per lato, niente strip complanari alle estremità", () => {
    const { base, bandRoom, bandPolygon } = bandedRoom();
    const banded = { ...base, airTerminals: [] as Project["airTerminals"] };
    const [bandHole] = measuredCeilingOpenings(banded, bandRoom);
    expect(bandHole).toHaveLength(bandPolygon.length);
    // Ogni lato dell'impronta sta esattamente 2 mm dentro il lato fascia
    // corrispondente (stesso verso, stessa posizione nell'anello): lo scarto
    // dal top fascia è ≤2 mm su tutti i lati, estremità comprese.
    for (let i = 0; i < bandPolygon.length; i++) {
      const a = bandPolygon[i];
      const b = bandPolygon[(i + 1) % bandPolygon.length];
      const mid = {
        x: (bandHole[i].x + bandHole[(i + 1) % bandHole.length].x) / 2,
        y: (bandHole[i].y + bandHole[(i + 1) % bandHole.length].y) / 2,
      };
      expect(distance(mid, projection(mid, a, b))).toBeCloseTo(0.002, 6);
    }
    // Area rettangolo inset: (lunghezza−4 mm)×(profondità−4 mm).
    const length = distance(bandPolygon[0], bandPolygon[1]);
    const depth = distance(bandPolygon[1], bandPolygon[2]);
    expect(area(bandHole)).toBeCloseTo((length - 0.004) * (depth - 0.004), 6);
  });

  it("foro terminale a cavallo del bordo fascia: fuso nell'impronta inset, area unione", () => {
    const { base, bandRoom, bandPolygon } = bandedRoom();
    // Centro sul lato interno della fascia (spigolo 2→3), asse lungo il lato:
    // il foro esce metà nella stanza e metà nella fascia.
    const innerMid = {
      x: (bandPolygon[2].x + bandPolygon[3].x) / 2,
      y: (bandPolygon[2].y + bandPolygon[3].y) / 2,
    };
    const along = Math.atan2(
      bandPolygon[3].y - bandPolygon[2].y,
      bandPolygon[3].x - bandPolygon[2].x,
    );
    const straddling = terminal({
      roomId: bandRoom.id,
      elevationM: 2.8,
      position: innerMid,
      rotation: along,
    });
    const banded = { ...base, airTerminals: [straddling] };
    // Presupposto del test: il foro grezzo interseca davvero la fascia.
    const [raw] = ceilingOpenings(banded, bandRoom);
    expect(raw).toBeDefined();
    expect(area(clipToConvex(raw, bandPolygon))).toBeGreaterThan(1e-8);
    const holes = measuredCeilingOpenings(banded, bandRoom);
    // Un solo foro: l'unione dell'impronta inset col foro a cavallo, semplice.
    expect(holes).toHaveLength(1);
    expect(selfIntersects(holes[0])).toBe(false);
    // L'unione esce dalla fascia (lato stanza del foro grezzo).
    expect(holes[0].some((p) => !pointInPolygon(p, bandPolygon))).toBe(true);
    // Area = inset + raw − intersezione(raw, inset): l'impronta inset è
    // quella che il piano misurato produce senza terminali.
    const [inset] = measuredCeilingOpenings(
      { ...base, airTerminals: [] as Project["airTerminals"] },
      bandRoom,
    );
    expect(area(holes[0])).toBeCloseTo(
      area(inset) + area(raw) - area(clipToConvex(raw, inset)),
      6,
    );
  });

  it("area finale del piano misurato con fascia a perimetro: netto − fori terminali − impronte inset", () => {
    const { base, bandRoom } = bandedRoom();
    const banded = {
      ...base,
      airTerminals: [
        terminal({
          roomId: bandRoom.id,
          elevationM: 2.8,
          position: centroidOf(bandRoom.polygon),
        }),
      ],
    };
    const holes = measuredCeilingOpenings(banded, bandRoom);
    expect(holes).toHaveLength(2); // foro terminale + impronta fascia
    // Triangolazione come nel render (ShapeUtils su contorno + fori): l'area
    // risultante è il netto meno entrambe le impronte, senza sovrapposizioni.
    const contour = bandRoom.polygon.map((p) => new Vector2(p.x, p.y));
    const verts = [
      ...contour,
      ...holes.flat().map((p) => new Vector2(p.x, p.y)),
    ];
    const faces = ShapeUtils.triangulateShape(
      contour,
      holes.map((hole) => hole.map((p) => new Vector2(p.x, p.y))),
    );
    let triangulated = 0;
    for (const [ia, ib, ic] of faces) {
      const [a, b, c] = [verts[ia], verts[ib], verts[ic]];
      triangulated += Math.abs(
        (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y),
      ) / 2;
    }
    const expected =
      area(bandRoom.polygon) - holes.reduce((sum, hole) => sum + area(hole), 0);
    expect(triangulated).toBeCloseTo(expected, 4);
  });

  it("bocchetta diretta sul plenum (mounting wall nei dati): foro a misura del collo", () => {
    const direct = terminal({
      id: "direct-ega",
      family: "EGA6",
      productId: "ecoclima-ega6-600x400",
      mounting: "wall",
      elevationM: 2.35,
      widthMm: 600,
      heightMm: 400,
      position: { x: 2, y: 1.5 },
    });
    const plenums = [
      { id: "plenum", directTerminalId: "direct-ega" },
    ] as unknown as Project["plenums"];
    const holes = ceilingOpenings(project([direct], room, plenums), room);
    expect(holes).toHaveLength(1);
    // Faccia meno 6 mm/lato: il collo dal fondo del plenum (foro faccia−12)
    // deve passare nella lastra senza tagliarla; la cornice copre il bordo.
    expect(extent(holes[0], "x")).toBeCloseTo(0.588, 6);
    expect(extent(holes[0], "y")).toBeCloseTo(0.388, 6);
    // Senza il plenum che la dichiara diretta, la stessa bocchetta resta fuori.
    expect(ceilingOpenings(project([direct]), room)).toHaveLength(0);
  });

  it("salta bocchette a parete, in parete nota o fuori dalla stanza", () => {
    const holes = ceilingOpenings(
      project([
        terminal({ mounting: "wall" }),
        terminal({ shape: "unknown" }),
        terminal({ position: { x: 6, y: 6 } }),
      ]),
      room,
    );
    expect(holes).toHaveLength(0);
  });
});
