import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { IndexedDbProjectRepository } from "./repository";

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
