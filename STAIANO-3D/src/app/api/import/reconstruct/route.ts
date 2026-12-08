import type { NextRequest } from "next/server";
import { isSameOrigin } from "@/server/auth";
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
export async function GET(request: Request) {
  if (!localDwgRequestAllowed(request))
    return Response.json({ available: false }, { status: 403 });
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
    return Response.json(
      {
        message:
          error instanceof Error
            ? error.message
            : "Ricostruzione 2D non riuscita.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
