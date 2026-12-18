import {
  modulePlenums,
  removedMachineSides,
  syncAttachedPlenums,
} from "@/domain/ducted/attached-plenums";
import { optimizePlenumPortOrders } from "@/domain/ducted/auto-ports";
import { clearManualRoutesForMovedMachines } from "@/domain/ducted/manual-routes";
import { repairCollidingRoutes } from "@/domain/ducted/repair-routes";
import { routeStamp, routesUpToDate } from "@/domain/ducted/route-stamp";
import { repairInBackground } from "@/services/ducted/background-repair";
import { thawStaleRoutes } from "@/domain/ducted/thaw-routes";
import { syncCeilingTerminals } from "@/domain/geometry/ceilings";
import { attachTerminalsToStructures } from "@/domain/geometry/move-device";
import { create } from "zustand";
import type { Duct, Project, Selection } from "@/schemas/project";
import { projectSchema } from "@/schemas/project";
import type { Check } from "@/domain/validation";
import { recomputeProject } from "@/domain/project";
import { refreshDuctedBindings } from "@/domain/ducted/refresh";
import { refreshSplitBindings } from "@/domain/air-conditioning/refresh";
import { refreshVrvBindings } from "@/domain/air-conditioning/vrv-refresh";
import type { SnapOptions } from "@/domain/geometry/primitives";
import {
  checkLockedObjects,
  recordOperatorChanges,
} from "@/domain/project-commands";
import { normalizeScenarioCategories } from "@/domain/scenarios";

export type Tool =
  "select" | "wall" | "beam" | "wall-curve" | "measure" | "pan" | "calibrate";
/** Tipo di elemento disegnato dallo strumento muro (solo stato UI, non nel progetto). */
export type DrawKind = "wall" | "beam" | "pillar" | "drywall" | "beamCasing";
export type PlanPlacementTool =
  | "select"
  | "machine"
  | "point"
  | "connect"
  | "copyProperties"
  | "move"
  | "plenum"
  | "terminalCasing"
  | "terminalBeam"
  | "duct"
  | "radiator"
  | "fanCoil"
  | "heatPump"
  | "split"
  | "vrv"
  | "wallControl";
