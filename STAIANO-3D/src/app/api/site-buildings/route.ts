import { osmBuildings } from "@/domain/site/buildings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const latitude = Number(params.get("latitude"));
  const longitude = Number(params.get("longitude"));
  const radiusM = Number(params.get("radius") ?? 150);
  if (!params.has("latitude") || !params.has("longitude") || !Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(radiusM) || Math.abs(latitude) > 66 || Math.abs(longitude) > 180 || radiusM < 50 || radiusM > 300) {
    return Response.json({ error: "Coordinate o raggio non validi." }, { status: 400 });
  }
  const query = `[out:json][timeout:20];(way[building](around:${radiusM},${latitude},${longitude});relation[building][type=multipolygon](around:${radiusM},${latitude},${longitude}););out geom;`;
  try {
    const response = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ data: query }),
      signal: AbortSignal.timeout(25000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Overpass unavailable");
    const data = await response.json();
    if (!Array.isArray(data.elements)) throw new Error("Invalid response");
    return Response.json(osmBuildings(data.elements, latitude, longitude, radiusM), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Impossibile caricare gli edifici da OpenStreetMap. Riprova più tardi." }, { status: 502 });
  }
}
