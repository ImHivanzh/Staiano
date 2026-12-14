import type { Project } from "@/schemas/project";
import { decodeProjectBufferWithVersion } from "@/services/project/parse";
import { loadProjectCatalogs } from "@/services/project/catalogs";
import {
  openProjectStaged,
  type ProjectOpenPhase,
} from "@/services/project/format";
import { frozenDuct, ductsNeedingRoute } from "@/domain/ducted/freeze-routes";
import { repairCollidingRoutes } from "@/domain/ducted/repair-routes";
import { healProposedPlenums } from "@/domain/ducted/attached-plenums";
import { healManualRoutes } from "@/domain/ducted/heal-routes";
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
  // Riparazione solo all'apertura, sui soli percorsi «calculated»: qui no.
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
        : // File di schema corrente: niente ricomputa, ma i plenum stale vanno
          // riallineati (heal + fit nel cavedio, inclusi nella stessa chiamata,
          // come nella catena a fasi dei file migrati) e i cappi manuali scartati.
          healManualRoutes(healProposedPlenums(project));
      // File vecchio (canali senza percorso): si congela QUI, fuori dal thread
      // della pagina, così il primo disegno non ricalcola nulla. I flessibili
      // congelati che si compenetrano (o che le quote attuali rendono
      // impossibili da curvare) si rifanno: solo i percorsi «calculated», mai
      // quelli tracciati dall'operatore. Costo una volta sola, all'apertura.
      const ids = ductsNeedingRoute(opened);
      const routed = ids.length ? withCalculatedRoutes(opened, ids) : opened;
      // La riparazione può durare secondi su un ventaglio fitto: ogni canale
      // prova a rimettere in carreggiata rinnova il watchdog dell'import.
      self.postMessage({ phase: "percorsi" });
      self.postMessage({
        project: repairCollidingRoutes(routed, () =>
          self.postMessage({ phase: "percorsi" }),
        ),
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