type State = {
  planPlacementTool: PlanPlacementTool;
  project: Project | null;
  activeFloorId: string;
  selection: Selection[];
  tool: Tool;
  /** Elemento del selettore "Elemento da disegnare": muro, trave, pilastro o cavo. */
  drawKind: DrawKind;
  /** "ibrida": 3D con modellazione libera e gli elementi della pianta (quote, codici, portate) sovrapposti. */
  view: "2d" | "3d" | "ibrida";
  past: Project[];
  future: Project[];
  revision: number;
  dirty: boolean;
  readOnly: boolean;
  saveStatus: "loading" | "saving" | "saved" | "error";
  saveConflict: boolean;
  error: string | null;
  /** Controlli del progetto, calcolati fuori thread: i pannelli li condividono. */
  checks: Check[];
  setChecks(checks: Check[]): void;
  /** Operazione pesante in corso. `immediate` salta il ritardo anti-lampeggio. */
  busy: { label: string; immediate?: boolean } | null;
  beginBusy(label: string, immediate?: boolean): void;
  endBusy(): void;
  snap: SnapOptions;
  showGrid: boolean;
  showDimensions: boolean;
  /** Vista in trasparenza della pianta: il disegno lascia vedere la planimetria importata. */
  planTransparency: boolean;
  presentation: boolean;
  /** `"beam"` apre la finestra sulla trave, `"drywall"` sul finto pilastro. */
  pillarDialog: boolean | "beam" | "drywall";
  installationPlanId: string | null;
  ductedInstallationId: string | null;
  /** Plenum le cui stanze di percorso si scelgono cliccando la pianta. */
  routePickPlenumId: string | null;
  setRoutePickPlenumId(id: string | null): void;
  /** Progetto in anteprima (plenum in modifica): la pianta lo disegna al posto del salvato, senza salvarlo. */
  planPreview: Project | null;
  setPlanPreview(project: Project | null): void;
  /** Include o esclude una stanza dal percorso del plenum scelto in pianta. */
  toggleRouteRoom(roomId: string): void;
  openInstallationPlan(id: string): void;
  load(p: Project): void;
  /** Apertura da archivio: il progetto salvato è già ricalcolato, niente refresh. */
  loadStored(p: Project): void;
  commit(fn: (p: Project) => Project): void;
  /** Rotazione che invalida i percorsi: skeleton subito e calcolo fuori thread. */
  commitRoutes(fn: (p: Project) => Project): void;
  /** Ripara i flessibili in collisione senza passare dall'undo: è una correzione automatica. */
  repairRoutes(): void;
  /** Percorsi calcolati fuori thread: il dato cambia, l'undo no. */
  applyCalculatedRoutes(ducts: Duct[]): void;
  /** Riparazione percorsi in corso su un altro thread. */
  repairing: boolean;
  repairImported(): void;
  /** Router Rust sperimentale: tutti i flessibili insieme, annullabile. */
  negotiateRoutes(done: (message: string) => void): void;
  undo(): void;
  redo(): void;
  select(s: Selection | null, multiple?: boolean): void;
  setFloor(id: string): void;
  setTool(tool: Tool): void;
  setDrawKind(kind: DrawKind): void;
  setView(view: State["view"]): void;
  setError(error: string | null): void;
  markSaved(revision: number): void;
};
export const useProjectStore = create<State>((set, get) => ({
  planPlacementTool: "select",
  project: null,
  activeFloorId: "",
  selection: [],
  tool: "select",
  drawKind: "wall",
  view: "2d",
  past: [],
  future: [],
  revision: 0,
  dirty: false,
  repairing: false,
  readOnly: false,
  saveStatus: "loading",
  saveConflict: false,
  error: null,
  busy: null,
  checks: [],
  setChecks(checks) {
    set({ checks });
  },
  snap: {
    enabled: true,
    orthogonal: true,
    angle45: false,
    parallel: true,
    grid: true,
    // Snap al centimetro, con una presa di 5 cm: la griglia visibile da 50 cm
    // non deve dettare la precisione delle quote.
    stepM: 0.01,
    toleranceM: 0.05,
  },
  showGrid: true,
  showDimensions: true,
  planTransparency: false,
  presentation: false,
  pillarDialog: false,
  installationPlanId: null,
  ductedInstallationId: null,
  routePickPlenumId: null,
  planPreview: null,
  setPlanPreview(project) {
    set({ planPreview: project });
  },
  setRoutePickPlenumId(id) {
    set({ routePickPlenumId: id });
  },
  toggleRouteRoom(roomId) {
    const state = get();
    const project = state.project;
    const plenumId = state.routePickPlenumId;
    if (!project || !plenumId || state.readOnly) return;
    const plenum = project.plenums.find((item) => item.id === plenumId);
    if (!plenum || plenum.locked) return;
    // Solo stanze del piano del plenum: il pick resta armato cambiando piano.
    if (
      !project.rooms.some(
        (room) => room.id === roomId && room.floorId === plenum.floorId,
      )
    )
      return;
    const terminal = project.airTerminals.find(
      (item) => item.id === plenum.attachmentId,
    );
    // Gli estremi sono sempre nel percorso: non si tolgono.
    if (roomId === plenum.roomId || roomId === terminal?.roomId) return;
    const moduleIds = new Set(
      modulePlenums(project, plenum).map((item) => item.id),
    );
    const rooms = new Set(plenum.routeRoomIds ?? []);
    if (rooms.has(roomId)) rooms.delete(roomId);
    else rooms.add(roomId);
    const routeRoomIds = rooms.size ? [...rooms].slice(0, 50) : undefined;
    state.commit((p) => ({
      ...p,
      plenums: p.plenums.map((item) =>
        moduleIds.has(item.id) ? { ...item, routeRoomIds } : item,
      ),
    }));
  },
  openInstallationPlan(id) {
    const state = get();
    const installation = state.project?.installations.find(
      (item) => item.id === id,
    );
    const room = state.project?.rooms.find((item) =>
      installation?.roomIds.includes(item.id),
    );
    if (!installation || !room) return;
    set({
      planPlacementTool: "select",
      installationPlanId: null,
      ductedInstallationId:
        installation.type === "ducted" ? id : state.ductedInstallationId,
      activeFloorId: room.floorId,
      view: "2d",
      tool: "select",
      selection: [],
    });
  },
  load(p) {
    // Il percorso salvato è un dato: caricare non lo riscrive (nessun heal,
    // nessuna riparazione). I problemi restano avvisi della validazione.
    set({
      project: projectSchema.parse(
        refreshVrvBindings(
          refreshSplitBindings(refreshDuctedBindings(recomputeProject(p))),
        ),
      ),
      activeFloorId: p.floors[0].id,
      selection: [],
      planPlacementTool: "select",
      installationPlanId: null,
      ductedInstallationId: null,
      routePickPlenumId: null,
      past: [],
      future: [],
      revision: get().revision + 1,
      dirty: false,
      saveStatus: "saved",
      saveConflict: false,
      error: null,
    });
  },
  loadStored(p) {
    // Choke point di apertura dallo store: copre anche i percorsi che
    // aggirano `parseProject` (record correnti veloci, progetti condivisi).
    // Idempotente e senza scenari è un no-op sullo stesso oggetto.
    const project = normalizeScenarioCategories(p);
    set({
      project,
      activeFloorId: p.floors[0].id,
      selection: [],
      planPlacementTool: "select",
      installationPlanId: null,
      ductedInstallationId: null,
      routePickPlenumId: null,
      past: [],
      future: [],
      revision: get().revision + 1,
      dirty: false,
      saveStatus: "saved",
      saveConflict: false,
      error: null,
    });
  },
  commit(fn) {
    const state = get();
    if (!state.project) return;
    if (state.readOnly) {
      set({
        error:
          "Progetto condiviso in sola lettura. Acquisisci la modifica dal pannello Condividi progetto.",
      });
      return;
    }
    try {
      // Base di confronto con la posa dei plenum già sincronizzata. `commit`
      // riallinea i corpi a ogni comando, quindi un progetto aperto così com'è
      // su disco (`loadStored`, nessun refresh) risulterebbe con tredici plenum
      // "spostati" al primo commit: `clearManualRoutesForMovedMachines` li
      // leggerebbe come spostamenti dell'operatore e azzererebbe i percorsi di
      // tutte le macchine canalizzate. Il confronto va fatto fra due pose
      // normalizzate, così conta solo lo spostamento vero.
      // Anche la baseline passa dallo snap alle strutture: un terminale
      // salvato dentro l'impronta di una cassa viene agganciato qui, così al
      // primo comando (anche non correlato) lo snap non conta come mossa
      // dell'operatore. Se lo snap baseline lancia su dati stantii, fallback
      // alla baseline senza attach (semantica storica): il comando resta
      // possibile e lo snap avviene nel ramo changed qui sotto.
      const baselineClone = structuredClone(state.project);
      let baselineInput = baselineClone;
      try {
        baselineInput = attachTerminalsToStructures(baselineClone);
      } catch {
        baselineInput = baselineClone;
      }
      const baseline = syncAttachedPlenums(
        syncCeilingTerminals(baselineInput),
        state.project,
      );
      // OPT-RT-7: l'ottimizzazione degli stacchi serve solo se il comando
      // tocca plenum/bocchette/canali/macchine/strutture/stanze. Segnale
      // primario: riferimenti (e lunghezze) delle collezioni prima/dopo il
      // comando, sullo stesso clone passato a `fn`. Segnale di riserva: il
      // confronto per valore tra il risultato sincronizzato e la baseline,
      // che vede anche le mutazioni a parità di riferimento (del comando o
      // propagate dai sync di plenum/bocchette qui sotto).
      const fnInput = structuredClone(baseline);
      const fnInputLengths = {
        plenums: fnInput.plenums.length,
        airTerminals: fnInput.airTerminals.length,
        ducts: fnInput.ducts?.length ?? 0,
        hvacSystems: fnInput.hvacSystems.length,
        pillars: fnInput.pillars?.length ?? 0,
        rooms: fnInput.rooms.length,
      };
      const rawChanged = fn(fnInput);
      const touchesDuctedGeometry =
        rawChanged.plenums !== fnInput.plenums ||
        rawChanged.airTerminals !== fnInput.airTerminals ||
        rawChanged.ducts !== fnInput.ducts ||
        rawChanged.hvacSystems !== fnInput.hvacSystems ||
        rawChanged.pillars !== fnInput.pillars ||
        rawChanged.rooms !== fnInput.rooms ||
        rawChanged.plenums.length !== fnInputLengths.plenums ||
        rawChanged.airTerminals.length !== fnInputLengths.airTerminals ||
        (rawChanged.ducts?.length ?? 0) !== fnInputLengths.ducts ||
        rawChanged.hvacSystems.length !== fnInputLengths.hvacSystems ||
        (rawChanged.pillars?.length ?? 0) !== fnInputLengths.pillars ||
        rawChanged.rooms.length !== fnInputLengths.rooms;
      // Lo snap alle strutture prima della sync: il follow del plenum deve
      // vedere lo spostamento della bocchetta rispetto alla baseline, non
      // trovarla già spostata con distacco zero.
      const changed = syncAttachedPlenums(
        syncCeilingTerminals(attachTerminalsToStructures(rawChanged)),
        baseline,
      );
      // OR dei due segnali RT-7: se il primo non ha visto sostituzioni, un
      // confronto per valore col baseline intercetta ciò che i sync hanno
      // toccato (o il comando ha mutato a parità di riferimento).
      const syncTouchedDuctedGeometry =
        !touchesDuctedGeometry &&
        [
          [baseline.plenums, changed.plenums],
          [baseline.airTerminals, changed.airTerminals],
          [baseline.ducts, changed.ducts],
          [baseline.hvacSystems, changed.hvacSystems],
          [baseline.pillars, changed.pillars],
          [baseline.rooms, changed.rooms],
        ].some(
          ([before, after]) => JSON.stringify(before) !== JSON.stringify(after),
        );
      // Incroci fra flessibili: prova a spostare gli stacchi prima di salvare.
      let optimized = changed;
      if (touchesDuctedGeometry || syncTouchedDuctedGeometry)
        try {
          optimized = optimizePlenumPortOrders(optimized);
        } catch {
          // L'ottimizzazione non deve impedire la modifica richiesta.
        }
      // Macchina o plenum spostati: i percorsi a mano non valgono più.
      const routed = clearManualRoutesForMovedMachines(baseline, optimized);
      const removedSides = removedMachineSides(routed, baseline);
      checkLockedObjects(baseline, routed);
      const next = refreshVrvBindings(
        refreshSplitBindings(
          refreshDuctedBindings(recordOperatorChanges(baseline, routed)),
        ),
      );
      next.updatedAt = new Date().toISOString();
      const valid = projectSchema.parse(
        syncAttachedPlenums(syncCeilingTerminals(next), routed, removedSides),
      );
      // Il percorso congelato vale per il tubo e la geometria di quando è stato
      // calcolato: se cambiano, torna «da calcolare» qui, prima del commit.
      const project = thawStaleRoutes(baseline, valid);
      const ids = new Set(
        [
          ...valid.rooms,
          ...valid.walls,
          ...valid.radiators,
          ...valid.airTerminals,
          ...valid.plenums,
          ...(valid.fanCoils ?? []),
          ...(valid.wallControls ?? []),
          ...(valid.hydronicSystems ?? []).map((s) => s.outdoorUnit),
          ...valid.hvacSystems.flatMap((system) =>
            system.outdoorUnit ? [system.outdoorUnit] : [],
          ),
          ...(valid.pillars ?? []),
          ...(valid.ducts ?? []),
          ...valid.hvacSystems.flatMap((system) => system.indoorUnits),
        ].map((e) => e.id),
      );
      // Rotazioni e spostamenti riaprono i percorsi: lo skeleton nasce con la
      // nuova geometria, così il disegno non ricalcola i tubi sul thread della
      // pagina mentre l'operatore può ruotare di nuovo. Conta solo un percorso
      // che prima era congelato o che nasce ora: un canale già in attesa senza
      // waypoint lo era anche prima, e riaccendere lo skeleton a ogni comando
      // (anche la posa di un radiatore) bloccava la pagina per nulla.
      const previousDucts = new Map(
        (state.project.ducts ?? []).map((duct) => [duct.id, duct] as const),
      );
      const routesReset = (project.ducts ?? []).some((duct) => {
        if (duct.kind !== "flexible" || duct.routing === "manual" || duct.locked)
          return false;
        const before = previousDucts.get(duct.id);
        return !before || before.routing === "manual";
      });
      set({
        project,
        past: [...state.past.slice(-49), state.project],
        future: [],
        dirty: true,
        revision: state.revision + 1,
        saveStatus: "saving",
        error: null,
        ...(routesReset
          ? { busy: { label: "Ricalcolo percorsi…", immediate: true } }
          : {}),
        selection: state.selection.filter((s) => ids.has(s.id)),
      });
    } catch (e) {
      set({
        error:
          e instanceof Error && !("issues" in e)
            ? e.message
            : "Modifica non valida. Controllare misure e campi.",
      });
    }
  },
  commitRoutes(fn) {
    const state = get();
    if (!state.project || state.readOnly) return state.commit(fn);
    // Lo skeleton nasce insieme alla nuova geometria: l'editor 2D non ricalcola
    // le polilinee e il worker prepara i percorsi fuori dal thread della pagina.
    set({ busy: { label: "Ricalcolo percorsi…", immediate: true } });
    const revision = state.revision;
    get().commit(fn);
    const next = get();
    // Commit rifiutato: nessuna revisione da attendere, lo skeleton va spento.
    if (next.error || next.revision === revision) next.endBusy();
  },
  repairRoutes() {
    const state = get();
    if (!state.project || state.readOnly) return;
    let repaired = repairCollidingRoutes(state.project);
    try {
      repaired = syncAttachedPlenums(
        optimizePlenumPortOrders(repaired),
        state.project,
      );
    } catch {
      // Riparazione percorsi: l'ordine stacchi è un tentativo in più.
    }
    if (repaired === state.project) return;
    set({
      project: { ...repaired, updatedAt: new Date().toISOString() },
      dirty: true,
      revision: state.revision + 1,
      saveStatus: "saving",
    });
  },
  repairImported() {
    const source = get().project;
    if (!source || get().readOnly || routesUpToDate(source)) return;
    set({ repairing: true });
    repairInBackground(source, (repaired) => {
      set({ repairing: false });
      const state = get(),
        current = state.project;
      // Se nel frattempo geometria o percorsi sono cambiati, il risultato è
      // di un altro disegno: si butta.
      if (
        !repaired?.routeStamp ||
        state.readOnly ||
        current?.id !== source.id ||
        routeStamp(current) !== routeStamp(source)
      )
        return;
      set({
        project: {
          ...current,
          ducts: repaired.ducts,
          plenums: repaired.plenums,
          routeStamp: repaired.routeStamp,
          updatedAt: new Date().toISOString(),
        },
        dirty: true,
        revision: state.revision + 1,
        saveStatus: "saving",
      });
    });
  },
  negotiateRoutes(done) {
    const source = get().project;
    if (!source || get().readOnly) return;
    set({ repairing: true });
    repairInBackground(
      source,
      (routed, warnings = []) => {
        set({ repairing: false });
        const state = get();
        if (!routed) return done("Calcolo non riuscito.");
        // Progetto cambiato nel frattempo: il risultato è di un altro disegno.
        if (state.readOnly || state.project !== source)
          return done("Progetto modificato durante il calcolo: riprova.");
        // Niente `commit`: segnerebbe i percorsi calcolati come scelte dell'operatore.
        set({
          project: { ...routed, routeStamp: routeStamp(routed), updatedAt: new Date().toISOString() },
          past: [...state.past.slice(-49), source],
          future: [],
          dirty: true,
          revision: state.revision + 1,
          saveStatus: "saving",
        });
        done(warnings.length ? `Fatto con ${warnings.length} avvisi: ${warnings.join(" ")}` : "Percorsi ricalcolati.");
      },
      "negozia",
    );
  },
  applyCalculatedRoutes(ducts) {
    const state = get();
    if (!state.project || state.readOnly) return;
    set({
      project: {
        ...state.project,
        ducts,
        updatedAt: new Date().toISOString(),
      },
      dirty: true,
      revision: state.revision + 1,
      saveStatus: "saving",
    });
  },
  undo() {
    const s = get(),
      p = s.past.at(-1);
    if (s.readOnly) return;
    if (!p || !s.project) return;
    set({
      project: { ...p, updatedAt: new Date().toISOString() },
      past: s.past.slice(0, -1),
      future: [s.project, ...s.future],
      selection: [],
      dirty: true,
      revision: s.revision + 1,
      saveStatus: "saving",
    });
  },
  redo() {
    const s = get(),
      p = s.future[0];
    if (s.readOnly) return;
    if (!p || !s.project) return;
    set({
      project: { ...p, updatedAt: new Date().toISOString() },
      past: [...s.past.slice(-49), s.project],
      future: s.future.slice(1),
      selection: [],
      dirty: true,
      revision: s.revision + 1,
      saveStatus: "saving",
    });
  },
  select(s, multiple = false) {
    set((state) => ({
      selection: !s
        ? []
        : multiple
          ? state.selection.some((v) => v.id === s.id)
            ? state.selection.filter((v) => v.id !== s.id)
            : [...state.selection, s]
          : [s],
    }));
  },
  setFloor(id) {
    set({
      activeFloorId: id,
      selection: [],
      planPlacementTool: "select",
      installationPlanId: null,
      ductedInstallationId: null,
      routePickPlenumId: null,
    });
  },
  setTool(tool) {
    set({ tool });
  },
  setDrawKind(kind) {
    set({ drawKind: kind });
  },
  setView(view) {
    set({
      view,
      installationPlanId: null,
      planPlacementTool: "select",
      routePickPlenumId: null,
    });
  },
  setError(error) {
    set({ error });
  },
  beginBusy(label, immediate = false) {
    set({ busy: { label, immediate } });
  },
  endBusy() {
    set({ busy: null });
  },
  markSaved(revision) {
    if (get().revision === revision) set({ dirty: false, saveStatus: "saved" });
  },
}));
