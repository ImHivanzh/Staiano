import { osmBuildings } from "@/domain/site/buildings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const rawLatitude = params.get("latitude")?.trim();
  const rawLongitude = params.get("longitude")?.trim();
  const latitude = Number(rawLatitude);
  const longitude = Number(rawLongitude);
  const radiusM = Number(params.get("radius") ?? 150);
  if (
    !rawLatitude ||
    !rawLongitude ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(radiusM) ||
    Math.abs(latitude) > 66 ||
    Math.abs(longitude) > 180 ||
    radiusM < 50 ||
    radiusM > 300
  ) {
    return Response.json(
      { error: "Coordinate o raggio non validi." },
      { status: 400 },
    );
  }
  const query = `[out:json][timeout:20];(way[building](around:${radiusM},${latitude},${longitude});relation[building][type=multipolygon](around:${radiusM},${latitude},${longitude}););out geom;`;
  try {
    const endpoint =
      process.env.STAIANO_OVERPASS_URL ??
      "https://overpass.private.coffee/api/interpreter";
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent":
          "Auris-Staiano/1.0 (+https://github.com/ImHivanzh/Staiano)",
      },
      body: new URLSearchParams({ data: query }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(25000)]),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Overpass unavailable");
    const data = await response.json();
    if (!Array.isArray(data.elements) || data.remark)
      throw new Error("Invalid or partial response");
    return Response.json(
      osmBuildings(data.elements, latitude, longitude, radiusM),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      {
        error:
          "Impossibile caricare gli edifici da OpenStreetMap. Riprova più tardi.",
      },
      { status: 502 },
    );
  }
}
