import type { NextRequest } from "next/server";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { isLicenseAdmin } from "@/server/license-access";
import { localDwgRequestAllowed } from "@/services/import/dwg-server";
import {
  planRecognizerRuntime,
  recognitionAiStatus,
  recognizerBusy,
  reconstructImage,
} from "@/services/import/reconstruction-server";
import {
  installPython312,
  prepareRecognizer,
} from "@/services/import/plan-recognizer-setup";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** SEC-API-5: sessione valida in-handler, oltre al gate del proxy. */
async function identity(request: Request) {
  try {
    const cookie = request.headers.get("cookie") ?? "";
    const prefix = `${SESSION_COOKIE}=`;
    const value = cookie
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix))
      ?.slice(prefix.length);
    const user = getSessionUser(value, await getAccessConfig());
    return user && !user.mustChangePassword ? user : null;
  } catch {
    return null;
  }
}

const unauthorized = () =>
  Response.json(
    { message: "Accesso richiesto." },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );

export async function GET(request: Request) {
  if (!localDwgRequestAllowed(request))
    return Response.json({ available: false }, { status: 403 });
  if (!(await identity(request))) return unauthorized();
  return Response.json(await recognitionAiStatus(false), {
    headers: { "Cache-Control": "no-store" },
  });
}
export async function POST(request: NextRequest) {
  if (!localDwgRequestAllowed(request))
    return Response.json(
      { message: "Ricostruzione disponibile solo sul server locale." },
      { status: 403 },
    );
  if (!(await identity(request))) return unauthorized();
  try {
    const action = new URL(request.url).searchParams.get("action");
    if (action === "install-python" || action === "check") {
      if (!isSameOrigin(request))
        return Response.json(
          { message: "Origine non consentita." },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        );
      const admin = await isLicenseAdmin(request);
      if (action === "check") {
        if (admin)
          await prepareRecognizer(true, planRecognizerRuntime, recognizerBusy);
        return Response.json(await recognitionAiStatus(true), {
          headers: { "Cache-Control": "no-store" },
        });
      }
      // Lancia winget sul server: solo l'amministratore.
      if (!admin)
        return Response.json(
          {
            message: "Solo l'amministratore può installare Python sul server.",
          },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        );
      installPython312(recognizerBusy);
      return Response.json(await recognitionAiStatus(false), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    return Response.json(await reconstructImage(request), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    // Errori intenzionali (throw Error(...) in reconstruction-server): messaggio
    // utente + 400 invariati. Tutto il resto: solo log server, generico + 500.
    if (error instanceof Error && error.constructor === Error)
      return Response.json(
        { message: error.message },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    console.error(error);
    return Response.json(
      { message: "Ricostruzione 2D non riuscita." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
