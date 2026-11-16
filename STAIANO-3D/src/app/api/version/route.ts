import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Build in esecuzione sul server: il browser la confronta con la propria per segnalare un aggiornamento. */
export function GET() {
  return NextResponse.json(
    { buildId: (process.env.STAIANO_RELEASE_ID ?? "").trim() || "development" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
