import shells from "../../../public/models/outdoor/manifest.json";

export interface OutdoorShellModel {
  url: string;
  referenceMm: number[];
  fanCount: number;
}

/**
 * Outdoor casing gate: EXACT (width, height, depth) match against the per-envelope manifest
 * (one GLB per distinct split/VRV catalogue envelope). No match (manually edited dimensions
 * or sizes outside the generated envelopes) returns null and OutdoorCabinet falls back to its
 * sketch casing — never a best-match stretch, so anisotropy stays 1 on every resolved shell.
 */
export function outdoorShellForDimensions(
  widthM: number,
  heightM: number,
  depthM: number,
): OutdoorShellModel | null {
  const dims = [widthM, heightM, depthM].map((value) => Math.round(value * 1000));
  return (
    shells.find((entry) =>
      entry.referenceMm.every((value, index) => value === dims[index]),
    ) ?? null
  );
}

/** Fan plate of the casing models: width fraction and left offset (m), as built in outdoor-unit-shells.py. */
export function outdoorFanPlate(widthM: number) {
  return { width: widthM * (widthM < 1.2 ? 0.78 : 0.86), left: -widthM / 2 + 0.012 };
}

/** Fan discs of a casing model, in the unit frame (origin at the centre): radius and centres (m). Shared by the viewer and its per-model test. */
export function outdoorFanLayout(widthM: number, heightM: number) {
  const plate = outdoorFanPlate(widthM),
    footHeight = Math.min(0.03, heightM * 0.1),
    wide = widthM > 1.2 && heightM <= 1.3,
    tall = heightM > 1.3,
    bodyHeight = heightM - footHeight - 0.032,
    radius = Math.min(wide ? plate.width * 0.23 : plate.width * 0.46, (bodyHeight * 0.46) / (tall ? 2 : 1)),
    centreX = plate.left + plate.width / 2;
  const centres: [number, number][] = tall
    ? [-heightM * 0.23, heightM * 0.23].map((y) => [centreX, y] as [number, number])
    : wide
      ? [[centreX - plate.width * 0.25, 0], [centreX + plate.width * 0.25, 0]]
      : [[centreX, footHeight / 2]];
  return { radius, centres, footHeight };
}
