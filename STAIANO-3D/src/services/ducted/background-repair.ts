import type { Project } from "@/schemas/project";

// Un solo giro alla volta: un import nuovo rende inutile quello precedente.
let worker: Worker | null = null;

/**
 * Riparazione percorsi su un thread proprio, senza limite di tempo: la pagina
 * resta usabile. `done` riceve null se il calcolo fallisce.
 */
export function repairInBackground(
  project: Project,
  done: (repaired: Project | null, warnings?: string[]) => void,
  kind: "ripara" | "negozia" = "ripara",
) {
  worker?.terminate();
  worker = null;
  if (typeof Worker === "undefined") return done(null);
  const current = new Worker("/workers/project.worker.js");
  worker = current;
  const finish = (repaired: Project | null, warnings?: string[]) => {
    current.terminate();
    if (worker !== current) return;
    worker = null;
    done(repaired, warnings);
  };
  current.onmessage = (
    event: MessageEvent<{ kind?: string; project?: Project; warnings?: string[]; error?: string }>,
  ) => {
    if (event.data.error) return finish(null);
    if (["riparazione", "negoziato"].includes(event.data.kind ?? "") && event.data.project)
      finish(event.data.project, event.data.warnings);
  };
  current.onerror = () => finish(null);
  current.postMessage({ kind, project });
}
