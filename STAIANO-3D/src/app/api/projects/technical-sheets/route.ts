import { NextRequest } from "next/server";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { MAX_PROJECT_BYTES, parseProject } from "@/services/project/format";
import {
  technicalSheetsArchiveStream,
  TechnicalSheetsError,
} from "@/server/technical-sheets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request))
    return Response.json(
      { message: "Origine non consentita." },
      { status: 403 },
    );
  const user = getSessionUser(
    request.cookies.get(SESSION_COOKIE)?.value,
    await getAccessConfig(),
  );
  if (!user || user.mustChangePassword)
    return Response.json({ message: "Accesso richiesto." }, { status: 401 });
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new Error("Progetto assente.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_PROJECT_BYTES) {
        await reader.cancel();
        return Response.json(
          { message: "Progetto troppo grande." },
          { status: 413 },
        );
      }
      chunks.push(value);
    }
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return Response.json(
        { message: "Progetto non valido." },
        { status: 400 },
      );
    }
    // scenarioId nel body (campo extra ignorato dallo schema progetto):
    // assente = default del dossier; stringa/null espliciti = override.
    const rawScenarioId =
      parsedBody !== null &&
      typeof parsedBody === "object" &&
      "scenarioId" in parsedBody
        ? (parsedBody as { scenarioId: unknown }).scenarioId
        : undefined;
    const scenarioId =
      typeof rawScenarioId === "string" || rawScenarioId === null
        ? rawScenarioId
        : undefined;
    let project;
    try {
      project = parseProject(parsedBody);
    } catch {
      return Response.json(
        { message: "Progetto non valido." },
        { status: 400 },
      );
    }
    // Streaming: count/missing sono noti prima del corpo, header invariati
    // per il client; niente Content-Length (descriptor chunked).
    const result = await technicalSheetsArchiveStream(project, scenarioId);
    const filename = `${project.name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 70)}-schede-tecniche.zip`;
    return new Response(result.stream, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Sheet-Count": String(result.count),
        "X-Missing-Sheet-Count": String(result.missing),
      },
    });
  } catch (error) {
    if (error instanceof TechnicalSheetsError)
      return Response.json({ message: error.message }, { status: 409 });
    if (error instanceof Error && error.message === "Progetto assente.")
      return Response.json({ message: error.message }, { status: 400 });
    console.error("Schede tecniche:", error);
    return Response.json(
      { message: "Impossibile preparare le schede tecniche. Riprova." },
      { status: 500 },
    );
  }
}
