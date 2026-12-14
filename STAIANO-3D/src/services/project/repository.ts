import { CURRENT_SCHEMA_VERSION, type Project } from "@/schemas/project";
import { healProposedPlenums } from "@/domain/ducted/attached-plenums";
import { prepareProject } from "./format";
import { parseProject } from "./parse";
/**
 * L'elenco mostra solo intestazione e conteggi: il record salvato è già valido,
 * quindi niente Zod, ricalcolo e cataloghi a ogni apertura. Versioni vecchie o
 * record dubbi seguono il percorso completo.
 */
function readForList(raw: unknown): Project | Promise<Project> {
  const p = raw as Partial<Project> | null;
  if (
    p?.schemaVersion === CURRENT_SCHEMA_VERSION &&
    Array.isArray(p.floors) &&
    p.floors.length > 0 &&
    typeof p.id === "string" &&
    typeof p.name === "string" &&
    typeof p.code === "string" &&
    typeof p.updatedAt === "string" &&
    Array.isArray(p.rooms)
  )
    return p as Project;
  return prepareProject(raw);
}
/**
 * Apertura rapida nello store: niente ricalcolo ne cataloghi, ma la shape
 * completa va validata da `projectSchema` (via `parseProject`) prima che il
 * record sostituisca il progetto corrente. Le versioni vecchie seguono
 * `prepareProject` come in apertura completa.
 */
function readStored(raw: unknown): Project | Promise<Project> {
  const p = raw as Partial<Project> | null;
  // Heal dei plenum stale come nel percorso completo (`refreshProject`):
  // senza, i record salvati prima della correzione restano sfalsati.
  if (p?.schemaVersion === CURRENT_SCHEMA_VERSION)
    return healProposedPlenums(parseProject(raw));
  return prepareProject(raw);
}
export class ProjectConflictError extends Error {
  constructor() {
    super(
      "Il progetto è stato modificato o eliminato in un’altra scheda. Salva una copia delle tue modifiche oppure carica la versione nell’archivio.",
    );
    this.name = "ProjectConflictError";
  }
}
type SavedVersion = { revision: string | null; updatedAt: string | null };
/** Intestazione leggera salvata nello store meta insieme alla revisione del record. */
export type ProjectHeader = {
  id: string;
  name: string;
  code: string;
  updatedAt: string;
  schemaVersion: number;
  temporary?: boolean;
  roomCount: number;
  floorCount: number;
};
export function projectHeader(p: Project): ProjectHeader {
  return {
    id: p.id,
    name: p.name,
    code: p.code,
    updatedAt: p.updatedAt,
    schemaVersion: p.schemaVersion,
    temporary: p.temporary,
    roomCount: Array.isArray(p.rooms) ? p.rooms.length : 0,
    floorCount: Array.isArray(p.floors) ? p.floors.length : 0,
  };
}
/** Header da un record grezzo (backfill): solo i campi stringa essenziali. */
function headerFromRecord(raw: unknown): ProjectHeader | null {
  const p = raw as Partial<Project> | null;
  if (
    !p ||
    typeof p !== "object" ||
    typeof p.id !== "string" ||
    !p.id ||
    typeof p.name !== "string" ||
    typeof p.code !== "string" ||
    typeof p.updatedAt !== "string"
  )
    return null;
  return {
    id: p.id,
    name: p.name,
    code: p.code,
    updatedAt: p.updatedAt,
    schemaVersion: typeof p.schemaVersion === "number" ? p.schemaVersion : 0,
    temporary: typeof p.temporary === "boolean" ? p.temporary : undefined,
    roomCount: Array.isArray(p.rooms) ? p.rooms.length : 0,
    floorCount: Array.isArray(p.floors) ? p.floors.length : 0,
  };
}
function validHeader(raw: unknown): ProjectHeader | null {
  const h = headerFromRecord(raw);
  if (!h) return null;
  const counts = raw as Partial<ProjectHeader>;
  return typeof counts.roomCount === "number" &&
    typeof counts.floorCount === "number"
    ? {
        ...h,
        roomCount: counts.roomCount,
        floorCount: counts.floorCount,
      }
    : null;
}
export interface ProjectRepository {
  list(): Promise<Project[]>;
  /** Sole intestazioni per elenchi e metadati, senza corpi. */
  listHeaders(): Promise<ProjectHeader[]>;
  get(id: string): Promise<Project | null>;
  /** Record corrente validato con lo schema completo: niente ricalcolo all'apertura. */
  getStored(id: string): Promise<Project | null>;
  /** Chiude l'archivio locale e cancella il database di questo repository. */
  deleteLocalDatabase(): Promise<void>;
  /** sIs: il progetto è già il dato validato e non va ripreparato (import). */
  save(project: Project, options?: { asIs?: boolean }): Promise<void>;
  delete(id: string): Promise<void>;
  previous(id: string): Promise<Project | null>;
  lastActiveId(): Promise<string | null>;
  setActiveId(id: string): Promise<void>;
}
// Un IndexedDB bloccato (altra scheda in stallo, browser incastrato) non deve
// lasciare l'app in attesa per sempre: scade e mostra un errore azionabile.
const DB_TIMEOUT_MS = 10_000;
const withTimeout = <T>(work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            "Archivio locale non risponde. Chiudere le altre schede di Auris o riavviare il browser, poi riprovare.",
          ),
        ),
      DB_TIMEOUT_MS,
    );
  });
  return Promise.race([work, expired]).finally(() => clearTimeout(timer));
};
const request = <T>(req: IDBRequest<T>): Promise<T> =>
  withTimeout(
    new Promise<T>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error("Archivio locale non accessibile."));
    }),
  );
