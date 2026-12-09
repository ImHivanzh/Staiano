import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  signLicenseToken,
  verifyLicenseToken,
  type LicenseTokenPayload,
} from "@/domain/license/token";
import {
  activateLicense,
  clearLicenseFile,
  deactivateLicense,
  invalidateLicenseCache,
  LicenseError,
  licenseFilePath,
  licenseSetup,
  licenseStatus,
  machineFingerprint,
  machineFingerprintMatches,
  readLicenseFile,
} from "./license";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const privateKeyPem = privateKey.export({
  type: "pkcs8",
  format: "pem",
}) as string;
const publicKeyPem = publicKey.export({
  type: "spki",
  format: "pem",
}) as string;
const network = vi.hoisted(() => ({ entries: null as ReturnType<typeof import("node:os").networkInterfaces> | null }));
vi.mock("node:os", async (original) => {
  const actual = await original<typeof import("node:os")>();
  return { ...actual, networkInterfaces: () => network.entries ?? actual.networkInterfaces() };
});

let directory = "";
const saved = { ...process.env };

function payload(overrides: Partial<LicenseTokenPayload> = {}) {
  const machineId = machineFingerprint();
  return {
    v: 1,
    productId: "staiano-hvac",
    licenseId: "lic_test",
    customer: "Staiano Point",
    plan: "standard",
    seats: 1,
    machineId,
    features: ["configurator"],
    issuedAt: Math.floor(Date.now() / 1000),
    expiresAt: null,
    ...overrides,
  } satisfies LicenseTokenPayload;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "staiano-license-"));
  process.env.LICENSE_FILE = join(directory, "license.json");
  process.env.LICENSE_SERVER_URL = "https://license.example.workers.dev";
  process.env.LICENSE_PUBLIC_KEY = publicKeyPem;
  process.env.LICENSE_ENFORCE = "1";
  delete process.env.LICENSE_TOLERANCE_MINUTES;
  delete process.env.LICENSE_CHECK_MINUTES;
  invalidateLicenseCache();
  saved.LICENSE_FILE = process.env.LICENSE_FILE;
});

afterEach(async () => {
  network.entries = null;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  invalidateLicenseCache();
  for (const key of [
    "LICENSE_FILE",
    "LICENSE_SERVER_URL",
    "LICENSE_PUBLIC_KEY",
    "LICENSE_ENFORCE",
    "LICENSE_TOLERANCE_MINUTES",
    "LICENSE_CHECK_MINUTES",
  ]) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  await rm(directory, { recursive: true, force: true });
});

async function writeToken(
  token: string,
  options: { lastVerifiedAt?: number } = {},
) {
  const machineId = machineFingerprint();
  await writeFile(
    licenseFilePath(),
    JSON.stringify({
      version: 1,
      key: "0123456789ABCDEFGHJK",
      licenseId: "lic_test",
      machineId,
      token,
      serverUrl: "https://license.example.workers.dev",
      customer: "Staiano Point",
      plan: "standard",
      activatedAt: Date.now() - 86_400_000,
      lastVerifiedAt: options.lastVerifiedAt ?? Date.now(),
    }),
    "utf8",
  );
}

