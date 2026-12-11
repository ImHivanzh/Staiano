import type { Duct, Project } from "@/schemas/project";
import { freezeComputedRoutes } from "@/domain/ducted/freeze-routes";

/** Silenzio massimo del worker: se non arriva progresso il calcolo è perso. */
const IDLE_MS = 120000;

type Reply = {
  kind?: "percorsi";
  ducts?: Duct[];
  error?: string;
  phase?: string;
  progress?: { done: number; total: number };
  requestId?: number;
};

// Una richiesta alla volta: il calcolo è pesante e la coda è corta (una passata
// per i canali legacy).
let queue: Promise<void> = Promise.resolve();

// Worker persistente: spawn/re-parse a ogni modifica erano il costo. Respawn
// solo su timeout idle (120s senza messaggi) o errore fatale (onerror).
let worker: Worker | null = null;
let workerCtor: typeof Worker | undefined;
let nextId = 1;
let pending: {
  id: number;
  resolve: (ducts: Duct[] | null) => void;
  onProgress?: (done: number, total: number) => void;
  timer: ReturnType<typeof setTimeout> | undefined;
} | null = null;

function killWorker() {
  if (!worker) return;
  worker.onmessage = null;
  worker.onerror = null;
  worker.terminate();
  worker = null;
  workerCtor = undefined;
}
function finish(ducts: Duct[] | null) {
  const current = pending;
  if (!current) return;
  pending = null;
  clearTimeout(current.timer);
  current.resolve(ducts);
}
function alive() {
  if (!pending) return;
  clearTimeout(pending.timer);
  pending.timer = setTimeout(() => {
    killWorker();
    finish(null);
  }, IDLE_MS);
}
function ensureWorker(): Worker | null {
  if (worker && workerCtor === Worker) return worker;
  killWorker();
  try {
    worker = new Worker("/workers/project.worker.js");
  } catch {
    worker = null;
    return null;
  }
  workerCtor = Worker;
  worker.onmessage = (event: MessageEvent<Reply>) => {
    if (!pending) return;
    const data = event.data;
    // Il worker storico non rimanda l'id nei progressi: accettiamo risposte
    // senza, scartando quelle di una richiesta non più corrente se l'id c'è.
    if (data.requestId !== undefined && data.requestId !== pending.id) return;
    // Ogni messaggio, fase o progresso che sia, è un segno di vita.
    alive();
    if (data.error) return finish(null);
    if (data.progress) {
      pending.onProgress?.(data.progress.done, data.progress.total);
      return;
    }
    if (data.ducts) finish(data.ducts);
  };
  worker.onerror = () => {
    killWorker();
    finish(null);
  };
  return worker;
}

function send(
  project: Project,
  ids: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<Duct[] | null> {
  return new Promise<Duct[] | null>((resolve) => {
    const current = ensureWorker();
    if (!current) return resolve(null);
    const id = nextId++;
    pending = { id, resolve, onProgress, timer: undefined };
    alive();
    try {
      current.postMessage({ kind: "percorsi", project, ids, requestId: id });
    } catch {
      killWorker();
      finish(null);
    }
  });
}

/**
 * Congela fuori dal thread della pagina i percorsi dei soli canali indicati.
 * Worker fallito: un ripiego sincrono sullo stesso input; `null` solo se
 * fallisce anche quello: il chiamante non deve rompersi per un calcolo perso.
 */
/** Calcolo sincrono sullo stesso progetto/ids: è il percorso senza Worker. */
function calculateInPlace(
  project: Project,
  ids: string[],
  onProgress?: (done: number, total: number) => void,
): Duct[] | null {
  try {
    // Nessuna riparazione: il percorso memorizzato non si riscrive.
    const ducts = freezeComputedRoutes(project, ids).ducts ?? [];
    onProgress?.(ids.length, ids.length);
    return ducts;
  } catch {
    return null;
  }
}

export async function calculateRoutesOffThread(
  project: Project,
  ids: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<Duct[] | null> {
  if (typeof Worker === "undefined") return calculateInPlace(project, ids, onProgress);
  const run = queue.then(async () => {
    const ducts = await send(project, ids, onProgress);
    // Worker presente ma fallito (errore, timeout idle, clone impossibile):
    // un solo ripiego sincrono sullo stesso input, mai un secondo giro worker.
    return ducts ?? calculateInPlace(project, ids, onProgress);
  });
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run.catch(() => null);
}