const completed = (tx: IDBTransaction) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<void>((resolve, reject) => {
    timer = setTimeout(() => {
      // La scrittura non è arrivata a termine: la si annulla, così il
      // salvataggio successivo non trova una revisione fantasma.
      try {
        tx.abort();
      } catch {
        /* Transazione già conclusa: niente da annullare. */
      }
      reject(
        new Error(
          "Salvataggio locale non risponde. Esportare il progetto e riprovare.",
        ),
      );
    }, DB_TIMEOUT_MS);
    tx.oncomplete = () => {
      clearTimeout(timer);
      resolve();
    };
    tx.onabort = tx.onerror = () => {
      clearTimeout(timer);
      reject(
        new Error(
          "Salvataggio locale fallito. Esportare il progetto e controllare lo spazio disponibile.",
        ),
      );
    };
  });
};
export class IndexedDbProjectRepository implements ProjectRepository {
  private connection: Promise<IDBDatabase> | null = null;
  private headersConnection: Promise<IDBDatabase> | null = null;
  private versions = new Map<string, SavedVersion>();
  constructor(private readonly databaseName = "staiano-hvac-v1") {}
  private openDatabase(
    name: string,
    stores: string[],
    invalidate: () => void,
  ): Promise<IDBDatabase> {
    const connection = new Promise<IDBDatabase>((resolve, reject) => {
      let timedOut = false;
      let settled = false;
      const timer = setTimeout(() => {
        timedOut = true;
        reject(
          new Error(
            "Archivio locale non risponde. Chiudere le altre schede di Auris o riavviare il browser, poi riprovare.",
          ),
        );
      }, DB_TIMEOUT_MS);
      const fail = (error: Error) => {
        settled = true;
        clearTimeout(timer);
        reject(error);
      };
      let req: IDBOpenDBRequest;
      try {
        req = indexedDB.open(name, 1);
      } catch {
        fail(
          new Error(
            "IndexedDB non disponibile. Usare export per salvare il progetto.",
          ),
        );
        return;
      }
      req.onupgradeneeded = () => {
        for (const store of stores) req.result.createObjectStore(store);
      };
      req.onsuccess = () => {
        clearTimeout(timer);
        // Arrivata dopo un errore o lo scadere del tempo: nessuno la userà.
        if (timedOut || settled) return req.result.close();
        req.result.onversionchange = () => {
          req.result.close();
          invalidate();
        };
        resolve(req.result);
      };
      req.onerror = () =>
        fail(
          new Error(
            "IndexedDB non disponibile. Usare export per salvare il progetto.",
          ),
        );
      req.onblocked = () =>
        fail(
          new Error(
            "Archivio bloccato da un'altra scheda. Chiudere le altre schede HVAC.",
          ),
        );
    });
    // Dopo un errore il prossimo tentativo riapre, invece di ripetere l'errore.
    void connection.catch(() => invalidate());
    return connection;
  }
  private db() {
    if (!this.connection) {
      const connection = this.openDatabase(
        this.databaseName,
        ["projects", "previous", "meta"],
        () => {
          if (this.connection === connection) this.connection = null;
        },
      );
      this.connection = connection;
    }
    return this.connection;
  }
  // Indice precedente mantenuto per le build già installate. Non viene usato
  // da questa versione, poiché un database separato non offre atomicità.
  private headersDb() {
    if (!this.headersConnection) {
      const connection = this.openDatabase(
        `${this.databaseName}-headers`,
        ["headers"],
        () => {
          if (this.headersConnection === connection)
            this.headersConnection = null;
        },
      );
      this.headersConnection = connection;
    }
    return this.headersConnection;
  }
  private async updateLegacyHeader(id: string, header?: ProjectHeader) {
    const db = await this.headersDb();
    const tx = db.transaction("headers", "readwrite");
    const done = completed(tx);
    if (header) tx.objectStore("headers").put(header, id);
    else tx.objectStore("headers").delete(id);
    await done;
  }
  /** Id dei progetti locali non leggibili nell'ultimo elenco (non vengono cancellati). */
  unreadable: string[] = [];
  /** Lettura e backfill sono serializzati con salvataggi e cancellazioni. */
  async listHeaders(): Promise<ProjectHeader[]> {
    const db = await this.db();
    const tx = db.transaction(["projects", "meta"], "readwrite");
    const done = completed(tx);
    const projects = tx.objectStore("projects");
    const meta = tx.objectStore("meta");
    const [ids, metaKeys, metaValues] = await Promise.all([
      request(projects.getAllKeys()),
      request(meta.getAllKeys()),
      request(meta.getAll()),
    ]);
    const values = new Map(
      metaKeys.map((key, index) => [String(key), metaValues[index]]),
    );
    const result: ProjectHeader[] = [];
    const missing: string[] = [];
    this.unreadable = [];
    for (const key of ids) {
      const id = String(key);
      const cached = values.get(`header:${id}`) as
        { header?: unknown; revision?: string | null } | undefined;
      const header = cached ? validHeader(cached.header) : null;
      const revision = values.get(`revision:${id}`) ?? null;
      if (header?.id === id && cached?.revision === revision)
        result.push(header);
      else missing.push(id);
    }
    const raws = await Promise.all(
      missing.map((id) => request(projects.get(id))),
    );
    raws.forEach((raw, index) => {
      const id = missing[index];
      const header = headerFromRecord(raw);
      if (!header || header.id !== id) {
        this.unreadable.push(id);
        return;
      }
      result.push(header);
      meta.put(
        { header, revision: values.get(`revision:${id}`) ?? null },
        `header:${id}`,
      );
    });
    await done;
    return result.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async list() {
    const db = await this.db();
    const raw = await request(
      db.transaction("projects").objectStore("projects").getAll(),
    );
    const settled = await Promise.allSettled(raw.map(readForList));
    this.unreadable = settled.flatMap((result, i) =>
      result.status === "rejected"
        ? [String((raw[i] as { id?: unknown })?.id ?? i)]
        : [],
    );
    const projects = settled.flatMap((result) =>
      result.status === "fulfilled" ? [result.value] : [],
    );
    return projects.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async get(id: string) {
    const db = await this.db();
    const tx = db.transaction(["projects", "meta"]);
    const [raw, revision] = await Promise.all([
      request(tx.objectStore("projects").get(id)),
      request(tx.objectStore("meta").get(`revision:${id}`)),
    ]);
    if (raw || !this.versions.has(id))
      this.versions.set(id, {
        revision: revision ?? null,
        updatedAt: raw?.updatedAt ?? null,
      });
    // I percorsi memorizzati sono il dato: qui si apre e basta.
    return raw ? prepareProject(raw) : null;
  }
  /**
   * Apertura rapida: un record dello schema corrente è già ricalcolato al
   * salvataggio, ma viene ripassato dallo schema completo prima di finire
   * nello store. Serve al boot e all'elenco progetti, dove il ricalcolo
   * completo bloccherebbe la pagina per archivi grandi.
   */
  async getStored(id: string) {
    const db = await this.db();
    const tx = db.transaction(["projects", "meta"]);
    const [raw, revision] = await Promise.all([
      request(tx.objectStore("projects").get(id)),
      request(tx.objectStore("meta").get(`revision:${id}`)),
    ]);
    if (raw || !this.versions.has(id))
      this.versions.set(id, {
        revision: revision ?? null,
        updatedAt: raw?.updatedAt ?? null,
      });
    return raw ? await readStored(raw) : null;
  }
  async previous(id: string) {
    const db = await this.db();
    const raw = await request(
      db.transaction("previous").objectStore("previous").get(id),
    );
    return raw ? prepareProject(raw) : null;
  }
  async save(project: Project, options?: { asIs?: boolean }) {
    const expected = this.versions.get(project.id) ?? {
      revision: null,
      updatedAt: null,
    };
    const revision = crypto.randomUUID();
    let conflict = false;
    const p = options?.asIs ? project : await prepareProject(project);
    await this.updateLegacyHeader(p.id).catch(() => {});
    const db = await this.db(),
      tx = db.transaction(["projects", "previous", "meta"], "readwrite"),
      done = completed(tx);
    const store = tx.objectStore("projects"),
      req = store.get(p.id);
    req.onsuccess = () => {
      const old = req.result as Project | undefined;
      const version = tx.objectStore("meta").get(`revision:${p.id}`);
      version.onsuccess = () => {
        if (
          (version.result ?? null) !== expected.revision ||
          (old?.updatedAt ?? null) !== expected.updatedAt
        ) {
          conflict = true;
          tx.abort();
          return;
        }
        if (old && old.updatedAt !== p.updatedAt)
          tx.objectStore("previous").put(old, p.id);
        store.put(p, p.id);
        tx.objectStore("meta").put(revision, `revision:${p.id}`);
        tx.objectStore("meta").put(
          { header: projectHeader(p), revision },
          `header:${p.id}`,
        );
      };
    };
    try {
      await done;
    } catch (error) {
      if (conflict) throw new ProjectConflictError();
      throw error;
    }
    this.versions.set(p.id, { revision, updatedAt: p.updatedAt });
    await this.updateLegacyHeader(p.id, projectHeader(p)).catch(async () => {
      await this.updateLegacyHeader(p.id).catch(() => {});
    });
  }
  async delete(id: string) {
    const db = await this.db(),
      tx = db.transaction(["projects", "previous", "meta"], "readwrite"),
      done = completed(tx);
    tx.objectStore("projects").delete(id);
    tx.objectStore("previous").delete(id);
    tx.objectStore("meta").delete(`revision:${id}`);
    tx.objectStore("meta").delete(`header:${id}`);
    const req = tx.objectStore("meta").get("active");
    req.onsuccess = () => {
      if (req.result === id) tx.objectStore("meta").delete("active");
    };
    await done;
    await this.updateLegacyHeader(id).catch(() => {});
  }
  async lastActiveId() {
    const db = await this.db();
    return (
      ((await request(
        db.transaction("meta").objectStore("meta").get("active"),
      )) as string | undefined) ?? null
    );
  }
  async setActiveId(id: string) {
    const db = await this.db(),
      tx = db.transaction("meta", "readwrite"),
      done = completed(tx);
    tx.objectStore("meta").put(id, "active");
    await done;
  }
  /**
   * Cancella il database locale di questo repository (il logout lo chiama
   * sul repository dell'utente corrente). La connessione va chiusa prima,
   * altrimenti la cancellazione resta bloccata finche la scheda e aperta.
   */
  async deleteLocalDatabase() {
    if (this.connection) {
      try {
        (await this.connection).close();
      } catch {
        /* Connessione gia fallita o chiusa: la cancellazione prosegue. */
      }
      this.connection = null;
    }
    if (this.headersConnection) {
      try {
        (await this.headersConnection).close();
      } catch {
        /* Connessione non disponibile. */
      }
      this.headersConnection = null;
    }
    this.versions.clear();
    this.unreadable = [];
    if (typeof indexedDB === "undefined") return;
    await this.deleteDatabase(this.databaseName);
    await this.deleteDatabase(`${this.databaseName}-headers`);
  }
  private deleteDatabase(name: string) {
    return new Promise<void>((resolve) => {
      const done = () => resolve();
      const timer = setTimeout(done, 5_000);
      const finish = () => {
        clearTimeout(timer);
        done();
      };
      let req: IDBOpenDBRequest;
      try {
        req = indexedDB.deleteDatabase(name);
      } catch {
        finish();
        return;
      }
      req.onsuccess = finish;
      req.onerror = finish;
      // Un'altra scheda tiene il database aperto: non bloccare il logout.
      // La richiesta resta in coda e si completa quando l'altra scheda chiude.
      req.onblocked = finish;
    });
  }
}
