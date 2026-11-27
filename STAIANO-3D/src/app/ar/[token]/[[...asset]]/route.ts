import { NextResponse } from "next/server";
import { arResponse } from "@/server/ar-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Link AR servito dall'app: stessa origine e stesso protocollo delle API,
 * così telefono e visore non dipendono da una seconda porta né dall'HTTP.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string; asset?: string[] }> },
) {
  const { token, asset = [] } = await params;
  const found = await arResponse(token, asset);
  if (!found)
    return new NextResponse("Non trovato.", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "private, no-store",
      },
    });
  const body =
    typeof found.body === "string" ? found.body : new Uint8Array(found.body);
  return new NextResponse(body, {
    headers: {
      "Content-Type": found.type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
