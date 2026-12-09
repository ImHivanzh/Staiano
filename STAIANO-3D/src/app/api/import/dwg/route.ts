import {
  getAccessConfig,
  getSessionUser,
  SESSION_COOKIE,
} from "@/server/auth";
import {
  boundedDwgBody,
  convertDwgDetailed,
  dwgConverterStatus,
  localDwgRequestAllowed,
} from "@/services/import/dwg-server";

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

export async function GET(request: Request) {
  if (!localDwgRequestAllowed(request))
    return Response.json(
      { message: "Conversione DWG disponibile solo sul server locale." },
      { status: 403 },
    );
  if (!(await identity(request)))
    return Response.json(
      { message: "Accesso richiesto." },
      { status: 401 },
    );
  return Response.json(await dwgConverterStatus(), {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  if (!localDwgRequestAllowed(request))
    return Response.json(
      { message: "Conversione DWG disponibile solo sul server locale." },
      { status: 403 },
    );
  if (!(await identity(request)))
    return Response.json(
      { message: "Accesso richiesto." },
      { status: 401 },
    );
  const status = await dwgConverterStatus();
  if (!status.available)
    return Response.json({ message: status.message }, { status: 503 });
  try {
    const result = await convertDwgDetailed(await boundedDwgBody(request));
    return Response.json(result, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return Response.json(
      {
        message:
          error instanceof Error
            ? error.message
            : "Conversione DWG fallita. Esportare DXF ASCII dal CAD.",
      },
      { status: 400 },
    );
  }
}
