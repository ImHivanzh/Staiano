import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Project } from "@/schemas/project";

export class SharingError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
  }
}
export type AuditEntry = {
  at: string;
  username: string;
  action: string;
  revision: number;
};
export type SharedRecord = {
  project: Project;
  owner: string;
  members: string[];
  revision: number;
  previous: Project | null;
  audit: AuditEntry[];
  lease: { username: string; token: string; expires: number } | null;
};
export const LEASE_MS = 90_000;
export function accessible(record: SharedRecord, username: string) {
  return record.owner === username || record.members.includes(username);
}
export function requireAccess(
  record: SharedRecord | undefined,
  username: string,
): asserts record is SharedRecord {
  if (!record || !accessible(record, username))
    throw new SharingError("Progetto non disponibile.", 404);
}
export function acquireLease(
  record: SharedRecord,
  username: string,
  token: string,
  now = Date.now(),
) {
  requireAccess(record, username);
  if (
    record.lease &&
    record.lease.expires > now &&
    (record.lease.token !== token || record.lease.username !== username)
  )
    throw new SharingError(
      `Progetto in modifica da ${record.lease.username}. Riprova dopo il rilascio.`,
      423,
    );
  record.lease = { username, token, expires: now + LEASE_MS };
}
export function requireLease(
  record: SharedRecord,
  username: string,
  token: string,
  revision: number,
  now = Date.now(),
) {
  requireAccess(record, username);
  if (
    !record.lease ||
    record.lease.username !== username ||
    record.lease.token !== token ||
    record.lease.expires <= now
  )
    throw new SharingError(
      "Blocco di modifica scaduto. Ricarica il progetto prima di modificarlo.",
      423,
    );
  if (record.revision !== revision)
    throw new SharingError("Versione cambiata. Ricarica il progetto.", 409);
}
const MAX_AUDIT_ENTRIES = 200;
const STALE_LOCK_MS = 60_000;
export function audit(record: SharedRecord, username: string, action: string) {
  record.audit.push({
    at: new Date().toISOString(),
    username,
    action,
    revision: record.revision,
  });
  // Il registro viaggia in ogni risposta: tiene solo le voci più recenti.
  if (record.audit.length > MAX_AUDIT_ENTRIES)
    record.audit.splice(0, record.audit.length - MAX_AUDIT_ENTRIES);
}

