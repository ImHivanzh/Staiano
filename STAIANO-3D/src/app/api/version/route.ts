import { NextRequest, NextResponse } from "next/server";
import { isSameOrigin } from "@/server/auth";
import { startUpdateTask } from "@/server/host-maintenance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** Build in esecuzione sul server: il browser la confronta con la propria per segnalare un aggiornamento. */
export function GET() {
  return NextResponse.json(
    { buildId: (process.env.STAIANO_RELEASE_ID ?? "").trim() || "development" },
    { headers },
  );
}

/** Avvia subito il controllo aggiornamenti (lo stesso che parte ogni 5 minuti): scarica e riavvia solo se c'è una build nuova. */
export function POST(request: NextRequest) {
  if (!isSameOrigin(request))
    return NextResponse.json(
      { message: "Origine non consentita." },
      { status: 403, headers },
    );
  startUpdateTask();
  return NextResponse.json({ started: true }, { status: 202, headers });
}
