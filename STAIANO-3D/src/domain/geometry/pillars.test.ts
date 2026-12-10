import { describe, expect, it } from "vitest";
import type { Pillar, Point, Room } from "@/schemas/project";
import { pillarInRoom } from "./pillars";

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const room = (id: string, floorId: string, polygon: Point[]): Room => ({
  id,
  floorId,
  name: id,
  polygon,
  wallIds: [],
  geometryStatus: "closed",
  netAreaM2: 0,
  perimeterM: 0,
  centroid: { x: 0, y: 0 },
  heightM: 2.7,
  ceilingHeightM: null,
  volumeM3: 0,
  designLoadW: 0,
  systemType: "none",
  supplyPoints: 1,
  returnPoints: 1,
  usage: "",
});

const pillar = (
  id: string,
  floorId: string,
  position: Point,
  patch: Partial<Pillar> = {},
): Pillar => ({
  id,
  floorId,
  position,
  rotation: 0,
  widthMm: 400,
  depthMm: 400,
  heightMm: 2700,
  locked: false,
  ...patch,
});

const piano1 = "piano-1";
const piano2 = "piano-2";
// A e B condividono il muro in x=4; C ha le coordinate di A ma sta all'altro piano.
const roomA = room("A", piano1, rect(0, 0, 4, 4));
const roomB = room("B", piano1, rect(4, 0, 8, 4));
const roomC = room("C", piano2, rect(0, 0, 4, 4));

describe("pillarInRoom", () => {
  it("il pilastro dentro A vale per A e non per B", () => {
    const p = pillar("pA", piano1, { x: 2, y: 2 });
    expect(pillarInRoom(p, roomA)).toBe(true);
    expect(pillarInRoom(p, roomB)).toBe(false);
  });

  it("il pilastro dentro B vale per B e non per A", () => {
    const p = pillar("pB", piano1, { x: 6, y: 2 });
    expect(pillarInRoom(p, roomB)).toBe(true);
    expect(pillarInRoom(p, roomA)).toBe(false);
  });

  it("la trave a cavallo del muro condiviso vale per entrambe", () => {
    const beam = pillar("beam", piano1, { x: 4, y: 2 }, {
      kind: "beam",
      widthMm: 2000,
      depthMm: 400,
      heightMm: 300,
    });
    expect(pillarInRoom(beam, roomA)).toBe(true);
    expect(pillarInRoom(beam, roomB)).toBe(true);
  });

  it("stesse coordinate ma floorId dell'altro piano: fuori da A", () => {
    const p = pillar("pOtherFloor", piano2, { x: 2, y: 2 });
    expect(pillarInRoom(p, roomA)).toBe(false);
    expect(pillarInRoom(p, roomB)).toBe(false);
    expect(pillarInRoom(p, roomC)).toBe(true);
  });
});
