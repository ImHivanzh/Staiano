import { z } from "zod";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { scanPantum, ScannerError } from "@/services/import/pantum-server";
import { readBoundedBody, RequestBodyTooLargeError } from "@/server/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const options = z
  .object({
    dpi: z.union([z.literal(150), z.literal(300), z.literal(600)]),
    sorgente: z.enum(["piano", "adf"]),
  })
  .strict();
const headers = { "Cache-Control": "private, no-store" };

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

export async function POST(request: Request) {
  if (!isSameOrigin(request))
    return Response.json(
      { message: "Origine non consentita." },
      { status: 403, headers },
    );
  if (!(await identity(request)))
    return Response.json(
      { message: "Accesso richiesto." },
      { status: 401, headers },
    );
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return Response.json(
      { message: "Richiesto un corpo JSON." },
      { status: 415, headers },
    );
  const length = Number(request.headers.get("content-length"));
  if (!Number.isInteger(length) || length <= 0 || length > 1024)
    return Response.json(
      { message: "Richiesta troppo grande o senza dimensione." },
      { status: 413, headers },
    );
  let body: unknown;
  try {
    body = JSON.parse((await readBoundedBody(request, 1024)).toString("utf8"));
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      return Response.json(
        { message: "Richiesta troppo grande o senza dimensione." },
        { status: 413, headers },
      );
    body = null;
  }
  const parsed = options.safeParse(body);
  if (!parsed.success)
    return Response.json(
      { message: "Scegli piano/vassoio e 150/300/600 DPI." },
      { status: 400, headers },
    );
  try {
    const pdf = await scanPantum(parsed.data.dpi, parsed.data.sorgente);
    return new Response(pdf, {
      headers: { ...headers, "Content-Type": "application/pdf" },
    });
  } catch (error) {
    // SEC13: errori noti (ScannerError) restano leggibili; gli altri solo nel log server.
    if (!(error instanceof ScannerError)) console.error(error);
    return Response.json(
      {
        message:
          error instanceof ScannerError
            ? error.message
            : "Scansione non riuscita. Verifica il driver Pantum e riprova.",
      },
      { status: error instanceof ScannerError ? error.status : 502, headers },
    );
  }
}
