import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { buildInfo, licenseSetup, licenseStatus } from "@/server/license";
import { isLicenseAdmin } from "@/server/license-access";
import { GET } from "./route";

vi.mock("@/server/license", () => ({
  buildInfo: vi.fn(),
  licenseSetup: vi.fn(),
  licenseStatus: vi.fn(),
}));

vi.mock("@/server/license-access", () => ({
  isLicenseAdmin: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(isLicenseAdmin).mockResolvedValue(false);
  vi.mocked(buildInfo).mockReturnValue({
    buildId: "test-build",
    commit: "a".repeat(40),
    packaged: true,
  });
  vi.mocked(licenseSetup).mockResolvedValue({
    enforced: true,
    serverUrl: "https://licenses.example",
    publicKey: true,
    machineId: "test-machine",
    filePath: "C:\\Staiano d'ufficio\\data\\.cache\\license.json",
    filePresent: true,
    toleranceMinutes: 30,
    checkMinutes: 10,
  });
  vi.mocked(licenseStatus).mockResolvedValue({
    ok: false,
    state: "update-required",
    enforce: true,
    machineId: "test-machine",
    serverUrl: "https://licenses.example",
    licenseId: "license-id",
    customer: "Cliente",
    plan: "standard",
    expiresAt: null,
    notBefore: null,
    lastVerifiedAt: null,
    activatedAt: null,
    message: "Aggiornamento obbligatorio",
  });
});

const page = (query = "") =>
  GET(new NextRequest(`http://localhost:3015/licenza${query}`));

it("mostra il comando EXE per il percorso reale senza chiedere una nuova attivazione", async () => {
  const response = await page();
  const html = await response.text();
  expect(html).toContain(
    'id="license-title">Aggiorna Aurum</h1>',
  );
  expect(html).toContain("anche senza l’attività «Staiano HVAC Update»");
  expect(html).toContain(
    "Get-Content -LiteralPath &#39;C:\\Staiano d&#39;&#39;ufficio\\active.json&#39;",
  );
  expect(html).toContain(
    "&amp; $versione.executable --update --data-dir &#39;C:\\Staiano d&#39;&#39;ufficio\\data&#39;",
  );
  expect(html).not.toContain('name="licenseKey"');
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(response.headers.get("Content-Security-Policy")).toContain(
    "default-src 'none'",
  );
});

it("mantiene visibile il recupero per aggiornamento anche con un vecchio esito in query", async () => {
  const html = await (await page("?ok=1&state=missing")).text();
  expect(html).toContain("La licenza rimane attiva.");
  expect(html).not.toContain("Richiesta inviata");
  expect(html).not.toContain('name="licenseKey"');
});

it("per il server sorgente spiega dove aggiornare senza proporre comandi EXE", async () => {
  vi.mocked(buildInfo).mockReturnValue({
    buildId: "development",
    commit: "",
    packaged: false,
  });
  const html = await (await page()).text();
  expect(html).toContain(
    "aggiornare e riavviare il server Aurum",
  );
  expect(html).not.toContain("Get-Content");
  expect(html).not.toContain('name="licenseKey"');
});

it("conserva l’attivazione della licenza mancante e ignora lo stato richiesto per la procedura", async () => {
  const status = await licenseStatus();
  vi.mocked(licenseStatus).mockResolvedValue({
    ...status,
    state: "missing",
    message: "Nessuna licenza attiva su questa postazione.",
  });
  const html = await (await page("?state=update-required")).text();
  expect(html).toContain('id="license-title">Attivazione licenza</h1>');
  expect(html).toContain('name="licenseKey"');
  expect(html).not.toContain("Aggiornamento obbligatorio");
  expect(html).not.toContain("Get-Content");
});

it("con una licenza attiva apre il configuratore anche da un vecchio link di blocco", async () => {
  const status = await licenseStatus();
  vi.mocked(licenseStatus).mockResolvedValue({
    ...status,
    ok: true,
    state: "active",
  });
  const html = await (await page("?state=update-required")).text();
  expect(html).toContain("Apri il configuratore");
  expect(html).not.toContain("Aggiornamento obbligatorio");
  expect(html).not.toContain('name="licenseKey"');
});

it("mostra il cliente della licenza attiva solo all'amministratore", async () => {
  const status = await licenseStatus();
  vi.mocked(licenseStatus).mockResolvedValue({
    ...status,
    ok: true,
    state: "active",
    customer: "Cliente riservato",
  });

  const publicHtml = await (await page()).text();
  expect(publicHtml).toContain(
    'id="license-message" class="message ok">Licenza attiva.</p>',
  );
  expect(publicHtml).not.toContain("Cliente riservato");

  vi.mocked(isLicenseAdmin).mockResolvedValue(true);
  const adminHtml = await (await page()).text();
  expect(adminHtml).toContain("Licenza attiva per Cliente riservato.");
  expect(adminHtml).toContain(
    "<span>Cliente</span><strong>Cliente riservato</strong>",
  );
});

it("offre il pulsante Forza aggiornamento che invia l'azione update senza script", async () => {
  const html = await (await page()).text();
  expect(html).toContain('action="/api/license"');
  expect(html).toContain('name="action" value="update"');
  expect(html).toContain("Forza aggiornamento");
  expect(html).not.toContain("<script");
  expect(html).not.toContain('http-equiv="refresh"');
});

it("dopo l'avvio mostra l'attesa con ricarica automatica e a licenza valida rientra nel configuratore", async () => {
  const html = await (await page("?aggiornamento=1")).text();
  expect(html).toContain("Aggiornamento avviato");
  expect(html).toContain('http-equiv="refresh"');
  expect(html).toContain("Aggiornamento in corso");
  const status = await licenseStatus();
  vi.mocked(licenseStatus).mockResolvedValue({
    ...status,
    ok: true,
    state: "active",
  });
  const done = await page("?aggiornamento=1");
  expect(done.status).toBe(303);
  expect(done.headers.get("Location")).toBe("/");
});
