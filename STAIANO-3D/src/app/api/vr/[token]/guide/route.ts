import { NextResponse } from "next/server";
import { vrGuide } from "@/server/ar-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };

/** Ultima stanza richiesta dal computer: il visore la legge a intervalli. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const guide = vrGuide(token);
  if (!guide)
    return NextResponse.json(
      { message: "Link VR scaduto." },
      { status: 404, headers },
    );
  return NextResponse.json(guide, { headers });
}
