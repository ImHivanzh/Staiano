import type { Duct, Project } from "@/schemas/project";

// Un solo calcolo d'anteprima: una modifica nuova rende inutile la precedente,
// quindi il worker vecchio si ferma invece di mettersi in coda.
let current: { worker: Worker; cancel: () => void } | null = null;

/**
 * Percorsi di anteprima (router Rust) con i tubi in urto, su un worker proprio.
 * `null` se il calcolo è stato sostituito da uno più recente o è fallito.
 */
export function previewRoutes(
  project: Project,
  ids: string[],
  onQuick?: (ducts: Duct[]) => void,
): Promise<{ ducts: Duct[]; colliding: Set<string> } | null> {
  current?.cancel();
  if (typeof Worker === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const worker = new Worker("/workers/project.worker.js");
    const end = (value: { ducts: Duct[]; colliding: Set<string> } | null) => {
      worker.terminate();
      if (current?.worker === worker) current = null;
      resolve(value);
    };
    current = { worker, cancel: () => end(null) };
    worker.onmessage = (
      event: MessageEvent<{
        ducts?: Duct[];
        collisions?: string[];
        error?: string;
      }>,
    ) => {
      if (event.data.error) return end(null);
      if (event.data.ducts && !event.data.collisions && onQuick) {
        // Primo giro veloce: subito in pianta, poi parte quello completo con scambi e urti.
        onQuick(event.data.ducts);
        onQuick = undefined;
        worker.postMessage({ kind: "percorsi", project, ids, hits: true });
        return;
      }
      if (event.data.ducts)
        end({
          ducts: event.data.ducts,
          colliding: new Set(event.data.collisions ?? []),
        });
    };
    worker.onerror = () => end(null);
    worker.postMessage(onQuick ? { kind: "percorsi", project, ids, quick: true } : { kind: "percorsi", project, ids, hits: true });
  });
}

export const cancelPreviewRoutes = () => current?.cancel();
