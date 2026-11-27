import { NextResponse } from "next/server";
import { vrInfo } from "@/server/ar-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };

/** Stato del link VR per il visore: nessuna sessione, il token è l'autorizzazione. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const info = vrInfo(token);
  if (!info)
    return NextResponse.json(
      { message: "Link VR scaduto." },
      { status: 404, headers },
    );
  return NextResponse.json(info, { headers });
}
