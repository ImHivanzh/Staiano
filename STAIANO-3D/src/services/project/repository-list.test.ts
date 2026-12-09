import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import {
  IndexedDbProjectRepository,
  projectHeader,
  type ProjectHeader,
} from "./repository";

function openRaw(name: string, version?: number) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(name, version);
    open.onupgradeneeded = () => {
      const stores = name.endsWith("-headers")
        ? ["headers"]
        : ["projects", "previous", "meta"];
      for (const store of stores)
        if (!open.result.objectStoreNames.contains(store))
          open.result.createObjectStore(store);
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
function rawGet<T>(db: IDBDatabase, store: string, key: string) {
  return new Promise<T | undefined>((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}
function rawPut(db: IDBDatabase, store: string, value: unknown, key: string) {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("una richiesta IndexedDB bloccata scade invece di lasciare l'app in attesa", async () => {
  vi.useFakeTimers();
  const responder = () => ({}) as IDBRequest;
  const db = {
    transaction: () => ({ objectStore: () => ({ getAll: responder }) }),
  } as unknown as IDBDatabase;
  vi.spyOn(indexedDB, "open").mockImplementation(() => {
    const req = {} as {
      result?: IDBDatabase;
      onsuccess?: () => void;
      onupgradeneeded?: () => void;
    };
    queueMicrotask(() => {
      req.result = db;
      req.onsuccess?.();
    });
    return req as unknown as IDBOpenDBRequest;
  });
  const repository = new IndexedDbProjectRepository(
    `stallo-${crypto.randomUUID()}`,
  );
  const pending = repository.list();
  const failure = expect(pending).rejects.toThrow(
    "Archivio locale non risponde",
  );
  await vi.advanceTimersByTimeAsync(10_000);
  await failure;
});

it("la connessione che arriva dopo il timeout viene chiusa e il tentativo successivo funziona", async () => {
  vi.useFakeTimers();
  const database = `stallo-ritenta-${crypto.randomUUID()}`;
  const original = indexedDB.open.bind(indexedDB);
  let calls = 0;
  let closes = 0;
  vi.spyOn(indexedDB, "open").mockImplementation(((
    name: string,
    version?: number,
  ) => {
    calls += 1;
    if (calls > 1) return original(name, version);
    const req = {} as {
      result?: { close: () => void };
      onsuccess?: () => void;
      onupgradeneeded?: () => void;
      onerror?: () => void;
      onblocked?: () => void;
    };
    setTimeout(() => {
      req.result = {
        close: () => {
          closes += 1;
        },
      };
      req.onsuccess?.();
    }, 12_000);
    return req as unknown as IDBOpenDBRequest;
  }) as typeof indexedDB.open);
  const repository = new IndexedDbProjectRepository(database);
  const pending = repository.list();
  const failure = expect(pending).rejects.toThrow(
    "Archivio locale non risponde",
  );
  await vi.advanceTimersByTimeAsync(20_000);
  await failure;
  expect(closes).toBe(1);
  vi.useRealTimers();
  expect(await repository.list()).toEqual([]);
});

it("un progetto illeggibile non nasconde gli altri nell'elenco", async () => {
  const name = `list-${crypto.randomUUID()}`;
  const repository = new IndexedDbProjectRepository(name);
  const good = createProject("Buono");
  await repository.save(good);
  // Scrive direttamente un record non valido accanto a quello buono.
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("projects", "readwrite");
    tx.objectStore("projects").put({ id: "rotto", name: 3 }, "rotto");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  const list = await repository.list();
  expect(list.map((p) => p.id)).toEqual([good.id]);
  expect(repository.unreadable).toEqual(["rotto"]);
});

it("l'elenco non normalizza i progetti correnti: niente Zod né ricalcolo", async () => {
  const name = `list-leggera-${crypto.randomUUID()}`;
  const repository = new IndexedDbProjectRepository(name);
  const good = createProject("Buono");
  await repository.save(good);
  // Intestazione valida ma corpo che lo schema completo rifiuta: con
  // prepareProject finirebbe in `unreadable`, nell'elenco leggero no.
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("projects", "readwrite");
    tx.objectStore("projects").put(
      {
        ...good,
        id: "corpo-guasto",
        name: "Corpo guasto",
        rooms: [{ id: 1 }],
      },
      "corpo-guasto",
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  const list = await repository.list();
  expect(list.map((p) => p.name).sort()).toEqual(["Buono", "Corpo guasto"]);
  expect(repository.unreadable).toEqual([]);
});

it("l'elenco resta leggero ma l'apertura normalizza il progetto", async () => {
  const name = `list-apertura-${crypto.randomUUID()}`;
  const repository = new IndexedDbProjectRepository(name);
  const base = createProject("Casa");
  const saved = addRectangle(base, base.floors[0].id, {
    width: 5,
    length: 4,
    height: 2.7,
    name: "Camera",
  });
  await repository.save(saved);
  // Record salvato col calcolo azzerato: solo il percorso di apertura lo rifà.
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("projects", "readwrite");
    tx.objectStore("projects").put(
      {
        ...saved,
        rooms: saved.rooms.map((room) => ({
          ...room,
          designLoadW: 0,
          netAreaM2: 0,
        })),
      },
      saved.id,
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  const listed = (await repository.list()).find((p) => p.id === saved.id);
  expect(listed?.rooms[0].designLoadW).toBe(0);
  const opened = await repository.get(saved.id);
  expect(opened?.rooms[0].designLoadW).toBeGreaterThan(0);
  expect(opened?.rooms[0].netAreaM2).toBeGreaterThan(0);
  expect(opened?.walls).toHaveLength(saved.walls.length);
  expect(opened?.floors).toHaveLength(saved.floors.length);
  // Apertura rapida: il record corrente si restituisce com'è, senza ricalcolo.
  const stored = await repository.getStored(saved.id);
  expect(stored?.rooms[0].designLoadW).toBe(0);
  expect(stored?.rooms[0].netAreaM2).toBe(0);
  expect(stored?.walls).toHaveLength(saved.walls.length);
});

it("l'apertura rapida rifiuta un record corrente con corpo non valido", async () => {
  const name = `stored-guasto-${crypto.randomUUID()}`;
  const repository = new IndexedDbProjectRepository(name);
  const good = createProject("Buono");
  await repository.save(good);
  // Intestazione valida ma corpo che lo schema completo rifiuta: l'elenco
  // leggero lo mostra, l'apertura rapida no.
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("projects", "readwrite");
    tx.objectStore("projects").put(
      {
        ...good,
        rooms: [{ id: 1 }],
      },
      good.id,
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  await expect(repository.getStored(good.id)).rejects.toThrow(
    "Progetto non valido",
  );
});

it("header in DB separato: save scrive, delete rimuove, legacy v1 fa backfill", async () => {
  const name = `header-${crypto.randomUUID()}`;
  // DB principale legacy v1: record scritto a mano, nessun DB header.
  const legacy = createProject("Legacy");
  const legacyDb = await openRaw(name, 1);
  await rawPut(legacyDb, "projects", legacy, legacy.id);
  legacyDb.close();
  const repository = new IndexedDbProjectRepository(name);
  const headers = await repository.listHeaders();
  expect(headers).toEqual([projectHeader(legacy)]);
  // Il backfill ha persistito l'header nel DB separato.
  const headersDb = await openRaw(`${name}-headers`);
  expect(await rawGet<ProjectHeader>(headersDb, "headers", legacy.id)).toEqual(
    projectHeader(legacy),
  );
  headersDb.close();
  // Save scrive l'header accanto al record completo.
  const fresh = createProject("Nuovo");
  await repository.save(fresh);
  const headersDb2 = await openRaw(`${name}-headers`);
  expect(
    await rawGet<ProjectHeader>(headersDb2, "headers", fresh.id),
  ).toMatchObject({ id: fresh.id, name: "Nuovo", code: fresh.code });
  headersDb2.close();
  expect((await repository.listHeaders()).map((h) => h.id)).toContain(
    fresh.id,
  );
  // Delete rimuove anche l'header.
  await repository.delete(fresh.id);
  const headersDb3 = await openRaw(`${name}-headers`);
  expect(
    await rawGet<ProjectHeader>(headersDb3, "headers", fresh.id),
  ).toBeUndefined();
  headersDb3.close();
  expect((await repository.listHeaders()).map((h) => h.id)).not.toContain(
    fresh.id,
  );
});

it("crash tra commit del record e writeHeader: nessun header stale, la lista fa backfill", async () => {
  const name = `header-crash-${crypto.randomUUID()}`;
  const repository = new IndexedDbProjectRepository(name);
  const project = createProject("Nome Vecchio");
  await repository.save(project);
  const headersDb = await openRaw(`${name}-headers`);
  expect(
    await rawGet<ProjectHeader>(headersDb, "headers", project.id),
  ).toMatchObject({ name: "Nome Vecchio" });
  headersDb.close();
  // Crash simulato: la scrittura del nuovo header non arriva mai (resta in
  // sospeso) mentre il record è già committato.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  (
    repository as unknown as { writeHeader: (h: ProjectHeader) => Promise<void> }
  ).writeHeader = () => gate;
  const renamed = {
    ...project,
    name: "Nome Nuovo",
    updatedAt: new Date(Date.now() + 1000).toISOString(),
  };
  const saving = repository.save(renamed);
  const db = await openRaw(name);
  try {
    await vi.waitFor(async () => {
      const raw = await rawGet<{ name: string }>(db, "projects", project.id);
      expect(raw?.name).toBe("Nome Nuovo");
    });
    // A record committato e header nuovo mai scritto, quello vecchio è già
    // stato cancellato prima della transazione: niente header stale.
    const crashedHeadersDb = await openRaw(`${name}-headers`);
    expect(
      await rawGet<ProjectHeader>(crashedHeadersDb, "headers", project.id),
    ).toBeUndefined();
    crashedHeadersDb.close();
  } finally {
    db.close();
    release();
  }
  await saving;
  // La lista rifà backfill dal record committato.
  expect(await repository.listHeaders()).toEqual([
    expect.objectContaining({ id: project.id, name: "Nome Nuovo" }),
  ]);
});

it("deleteLocalDatabase cancella anche il DB degli header (logout)", async () => {
  const name = `header-logout-${crypto.randomUUID()}`;
  const repository = new IndexedDbProjectRepository(name);
  const project = createProject("Da cancellare");
  await repository.save(project);
  await repository.deleteLocalDatabase();
  expect(await repository.listHeaders()).toEqual([]);
  const headersDb = await openRaw(`${name}-headers`);
  expect(
    await rawGet<ProjectHeader>(headersDb, "headers", project.id),
  ).toBeUndefined();
  headersDb.close();
});