describe("impronta macchina", () => {
  it("refreshes an existing signed seat after adding an adapter and rejects it when its original adapter disappears", async () => {
    const adapter = (mac: string) => [{ mac, address: "192.0.2.1", netmask: "255.255.255.0", family: "IPv4" as const, internal: false, cidr: "192.0.2.1/24" }];
    network.entries = { physical: adapter("22:33:44:55:66:77") };
    const signed = payload();
    const token = await signLicenseToken(signed, privateKeyPem);
    await writeToken(token, { lastVerifiedAt: Date.now() - 60 * 60_000 });
    network.entries.virtual = adapter("11:22:33:44:55:66");
    expect(machineFingerprint()).not.toBe(signed.machineId);
    const request = vi.fn().mockResolvedValue(jsonResponse({ token }));
    vi.stubGlobal("fetch", request);
    expect(await licenseStatus({ force: true })).toMatchObject({ ok: true, machineId: signed.machineId });
    expect(JSON.parse(request.mock.calls[0][1].body).machineId).toBe(signed.machineId);
    expect((await licenseSetup()).machineId).toBe(signed.machineId);
    network.entries = { virtual: adapter("11:22:33:44:55:66") };
    expect(await licenseStatus({ force: true })).toMatchObject({ ok: false, state: "invalid" });
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("keeps signed fingerprints for present adapters only on the same identified host", () => {
    const stable = ["platform:win32", "host:PC", "id:stable-guid"];
    const old = machineFingerprint([...stable, "mac:22:33:44:55:66:77"]);
    const current = [...stable, "mac:11:22:33:44:55:66"];
    expect(
      machineFingerprintMatches(old, current, [
        "11:22:33:44:55:66",
        "22:33:44:55:66:77",
      ]),
    ).toBe(true);
    expect(machineFingerprintMatches(old, current, ["11:22:33:44:55:66"])).toBe(
      false,
    );
    expect(
      machineFingerprintMatches(
        old,
        ["platform:win32", "host:PC", "id:other-guid"],
        ["22:33:44:55:66:77"],
      ),
    ).toBe(false);
    expect(
      machineFingerprintMatches(
        old,
        ["platform:win32", "host:OTHER", "id:stable-guid"],
        ["22:33:44:55:66:77"],
      ),
    ).toBe(false);
    expect(
      machineFingerprintMatches(
        old,
        ["platform:win32", "host:PC"],
        ["22:33:44:55:66:77"],
      ),
    ).toBe(false);
  });
  it("è stabile, distinta e nel formato atteso", () => {
    const first = machineFingerprint(["platform:win32", "host:PC"]);
    const second = machineFingerprint(["platform:win32", "host:PC"]);
    expect(first).toMatch(/^mch_[0-9a-f]{32}$/);
    expect(second).toBe(first);
    expect(machineFingerprint(["platform:win32", "host:ALTRO"])).not.toBe(
      first,
    );
  });

  it("espone la configurazione corrente", async () => {
    const setup = await licenseSetup();
    expect(setup).toMatchObject({
      enforced: true,
      serverUrl: "https://license.example.workers.dev",
      publicKey: true,
      toleranceMinutes: 30,
      checkMinutes: 10,
    });
    expect(setup.machineId).toMatch(/^mch_[0-9a-f]{32}$/);
  });
});

describe("stato della licenza", () => {
  it("non blocca quando il controllo è disattivato", async () => {
    process.env.LICENSE_ENFORCE = "0";
    invalidateLicenseCache();
    const status = await licenseStatus({ force: true });
    expect(status).toMatchObject({
      ok: true,
      state: "disabled",
      enforce: false,
    });
  });

  it("segnala la licenza assente", async () => {
    const status = await licenseStatus({ force: true });
    expect(status).toMatchObject({
      ok: false,
      state: "missing",
      enforce: true,
    });
  });

  it("riconosce un token valido e aggiornato", async () => {
    vi.stubEnv("STAIANO_PACKAGED", "1");
    const token = await signLicenseToken(payload(), privateKeyPem);
    await writeToken(token);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ status: "active", token })),
    );
    const status = await licenseStatus({ force: true });
    expect(status).toMatchObject({
      ok: true,
      state: "active",
      customer: "Staiano Point",
      licenseId: "lic_test",
    });
  });

  it("rifiuta un token alterato o di un'altra macchina", async () => {
    await writeToken(
      await signLicenseToken(
        payload({ machineId: "mch_ffffffffffffffffffffffffffffffff" }),
        privateKeyPem,
      ),
    );
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: false,
      state: "invalid",
    });
    await writeToken("corpo.firma");
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: false,
      state: "invalid",
    });
  });

  it("rifiuta una licenza scaduta", async () => {
    await writeToken(
      await signLicenseToken(
        payload({ expiresAt: Math.floor(Date.now() / 1000) - 60 }),
        privateKeyPem,
      ),
    );
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: false,
      state: "expired",
    });
  });

  it("evita la rete finché il token è fresco e la usa quando scade la tolleranza", async () => {
    vi.stubEnv("STAIANO_PACKAGED", "1");
    const token = await signLicenseToken(payload(), privateKeyPem);
    await writeToken(token, { lastVerifiedAt: Date.now() });
    const fresh = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "active", token }));
    vi.stubGlobal("fetch", fresh);
    invalidateLicenseCache();
    // Primo evaluate del processo: baseline monotona assente, un verify di
    // avvio (AU-2) avviene comunque; da lì in poi il token fresco non usa rete.
    expect(await licenseStatus({ force: true })).toMatchObject({ ok: true });
    expect(fresh).toHaveBeenCalledOnce();
    fresh.mockClear();
    expect(await licenseStatus({ force: true })).toMatchObject({ ok: true });
    expect(fresh).not.toHaveBeenCalled();

    process.env.LICENSE_TOLERANCE_MINUTES = "30";
    await writeToken(await signLicenseToken(payload(), privateKeyPem), {
      lastVerifiedAt: Date.now() - 60 * 60_000,
    });
    const unreachable = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", unreachable);
    invalidateLicenseCache();
    const status = await licenseStatus({ force: true });
    expect(status).toMatchObject({ ok: false, state: "unreachable" });
    expect(unreachable).toHaveBeenCalledOnce();
  });

  it("si sblocca quando il server conferma la licenza dopo una caduta di rete", async () => {
    await writeToken(await signLicenseToken(payload(), privateKeyPem), {
      lastVerifiedAt: Date.now() - 60 * 60_000,
    });
    const fresh = await signLicenseToken(
      payload({ issuedAt: Math.floor(Date.now() / 1000) }),
      privateKeyPem,
    );
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(jsonResponse({ status: "active", token: fresh })),
    );
    invalidateLicenseCache();
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: true,
      state: "active",
    });
    const stored = await readLicenseFile();
    expect(stored?.token).toBe(fresh);
  });

  it("si blocca se il server revoca la licenza e cancella il token", async () => {
    await writeToken(await signLicenseToken(payload(), privateKeyPem), {
      lastVerifiedAt: Date.now() - 60 * 60_000,
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { status: "revoked", message: "Licenza disattivata." },
            403,
          ),
        ),
    );
    invalidateLicenseCache();
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: false,
      state: "revoked",
      message: "Licenza disattivata.",
    });
    expect(await readLicenseFile()).toBeNull();
  });
});

