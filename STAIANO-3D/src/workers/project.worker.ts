import type { Project } from "@/schemas/project";
import { decodeProjectBufferWithVersion } from "@/services/project/parse";
import { loadProjectCatalogs } from "@/services/project/catalogs";
import {
  openProjectStaged,
  type ProjectOpenPhase,
} from "@/services/project/format";
import { ductsNeedingRoute } from "@/domain/ducted/freeze-routes";
import { ductScenePaths, findDuctCollisions } from "@/domain/ducted/collisions";
import { routeStamp } from "@/domain/ducted/route-stamp";
import { healProposedPlenums } from "@/domain/ducted/attached-plenums";
import { healManualRoutes } from "@/domain/ducted/heal-routes";
import { negotiate, negotiateImports, type NegotiateWasm } from "@/domain/ducted/negotiate";
import { validateProject, type Check } from "@/domain/validation";
import { routerPool } from "@/workers/router-pool";
export type ProjectWorkerPhase = "lettura" | ProjectOpenPhase | "percorsi";
/** Apertura del file, calcolo dei percorsi indicati, oppure controlli del progetto. */
type Request =
  | { buffer: ArrayBuffer }
  | { kind: "percorsi"; project: Project; ids: string[]; hits?: boolean; quick?: boolean }
  | { kind: "controlli"; project: Project }
  | { kind: "ripara"; project: Project }
  | { kind: "negozia"; project: Project };
let module: Promise<NegotiateWasm> | null = null;

/**
 * Router Rust (`rust/src/negotiate.rs`) per tutti i percorsi calcolati: apertura,
 * canali nuovi, riparazione e ricalcolo completo. `only`: i soli canali da
 * rifare, gli altri restano dove sono e fanno da ostacolo. Durante il calcolo un
 * segno di vita ogni 5 s tiene vivo il watchdog di chi aspetta.
 */
async function rustRoutes(project: Project, only?: Set<string>, phase?: string, keepPlenums = false, quick = false) {
  module ??= WebAssembly.instantiateStreaming(fetch("/wasm/staiano_geometry.wasm"), negotiateImports).then(
    ({ instance }) => instance.exports as unknown as NegotiateWasm,
  );
  const wasm = await module;
  const total = only?.size ?? 0;
  const beat = phase ? setInterval(() => self.postMessage({ phase, progress: { done: 0, total } }), 5000) : undefined;
  // Varianti dei tubi in parallelo, un worker per core lasciandone uno alla pagina.
  // Al massimo 4: ognuno tiene la sua scena (150-180 MB) e il browser ha un tetto di memoria.
  const pool = routerPool(Math.min(4, Math.max(1, (navigator.hardwareConcurrency ?? 2) - 1)));
  try {
    const result = await negotiate(project, wasm, only, pool, keepPlenums, quick);
    if (phase) self.postMessage({ phase, progress: { done: total, total } });
    return result;
  } finally {
    clearInterval(beat);
    pool.close();
  }
}

/** Percorsi calcolati che si urtano: solo questi si rifanno, mai quelli dell'operatore. */
function collidingCalculated(project: Project) {
  const hits = findDuctCollisions(project, ductScenePaths(project));
  return new Set(
    (project.ducts ?? [])
      .filter((duct) => hits.has(duct.id) && !duct.locked && (duct.routing !== "manual" || duct.decisionOrigin === "calculated"))
      .map((duct) => duct.id),
  );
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
      const routed = ids.length ? (await rustRoutes(opened, new Set(ids), "percorsi")).project : opened;
      // La riparazione può durare secondi su un ventaglio fitto: ogni canale
      // prova a rimettere in carreggiata rinnova il watchdog dell'import.
      // La riparazione (minuti sui casi difficili) non fa aspettare
      // l'apertura: la pagina la chiede poi con "ripara".
      self.postMessage({ project: routed });
      return;
    }
    await loadProjectCatalogs(data.project);
    if (data.kind === "ripara") {
      const colliding = collidingCalculated(data.project);
      const repaired = colliding.size ? (await rustRoutes(data.project, colliding)).project : data.project;
      self.postMessage({ kind: "riparazione", project: { ...repaired, routeStamp: routeStamp(repaired) } });
      return;
    }
    if (data.kind === "negozia") {
      self.postMessage({ kind: "negoziato", ...(await rustRoutes(data.project)) });
      return;
    }
    if (data.kind === "controlli") {
      const checks: Check[] = validateProject(data.project);
      self.postMessage({ kind: "controlli", checks });
      return;
    }
    const routed = (await rustRoutes(data.project, new Set(data.ids), "percorsi", true, data.quick)).project;
    self.postMessage({
      kind: "percorsi",
      // La pagina applica solo i canali: l'ordine degli stacchi non deve cambiare.
      ducts: routed.ducts ?? [],
      // Anteprima del plenum: i tubi in urto si controllano qui, fuori dal thread della pagina.
      collisions: data.hits && !data.quick ? [...findDuctCollisions(routed, ductScenePaths(routed)).keys()] : undefined,
    });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : "Importazione progetto fallita.",
    });
  }
};
