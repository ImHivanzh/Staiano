import { describe, expect, it } from "vitest";
import { siteShadowDistance } from "./SiteBuildings";
import { DEFAULT_SUN_SETTINGS } from "./sun";
import type { Project } from "@/schemas/project";

const frame = { minX: -5, maxX: 5, minZ: -5, maxZ: 5, height: 3 };
const sun = { ...DEFAULT_SUN_SETTINGS, latitude: 0, dayOfYear: 80, hour: 9 };
const building = (east: number, north: number) => ({
  id: `${east}-${north}`,
  heightM: 30,
  heightSource: "height" as const,
  footprint: [
    { east, north },
    { east: east + 5, north },
    { east: east + 5, north: north + 5 },
    { east, north: north + 5 },
  ],
});
const site = (
  items: ReturnType<typeof building>[],
): NonNullable<Project["siteContext"]> => ({
  latitude: 0,
  longitude: 0,
  northDeg: 0,
  buildings: { latitude: 0, longitude: 0, radiusM: 200, items },
});

describe("siteShadowDistance", () => {
  it("includes a building toward the morning sun that can shadow the house", () => {
    expect(
      siteShadowDistance(site([building(30, 0)]), frame, sun),
    ).toBeGreaterThan(30);
  });
  it("ignores a building far to the side of the sunlight", () => {
    expect(siteShadowDistance(site([building(30, 100)]), frame, sun)).toBe(0);
  });
});
