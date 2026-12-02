import { describe, expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { ceilingOpenings } from "./ceiling-openings";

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

function project(terminals: Project["airTerminals"]): Project {
  return { rooms: [room], airTerminals: terminals } as unknown as Project;
}

describe("fori nel controsoffitto", () => {
  it("ricava un foro rettangolare orientato sotto il telaio della griglia", () => {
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
