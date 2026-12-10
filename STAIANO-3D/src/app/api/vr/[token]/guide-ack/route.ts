import { NextRequest, NextResponse } from "next/server";
import { recordGuideAck } from "@/server/ar-bridge";
import { readBoundedBody, RequestBodyTooLargeError } from "@/server/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };

/**
 * Conferma del visore: pubblica col token nel path (il token è l'autorizzazione).
 * Salva solo versioni più recenti di quella già registrata.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  let body: { version?: unknown } | null;
  try {
    body = JSON.parse((await readBoundedBody(request, 4096)).toString("utf8"));
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      return NextResponse.json(
        { message: "Richiesta troppo grande." },
        { status: 413, headers },
      );
    return NextResponse.json(
      { message: "Richiesta non valida." },
      { status: 400, headers },
    );
  }
  const version = body?.version;
  if (
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    version < 0
  )
    return NextResponse.json(
      { message: "Versione non valida." },
      { status: 400, headers },
    );
  const acked = recordGuideAck(token, version);
  if (acked === null)
    return NextResponse.json(
      { message: "Link VR scaduto." },
      { status: 404, headers },
    );
  // Versione oltre la guida corrente del link: rifiutata, conferma invariata.
  if (acked === false)
    return NextResponse.json(
      { message: "Versione non valida." },
      { status: 400, headers },
    );
  return new NextResponse(null, { status: 204, headers });
}
