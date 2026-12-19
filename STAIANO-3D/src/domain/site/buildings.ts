import type { Project } from "@/schemas/project";

type Buildings = NonNullable<NonNullable<Project["siteContext"]>["buildings"]>;
type Point = { east: number; north: number };
type Element = {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
  members?: {
    type: string;
    ref: number;
    role: string;
    geometry?: { lat: number; lon: number }[];
  }[];
};

function containsPoint(
  points: Point[],
  point: Point = { east: 0, north: 0 },
): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (
      a.north > point.north !== b.north > point.north &&
      point.east <
        ((b.east - a.east) * (point.north - a.north)) / (b.north - a.north) +
          a.east
    )
      inside = !inside;
  }
  return inside;
}

function positiveNumber(value?: string): number | undefined {
  if (!value) return undefined;
  const match = value
    .trim()
    .match(/^(\d+(?:[.,]\d+)?)\s*(?:m|metres?|meters?)?$/i);
  const parsed = match ? Number(match[1].replace(",", ".")) : NaN;
  return parsed > 0 && parsed <= 1000 ? parsed : undefined;
}

export function osmBuildings(
  elements: Element[],
  latitude: number,
  longitude: number,
  radiusM: number,
): Buildings {
  const items: Buildings["items"] = [];
  const usedWays = new Set<number>();
  const radians = (latitude * Math.PI) / 180;
  const eccentricitySquared = 0.00669437999014;
  const latitudeFactor = Math.sqrt(
    1 - eccentricitySquared * Math.sin(radians) ** 2,
  );
  const primeVertical = 6378137 / latitudeFactor;
  const metersPerDegreeEast =
    (primeVertical * Math.cos(radians) * Math.PI) / 180;
  const metersPerDegreeNorth =
    (((primeVertical * (1 - eccentricitySquared)) / latitudeFactor ** 2) *
      Math.PI) /
    180;
  const convert = (
    geometry: { lat: number; lon: number }[],
  ): Point[] | undefined => {
    if (geometry.length < 4) return;
    const first = geometry[0];
    const last = geometry[geometry.length - 1];
    if (first.lat !== last.lat || first.lon !== last.lon) return;
    const footprint = geometry.slice(0, -1).map(({ lat, lon }) => ({
      east: (((lon - longitude + 540) % 360) - 180) * metersPerDegreeEast,
      north: (lat - latitude) * metersPerDegreeNorth,
    }));
    if (
      footprint.length > 2000 ||
      footprint.some(
        (p) => !Number.isFinite(p.east) || !Number.isFinite(p.north),
      )
    )
      return;
    return footprint;
  };
  const add = (
    element: Element,
    id: string,
    footprint: Point[],
    holes: Point[][] = [],
  ) => {
    const height = positiveNumber(element.tags?.height);
    const levels = positiveNumber(element.tags?.["building:levels"]);
    items.push({
      id,
      footprint,
      ...(holes.length ? { holes } : {}),
      heightM: height ?? (levels ? Math.min(levels * 3, 1000) : 6),
      heightSource: height ? "height" : levels ? "levels" : "estimated",
      ...(containsPoint(footprint) && !holes.some((h) => containsPoint(h))
        ? { hidden: true }
        : {}),
    });
  };
  const rings = (members: NonNullable<Element["members"]>, role: string) => {
    const remaining = members
      .filter(
        (m) =>
          m.type === "way" &&
          (m.role === role || (role === "outer" && m.role === "")) &&
          m.geometry?.length,
      )
      .map((m) => [...m.geometry!]);
    const result: Point[][] = [];
    const same = (
      a: { lat: number; lon: number },
      b: { lat: number; lon: number },
    ) => a.lat === b.lat && a.lon === b.lon;
    while (remaining.length) {
      const ring = remaining.shift()!;
      while (!same(ring[0], ring[ring.length - 1])) {
        const index = remaining.findIndex(
          (part) =>
            same(ring[ring.length - 1], part[0]) ||
            same(ring[ring.length - 1], part[part.length - 1]),
        );
        if (index < 0) break;
        const part = remaining.splice(index, 1)[0];
        if (!same(ring[ring.length - 1], part[0])) part.reverse();
        ring.push(...part.slice(1));
      }
      const converted = convert(ring);
      if (converted) result.push(converted);
    }
    return result;
  };
  for (const element of elements) {
    if (
      element.type !== "relation" ||
      !element.members ||
      element.tags?.building === "no"
    )
      continue;
    const outers = rings(element.members, "outer");
    const inners = rings(element.members, "inner");
    for (const [index, outer] of outers.entries()) {
      add(
        element,
        `relation/${element.id}/${index}`,
        outer,
        inners.filter((inner) => containsPoint(outer, inner[0])),
      );
    }
    if (outers.length)
      for (const member of element.members)
        if (member.type === "way") usedWays.add(member.ref);
  }
  for (const element of elements) {
    if (
      element.type !== "way" ||
      usedWays.has(element.id) ||
      !element.geometry ||
      element.tags?.building === "no"
    )
      continue;
    const footprint = convert(element.geometry);
    if (footprint) add(element, `way/${element.id}`, footprint);
  }
  return { latitude, longitude, radiusM, items: items.slice(0, 3000) };
}
