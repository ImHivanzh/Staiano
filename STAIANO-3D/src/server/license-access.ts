import type { NextRequest } from "next/server";
import { getAccessConfig, getSessionUser, SESSION_COOKIE } from "@/server/auth";
import type { LicenseStatus } from "@/server/license";

/** Le rotte di licenza sono pubbliche (serve attivare prima del login): solo l'admin vede i dati del cliente. */
export async function isLicenseAdmin(request: NextRequest): Promise<boolean> {
  try {
    const user = getSessionUser(
      request.cookies.get(SESSION_COOKIE)?.value,
      await getAccessConfig(),
    );
    return user?.role === "admin" && !user.mustChangePassword;
  } catch {
    return false;
  }
}

/** Vista pubblica (SEC-API-9): niente machineId, cliente, licenza, percorsi o server. */
export function publicLicenseStatus(status: LicenseStatus): LicenseStatus {
  return {
    ...status,
    machineId: "",
    serverUrl: "",
    licenseId: null,
    customer: null,
    plan: null,
    expiresAt: null,
    notBefore: null,
    lastVerifiedAt: null,
    activatedAt: null,
  };
}
