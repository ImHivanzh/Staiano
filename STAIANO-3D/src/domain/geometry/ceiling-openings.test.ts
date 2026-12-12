import { describe, expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { ceilingOpenings } from "./ceiling-openings";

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
): Project {
  return { rooms: [roomForProject], airTerminals: terminals } as unknown as Project;
}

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

  it("a filo controsoffitto EDLS 1F-20 fora una feritoia da 20 mm", () => {
    const holes = ceilingOpenings(
      project([terminal({ catalogVersion, productId: "ecoclima-edls-1f-20", heightMm: 80 })], roomWithCeiling),
      roomWithCeiling,
    );
    expect(holes).toHaveLength(1);
    expect(extent(holes[0], "y")).toBeCloseTo(0.02, 6);
    expect(extent(holes[0], "x")).toBeCloseTo(1.984, 6);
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
