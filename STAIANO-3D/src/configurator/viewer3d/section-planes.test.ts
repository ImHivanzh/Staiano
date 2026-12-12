import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { addRectangle, createProject } from "@/domain/project";
import {
  buildSectionPlanes,
  projectSectionBounds,
  sectionInnerBox,
  type SectionBounds,
  type SectionOffsets,
} from "./section-planes";

const bounds: SectionBounds = {
  minX: 0,
  maxX: 10,
  minY: 0,
  maxY: 3,
  minZ: 0,
  maxZ: 8,
};
const zero: SectionOffsets = {
  minX: 0,
  maxX: 0,
  minZ: 0,
  maxZ: 0,
  minY: 0,
  maxY: 0,
};
const mid: SectionOffsets = {
  minX: 2,
  maxX: 2,
  minZ: 2,
  maxZ: 2,
  minY: 0.5,
  maxY: 0.5,
};
const center = new THREE.Vector3(5, 1.5, 4);

describe("buildSectionPlanes", () => {
  it("a offset 0 (bordo) nessun punto interno è tagliato", () => {
    const planes = buildSectionPlanes(bounds, zero);
    expect(planes).toHaveLength(6);
    for (const plane of planes)
      expect(plane.distanceToPoint(center)).toBeGreaterThanOrEqual(0);
    // Anche gli angoli della scatola restano sul piano, mai oltre.
    for (const x of [0, 10])
      for (const y of [0, 3])
        for (const z of [0, 8])
          for (const plane of planes)
            expect(
              plane.distanceToPoint(new THREE.Vector3(x, y, z)),
            ).toBeGreaterThanOrEqual(-1e-9);
  });

  it("con offset a metà il centro è tenuto da tutti e 6 i piani", () => {
    const planes = buildSectionPlanes(bounds, mid);
    for (const plane of planes)
      expect(plane.distanceToPoint(center)).toBeGreaterThanOrEqual(0);
    expect(sectionInnerBox(bounds, mid)).toEqual({
      minX: 2,
      maxX: 8,
      minZ: 2,
      maxZ: 6,
      minY: 0.5,
      maxY: 2.5,
    });
  });

  it("un punto oltre ciascun lato è tagliato dal suo piano", () => {
    const planes = buildSectionPlanes(bounds, mid);
    const beyond: Record<string, THREE.Vector3> = {
      minX: new THREE.Vector3(1.9, 1.5, 4),
      maxX: new THREE.Vector3(8.1, 1.5, 4),
      minZ: new THREE.Vector3(5, 1.5, 1.9),
      maxZ: new THREE.Vector3(5, 1.5, 6.1),
      minY: new THREE.Vector3(5, 0.4, 4),
      maxY: new THREE.Vector3(5, 2.6, 4),
    };
    const order = ["minX", "maxX", "minZ", "maxZ", "minY", "maxY"] as const;
    order.forEach((side, index) => {
      expect(planes[index].distanceToPoint(beyond[side]), side).toBeLessThan(
        0,
      );
    });
  });

  it("clipa offset oltre la scatola al lato opposto", () => {
    const huge = buildSectionPlanes(bounds, { ...zero, minX: 999 });
    const exact = buildSectionPlanes(bounds, { ...zero, minX: 10 });
    expect(huge[0].constant).toBeCloseTo(exact[0].constant);
    expect(sectionInnerBox(bounds, hugeOffsets()).minX).toBe(10);
  });
});

function hugeOffsets(): SectionOffsets {
  return { ...zero, minX: 999 };
}

describe("projectSectionBounds", () => {
  it("dai poligoni di tutte le stanze, quote con offset dei piani", () => {
    let project = createProject("Sezioni", 35);
    project = addRectangle(project, project.floors[0].id, {
      width: 8,
      length: 12,
      height: 3,
      name: "Sala",
    });
    const room = project.rooms[0];
    room.ceilingHeightM = null;
    room.roof = undefined;
    const box = projectSectionBounds(project, { [room.floorId]: 2.7 });
    expect(box).not.toBeNull();
    const xs = room.polygon.map((p) => p.x);
    const zs = room.polygon.map((p) => p.y);
    expect(box!.minX).toBeLessThan(Math.min(...xs));
    expect(box!.maxX).toBeGreaterThan(Math.max(...xs));
    expect(box!.minZ).toBeLessThan(Math.min(...zs));
    expect(box!.maxZ).toBeGreaterThan(Math.max(...zs));
    expect(box!.minY).toBeCloseTo(2.7);
    expect(box!.maxY).toBeCloseTo(2.7 + room.heightM);
  });

  it("null senza stanze", () => {
    const project = createProject("Vuoto", 35);
    expect(projectSectionBounds(project, {})).toBeNull();
  });
});
