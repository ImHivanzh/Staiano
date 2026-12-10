import { NextRequest, NextResponse } from "next/server";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { arPresence } from "@/server/ar-bridge";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

/** Ultima attività del dispositivo per un link aperto: solo dal computer. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const user = getSessionUser(
    request.cookies.get(SESSION_COOKIE)?.value,
    await getAccessConfig(),
  );
  if (!user || user.mustChangePassword)
    return NextResponse.json(
      { message: "Accesso richiesto." },
      { status: 401, headers },
    );
  // GET dal PC: i browser omettono Origin sulle GET same-origin (come le altre
  // letture), quindi si impone solo quando è presente; la sessione serve sempre.
  if (request.headers.get("origin") !== null && !isSameOrigin(request))
    return NextResponse.json(
      { message: "Origine non valida." },
      { status: 403, headers },
    );
  const { token } = await params;
  const presence = arPresence(token);
  if (!presence)
    return NextResponse.json(
      { message: "Link scaduto: creane uno nuovo." },
      { status: 404, headers },
    );
  return NextResponse.json(presence, { headers });
}
