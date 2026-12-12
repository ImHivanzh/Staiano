import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { radiatorProducts } from "./radiators";
import { globalSectionFor, globalSectionVertexY } from "./global-sections";

const item = (p: (typeof radiatorProducts)[number], elements: number) => ({
  manufacturer: p.manufacturer,
  elements,
  widthMm: elements * p.pitchMm,
  heightMm: p.heightMm,
  depthMm: p.depthMm,
});

describe("Global VIP/OSCAR cast element", () => {
  it("covers every VIP, OSCAR and OSCAR TONDO variant", () => {
    for (const p of radiatorProducts.filter((x) => x.manufacturer === "Global")) {
      const section = globalSectionFor(item(p, 4), p);
      expect(section, p.id).not.toBeNull();
      if (p.family === "OSCAR TONDO")
        expect(section!.url).toBe("/models/hvac/global-oscar-tondo-section.glb");
    }
  });

  it("OSCAR TONDO element bbox is 78x1246x95 mm (GLB POSITION min/max)", () => {
    const data = readFileSync(
      join(process.cwd(), "public/models/hvac/global-oscar-tondo-section.glb"),
    );
    const jsonLength = data.readUInt32LE(12);
    const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString("utf8"));
    const position = gltf.accessors.find(
      (a: { type: string; min?: number[] }) => a.type === "VEC3" && a.min,
    )!;
    const sizeMm = position.min.map(
      (v: number, i: number) => (position.max[i] - v) * 1000,
    );
    expect(sizeMm[0]).toBeCloseTo(78, 0);
    expect(sizeMm[1]).toBeCloseTo(1246, 0);
    expect(sizeMm[2]).toBeCloseTo(95, 0);
  });

  it("moves the two end zones rigidly and the bottom/top edges to the catalogue height", () => {
    const section = { referenceMm: 690 };
    for (const height of [440, 590, 690, 890]) {
      expect(globalSectionVertexY(-0.345, height, section)).toBeCloseTo(-height / 2000);
      expect(globalSectionVertexY(0.345, height, section)).toBeCloseTo(height / 2000);
      // a point in the fixed bottom zone keeps its distance from the bottom edge
      expect(globalSectionVertexY(-0.3, height, section) + height / 2000).toBeCloseTo(0.045);
    }
  });

  it("refuses edited sizes and puts connections at interaxis/2", () => {
    const p = radiatorProducts.find((x) => x.id === "global-vip-600")!;
    expect(globalSectionFor({ ...item(p, 5), widthMm: 399 }, p)).toBeNull();
    expect(globalSectionFor(item(p, 5), p)?.connectionAboveBottomM).toBeCloseTo(0.045);
  });
});
