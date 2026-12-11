import { NextRequest, NextResponse } from "next/server";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  requestOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import {
  ArBridgeError,
  arUrls,
  createArRoomLink,
  setArRoom,
  vrUrl,
} from "@/server/ar-bridge";
import { readBoundedBody, RequestBodyTooLargeError } from "@/server/request-body";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const MAX_BYTES = 40 * 1024 * 1024;

/** Riceve il GLB di una stanza 1:1 e crea un link AR da 30 minuti. */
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
    const glb = await readBoundedBody(request, MAX_BYTES);
    let label = "Stanza";
    try {
      label =
        decodeURIComponent(request.headers.get("x-ar-label") ?? "") || label;
    } catch {
      // etichetta non decodificabile: resta «Stanza»
    }
    const open = request.headers.get("x-ar-token");
    // Link già aperto sul telefono: cambia la stanza senza nuovo QR.
    if (open) {
      const updated = setArRoom(open, label, glb);
      if (!updated)
        return NextResponse.json(
          { message: "Link scaduto: creane uno nuovo." },
          { status: 404, headers },
        );
      return NextResponse.json(updated, { headers });
    }
    const link = await createArRoomLink(label, glb);
    const origin = requestOrigin(request);
    const urls = arUrls(link.token, origin, link.port);
    if (!urls.length)
      throw new ArBridgeError(
        "Nessuna rete locale rilevata: collega il PC alla rete.",
      );
    return NextResponse.json(
      {
        urls,
        expiresAt: link.expiresAt,
        createdAt: link.createdAt,
        token: link.token,
        // null (non assente) quando l'origine non può servire la VR: l'app lo spiega.
        vr: vrUrl(link.token, origin),
        sizeBytes: link.sizeBytes,
      },
      { headers },
    );
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      return NextResponse.json(
        { message: "Stanza troppo grande per l'AR." },
        { status: 413, headers },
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
