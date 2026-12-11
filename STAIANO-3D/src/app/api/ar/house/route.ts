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
  createArHouseLink,
  setArHouseModel,
  validateHeightSpan,
  validateRooms,
  vrUrl,
} from "@/server/ar-bridge";
import { readBoundedBody, RequestBodyTooLargeError } from "@/server/request-body";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const MAX_BYTES = 60 * 1024 * 1024;

/** Riceve il GLB della casa (corpo binario) e crea un link AR da 30 minuti. */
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
    const open = request.headers.get("x-ar-token");
    let label = "Casa";
    try {
      label =
        decodeURIComponent(request.headers.get("x-ar-label") ?? "") || label;
    } catch {
      // etichetta non decodificabile: resta «Casa»
    }
    let rooms: unknown = [];
    const rawRooms = request.headers.get("x-ar-rooms") ?? "";
    if (rawRooms) {
      if (rawRooms.length > 40_000)
        throw new ArBridgeError("Elenco stanze troppo grande.");
      try {
        rooms = JSON.parse(decodeURIComponent(rawRooms));
      } catch {
        throw new ArBridgeError("Elenco stanze non valido.");
      }
    }
    // Span verticale reale (m) per la scala VR; non valido = si ignora.
    const heightSpanM = validateHeightSpan(request.headers.get("x-ar-height-m"));
    // Link già aperto sul telefono: rigenera il plastico sullo stesso QR.
    if (open) {
      const updated = setArHouseModel(open, label, glb, heightSpanM);
      if (!updated)
        return NextResponse.json(
          { message: "Link scaduto: creane uno nuovo." },
          { status: 404, headers },
        );
      return NextResponse.json({ ...updated, token: open }, { headers });
    }
    const link = await createArHouseLink(
      label,
      glb,
      validateRooms(rooms),
      undefined,
      heightSpanM,
    );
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
        vr: vrUrl(link.token, origin),
        token: link.token,
        rooms: link.rooms,
        sizeBytes: link.sizeBytes,
      },
      { headers },
    );
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      return NextResponse.json(
        { message: "Modello della casa troppo grande per l'AR." },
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
