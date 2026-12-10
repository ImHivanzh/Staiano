import { NextResponse } from "next/server";
import { arNotFoundHtml, arResponse } from "@/server/ar-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Link AR servito dall'app: stessa origine e stesso protocollo delle API,
 * così telefono e visore non dipendono da una seconda porta né dall'HTTP.
 * I GLB portano ETag e 304 (stessa risposta del ponte); il resto è no-store.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string; asset?: string[] }> },
) {
  const { token, asset = [] } = await params;
  const found = await arResponse(
    token,
    asset,
    request.headers.get("if-none-match"),
  );
  if (!found)
    return new NextResponse(arNotFoundHtml(), {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  if (found.notModified)
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: found.etag,
        "Cache-Control": "private, max-age=0, must-revalidate",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  const body =
    typeof found.body === "string" ? found.body : new Uint8Array(found.body);
  return new NextResponse(body, {
    headers: {
      "Content-Type": found.type,
      "Cache-Control": found.etag
        ? "private, max-age=0, must-revalidate"
        : "private, no-store",
      ...(found.etag ? { ETag: found.etag } : {}),
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
