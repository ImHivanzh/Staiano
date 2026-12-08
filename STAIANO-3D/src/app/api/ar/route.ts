import { NextRequest, NextResponse } from "next/server";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  requestOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { ArBridgeError, arUrls, createArLink } from "@/server/ar-bridge";
import { readBoundedBody, RequestBodyTooLargeError } from "@/server/request-body";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_AR_BODY = 1_000_000;
const headers = { "Cache-Control": "private, no-store" };

/** Crea un link AR valido 30 minuti, apribile da iPad/telefono senza accesso. */
export async function POST(request: NextRequest) {
  const user = getSessionUser(
    request.cookies.get(SESSION_COOKIE)?.value,
    await getAccessConfig(),
  );
  if (!user || user.mustChangePassword)
    return NextResponse.json(
      { message: "Accesso richiesto." },
      { status: 401, headers },
    );
  if (!isSameOrigin(request))
    return NextResponse.json(
      { message: "Origine non valida." },
      { status: 403, headers },
    );
  try {
    const text = (await readBoundedBody(request, MAX_AR_BODY)).toString("utf8");
    const body = JSON.parse(text) as { items?: unknown } | null;
    if (!body || typeof body !== "object")
      throw new ArBridgeError("Richiesta AR non valida.");
    const link = await createArLink(body.items);
    const urls = arUrls(link.token, requestOrigin(request), link.port);
    if (!urls.length)
      throw new ArBridgeError(
        "Nessuna rete locale rilevata: collega il PC alla rete.",
      );
    return NextResponse.json(
      { urls, expiresAt: link.expiresAt, token: link.token },
      { headers },
    );
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      return NextResponse.json(
        { message: "Richiesta AR troppo grande." },
        { status: 413, headers },
      );
    if (error instanceof SyntaxError)
      return NextResponse.json(
        { message: "Richiesta AR non valida." },
        { status: 400, headers },
      );
    return NextResponse.json(
      {
        message:
          error instanceof ArBridgeError
            ? error.message
            : "Link AR non creato.",
      },
      { status: error instanceof ArBridgeError ? 400 : 500, headers },
    );
  }
}
