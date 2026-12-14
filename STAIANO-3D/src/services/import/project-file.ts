import { projectSchema, type Project } from "@/schemas/project";
import {
  MAX_PROJECT_BYTES,
  openProjectStaged,
} from "@/services/project/format";
import { ductsNeedingRoute, frozenDuct } from "@/domain/ducted/freeze-routes";
import { healProposedPlenums } from "@/domain/ducted/attached-plenums";
import { healManualRoutes } from "@/domain/ducted/heal-routes";
import { repairCollidingRoutes } from "@/domain/ducted/repair-routes";
import { loadProjectCatalogs } from "@/services/project/catalogs";
import { decodeProjectBufferWithVersion } from "@/services/project/parse";

/**
 * L'import è solo lettura: decodifica, migrazione, validazione e cataloghi.
 * Un file che avanza non scade mai: il watchdog misura il silenzio del worker,
 * non la durata totale.
 */
const IDLE_MS = 120000;
const IDLE_ERROR =
  "Importazione interrotta: il lettore non risponde da due minuti.";

/** Un progetto importato è sempre permanente, anche se esportato da uno temporaneo. */
export async function importProjectFile(
  file: File,
  onPhase?: (phase: string) => void,
): Promise<Project> {
  const project = await readProjectFile(file, onPhase);
  delete project.temporary;
  return project;
}
async function readProjectFile(
  file: File,
  onPhase?: (phase: string) => void,
): Promise<Project> {
  if (!file.name.toLowerCase().endsWith(".hvacproj"))
    throw new Error("Selezionare un file .hvacproj.");
  if (file.size > MAX_PROJECT_BYTES)
    throw new Error("Progetto troppo grande. Limite 128 MB.");
  if (
    file.type &&
    !["application/json", "application/octet-stream", "text/plain"].includes(
      file.type,
    )
  )
    throw new Error("Tipo file progetto non valido.");
  const buffer = await file.arrayBuffer();
  const project =
    typeof Worker === "undefined"
      ? await readInPlace(buffer)
      : await readInWorker(buffer, onPhase);
  await loadProjectCatalogs(project);
  return project;
}
/** Senza worker: stesso esito, ma tutto sincrono (percorso solo per contesti senza Web Worker). */
async function readInPlace(buffer: ArrayBuffer): Promise<Project> {
  const { project, migrated } = decodeProjectBufferWithVersion(buffer);
  // Come nel worker: i cataloghi storici si precaricano prima dell'heal e
  // del congelamento, altrimenti il calcolo fallisce sui file correnti che
  // citano revisioni vecchie.
  await loadProjectCatalogs(project);
  const opened = migrated
    ? await openProjectStaged(project)
    : healManualRoutes(healProposedPlenums(project));
  const ids = ductsNeedingRoute(opened);
  const ducts = [...(opened.ducts ?? [])];
  for (const id of ids) {
    const index = ducts.findIndex((duct) => duct.id === id);
    if (index >= 0) {
      // Un canale che non si riesce a fissare non deve far cadere l'import.
      try {
        ducts[index] = frozenDuct(opened, ducts[index]);
      } catch {
        /* resta da calcolare: la validazione lo segnala */
      }
    }
  }
  // Come nel worker: i percorsi congelati che si compenetrano si rifanno,
  // quelli dell'operatore restano.
  return repairCollidingRoutes({ ...opened, ducts });
}
function readInWorker(
  buffer: ArrayBuffer,
  onPhase?: (phase: string) => void,
): Promise<Project> {
  return new Promise<Project>((resolve, reject) => {
    const worker = new Worker("/workers/project.worker.js");
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: Error, project?: Project) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Finito: il worker non serve più a nessuno.
      worker.terminate();
      if (error) reject(error);
      else resolve(project!);
    };
    // Ogni fase ricevuta azzera il silenzio ammesso.
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(new Error(IDLE_ERROR)), IDLE_MS);
    };
    worker.onmessage = (
      event: MessageEvent<{
        project?: Project;
        error?: string;
        phase?: string;
      }>,
    ) => {
      if (settled) return;
      alive();
      const data = event.data;
      if (data.phase) {
        onPhase?.(data.phase);
        return;
      }
      if (!data.project)
        return finish(new Error(data.error ?? "Importazione fallita."));
      try {
        // Worker ha già decodificato/migrato/aperto: qui solo safeParse leggero,
        // niente seconda migrazione né refresh sul main thread.
        const parsed = projectSchema.safeParse(data.project);
        if (!parsed.success)
          throw new Error(
            `Progetto non valido: ${parsed.error.issues[0]?.message ?? "schema errato"}.`,
          );
        finish(undefined, parsed.data);
      } catch (error) {
        finish(
          error instanceof Error ? error : new Error("Importazione fallita."),
        );
      }
    };
    worker.onerror = () =>
      finish(new Error("Non è stato possibile analizzare il progetto."));
    alive();
    worker.postMessage({ buffer }, [buffer]);
  });
}
