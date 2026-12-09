import { NextRequest, NextResponse } from "next/server";
import {
  clearBucketAttempts,
  isSameOrigin,
  requestOrigin,
  takeBucketAttempt,
} from "@/server/auth";
import { isLicenseAdmin, publicLicenseStatus } from "@/server/license-access";
import { startUpdateTask } from "@/server/host-maintenance";
import { readBoundedBody, RequestBodyTooLargeError } from "@/server/request-body";
import {
  activateLicense,
  buildInfo,
  deactivateLicense,
  LicenseError,
  licenseSetup,
  licenseStatus,
} from "@/server/license";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };

async function readRequest(request: NextRequest): Promise<{
  action: string;
  licenseKey: string;
  fromForm: boolean;
}> {
  const type = request.headers.get("content-type") ?? "";
  const length = Number(request.headers.get("content-length"));
  if (!Number.isInteger(length) || length <= 0 || length > 4096)
    throw new RequestBodyTooLargeError();
  const bytes = await readBoundedBody(request, 4096);
  const body = new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": type },
  });
  if (type.includes("form")) {
    const data = await body.formData();
    return {
      action: String(data.get("action") ?? ""),
      licenseKey: String(data.get("licenseKey") ?? ""),
      fromForm: true,
    };
  }
  const data: unknown = await body.json();
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("Richiesta non valida.");
  const fields = data as Record<string, unknown>;
  return {
    action: typeof fields.action === "string" ? fields.action : "",
    licenseKey: typeof fields.licenseKey === "string" ? fields.licenseKey : "",
    fromForm: false,
  };
}

/** Senza sessione amministratore: niente cliente, licenza, percorsi o URL del server. */
async function view(admin: boolean) {
  const [status, setup] = await Promise.all([
    licenseStatus({ force: admin }),
    licenseSetup(),
  ]);
  return {
    status: admin ? status : publicLicenseStatus(status),
    setup: admin
      ? setup
      : { ...setup, serverUrl: "", filePath: "", machineId: "" },
    build: buildInfo(),
  };
}

export async function GET(request: NextRequest) {
  try {
    return NextResponse.json(await view(await isLicenseAdmin(request)), {
      headers,
    });
  } catch {
    return NextResponse.json(
      { message: "Stato della licenza non disponibile." },
      { status: 503, headers },
    );
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request))
    return NextResponse.json(
      { message: "Origine non valida." },
      { status: 400, headers },
    );
  let body: { action: string; licenseKey: string; fromForm: boolean };
  try {
    body = await readRequest(request);
  } catch (error) {
    if (!(error instanceof RequestBodyTooLargeError))
      return NextResponse.json(
        { message: "Richiesta non valida." },
        { status: 400, headers },
      );
    return NextResponse.json(
      { message: "Richiesta troppo grande." },
      { status: 413, headers },
    );
  }
  const { action, licenseKey, fromForm } = body;
  const origin = requestOrigin(request) ?? request.nextUrl.origin;
  const redirect = (query: string) =>
    NextResponse.redirect(new URL(`/licenza?${query}`, origin), 303);
  const admin = await isLicenseAdmin(request);
  // SEC-AU-5/6/API-2: activate e update (recovery pre-login) sono rate-limited
  // per cliente prima di qualsiasi effetto; l'update resta senza login di
  // proposito. Il bucket si azzera al successo dell'operazione.
  const rateLimited = (bucket: string) => {
    const retry = takeBucketAttempt(request, bucket);
    if (!retry) return null;
    const message = "Troppi tentativi. Riprova più tardi.";
    if (fromForm) return redirect(`error=${encodeURIComponent(message)}`);
    return NextResponse.json(
      { message },
      { status: 429, headers: { ...headers, "Retry-After": String(retry) } },
    );
  };
  try {
    if (action === "activate") {
      const limited = rateLimited("license-activate");
      if (limited) return limited;
      // Senza login si attiva solo una postazione senza licenza valida: sostituire una licenza attiva è da amministratore.
      if (
        !admin &&
        !["missing", "revoked", "expired", "invalid"].includes(
          (await licenseStatus({ force: true })).state,
        )
      )
        return NextResponse.json(
          {
            message:
              "Licenza già presente: la sostituzione è riservata all'amministratore.",
          },
          { status: 403, headers },
        );
      await activateLicense(licenseKey);
      clearBucketAttempts(request, "license-activate");
      if (fromForm) return redirect("ok=1");
      return NextResponse.json(await view(admin), { headers });
    }
    if (action === "update") {
      const limited = rateLimited("license-update");
      if (limited) return limited;
      // Solo a build obsoleta: avvia lo stesso controllo aggiornamenti del ciclo di 5 minuti.
      if ((await licenseStatus({ force: true })).state !== "update-required") {
        if (fromForm) return redirect("refresh=1");
        return NextResponse.json(
          { message: "Nessun aggiornamento obbligatorio." },
          { status: 409, headers },
        );
      }
      startUpdateTask();
      clearBucketAttempts(request, "license-update");
      if (fromForm) return redirect("aggiornamento=1");
      return NextResponse.json({ started: true }, { status: 202, headers });
    }
    if (!["refresh", "deactivate"].includes(action)) {
      if (fromForm) return redirect("error=Operazione%20non%20riconosciuta.");
      return NextResponse.json(
        { message: "Operazione non riconosciuta." },
        { status: 400, headers },
      );
    }
    if (!admin)
      return NextResponse.json(
        { message: "Operazione riservata all'amministratore." },
        { status: 403, headers },
      );
    if (action === "refresh") {
      const status = await licenseStatus({ force: true });
      if (status.ok) {
        clearBucketAttempts(request, "license-activate");
        clearBucketAttempts(request, "license-update");
      }
      if (fromForm) return redirect(status.ok ? "ok=1" : "refresh=1");
      return NextResponse.json(await view(admin), { headers });
    }
    if (action === "deactivate") {
      await deactivateLicense();
      if (fromForm) return redirect("released=1");
      return NextResponse.json(await view(admin), { headers });
    }
    if (fromForm) return redirect("error=Operazione%20non%20riconosciuta.");
    return NextResponse.json(
      { message: "Operazione non riconosciuta." },
      { status: 400, headers },
    );
  } catch (error) {
    const message =
      error instanceof LicenseError
        ? error.message
        : "Operazione sulla licenza non riuscita.";
    if (fromForm) return redirect(`error=${encodeURIComponent(message)}`);
    return NextResponse.json({ message }, { status: 400, headers });
  }
}
