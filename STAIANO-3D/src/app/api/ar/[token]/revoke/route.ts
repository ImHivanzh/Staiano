import { NextRequest, NextResponse } from "next/server";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { revokeArLink } from "@/server/ar-bridge";
import { readBoundedBody, RequestBodyTooLargeError } from "@/server/request-body";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

/** Termina subito un link AR aperto: il telefono lo scopre al poll successivo. */
export async function POST(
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
  if (!isSameOrigin(request))
    return NextResponse.json(
      { message: "Origine non valida." },
      { status: 403, headers },
    );
  try {
    // Il corpo è ignorato: si legge solo entro un tetto.
    await readBoundedBody(request, 4096);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      return NextResponse.json(
        { message: "Richiesta troppo grande." },
        { status: 413, headers },
      );
    return NextResponse.json(
      { message: "Link non terminato." },
      { status: 500, headers },
    );
  }
  const { token } = await params;
  if (!revokeArLink(token))
    return NextResponse.json(
      { message: "Link scaduto: creane uno nuovo." },
      { status: 404, headers },
    );
  return new NextResponse(null, { status: 204, headers });
}
