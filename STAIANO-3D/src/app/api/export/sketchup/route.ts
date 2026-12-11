import {
  getAccessConfig,
  getSessionUser,
  SESSION_COOKIE,
} from "@/server/auth";
import { localDwgRequestAllowed } from "@/services/import/dwg-server";
import {
  exportSketchup,
  readSketchupRequest,
  sketchupRuntime,
} from "@/services/export/sketchup-server";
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
      { message: "Esportazione disponibile solo sul server locale." },
      { status: 403 },
    );
  if (!(await identity(request)))
    return Response.json(
      { message: "Accesso richiesto." },
      { status: 401 },
    );
  return Response.json(
    { available: !!(await sketchupRuntime()) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export async function POST(request: Request) {
  if (!localDwgRequestAllowed(request))
    return Response.json(
      { message: "Esportazione disponibile solo sul server locale." },
      { status: 403 },
    );
  if (!(await identity(request)))
    return Response.json(
      { message: "Accesso richiesto." },
      { status: 401 },
    );
  try {
    const bytes = await exportSketchup(await readSketchupRequest(request));
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": "attachment; filename=Auris.skp",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return Response.json(
      {
        message:
          error instanceof Error
            ? error.message
            : "Esportazione SKP non riuscita.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