describe("attivazione", () => {
  it("ricontrolla gli EXE in modo bloccante senza attendere la tolleranza offline", async () => {
    vi.stubEnv("STAIANO_PACKAGED", "1");
    await writeToken(await signLicenseToken(payload(), privateKeyPem), {
      lastVerifiedAt: Date.now() - 11 * 60_000,
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(jsonResponse({ status: "update-required" }, 426)),
    );
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: false,
      state: "update-required",
    });
    expect(await readLicenseFile()).not.toBeNull();
  });
  it("blocca una versione superata senza cancellare la licenza necessaria all'aggiornamento", async () => {
    await writeToken(await signLicenseToken(payload(), privateKeyPem), {
      lastVerifiedAt: Date.now() - 60 * 60_000,
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(jsonResponse({ status: "update-required" }, 426)),
    );
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: false,
      state: "update-required",
    });
    expect(await readLicenseFile()).not.toBeNull();
  });
  it("attiva la postazione e salva il token firmato", async () => {
    const token = await signLicenseToken(payload(), privateKeyPem);
    const call = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "active", token }));
    vi.stubGlobal("fetch", call);
    const status = await activateLicense("STAIANO-01234-56789-ABCDE-FGHJK");
    expect(status).toMatchObject({ ok: true, state: "active" });
    const [url, init] = call.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://license.example.workers.dev/activate");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      licenseKey: "0123456789ABCDEFGHJK",
      hostname: expect.any(String),
    });
    expect(body.machineId).toBe(machineFingerprint());
    expect(await readLicenseFile()).toMatchObject({ licenseId: "lic_test" });
  });

  it("rifiuta chiavi non valide e risposte incoerenti", async () => {
    await expect(activateLicense("chiave-storta")).rejects.toBeInstanceOf(
      LicenseError,
    );
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { status: "seats-exhausted", message: "Già attiva altrove." },
            409,
          ),
        ),
    );
    await expect(activateLicense("0123456789ABCDEFGHJK")).rejects.toThrow(
      "Già attiva altrove.",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          status: "active",
          token: await signLicenseToken(
            payload({ machineId: "mch_ffffffffffffffffffffffffffffffff" }),
            privateKeyPem,
          ),
        }),
      ),
    );
    await expect(activateLicense("0123456789ABCDEFGHJK")).rejects.toThrow(
      "Risposta del server licenze non valida.",
    );
  });

  it("segnala il server non raggiungibile", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));
    await expect(activateLicense("0123456789ABCDEFGHJK")).rejects.toThrow(
      "Server licenze non raggiungibile",
    );
  });

  it("libera la postazione solo dopo conferma del server", async () => {
    await writeToken(await signLicenseToken(payload(), privateKeyPem));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));
    await expect(deactivateLicense()).rejects.toThrow(
      "la postazione non è stata liberata",
    );
    expect(await readLicenseFile()).not.toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ status: "released" })),
    );
    await expect(deactivateLicense()).resolves.toMatchObject({
      state: "missing",
      ok: false,
    });
    expect(await readLicenseFile()).toBeNull();
    await clearLicenseFile();
  });
});

