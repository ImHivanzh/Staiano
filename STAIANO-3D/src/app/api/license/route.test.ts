import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { activateLicense, licenseStatus } from "@/server/license";
import { isLicenseAdmin } from "@/server/license-access";
import { startUpdateTask } from "@/server/host-maintenance";
import { GET, POST } from "./route";

vi.mock("@/server/license", () => ({
  activateLicense: vi.fn(),
  buildInfo: vi.fn(() => ({ buildId: "b", commit: "", packaged: true })),
  deactivateLicense: vi.fn(),
  LicenseError: class extends Error {},
  licenseSetup: vi.fn(async () => ({
    enforced: true,
    serverUrl: "https://licenses.example",
    publicKey: true,
    machineId: "mch_x",
    filePath: "C:\data\.cache\license.json",
    filePresent: true,
    toleranceMinutes: 30,
    checkMinutes: 10,
  })),
  licenseStatus: vi.fn(),
}));
vi.mock("@/server/host-maintenance", () => ({ startUpdateTask: vi.fn() }));
vi.mock("@/server/license-access", async (original) => ({
  ...(await original<typeof import("@/server/license-access")>()),
  isLicenseAdmin: vi.fn(),
}));

const status = (state: string, ok: boolean) => ({
  ok,
  state,
  enforce: true,
  machineId: "mch_x",
  serverUrl: "https://licenses.example",
  licenseId: "lic_1",
  customer: "Cliente riservato",
  plan: "standard",
  expiresAt: null,
  notBefore: null,
  lastVerifiedAt: 1,
  activatedAt: 1,
  message: "",
});
const post = (body: object) => {
  const text = JSON.stringify(body);
  return POST(
    new NextRequest("http://localhost:3015/api/license", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "content-length": String(Buffer.byteLength(text)),
        origin: "http://localhost:3015",
        host: "localhost:3015",
      },
      body: text,
    }),
  );
};

it("rifiuta un corpo oltre 4096 byte", async () => {
  const response = await POST(
    new NextRequest("http://localhost:3015/api/license", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "content-length": "5000",
        origin: "http://localhost:3015",
        host: "localhost:3015",
      },
      body: JSON.stringify({ action: "refresh", licenseKey: "x".repeat(5000) }),
    }),
  );
  expect(response.status).toBe(413);
  expect(await response.json()).toEqual({ message: "Richiesta troppo grande." });
});

beforeEach(() => {
  vi.mocked(activateLicense).mockReset();
  vi.mocked(isLicenseAdmin).mockResolvedValue(false);
  vi.mocked(licenseStatus).mockResolvedValue(status("active", true) as never);
});

it("il GET senza sessione amministratore non rivela cliente, licenza, percorsi o server", async () => {
  const text = await (
    await GET(new NextRequest("http://localhost:3015/api/license"))
  ).text();
  for (const secret of [
    "Cliente riservato",
    "lic_1",
    "license.json",
    "licenses.example",
    "mch_x",
  ])
    expect(text).not.toContain(secret);
});

it("il GET dell'amministratore mostra i dati completi", async () => {
  vi.mocked(isLicenseAdmin).mockResolvedValue(true);
  const text = await (
    await GET(new NextRequest("http://localhost:3015/api/license"))
  ).text();
  expect(text).toContain("Cliente riservato");
  expect(text).toContain("license.json");
});

it("senza login non si sostituisce una licenza attiva", async () => {
  const response = await post({
    action: "activate",
    licenseKey: "ABCDEFGHJKLMNPQRSTUV",
  });
  expect(response.status).toBe(403);
  expect(activateLicense).not.toHaveBeenCalled();
});

it("senza login si attiva una postazione senza licenza", async () => {
  vi.mocked(licenseStatus).mockResolvedValue(status("missing", false) as never);
  const response = await post({
    action: "activate",
    licenseKey: "ABCDEFGHJKLMNPQRSTUV",
  });
  expect(response.status).toBe(200);
  expect(activateLicense).toHaveBeenCalledOnce();
});

it("l'amministratore può sostituire una licenza attiva", async () => {
  vi.mocked(isLicenseAdmin).mockResolvedValue(true);
  const response = await post({
    action: "activate",
    licenseKey: "ABCDEFGHJKLMNPQRSTUV",
  });
  expect(response.status).toBe(200);
  expect(activateLicense).toHaveBeenCalledOnce();
});

