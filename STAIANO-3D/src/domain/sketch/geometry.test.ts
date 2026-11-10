import { describe, expect, it } from "vitest";
import type { Solid } from "@/schemas/project";
import {
  circle,
  isSimple,
  lineParameter,
  offsetFace,
  offsetPolygon,
  pickFace,
  pushPull,
  rayOnPlane,
  rectangle,
  rotateSolid,
  signedArea,
  solidFaces,
  solidVolume,
} from "./geometry";

const flat = (id = "a"): Solid => ({
  id,
  floorId: "f",
  profile: rectangle({ x: 0, y: 0 }, { x: 4, y: 3 }),
  baseZ: 0,
  heightM: 0,
});
const down = { x: 0, y: 0, z: -1 };

describe("geometria di modellazione", () => {
  it("rettangolo antiorario e poligoni incrociati rifiutati", () => {
    expect(signedArea(rectangle({ x: 0, y: 0 }, { x: 2, y: 1 }))).toBeCloseTo(2);
    expect(isSimple([{ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 2, y: 0 }, { x: 0, y: 2 }])).toBe(false);
    expect(isSimple(circle({ x: 0, y: 0 }, 1))).toBe(true);
  });

  it("offset verso dentro e fuori, collassa oltre la metà", () => {
    const r = rectangle({ x: 0, y: 0 }, { x: 4, y: 3 });
    expect(Math.abs(signedArea(offsetPolygon(r, -0.5)!))).toBeCloseTo(3 * 2);
    expect(Math.abs(signedArea(offsetPolygon(r, 0.5)!))).toBeCloseTo(5 * 4);
    expect(offsetPolygon(r, -1.6)).toBeNull();
  });

  it("tira una faccia piana in volume e spinge sotto lo zero spostando la base", () => {
    const up = pushPull([flat()], solidFaces(flat())[0], 2.5).solids[0];
    expect(up.heightM).toBeCloseTo(2.5);
    expect(solidVolume(up)).toBeCloseTo(12 * 2.5);
    const below = pushPull([flat()], solidFaces(flat())[0], -1).solids[0];
    expect(below.baseZ).toBeCloseTo(-1);
    expect(below.heightM).toBeCloseTo(1);
  });

  it("sposta un lato lungo la sua normale e rifiuta profili che si incrociano", () => {
    const box = { ...flat(), heightM: 2 };
    const right = solidFaces(box).find((f) => f.kind === "side" && f.normal.x > 0.9)!;
    const wider = pushPull([box], right, 1).solids[0];
    expect(Math.max(...wider.profile.map((p) => p.x))).toBeCloseTo(5);
    expect(pushPull([box], right, -5).error).toMatch(/incrocia/);
  });

  it("picking: prende la faccia superiore, preferendo quella piana a pari quota", () => {
    const box = { ...flat("box"), heightM: 2 };
    const label = { ...flat("lbl"), baseZ: 2 };
    const ray = { origin: { x: 1, y: 1, z: 10 }, dir: down };
    expect(pickFace([box], ray)!.face.kind).toBe("top");
    expect(pickFace([box, label], ray)!.face.solidId).toBe("lbl");
    expect(pickFace([box], { origin: { x: 9, y: 9, z: 10 }, dir: down })).toBeNull();
  });

  it("contorno: nucleo interno con foro nell'anello, anello esterno, rifiuto su volume verso fuori", () => {
    let n = 0;
    const newId = () => `n${++n}`;
    const face = solidFaces(flat())[0];
    const inward = offsetFace([flat()], face, -0.5, newId).solids;
    expect(inward).toHaveLength(2);
    expect(inward[0].holes).toHaveLength(1);
    const outward = offsetFace([flat()], face, 0.5, newId).solids;
    expect(outward[1].holes).toHaveLength(1);
    const box = { ...flat(), heightM: 1 };
    expect(offsetFace([box], solidFaces(box)[0], 0.5, newId).error).toBeDefined();
    expect(offsetFace([box], solidFaces(box)[0], -0.5, newId).solids).toHaveLength(2);
  });

  it("ruota attorno a un centro", () => {
    const turned = rotateSolid(flat(), { x: 0, y: 0 }, Math.PI / 2);
    expect(Math.max(...turned.profile.map((p) => p.x))).toBeCloseTo(0);
  });

  it("trascinamento lungo la normale: proietta il raggio sulla retta", () => {
    const ray = { origin: { x: 5, y: 0, z: 3 }, dir: { x: -1, y: 0, z: 0 } };
    expect(lineParameter(ray, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 })).toBeCloseTo(3);
    expect(rayOnPlane({ origin: { x: 0, y: 0, z: 5 }, dir: { x: 1, y: 0, z: -1 } }, 0)).toEqual({ x: 5, y: 0, z: 0 });
  });
});
