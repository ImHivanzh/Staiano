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
};

// Una richiesta alla volta: il calcolo è pesante e la coda è corta (una passata
// per i canali legacy).
let queue: Promise<void> = Promise.resolve();

function send(
  project: Project,
  ids: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<Duct[] | null> {
  return new Promise<Duct[] | null>((resolve) => {
    const worker = new Worker("/workers/project.worker.js");
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (ducts: Duct[] | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      resolve(ducts);
    };
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(null), IDLE_MS);
    };
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const data = event.data;
      // Ogni messaggio, fase o progresso che sia, è un segno di vita.
      alive();
      if (data.error) return finish(null);
      if (data.progress) {
        onProgress?.(data.progress.done, data.progress.total);
        return;
      }
      if (data.ducts) finish(data.ducts);
    };
    worker.onerror = () => finish(null);
    alive();
    worker.postMessage({ kind: "percorsi", project, ids });
  });
}

/**
 * Congela fuori dal thread della pagina i percorsi dei soli canali indicati.
 * `null` in caso di errore: il chiamante non deve rompersi per un calcolo perso.
 */
export async function calculateRoutesOffThread(
  project: Project,
  ids: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<Duct[] | null> {
  if (typeof Worker === "undefined") {
    try {
      // Nessuna riparazione: il percorso memorizzato non si riscrive.
      const ducts = freezeComputedRoutes(project, ids).ducts ?? [];
      onProgress?.(ids.length, ids.length);
      return ducts;
    } catch {
      return null;
    }
  }
  const run = queue.then(() => send(project, ids, onProgress));
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run.catch(() => null);
}
