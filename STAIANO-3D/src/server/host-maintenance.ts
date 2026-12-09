import { execFile } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// L'app gira con permessi limitati: scrive solo una richiesta. L'attività
// «Staiano HVAC Update» (privilegi massimi, ogni 5 minuti) la esegue.
export const HOST_ACTIONS = ["anydesk", "reboot"] as const;
export type HostAction = (typeof HOST_ACTIONS)[number];

const requestFile = () =>
  process.env.HOST_REQUEST_FILE ||
  path.join(process.cwd(), ".cache", "host-request.json");
const resultFile = () =>
  path.join(path.dirname(requestFile()), "host-request-result.json");
// SEC-EXE-1/API-6: segreto HMAC del canale locale, accanto alla richiesta.
// Lo legge anche il launcher elevato (deploy/executable.cjs hostRequest).
const secretFile = () =>
  path.join(path.dirname(requestFile()), "host-maintenance.key");

function normalizeSecret(raw: string): string | null {
  const secret = raw.trim();
  if (!secret) return null;
  return /^[0-9a-f]{64}$/i.test(secret) ? secret.toLowerCase() : secret;
}

function hmacKeyBytes(secret: string): Buffer {
  return /^[0-9a-f]{64}$/i.test(secret)
    ? Buffer.from(secret, "hex")
    : Buffer.from(secret, "utf8");
}

/** Legge il segreto esistente o lo crea (32 byte esadecimali) alla prima richiesta. */
async function hostMaintenanceSecret(): Promise<string> {
  const file = secretFile();
  try {
    const existing = normalizeSecret(await readFile(file, "utf8"));
    if (existing) return existing;
  } catch {
    /* Assente: viene creato sotto. */
  }
  const directory = path.dirname(file);
  await mkdir(directory, { recursive: true });
  const created = randomBytes(32).toString("hex");
  try {
    // mode 0o600: best-effort su Windows, dove contano le ACL della cartella.
    await writeFile(file, `${created}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    return created;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    // Chi ha perso 'wx' non sovrascrive mai il segreto altrui: il vincitore
    // potrebbe non aver ancora scritto il contenuto. Rileggi in polling
    // finché il contenuto è non vuoto (timeout breve), poi fallisci chiuso.
    const deadline = Date.now() + 2000;
    for (;;) {
      try {
        const raced = normalizeSecret(await readFile(file, "utf8"));
        if (raced) return raced;
      } catch {
        /* File appena creato ma non ancora leggibile: riprova. */
      }
      if (Date.now() >= deadline)
        throw new Error("Segreto HMAC host esistente ma vuoto: richiesta rifiutata.");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}

export function isHostAction(value: unknown): value is HostAction {
  return HOST_ACTIONS.includes(value as HostAction);
}

export async function requestHostAction(action: HostAction, by: string) {
  await mkdir(path.dirname(requestFile()), { recursive: true });
  const requestedAt = new Date().toISOString();
  const secret = await hostMaintenanceSecret();
  const signature = createHmac("sha256", hmacKeyBytes(secret))
    .update(`${action}|${requestedAt}|${by}`)
    .digest("hex");
  await writeFile(
    requestFile(),
    JSON.stringify({ action, by, requestedAt, signature }),
  );
  startUpdateTask();
}

/** Avvio immediato; se l'attività manca o è occupata si aspetta il ciclo di 5 minuti. */
export function startUpdateTask() {
  if (process.platform === "win32")
    execFile(
      "schtasks.exe",
      ["/Run", "/TN", "Staiano HVAC Update"],
      { windowsHide: true },
      () => {},
    );
}

async function readJson(file: string) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

export async function hostStatus() {
  return {
    pending: await readJson(requestFile()),
    last: await readJson(resultFile()),
  };
}
