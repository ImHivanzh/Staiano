import { CURRENT_SCHEMA_VERSION, type Project } from "@/schemas/project";
import { prepareProject } from "./format";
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
export class ProjectConflictError extends Error {
  constructor() {
    super(
      "Il progetto è stato modificato o eliminato in un’altra scheda. Salva una copia delle tue modifiche oppure carica la versione nell’archivio.",
    );
    this.name = "ProjectConflictError";
  }
}
type SavedVersion = { revision: string | null; updatedAt: string | null };
export interface ProjectRepository {
  list(): Promise<Project[]>;
  get(id: string): Promise<Project | null>;
  /** Record corrente già valido: niente ricalcolo completo all'apertura. */
  getStored(id: string): Promise<Project | null>;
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
            "Archivio locale non risponde. Chiudere le altre schede di Staiano Home Vision o riavviare il browser, poi riprovare.",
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
  private versions = new Map<string, SavedVersion>();
  constructor(private readonly databaseName = "staiano-hvac-v1") {}
  private db() {
    if (!this.connection) {
      const connection = new Promise<IDBDatabase>((resolve, reject) => {
        let timedOut = false;
        let settled = false;
        const timer = setTimeout(() => {
          timedOut = true;
          reject(
            new Error(
              "Archivio locale non risponde. Chiudere le altre schede di Staiano Home Vision o riavviare il browser, poi riprovare.",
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
          req = indexedDB.open(this.databaseName, 1);
        } catch {
          fail(
            new Error(
              "IndexedDB non disponibile. Usare export per salvare il progetto.",
            ),
          );
          return;
        }
        req.onupgradeneeded = () => {
          for (const name of ["projects", "previous", "meta"])
            req.result.createObjectStore(name);
        };
        req.onsuccess = () => {
          clearTimeout(timer);
          // Arrivata dopo un errore o lo scadere del tempo: nessuno la userà.
          if (timedOut || settled) return req.result.close();
          req.result.onversionchange = () => {
            req.result.close();
            if (this.connection === connection) this.connection = null;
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
      this.connection = connection;
      // Dopo un errore il prossimo tentativo riapre, invece di ripetere l'errore.
      void connection.catch(() => {
        if (this.connection === connection) this.connection = null;
      });
    }
    return this.connection;
  }
  /** Id dei progetti locali non leggibili nell'ultimo elenco (non vengono cancellati). */
  unreadable: string[] = [];
  async list() {
    const db = await this.db();
    const raw = await request(
      db.transaction("projects").objectStore("projects").getAll(),
    );
    // Un progetto illeggibile non deve nascondere tutti gli altri.
    const settled = await Promise.allSettled(raw.map(readForList));
    this.unreadable = settled.flatMap((result, i) =>
      result.status === "rejected"
        ? [String((raw[i] as { id?: unknown })?.id ?? i)]
        : [],
    );
    return settled
      .flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : [],
      )
      .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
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
   * Apertura rapida: un record dello schema corrente è già valido e già
   * ricalcolato al salvataggio. Serve al boot e all'elenco progetti, dove il
   * ricalcolo completo bloccherebbe la pagina per archivi grandi.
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
    return raw ? await readForList(raw) : null;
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
    const p = options?.asIs ? project : await prepareProject(project),
      db = await this.db(),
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
      };
    };
    try {
      await done;
    } catch (error) {
      if (conflict) throw new ProjectConflictError();
      throw error;
    }
    this.versions.set(p.id, { revision, updatedAt: p.updatedAt });
  }
  async delete(id: string) {
    const db = await this.db(),
      tx = db.transaction(["projects", "previous", "meta"], "readwrite"),
      done = completed(tx);
    tx.objectStore("projects").delete(id);
    tx.objectStore("previous").delete(id);
    tx.objectStore("meta").delete(`revision:${id}`);
    const req = tx.objectStore("meta").get("active");
    req.onsuccess = () => {
      if (req.result === id) tx.objectStore("meta").delete("active");
    };
    await done;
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
}
