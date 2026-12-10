import { NextRequest, NextResponse } from "next/server";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { ArBridgeError, setArHouseRooms } from "@/server/ar-bridge";
import { readBoundedBody, RequestBodyTooLargeError } from "@/server/request-body";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const MAX_BYTES = 256 * 1024;

/**
 * Stanze complete della guida VR nel body JSON {rooms:[...]}: niente più
 * troncamento dell'header X-AR-Rooms (~12 KB). Token assente/scaduto: 404.
 */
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
  const token = request.headers.get("x-ar-token");
  if (!token)
    return NextResponse.json(
      { message: "Link non trovato." },
      { status: 404, headers },
    );
  try {
    const raw = await readBoundedBody(request, MAX_BYTES);
    let body: unknown;
    try {
      body = JSON.parse(raw.toString("utf8"));
    } catch {
      throw new ArBridgeError("Elenco stanze non valido.");
    }
    const rooms = (body as { rooms?: unknown } | null)?.rooms;
    const updated = setArHouseRooms(token, rooms);
    if (!updated)
      return NextResponse.json(
        { message: "Link scaduto: creane uno nuovo." },
        { status: 404, headers },
      );
    return NextResponse.json(updated, { headers });
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      return NextResponse.json(
        { message: "Elenco stanze troppo grande." },
        { status: 413, headers },
      );
    return NextResponse.json(
      {
        message:
          error instanceof ArBridgeError
            ? error.message
            : "Stanze non salvate.",
      },
      { status: error instanceof ArBridgeError ? 400 : 500, headers },
    );
  }
}
