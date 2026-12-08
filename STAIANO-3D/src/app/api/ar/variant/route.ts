import { NextRequest, NextResponse } from "next/server";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { ArBridgeError, setArVariant } from "@/server/ar-bridge";
import { readBoundedBody, RequestBodyTooLargeError } from "@/server/request-body";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const MAX_BODY = 4_000;

/** Cambia la variante mostrata sul telefono, senza rigenerare token e QR. */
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
    const text = (await readBoundedBody(request, MAX_BODY)).toString("utf8");
    const body = JSON.parse(text) as {
      token?: unknown;
      variant?: unknown;
      item?: unknown;
    } | null;
    if (
      !body ||
      typeof body.token !== "string" ||
      body.token.length > 120 ||
      typeof body.variant !== "number" ||
      !Number.isFinite(body.variant)
    )
      throw new ArBridgeError("Variante non valida.");
    const updated = setArVariant(
      body.token,
      body.variant,
      typeof body.item === "number" && Number.isFinite(body.item)
        ? body.item
        : 0,
    );
    if (!updated)
      return NextResponse.json(
        { message: "Link scaduto: creane uno nuovo." },
        { status: 404, headers },
      );
    return NextResponse.json(updated, { headers });
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      return NextResponse.json(
        { message: "Richiesta troppo grande." },
        { status: 413, headers },
      );
    if (error instanceof SyntaxError)
      return NextResponse.json(
        { message: "Richiesta non valida." },
        { status: 400, headers },
      );
    return NextResponse.json(
      {
        message:
          error instanceof ArBridgeError
            ? error.message
            : "Variante non aggiornata.",
      },
      { status: error instanceof ArBridgeError ? 400 : 500, headers },
    );
  }
}
