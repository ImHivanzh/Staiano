import type { Project } from "@/schemas/project";
import { validateProject, type Check } from "@/domain/validation";

/** Silenzio massimo del worker: se non arriva risposta i controlli sono persi. */
const IDLE_MS = 120_000;

type Reply = {
  kind?: "controlli";
  checks?: Check[];
  error?: string;
  requestId?: number;
};

// Una richiesta alla volta: i controlli percorrono tutti i flessibili.
let queue: Promise<void> = Promise.resolve();

// Worker persistente: spawn/re-parse a ogni modifica erano il costo. Respawn
// solo su timeout o errore fatale del worker (onerror).
let worker: Worker | null = null;
let workerCtor: typeof Worker | undefined;
let nextId = 1;
let pending: {
  id: number;
  resolve: (checks: Check[] | null) => void;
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
function finish(checks: Check[] | null) {
  const current = pending;
  if (!current) return;
  pending = null;
  clearTimeout(current.timer);
  current.resolve(checks);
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
    // Il worker storico non rimanda l'id: accettiamo le risposte senza, ma
    // scartiamo quelle di una richiesta non più corrente se l'id c'è.
    if (data.requestId !== undefined && data.requestId !== pending.id) return;
    if (data.error) return finish(null);
    if (data.checks) finish(data.checks);
  };
  worker.onerror = () => {
    killWorker();
    finish(null);
  };
  return worker;
}

function send(project: Project): Promise<Check[] | null> {
  return new Promise<Check[] | null>((resolve) => {
    const current = ensureWorker();
    if (!current) return resolve(null);
    const id = nextId++;
    pending = {
      id,
      resolve,
      timer: setTimeout(() => {
        killWorker();
        finish(null);
      }, IDLE_MS),
    };
    try {
      current.postMessage({ kind: "controlli", project, requestId: id });
    } catch {
      killWorker();
      finish(null);
    }
  });
}

/** Controlli del progetto fuori dal thread della pagina: la rotazione non si blocca. */
export function validateProjectOffThread(
  project: Project,
): Promise<Check[] | null> {
  if (typeof Worker === "undefined") {
    try {
      return Promise.resolve(validateProject(project));
    } catch {
      return Promise.resolve(null);
    }
  }
  const run = queue.then(() => send(project));
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run.catch(() => null);
}
