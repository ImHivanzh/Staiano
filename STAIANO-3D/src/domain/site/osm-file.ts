import { osmBuildings } from "./buildings";

export const MAX_OSM_FILE_BYTES = 20 * 1024 * 1024;

/** Legge un'esportazione OSM XML già presente sul dispositivo. */
export function buildingsFromOsmXml(
  xml: string,
  latitude: number,
  longitude: number,
  radiusM: number,
) {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (
    document.querySelector("parsererror") ||
    document.documentElement.tagName !== "osm"
  )
    throw new Error("Il file non è un'esportazione OpenStreetMap XML valida.");
  const nodes = new Map<string, { lat: number; lon: number }>();
  for (const node of document.querySelectorAll("osm > node")) {
    const lat = Number(node.getAttribute("lat"));
    const lon = Number(node.getAttribute("lon"));
    const id = node.getAttribute("id");
    if (
      id &&
      node.hasAttribute("lat") &&
      node.hasAttribute("lon") &&
      Number.isFinite(lat) &&
      Number.isFinite(lon)
    )
      nodes.set(id, { lat, lon });
  }
  const tags = (element: Element) =>
    Object.fromEntries(
      Array.from(element.children)
        .filter((child) => child.tagName === "tag")
        .map((tag) => [
          tag.getAttribute("k") ?? "",
          tag.getAttribute("v") ?? "",
        ]),
    );
  const ways = new Map<string, { lat: number; lon: number }[]>();
  const elements: Parameters<typeof osmBuildings>[0] = [];
  for (const way of document.querySelectorAll("osm > way")) {
    const id = way.getAttribute("id");
    const refs = Array.from(way.children)
      .filter((child) => child.tagName === "nd")
      .map((nd) => nodes.get(nd.getAttribute("ref") ?? ""));
    if (!id || !refs.length || refs.some((point) => !point)) continue;
    const geometry = refs as { lat: number; lon: number }[];
    ways.set(id, geometry);
    const wayTags = tags(way);
    if (wayTags.building && wayTags.building !== "no")
      elements.push({ type: "way", id: Number(id), tags: wayTags, geometry });
  }
  for (const relation of document.querySelectorAll("osm > relation")) {
    const relationTags = tags(relation);
    if (
      !relationTags.building ||
      relationTags.building === "no" ||
      relationTags.type !== "multipolygon"
    )
      continue;
    const members = Array.from(relation.children)
      .filter(
        (child) =>
          child.tagName === "member" && child.getAttribute("type") === "way",
      )
      .map((member) => ({
        type: "way",
        ref: Number(member.getAttribute("ref")),
        role: member.getAttribute("role") ?? "",
        geometry: ways.get(member.getAttribute("ref") ?? ""),
      }));
    elements.push({
      type: "relation",
      id: Number(relation.getAttribute("id")),
      tags: relationTags,
      members,
    });
  }
  // Scarta le geometrie lontane prima del limite massimo di elementi importati.
  const latSpan = radiusM / 110000;
  const lonSpan = radiusM / (110000 * Math.cos((latitude * Math.PI) / 180));
  const nearby = elements.filter((element) => {
    const points =
      element.geometry ??
      element.members?.flatMap((member) => member.geometry ?? []) ??
      [];
    if (!points.length) return false;
    let minLat = Infinity,
      maxLat = -Infinity,
      minLon = Infinity,
      maxLon = -Infinity;
    for (const point of points) {
      const lat = point.lat - latitude;
      const lon = ((point.lon - longitude + 540) % 360) - 180;
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
    }
    return (
      minLat <= latSpan &&
      maxLat >= -latSpan &&
      minLon <= lonSpan &&
      maxLon >= -lonSpan
    );
  });
  const result = osmBuildings(nearby, latitude, longitude, radiusM);
  // La distanza minima da un segmento include anche gli edifici che attraversano il raggio.
  result.items = result.items.filter((item) => {
    if (item.hidden) return true;
    return [item.footprint, ...(item.holes ?? [])].some((ring) =>
      ring.some((point, index) => {
        const next = ring[(index + 1) % ring.length];
        const dx = next.east - point.east;
        const dy = next.north - point.north;
        const length = dx * dx + dy * dy;
        const t = length
          ? Math.max(
              0,
              Math.min(1, -(point.east * dx + point.north * dy) / length),
            )
          : 0;
        return Math.hypot(point.east + t * dx, point.north + t * dy) <= radiusM;
      }),
    );
  });
  return result;
}