it("non estende la tolleranza offline cambiando la data del file locale", async () => {
  await writeToken(
    await signLicenseToken(
      payload({ issuedAt: Math.floor(Date.now() / 1000) - 7200 }),
      privateKeyPem,
    ),
    { lastVerifiedAt: Date.now() + 86400000 },
  );
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  expect(await licenseStatus({ force: true })).toMatchObject({
    ok: false,
    state: "unreachable",
  });
});

it("conserva la licenza se il server rifiuta la disattivazione", async () => {
  await writeToken(await signLicenseToken(payload(), privateKeyPem));
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(jsonResponse({ message: "errore" }, 500)),
  );
  await expect(deactivateLicense()).rejects.toThrow("non è stata liberata");
  expect(await readLicenseFile()).not.toBeNull();
});

it("clampa tolleranza e controllo a 1440 minuti anche con env enormi", async () => {
  process.env.LICENSE_TOLERANCE_MINUTES = "999999999";
  process.env.LICENSE_CHECK_MINUTES = "999999999";
  expect(await licenseSetup()).toMatchObject({
    toleranceMinutes: 1440,
    checkMinutes: 1440,
  });
  // Token più vecchio della finestra cappata: refresh forzato nonostante l'env.
  await writeToken(
    await signLicenseToken(
      payload({ issuedAt: Math.floor(Date.now() / 1000) - 25 * 3600 }),
      privateKeyPem,
    ),
    { lastVerifiedAt: Date.now() - 25 * 3600_000 },
  );
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  expect(await licenseStatus({ force: true })).toMatchObject({
    ok: false,
    state: "unreachable",
  });
});

it("forza il refresh se il tempo monotono supera la tolleranza con orologio fermo", async () => {
  vi.stubEnv("STAIANO_PACKAGED", "1");
  let mono = 1_000;
  const spy = vi.spyOn(performance, "now").mockImplementation(() => mono);
  try {
    await writeToken(
      await signLicenseToken(
        payload({ issuedAt: Math.floor(Date.now() / 1000) - 11 * 60 }),
        privateKeyPem,
      ),
      { lastVerifiedAt: Date.now() - 11 * 60_000 },
    );
    const fresh = await signLicenseToken(payload(), privateKeyPem);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ status: "active", token: fresh })),
    );
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: true,
      state: "active",
    });
    // Orologio di parete fermo (token appena rinnovato), monotono oltre tolleranza (30m).
    mono = 1_000 + 31 * 60_000;
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: false,
      state: "unreachable",
    });
  } finally {
    spy.mockRestore();
  }
});

it("AU-2: al primo evaluate tenta un verify anche con orologio congelato e nessun verify nel processo", async () => {
  vi.stubEnv("STAIANO_PACKAGED", "1");
  const frozen = Date.now();
  const token = await signLicenseToken(
    payload({ issuedAt: Math.floor(frozen / 1000) }),
    privateKeyPem,
  );
  await writeToken(token, { lastVerifiedAt: frozen });
  const call = vi
    .fn()
    .mockResolvedValue(jsonResponse({ status: "active", token }));
  vi.stubGlobal("fetch", call);
  const nowSpy = vi.spyOn(Date, "now").mockReturnValue(frozen);
  try {
    invalidateLicenseCache();
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: true,
      state: "active",
    });
    expect(call).toHaveBeenCalledOnce();
    expect(String(call.mock.calls[0][0])).toContain("/verify");
    // Baseline monotona seminata dal tentativo: nessun secondo verify.
    expect(await licenseStatus({ force: true })).toMatchObject({ ok: true });
    expect(call).toHaveBeenCalledOnce();
  } finally {
    nowSpy.mockRestore();
  }
});

it("AU-2: cold-start con server giù resta attivo in grace ma il tentativo avviene", async () => {
  vi.stubEnv("STAIANO_PACKAGED", "1");
  await writeToken(await signLicenseToken(payload(), privateKeyPem));
  const offline = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", offline);
  invalidateLicenseCache();
  expect(await licenseStatus({ force: true })).toMatchObject({
    ok: true,
    state: "active",
  });
  expect(offline).toHaveBeenCalledOnce();
});

