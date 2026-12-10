import { NextRequest, NextResponse } from "next/server";
import {
  cookieOptions,
  createSession,
  getAccessConfig,
  getSessionUser,
  renewedSessionToken,
  requestOrigin,
  SESSION_COOKIE,
} from "@/server/auth";
import { licenseEnforced, licenseStatus } from "@/server/license";

const publicPaths = new Set([
  "/accedi",
  "/api/auth/login",
  "/licenza",
  "/api/license",
  "/favicon.ico",
  "/logo.svg",
  "/fonts/Inter-Variable.woff2",
]);

const licensePaths = new Set([
  "/favicon.ico",
  "/logo.svg",
  "/fonts/Inter-Variable.woff2",
]);

/** Link con token: telefono e visore non hanno sessione né licenza locale. */
const tokenPath = (pathname: string, method = "GET") => {
  if (pathname.startsWith("/ar/") || pathname.startsWith("/vr/")) return true;
  if (!pathname.startsWith("/api/vr/")) return false;
  // Il confronto ignora lo slash finale (`/api/vr/guide/` non deve scavalcare).
  const clean = pathname.replace(/\/+$/, "");
  // Il comando dal computer (`POST /api/vr/guide`) resta autenticato.
  if (clean === "/api/vr/guide") return false;
  // POST pubblico solo per la conferma del visore; le altre API VR sono letture.
  if (method === "POST") return clean.endsWith("/guide-ack");
  return true;
};

/** Chunk e CSS compilati: servono a idratare la pagina VR anche senza cookie. */
const staticPath = (pathname: string) => pathname.startsWith("/_next/static/");

/**
 * Build demo per la chiavetta (STAIANO_DEMO=1, impostata solo dall'EXE demo):
 * niente schermata di accesso, la sessione nasce alla prima richiesta.
 */
const demoMode = process.env.STAIANO_DEMO === "1";

/**
 * Controllo di licenza (attivo solo con LICENSE_ENFORCE=1). Senza licenza valida
 * per questa postazione il configuratore non risponde: le pagine vengono
 * portate sulla schermata di attivazione, le API rispondono 403.
 */
async function licenseBlock(
  request: NextRequest,
  pathname: string,
): Promise<NextResponse | null> {
  if (!licenseEnforced()) return null;
  if (
    licensePaths.has(pathname) ||
    tokenPath(pathname, request.method) ||
    staticPath(pathname) ||
    pathname.startsWith("/licenza") ||
    pathname.startsWith("/api/license")
  )
    return null;
  const status = await licenseStatus().catch(() => null);
  if (status?.ok) return null;
  const message =
    status?.message || "Licenza non attiva: aprire la pagina di attivazione.";
  if (pathname.startsWith("/api/") || !["GET", "HEAD"].includes(request.method))
    return NextResponse.json(
      {
        message,
        licenseRequired: true,
        licenseState: status?.state ?? "missing",
      },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  const origin = requestOrigin(request);
  if (!origin)
    return NextResponse.json(
      { message: "Origine non valida." },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  return NextResponse.redirect(
    new URL(`/licenza?state=${status?.state ?? "missing"}`, origin),
    303,
  );
}

/** No matcher exclusions: API, workers, catalogs and models require the same session. */
export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const blocked = await licenseBlock(request, pathname);
  if (blocked) return blocked;
  if (demoMode && pathname === "/accedi")
    return NextResponse.redirect(new URL("/", request.url), 303);
  if (
    publicPaths.has(pathname) ||
    tokenPath(pathname, request.method) ||
    staticPath(pathname)
  )
    return NextResponse.next();
  let config;
  try {
    config = await getAccessConfig();
  } catch {
    return NextResponse.json(
      {
        message:
          "Accesso non configurato. Eseguire node scripts/configure-access.mjs sul server.",
      },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const user = getSessionUser(
    request.cookies.get(SESSION_COOKIE)?.value,
    config,
  );
  if (!user && demoMode && pathname !== "/api/auth/logout") {
    const response = NextResponse.next();
    response.cookies.set(
      SESSION_COOKIE,
      createSession(config),
      cookieOptions(request),
    );
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  if (user) {
    if (
      user.mustChangePassword &&
      ![
        "/api/auth/change-password",
        "/api/auth/logout",
        "/api/auth/session",
      ].includes(pathname)
    ) {
      if (
        pathname.startsWith("/api/") ||
        !["GET", "HEAD"].includes(request.method)
      )
        return NextResponse.json(
          {
            message: "Cambio password richiesto.",
            passwordChangeRequired: true,
          },
          { status: 403, headers: { "Cache-Control": "private, no-store" } },
        );
      const origin = requestOrigin(request);
      if (!origin)
        return NextResponse.json(
          { message: "Origine non valida." },
          { status: 400 },
        );
      return NextResponse.redirect(
        new URL(
          `/accedi?password=change&next=${encodeURIComponent(`${pathname}${request.nextUrl.search}`)}`,
          origin,
        ),
        303,
      );
    }
    const response = NextResponse.next();
    // Logout e cambio password impostano il cookie loro stessi: niente rinnovo su quei path.
    const renewed = ["/api/auth/logout", "/api/auth/change-password"].includes(
      pathname,
    )
      ? null
      : renewedSessionToken(
          request.cookies.get(SESSION_COOKIE)?.value ?? "",
          config,
        );
    if (renewed)
      response.cookies.set(SESSION_COOKIE, renewed, cookieOptions(request));
    // The 98 MB model and ORT runtime change only with a release: cache them
    // for an hour instead of downloading them again for every scan.
    response.headers.set(
      "Cache-Control",
      pathname.startsWith("/models/") || pathname.startsWith("/workers/ort-")
        ? "private, max-age=3600"
        : "private, no-store",
    );
    return response;
  }
  if (
    pathname.startsWith("/api/") ||
    !["GET", "HEAD"].includes(request.method)
  ) {
    return NextResponse.json(
      { message: "Accesso richiesto." },
      {
        status: 401,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  }
  const next = encodeURIComponent(`${pathname}${request.nextUrl.search}`);
  const origin = requestOrigin(request);
  if (!origin)
    return NextResponse.json(
      { message: "Origine non valida." },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  return NextResponse.redirect(new URL(`/accedi?next=${next}`, origin), 303);
}