// Lease in file separato: acquire/renew/release (ogni ~25s) riscrivono solo
// poche centinaia di byte, non l'intero archivio progetti. Il file records
// contiene lease:null; le lease vivono in `<records>-leases.json`.
export function leaseFilePath(
  file = resolve(process.cwd(), ".cache/shared-projects.json"),
) {
  return /\.json$/i.test(file)
    ? file.replace(/\.json$/i, "-leases.json")
    : `${file}-leases.json`;
}
function leasesFrom(records: Record<string, SharedRecord>) {
  const leases: Record<string, NonNullable<SharedRecord["lease"]>> =
    Object.create(null);
  for (const [id, record] of Object.entries(records))
    if (record.lease) leases[id] = record.lease;
  return leases;
}
async function readJsonObject(file: string): Promise<Record<string, never>> {
  try {
    return Object.assign(
      Object.create(null),
      JSON.parse(await readFile(file, "utf8")),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return Object.create(null);
  }
}
/**
 * Records + lease fusi in memoria. Se il file lease non esiste ancora
 * (migrazione dal vecchio formato combinato), le lease vengono dai records;
 * la prima transazione le persiste nel file separato.
 */
async function readMerged(file: string): Promise<{
  records: Record<string, SharedRecord>;
  leasesLoaded: boolean;
}> {
  const records = (await readJsonObject(file)) as Record<
    string,
    SharedRecord
  >;
  const leasesFile = leaseFilePath(file);
  let leasesLoaded = true;
  let leases: Record<string, SharedRecord["lease"]>;
  try {
    leases = JSON.parse(await readFile(leasesFile, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    leasesLoaded = false;
    leases = Object.create(null);
  }
  for (const [id, record] of Object.entries(records)) {
    record.lease = leasesLoaded ? (leases[id] ?? null) : (record.lease ?? null);
  }
  return { records, leasesLoaded };
}
// Atomic rename publishes a complete snapshot; readers need no writer lock.
export async function readSharedProjects(
  file = resolve(process.cwd(), ".cache/shared-projects.json"),
): Promise<Record<string, SharedRecord>> {
  return (await readMerged(file)).records;
}
async function writeAtomic(target: string, content: string) {
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { mode: 0o600 });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}
// An atomic filesystem lock also serializes requests across overlapping server builds.
export async function sharedTransaction<T>(
  operation: (records: Record<string, SharedRecord>) => T | Promise<T>,
  file = resolve(process.cwd(), ".cache/shared-projects.json"),
  options?: { leaseOnly?: boolean },
) {
  await mkdir(dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  let acquired = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await mkdir(lock);
      acquired = true;
      await writeFile(
        `${lock}/owner.json`,
        JSON.stringify({ pid: process.pid }),
      );
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const recovery = `${file}.recovery`;
      let recovering = false;
      try {
        await mkdir(recovery);
        recovering = true;
        try {
          const { pid } = JSON.parse(
            await readFile(`${lock}/owner.json`, "utf8"),
          );
          try {
            process.kill(pid, 0);
            // Il PID può essere stato riassegnato a un altro processo: una transazione dura
            // millisecondi, quindi un lock molto vecchio è comunque abbandonato.
            if (Date.now() - (await stat(lock)).mtimeMs > 5 * STALE_LOCK_MS)
              await rm(lock, { recursive: true, force: true });
          } catch (failure) {
            if ((failure as NodeJS.ErrnoException).code === "ESRCH")
              await rm(lock, { recursive: true, force: true });
          }
        } catch {
          try {
            if (Date.now() - (await stat(lock)).mtimeMs > STALE_LOCK_MS)
              await rm(lock, { recursive: true, force: true });
          } catch {
            /* Another transaction released it. */
          }
        }
      } catch {
        /* Another request is checking a stopped server's lock. */
      } finally {
        if (recovering) await rm(recovery, { recursive: true, force: true });
      }
      await new Promise((done) => setTimeout(done, 50));
    }
  }
  if (!acquired) throw new SharingError("Archivio occupato. Riprova.", 503);
  try {
    const { records, leasesLoaded } = await readMerged(file);
    const leasesBefore = JSON.stringify(leasesFrom(records));
    // Se l'operazione lancia, nessun file viene scritto (rollback come prima).
    const result = await operation(records);
    const leasesAfter = leasesFrom(records);
    const leasesChanged =
      !leasesLoaded || JSON.stringify(leasesAfter) !== leasesBefore;
    if (options?.leaseOnly) {
      // Solo lease: il file records (progetti) non viene toccato.
      await writeAtomic(leaseFilePath(file), JSON.stringify(leasesAfter));
    } else {
      // Records (lease azzerate) + lease solo se cambiate o da migrare:
      // publish/save rinnovano la lease, share/revoke no.
      if (leasesChanged)
        await writeAtomic(leaseFilePath(file), JSON.stringify(leasesAfter));
      const stripped: Record<string, SharedRecord> = Object.create(null);
      for (const [id, record] of Object.entries(records))
        stripped[id] = { ...record, lease: null };
      await writeAtomic(file, JSON.stringify(stripped));
    }
    return result;
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}
/** Transazione che scrive solo il file lease (acquire/renew/release). */
export async function leaseTransaction<T>(
  operation: (records: Record<string, SharedRecord>) => T | Promise<T>,
  file?: string,
) {
  return sharedTransaction(operation, file, { leaseOnly: true });
}