describe("token legacy senza productId", () => {
  function legacyPayload() {
    const { productId: _legacy, ...rest } = payload();
    return rest;
  }

  it("con server raggiungibile fa refresh e il nuovo token è strict", async () => {
    vi.stubEnv("STAIANO_PACKAGED", "1");
    await writeToken(await signLicenseToken(legacyPayload(), privateKeyPem));
    const fresh = await signLicenseToken(payload(), privateKeyPem);
    const call = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "active", token: fresh }));
    vi.stubGlobal("fetch", call);
    invalidateLicenseCache();
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: true,
      state: "active",
    });
    expect(call).toHaveBeenCalledOnce();
    expect(String(call.mock.calls[0][0])).toContain("/verify");
    const stored = await readLicenseFile();
    expect(stored?.token).toBe(fresh);
    const decoded = stored?.token
      ? await verifyLicenseToken(stored.token, publicKeyPem)
      : null;
    expect(decoded?.productId).toBe("staiano-hvac");
  });

  it("con server irraggiungibile resta attivo in grace entro la tolleranza", async () => {
    vi.stubEnv("STAIANO_PACKAGED", "1");
    const legacy = await signLicenseToken(legacyPayload(), privateKeyPem);
    await writeToken(legacy);
    const offline = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", offline);
    invalidateLicenseCache();
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: true,
      state: "active",
    });
    expect(offline).toHaveBeenCalledOnce();
    expect((await readLicenseFile())?.token).toBe(legacy);
    // Backoff: un secondo evaluate entro un minuto non ritenta.
    expect(await licenseStatus({ force: true })).toMatchObject({ ok: true });
    expect(offline).toHaveBeenCalledOnce();
  });
});

it("rifiuta un token firmato valido emesso per un altro software", async () => {
  await writeToken(
    await signLicenseToken(
      payload({ productId: "altro-software" }),
      privateKeyPem,
    ),
  );
  const call = vi.fn();
  vi.stubGlobal("fetch", call);
  expect(await licenseStatus({ force: true })).toMatchObject({
    ok: false,
    state: "invalid",
  });
  expect(call).not.toHaveBeenCalled();
});

describe("errori del server licenze", () => {
  it("non cancella la licenza per un 403/404 senza JSON del Worker (WAF, proxy)", async () => {
    await writeToken(await signLicenseToken(payload(), privateKeyPem), {
      lastVerifiedAt: Date.now() - 60 * 60_000,
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(new Response("<html>blocked</html>", { status: 403 })),
    );
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: false,
      state: "unreachable",
    });
    expect(await readLicenseFile()).not.toBeNull();
  });

  it("negli EXE il server giù non blocca prima della tolleranza e non ripete il timeout a ogni richiesta", async () => {
    vi.stubEnv("STAIANO_PACKAGED", "1");
    await writeToken(
      await signLicenseToken(
        payload({ issuedAt: Math.floor(Date.now() / 1000) - 11 * 60 }),
        privateKeyPem,
      ),
      { lastVerifiedAt: Date.now() - 11 * 60_000 },
    );
    const offline = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", offline);
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: true,
      state: "active",
    });
    expect(await licenseStatus({ force: true })).toMatchObject({ ok: true });
    expect(offline).toHaveBeenCalledOnce();
  });

  it("negli EXE il server giù blocca oltre la tolleranza firmata", async () => {
    vi.stubEnv("STAIANO_PACKAGED", "1");
    await writeToken(
      await signLicenseToken(
        payload({ issuedAt: Math.floor(Date.now() / 1000) - 31 * 60 }),
        privateKeyPem,
      ),
      { lastVerifiedAt: Date.now() - 31 * 60_000 },
    );
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await licenseStatus({ force: true })).toMatchObject({
      ok: false,
      state: "unreachable",
    });
  });

  it("sostituendo la licenza libera il posto della precedente", async () => {
    await writeToken(await signLicenseToken(payload(), privateKeyPem));
    const token = await signLicenseToken(payload(), privateKeyPem);
    const call = vi
      .fn()
      .mockResolvedValue(jsonResponse({ status: "active", token }));
    vi.stubGlobal("fetch", call);
    await activateLicense("STAIANO-23456-789AB-CDEFG-HJKMN");
    const urls = call.mock.calls.map(([url]) => url as string);
    expect(urls).toEqual([
      "https://license.example.workers.dev/activate",
      "https://license.example.workers.dev/deactivate",
    ]);
    expect(
      JSON.parse(String(call.mock.calls[1][1].body)).licenseKey,
    ).toBe("0123456789ABCDEFGHJK");
  });
});
