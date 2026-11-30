import type { Project } from "@/schemas/project";
import { validateProject, type Check } from "@/domain/validation";

/** Silenzio massimo del worker: se non arriva risposta i controlli sono persi. */
const IDLE_MS = 120_000;

type Reply = {
  kind?: "controlli";
  checks?: Check[];
  error?: string;
};

// Una richiesta alla volta: i controlli percorrono tutti i flessibili.
let queue: Promise<void> = Promise.resolve();

function send(project: Project): Promise<Check[] | null> {
  return new Promise<Check[] | null>((resolve) => {
    const worker = new Worker("/workers/project.worker.js");
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (checks: Check[] | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      resolve(checks);
    };
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const data = event.data;
      if (data.error) return finish(null);
      if (data.checks) finish(data.checks);
    };
    worker.onerror = () => finish(null);
    timer = setTimeout(() => finish(null), IDLE_MS);
    worker.postMessage({ kind: "controlli", project });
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
