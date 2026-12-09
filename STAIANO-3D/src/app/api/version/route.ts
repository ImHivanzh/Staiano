import { NextRequest, NextResponse } from "next/server";
import {
  getAccessConfig,
  getSessionUser,
  isSameOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { startUpdateTask } from "@/server/host-maintenance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** SEC-API-1: avvio aggiornamento solo da amministratore (pattern api/admin/host). */
async function administrator(request: NextRequest) {
  let user;
  try {
    user = getSessionUser(
      request.cookies.get(SESSION_COOKIE)?.value,
      await getAccessConfig(),
    );
  } catch {
    return {
      error: "Configurazione di accesso non disponibile.",
      status: 503,
    } as const;
  }
  if (!user) return { error: "Accesso richiesto.", status: 401 } as const;
  if (user.role !== "admin" || user.mustChangePassword)
    return {
      error: "Operazione riservata all'amministratore.",
      status: 403,
    } as const;
  return { user } as const;
}

/** Build in esecuzione sul server: il browser la confronta con la propria per segnalare un aggiornamento. */
export function GET() {
  return NextResponse.json(
    { buildId: (process.env.STAIANO_RELEASE_ID ?? "").trim() || "development" },
    { headers },
  );
}

/** Avvia subito il controllo aggiornamenti (lo stesso che parte ogni 5 minuti): scarica e riavvia solo se c'è una build nuova. */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request))
    return NextResponse.json(
      { message: "Origine non consentita." },
      { status: 403, headers },
    );
  const admin = await administrator(request);
  if ("error" in admin)
    return NextResponse.json({ message: admin.error }, { status: admin.status, headers });
  startUpdateTask();
  return NextResponse.json({ started: true }, { status: 202, headers });
}
