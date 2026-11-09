import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { insertPlenum } from "@/domain/ducted/attached-plenums";
import { bodies } from "@/domain/ducted/duct-bodies";
import { addPillar, beamRecessedIds, pillarSpanM } from "./pillars";

function base() {
  let p = createProject("Travi");
  p = addRectangle(p, p.floors[0].id, { width: 10, length: 8, height: 3, name: "Sala" });
  p.rooms[0].ceilingHeightM = 2.4;
  return p;
}
const beamInput = {
  kind: "beam" as const,
  position: { x: 5, y: 4 },
  rotation: 0,
  widthMm: 400,
  depthMm: 6000,
  heightMm: 500,
};

describe("travi", () => {
  it("pendono dal solaio, il pilastro parte dal pavimento", () => {
    const start = base();
    let p = addPillar(start, start.floors[0].id, beamInput);
    p = addPillar(p, p.floors[0].id, { ...beamInput, kind: undefined, heightMm: 2700 });
    const [beam, pillar] = p.pillars!;
    expect(pillarSpanM(p, beam)).toEqual([2.5, 3]);
    expect(pillarSpanM(p, pillar)).toEqual([0, 2.7]);
  });

  it("non tolgono superficie al pavimento", () => {
    const p = base();
    const area = p.rooms[0].netAreaM2;
    const next = addPillar(p, p.floors[0].id, beamInput);
    expect(next.rooms[0].netAreaM2).toBe(area);
  });

  it("incassano i plenum al loro interno, non quelli fuori", () => {
    const start = base();
    let p = addPillar(start, start.floors[0].id, beamInput);
    p = insertPlenum(p, p.rooms[0].id, { x: 5, y: 4 });
    p = insertPlenum(p, p.rooms[0].id, { x: 8, y: 1 });
    const [inside, outside] = p.plenums;
    const beam = p.pillars![0];
    // quota del plenum dentro lo spessore della trave (2,5–3 m)
    p.plenums[0].elevationM = 2.7;
    p.plenums[1].elevationM = 2.7;
    const ids = beamRecessedIds(p, beam);
    expect(ids).toContain(inside.id);
    expect(ids).not.toContain(outside.id);
    const body = bodies(p, new Set([p.floors[0].id]), new Map()).find((b) => b.deviceId === beam.id);
    expect(body?.recessedIds).toContain(inside.id);
  });
});