const postFrom = (address: string, body: object) => {
  const text = JSON.stringify(body);
  return POST(
    new NextRequest("https://hvac.internal.staianopoint.com/api/license", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "content-length": String(Buffer.byteLength(text)),
        origin: "https://hvac.internal.staianopoint.com",
        host: "hvac.internal.staianopoint.com",
        "x-forwarded-for": address,
      },
      body: text,
    }),
  );
};

it("avvia l'aggiornamento senza login solo con build obsoleta", async () => {
  vi.mocked(startUpdateTask).mockClear();
  vi.mocked(licenseStatus).mockResolvedValue(
    status("update-required", false) as never,
  );
  expect((await post({ action: "update" })).status).toBe(202);
  expect(startUpdateTask).toHaveBeenCalledTimes(1);
  vi.mocked(licenseStatus).mockResolvedValue(status("active", true) as never);
  expect((await post({ action: "update" })).status).toBe(409);
  expect(startUpdateTask).toHaveBeenCalledTimes(1);
});

it("il rate-limit di activate è per cliente: cinque fallimenti anonimi non bloccano gli altri", async () => {
  vi.mocked(licenseStatus).mockResolvedValue(status("missing", false) as never);
  const attacker = "203.0.113.41";
  const legit = "203.0.113.42";
  vi.mocked(activateLicense).mockRejectedValue(new Error("chiave rifiutata"));
  for (let attempt = 0; attempt < 5; attempt++)
    expect(
      (
        await postFrom(attacker, {
          action: "activate",
          licenseKey: "ABCDEFGHJKLMNPQRSTUV",
        })
      ).status,
    ).toBe(400);
  vi.mocked(activateLicense).mockClear();
  expect(
    (
      await postFrom(attacker, {
        action: "activate",
        licenseKey: "ABCDEFGHJKLMNPQRSTUV",
      })
    ).status,
  ).toBe(429);
  expect(activateLicense).not.toHaveBeenCalled();
  // Un altro cliente non è bloccato dal bucket dell'attaccante.
  vi.mocked(activateLicense).mockResolvedValue(status("active", true) as never);
  expect(
    (
      await postFrom(legit, {
        action: "activate",
        licenseKey: "ABCDEFGHJKLMNPQRSTUV",
      })
    ).status,
  ).toBe(200);
  expect(activateLicense).toHaveBeenCalledOnce();
});

it("il bucket di activate si azzera dopo un'attivazione riuscita", async () => {
  vi.mocked(licenseStatus).mockResolvedValue(status("missing", false) as never);
  const client = "203.0.113.43";
  const activate = () =>
    postFrom(client, {
      action: "activate",
      licenseKey: "ABCDEFGHJKLMNPQRSTUV",
    });
  vi.mocked(activateLicense).mockRejectedValue(new Error("chiave rifiutata"));
  for (let attempt = 0; attempt < 3; attempt++)
    expect((await activate()).status).toBe(400);
  vi.mocked(activateLicense).mockResolvedValue(status("active", true) as never);
  expect((await activate()).status).toBe(200);
  // Senza azzeramento, dopo altri quattro fallimenti il quinto tentativo
  // troverebbe già otto conteggi e verrebbe rifiutato con 429.
  vi.mocked(activateLicense).mockRejectedValue(new Error("chiave rifiutata"));
  for (let attempt = 0; attempt < 4; attempt++)
    expect((await activate()).status).toBe(400);
  vi.mocked(activateLicense).mockClear();
  expect((await activate()).status).toBe(400);
  expect(activateLicense).toHaveBeenCalledOnce();
});

it("il bucket di update si azzera quando l'aggiornamento viene avviato", async () => {
  vi.mocked(startUpdateTask).mockClear();
  const client = "203.0.113.51";
  const update = () => postFrom(client, { action: "update" });
  vi.mocked(licenseStatus).mockResolvedValue(status("active", true) as never);
  for (let attempt = 0; attempt < 3; attempt++)
    expect((await update()).status).toBe(409);
  vi.mocked(licenseStatus).mockResolvedValue(
    status("update-required", false) as never,
  );
  expect((await update()).status).toBe(202);
  expect(startUpdateTask).toHaveBeenCalledTimes(1);
  vi.mocked(licenseStatus).mockResolvedValue(status("active", true) as never);
  for (let attempt = 0; attempt < 5; attempt++)
    expect((await update()).status).toBe(409);
  expect((await update()).status).toBe(429);
});
