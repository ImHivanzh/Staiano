import { NextRequest, NextResponse } from "next/server";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { ArBridgeError, setVrGuide } from "@/server/ar-bridge";
import { readBoundedBody, RequestBodyTooLargeError } from "@/server/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };

/** Porta il visore in una stanza: solo dal computer, con sessione e stessa origine. */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request))
    return NextResponse.json(
      { message: "Origine non valida." },
      { status: 403, headers },
    );
  let user;
  try {
    user = getSessionUser(
      request.cookies.get(SESSION_COOKIE)?.value,
      await getAccessConfig(),
    );
  } catch {
    return NextResponse.json(
      { message: "Configurazione di accesso non disponibile." },
      { status: 503, headers },
    );
  }
  if (!user || user.mustChangePassword)
    return NextResponse.json(
      { message: "Accesso richiesto." },
      { status: 401, headers },
    );
  let body: { token?: unknown; roomId?: unknown } | null;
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
  const token = typeof body?.token === "string" ? body.token : "";
  const roomId = typeof body?.roomId === "string" ? body.roomId : "";
  if (!token || token.length > 200 || !roomId || roomId.length > 120)
    return NextResponse.json(
      { message: "Token o stanza non validi." },
      { status: 400, headers },
    );
  try {
    const guide = setVrGuide(token, roomId);
    if (!guide)
      return NextResponse.json(
        { message: "Link VR scaduto." },
        { status: 404, headers },
      );
    return NextResponse.json({ ok: true, version: guide.version }, { headers });
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof ArBridgeError
            ? error.message
            : "Comando VR non inviato.",
      },
      { status: error instanceof ArBridgeError ? 400 : 500, headers },
    );
  }
}
