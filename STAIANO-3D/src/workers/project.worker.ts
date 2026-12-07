import type { Project } from "@/schemas/project";
import { decodeProjectBufferWithVersion } from "@/services/project/parse";
import { loadProjectCatalogs } from "@/services/project/catalogs";
import {
  openProjectStaged,
  type ProjectOpenPhase,
} from "@/services/project/format";
import { frozenDuct, ductsNeedingRoute } from "@/domain/ducted/freeze-routes";
import { fitPlenumsToCasings } from "@/domain/ducted/attached-plenums";
import { validateProject, type Check } from "@/domain/validation";
export type ProjectWorkerPhase = "lettura" | ProjectOpenPhase | "percorsi";
/** Apertura del file, calcolo dei percorsi indicati, oppure controlli del progetto. */
type Request =
  | { buffer: ArrayBuffer }
  | { kind: "percorsi"; project: Project; ids: string[] }
  | { kind: "controlli"; project: Project };
/** Un canale alla volta, così il chiamante vede l'avanzamento. */
function withCalculatedRoutes(project: Project, ids: string[]): Project {
  const ducts = [...(project.ducts ?? [])];
  let done = 0;
  for (const id of ids) {
    const index = ducts.findIndex((duct) => duct.id === id);
    if (index >= 0) {
      // Un canale che non si riesce a fissare (catalogo storico assente, curva
      // impossibile) non deve far cadere l'intero import.
      try {
        ducts[index] = frozenDuct(project, ducts[index]);
      } catch {
        /* resta da calcolare: la validazione lo segnala */
      }
    }
    self.postMessage({
      phase: "percorsi",
      progress: { done: ++done, total: ids.length },
    });
  }
  // Nessuna riparazione qui: il percorso memorizzato è un dato e non si riscrive.
  return { ...project, ducts };
}
self.onmessage = async (event: MessageEvent<Request>) => {
  const data = event.data;
  try {
    if ("buffer" in data) {
      self.postMessage({ phase: "lettura" });
      const { project, migrated } = decodeProjectBufferWithVersion(data.buffer);
      // Le revisioni storiche non sono incorporate: senza precaricarle il calcolo
      // dei plenum e dei percorsi fallirebbe anche sui file di schema corrente
      // che citano revisioni vecchie.
      await loadProjectCatalogs(project);
      const opened = migrated
        ? await openProjectStaged(project, (phase: ProjectOpenPhase) =>
            self.postMessage({ phase }),
          )
        : // File di schema corrente: niente ricomputa, ma il plenum in cavedio
          // va riallineato alla posa del cavedio (file salvati prima).
          fitPlenumsToCasings(project);
      // File vecchio (canali senza percorso): si congela QUI, fuori dal thread
      // della pagina, così il primo disegno non ricalcola nulla.
      const ids = ductsNeedingRoute(opened);
      self.postMessage({
        project: ids.length ? withCalculatedRoutes(opened, ids) : opened,
      });
      return;
    }
    await loadProjectCatalogs(data.project);
    if (data.kind === "controlli") {
      const checks: Check[] = validateProject(data.project);
      self.postMessage({ kind: "controlli", checks });
      return;
    }
    self.postMessage({
      kind: "percorsi",
      ducts: withCalculatedRoutes(data.project, data.ids).ducts ?? [],
    });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : "Importazione progetto fallita.",
    });
  }
};
