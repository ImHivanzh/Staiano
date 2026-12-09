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

it("intestazioni atomiche: backfill legacy, salvataggio e cancellazione", async () => {
  const name = `header-${crypto.randomUUID()}`;
  const legacy = createProject("Legacy");
  const db = await openRaw(name, 1);
  await rawPut(db, "projects", legacy, legacy.id);
  const repository = new IndexedDbProjectRepository(name);
  expect(await repository.listHeaders()).toEqual([projectHeader(legacy)]);
  expect(await rawGet(db, "meta", `header:${legacy.id}`)).toEqual({
    header: projectHeader(legacy),
    revision: null,
  });
  const fresh = createProject("Nuovo");
  await repository.save(fresh);
  expect(await rawGet(db, "meta", `header:${fresh.id}`)).toMatchObject({
    header: { id: fresh.id, name: "Nuovo" },
    revision: expect.any(String),
  });
  await repository.delete(fresh.id);
  expect(await rawGet(db, "meta", `header:${fresh.id}`)).toBeUndefined();
  db.close();
});

it("mantiene l'indice separato usato dalle vecchie build", async () => {
  const name = `header-compat-${crypto.randomUUID()}`;
  const repository = new IndexedDbProjectRepository(name);
  const project = createProject("Prima");
  await repository.save(project);
  const legacyDb = await openRaw(`${name}-headers`);
  expect(await rawGet(legacyDb, "headers", project.id)).toMatchObject({
    name: "Prima",
  });
  await repository.save({ ...project, name: "Dopo" });
  expect(await rawGet(legacyDb, "headers", project.id)).toMatchObject({
    name: "Dopo",
  });
  await repository.delete(project.id);
  expect(await rawGet(legacyDb, "headers", project.id)).toBeUndefined();
  legacyDb.close();
});

it("lettura concorrente e salvataggio non lasciano intestazioni obsolete", async () => {
  const name = `header-race-${crypto.randomUUID()}`;
  const writer = new IndexedDbProjectRepository(name);
  const reader = new IndexedDbProjectRepository(name);
  const project = createProject("Prima");
  await writer.save(project);
  const db = await openRaw(name);
  // Simula un archivio preesistente privo di intestazione e un'interleaving
  // fra backfill e salvataggio di un'altra scheda.
  const tx = db.transaction("meta", "readwrite");
  tx.objectStore("meta").delete(`header:${project.id}`);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const renamed = {
    ...project,
    name: "Dopo",
    updatedAt: new Date(Date.now() + 1000).toISOString(),
  };
  await Promise.all([reader.listHeaders(), writer.save(renamed)]);
  expect(await reader.listHeaders()).toEqual([
    expect.objectContaining({ id: project.id, name: "Dopo" }),
  ]);
  db.close();
});

it("una vecchia versione che cambia revisione invalida l'intestazione", async () => {
  const name = `header-old-writer-${crypto.randomUUID()}`;
  const repository = new IndexedDbProjectRepository(name);
  const project = createProject("Prima");
  await repository.save(project);
  const db = await openRaw(name);
  const tx = db.transaction(["projects", "meta"], "readwrite");
  tx.objectStore("projects").put({ ...project, name: "Dopo" }, project.id);
  tx.objectStore("meta").put(crypto.randomUUID(), `revision:${project.id}`);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  expect(await repository.listHeaders()).toEqual([
    expect.objectContaining({ id: project.id, name: "Dopo" }),
  ]);
  db.close();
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
