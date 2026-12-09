import { CURRENT_SCHEMA_VERSION, type Project } from "@/schemas/project";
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
  if (p?.schemaVersion === CURRENT_SCHEMA_VERSION) return parseProject(raw);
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
/**
 * Intestazione leggera per gli elenchi: niente corpo del progetto. Vive in
 * un database IndexedDB SEPARATO (`<nomeDB>-headers`, v1) invece che in uno
 * store del database principale: nessun bump di versione sul DB progetti,
 * quindi una build vecchia (che apre v1) continua a leggere i progetti
 * locali dopo un rollback, e una v1 legacy si apre senza migrazione
 * (backfill al primo `listHeaders`). Prezzo: header e record non sono in
 * un'unica transazione — l'header esistente si cancella PRIMA della
 * transazione del record e il nuovo si scrive dopo: un crash in mezzo lascia
 * l'header assente e la prossima lista rifà backfill dal record, mai stale.
 */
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
    schemaVersion:
      typeof p.schemaVersion === "number" ? p.schemaVersion : 0,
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
  /** Sole intestazioni (DB separato): per elenchi e metadati, senza corpi. */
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
            "Archivio locale non risponde. Chiudere le altre schede di Aurum o riavviare il browser, poi riprovare.",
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
            "Archivio locale non risponde. Chiudere le altre schede di Aurum o riavviare il browser, poi riprovare.",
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
      let connection!: Promise<IDBDatabase>;
      connection = this.openDatabase(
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
  private headersDb() {
    if (!this.headersConnection) {
      let connection!: Promise<IDBDatabase>;
      connection = this.openDatabase(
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
  private async readHeaders(): Promise<Map<string, ProjectHeader>> {
    const db = await this.headersDb();
    const raw = await request(
      db.transaction("headers").objectStore("headers").getAll(),
    );
    const headers = new Map<string, ProjectHeader>();
    for (const item of raw) {
      const header = validHeader(item);
      if (header) headers.set(header.id, header);
    }
    return headers;
  }
  private async writeHeader(header: ProjectHeader) {
    const db = await this.headersDb(),
      tx = db.transaction("headers", "readwrite"),
      done = completed(tx);
    tx.objectStore("headers").put(header, header.id);
    await done;
  }
  private async deleteHeader(id: string) {
    const db = await this.headersDb(),
      tx = db.transaction("headers", "readwrite"),
      done = completed(tx);
    tx.objectStore("headers").delete(id);
    await done;
  }
  /** Scrive gli header mancanti o superati; un fallimento non rompe l'elenco. */
  private async syncHeaders(headers: ProjectHeader[]) {
    try {
      const existing = await this.readHeaders();
      const stale = headers.filter((header) => {
        const current = existing.get(header.id);
        return (
          !current ||
          current.updatedAt !== header.updatedAt ||
          current.name !== header.name ||
          current.code !== header.code ||
          current.temporary !== header.temporary ||
          current.roomCount !== header.roomCount ||
          current.floorCount !== header.floorCount
        );
      });
      if (!stale.length) return;
      const db = await this.headersDb(),
        tx = db.transaction("headers", "readwrite"),
        done = completed(tx),
        store = tx.objectStore("headers");
      for (const header of stale) store.put(header, header.id);
      await done;
    } catch {
      /* Backfill riprovato alla prossima lista: l'elenco resta utilizzabile. */
    }
  }
  /** Id dei progetti locali non leggibili nell'ultimo elenco (non vengono cancellati). */
  unreadable: string[] = [];
  /**
   * Elenco leggero dal DB header separato. Gli id presenti solo nei records
   * (archivio legacy o header perso) vengono riletti una volta e ricavati
   * come header persistiti (backfill); gli header orfani vengono rimossi.
   * I record senza campi essenziali finiscono in `unreadable`, come in `list()`.
   */
  async listHeaders(): Promise<ProjectHeader[]> {
    const db = await this.db();
    const [keys, stored] = await Promise.all([
      request(db.transaction("projects").objectStore("projects").getAllKeys()),
      this.readHeaders(),
    ]);
    const ids = keys.map((key) => String(key));
    const idSet = new Set(ids);
    const result: ProjectHeader[] = [];
    const missing: string[] = [];
    this.unreadable = [];
    for (const id of ids) {
      const header = stored.get(id);
      if (header) result.push(header);
      else missing.push(id);
    }
    if (missing.length) {
      const tx = db.transaction("projects"),
        raws = await Promise.all(
          missing.map((id) => request(tx.objectStore("projects").get(id))),
        );
      const backfilled: ProjectHeader[] = [];
      raws.forEach((raw, i) => {
        const header = headerFromRecord(raw);
        if (header) {
          result.push(header);
          backfilled.push(header);
        } else this.unreadable.push(missing[i]);
      });
      await this.syncHeaders(backfilled);
    }
    const orphans = [...stored.keys()].filter((id) => !idSet.has(id));
    if (orphans.length) {
      try {
        const headersDb = await this.headersDb(),
          tx = headersDb.transaction("headers", "readwrite"),
          done = completed(tx),
          store = tx.objectStore("headers");
        for (const id of orphans) store.delete(id);
        await done;
      } catch {
        /* Orfani ignorati in lettura: ripuliti alla prossima lista. */
      }
    }
    return result.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  // `list()` resta per compatibilità (contratto `Project[]`): legge i corpi
  // completi, ma intanto riallinea gli header (backfill legacy). I
  // consumatori migrati a `listHeaders()` non passano più di qui.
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
    const projects = settled.flatMap((result) =>
      result.status === "fulfilled" ? [result.value] : [],
    );
    await this.syncHeaders(projects.map(projectHeader));
    return projects.toSorted((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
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
    // Header cancellato prima della transazione del record: se il processo
    // muore tra commit del record e scrittura del nuovo header, in lista
    // resta il backfill dal record invece dell'header vecchio.
    await this.deleteHeader(p.id).catch(() => {});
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
      };
    };
    try {
      await done;
    } catch (error) {
      if (conflict) throw new ProjectConflictError();
      throw error;
    }
    this.versions.set(p.id, { revision, updatedAt: p.updatedAt });
    // Header dopo il salvataggio riuscito (DB separato, niente transazione
    // unica): se la scrittura fallisce, si cancella l'eventuale header
    // vecchio così la prossima lista fa backfill invece di mostrare dati stantii.
    await this.writeHeader(projectHeader(p)).catch(async () => {
      await this.deleteHeader(p.id).catch(() => {});
    });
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
    // Un header rimasto orfano verrebbe comunque ignorato da listHeaders.
    await this.deleteHeader(id).catch(() => {});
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
        /* Come sopra: anche il DB header va chiuso prima della delete. */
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
