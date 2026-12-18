"use client";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { UpdateControl } from "./UpdateControl";
import { useSketchupSync } from "./useSketchupSync";
import { NotificationToast } from "./NotificationToast";
import { FullscreenDialog } from "./FullscreenDialog";
import { SidebarSelect } from "./SidebarSelect";
import { useExportGate } from "./ExportChecks";
import { SeasonalEstimates, contoTermicoCardState } from "./SeasonalEstimates";
import {
  dossierScenarioChoiceEffectiveValue,
  dossierScenarioChoiceId,
} from "./dossier-scenario-choice";
import {
  HeaderScenarioAmount,
  headerAmountState,
} from "./HeaderScenarioAmount";
import { estimateContoTermico } from "@/domain/contotermico/estimate";
import { terminalPlenum } from "@/domain/ducted/attached-plenums";
import { CustomerViewButton } from "./CustomerViewButton";
import { useCustomerView } from "./viewer3d/customer-view-state";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { deviceCodes } from "@/services/export/device-codes";
import Image from "next/image";
import {
  ArrowCounterClockwise,
  ArrowClockwise,
  CaretDown,
  Cursor,
  Hand,
  LineSegment,
  BezierCurve,
  Ruler,
  Square,
  Rectangle,
  FrameCorners,
  Trash,
  Copy,
  FloppyDisk,
  FloppyDiskBack,
  Plus,
  Cube,
  GridFour,
  CheckCircle,
  WarningCircle,
  FolderOpen,
  X,
  Blueprint,
  Books,
  Columns,
  Door,
  Drop,
  Export,
  Eye,
  EyeSlash,
  Files,
  FileArrowDown,
  FileArrowUp,
  FilePlus,
  FilePdf,
  FileXls,
  GearSix,
  Key,
  ListChecks,
  Path,
  PencilRuler,
  Receipt,
  ClockCounterClockwise,
  Coins,
  Wind,
  Waves,
  Snowflake,
  Users,
  ArrowRight,
  SidebarSimple,
  SignOut,
  PencilSimple,
} from "@phosphor-icons/react";
import {
  useProjectStore,
  type Tool,
  type PlanPlacementTool,
} from "@/stores/project-store";
import { useShallow } from "zustand/react/shallow";
import {
  addRectangle,
  clearProjectSystems,
  createProject,
  duplicateProject,
  newId,
  normalizeProjectCode,
  uniqueProjectCode,
} from "@/domain/project";
import {
  createScenario,
  renameScenario,
  resolveDossierScenarioId,
  scenarioProject,
} from "@/domain/scenarios";
import {
  projectProgress,
  resolveCheckTarget,
  filterProjectChecks,
  type Check,
  type CheckFilterStatus,
} from "@/domain/validation";
import {
  duplicateSelection,
  expandPillarSelection,
  removeSelection,
} from "@/domain/geometry/selection";
import { exportProject, downloadFile } from "@/services/project/format";
import { loadProjectCatalogs } from "@/services/project/catalogs";
import { importProjectFile } from "@/services/import/project-file";
import { ductsNeedingRoute } from "@/domain/ducted/freeze-routes";
import { calculateRoutesOffThread } from "@/services/ducted/calculated-routes";
import { validateProjectOffThread } from "@/services/ducted/calculated-checks";
import {
  prepareLogout,
  configureProjectSession,
  flushSave,
  repository,
  saveCurrent,
  settlePendingSaves,
} from "@/services/project/session";
import { deleteTemporaryProjects } from "@/services/project/temporary";
import type { ProjectHeader } from "@/services/project/repository";
import { addBeamChain, canBeamChain } from "@/domain/geometry/beam-chain";
import {
  BEAM_SECTION_STEP_MM,
  beamSectionChanges,
  growBeamSection,
  selectedBeams,
} from "@/domain/geometry/pillars";
import { applyPlanImport } from "@/domain/geometry/import-plan";
import {
  growWallThickness,
  WALL_THICKNESS_STEP_M,
} from "@/domain/geometry/wall-thickness";
import type { ImportedPlan } from "@/services/import/plan-types";
import { formatNumber, numberFromForm } from "@/utils/format";
import { THERMAL_COEFFICIENT_W_M3 } from "@/domain/thermal/calculate";
import { Editor2D } from "./editor2d/Editor2D";
import { EquipmentIcon } from "./EquipmentIcon";
import { GraphicalDuctedConfigurator } from "./systems/GraphicalDuctedConfigurator";
import { EasyfattXmlExport } from "./systems/EasyfattXmlExport";
import { ArModes } from "./systems/ArModes";
import { Properties, selectionWithProperties } from "./properties/Properties";
import { PillarDialog } from "./PillarDialog";
import type { Project } from "@/schemas/project";
import type { EasyfattMappings } from "@/domain/catalogs/easyfatt-mapping";
import { checkHelp, genericHelp } from "@/domain/check-help";
import { withExportChecks } from "@/domain/project-commands";
import { hasVisibleModal } from "@/configurator/visible-modal";
import { LengthInput } from "./LengthInput";
import { ComuneField } from "./ComuneField";
import type { ComuneInfo } from "@/domain/comuni";
import { ProjectSharing } from "./ProjectSharing";
import { ProjectComments } from "./ProjectComments";
import { ProposalDialog } from "./ProposalDialog";

const CatalogAdmin = dynamic(() =>
  import("./systems/CatalogAdmin").then((module) => module.CatalogAdmin),
);
const EcoclimaBill = dynamic(() =>
  import("./systems/EcoclimaBill").then((module) => module.EcoclimaBill),
);
const AdminUsers = dynamic(() =>
  import("./AdminUsers").then((module) => module.AdminUsers),
);
const LicensePanel = dynamic(() =>
  import("./LicensePanel").then((module) => module.LicensePanel),
);
const ProjectSettings = dynamic(() =>
  import("./ProjectSettings").then((module) => module.ProjectSettings),
);
const ContoTermicoPage = dynamic(() =>
  import("./ContoTermicoPage").then((module) => module.ContoTermicoPage),
);
const PdfPreview = dynamic(() =>
  import("./PdfPreview").then((module) => module.PdfPreview),
);
const Viewer3D = dynamic(() => import("./viewer3d/Viewer3D"), {
  ssr: false,
  loading: () => <div className="vuoto">Caricamento modello 3D…</div>,
});
const PlanImportWizard = dynamic(
  () =>
    import("./import/PlanImportWizard").then(
      (module) => module.PlanImportWizard,
    ),
  { ssr: false },
);
const tools: {
  id: Tool;
  label: string;
  shortcut: string;
  icon: typeof Cursor;
}[] = [
  { id: "select", label: "Seleziona", shortcut: "Spazio", icon: Cursor },
  { id: "wall", label: "Disegna muro", shortcut: "L", icon: LineSegment },
  { id: "wall-curve", label: "Muro curvo", shortcut: "U", icon: BezierCurve },
  { id: "beam", label: "Disegna trave", shortcut: "G", icon: Rectangle },
  { id: "measure", label: "Misura", shortcut: "T", icon: Ruler },
  { id: "pan", label: "Sposta vista", shortcut: "H", icon: Hand },
];

const closeMenu = (event: { currentTarget: Element }) =>
  event.currentTarget.closest("details")?.removeAttribute("open");

const importPhaseLabels: Record<string, string> = {
  lettura: "Lettura del progetto",
  muri: "Lettura di muri e ambienti",
  macchine: "Lettura di macchine",
  tubi: "Lettura di tubi",
  bocchette: "Lettura di bocchette e plenum",
  percorsi: "Calcolo dei percorsi dei flessibili",
  salvataggio: "Salvataggio del progetto",
};

const equipmentShortcuts: Record<string, PlanPlacementTool> = {
  c: "connect",
  p: "heatPump",
  s: "split",
  n: "vrv",
  b: "point",
  v: "fanCoil",
};

export function Configurator() {
  const router = useRouter();
  useEffect(() => {
    document.documentElement.classList.add("no-scroll");
    document.body.classList.add("no-scroll");
    return () => {
      document.documentElement.classList.remove("no-scroll");
      document.body.classList.remove("no-scroll");
    };
  }, []);
  const s = useProjectStore(
      useShallow((state) => ({
        activeFloorId: state.activeFloorId,
        commit: state.commit,
        drawKind: state.drawKind,
        error: state.error,
        future: state.future,
        installationPlanId: state.installationPlanId,
        load: state.load,
        loadStored: state.loadStored,
        past: state.past,
        planPlacementTool: state.planPlacementTool,
        presentation: state.presentation,
        project: state.project,
        readOnly: state.readOnly,
        redo: state.redo,
        revision: state.revision,
        saveConflict: state.saveConflict,
        saveStatus: state.saveStatus,
        repairing: state.repairing,
        select: state.select,
        selection: state.selection,
        setError: state.setError,
        setDrawKind: state.setDrawKind,
        setFloor: state.setFloor,
        setTool: state.setTool,
        setView: state.setView,
        showDimensions: state.showDimensions,
        showGrid: state.showGrid,
        planTransparency: state.planTransparency,
        snap: state.snap,
        tool: state.tool,
        undo: state.undo,
        view: state.view,
      })),
    ),
    p = s.project;
  const sketchupSync = useSketchupSync();
  const [arOpen, setArOpen] = useState(false);
  const [arMounted, setArMounted] = useState(false);
  const exportGate = useExportGate();
  const [page, setPage] = useState<
      | "editor"
      | "projects"
      | "checks"
      | "conto-termico"
      | "catalogs"
      | "users"
      | "license"
      | "settings"
    >("editor"),
    // Solo intestazioni per l'elenco progetti: i corpi si caricano all'apertura.
    [projects, setProjects] = useState<ProjectHeader[]>([]);
  const [projectSearch, setProjectSearch] = useState("");
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [projectOrder, setProjectOrder] = useState("recent");
  const [checkStatus, setCheckStatus] = useState<CheckFilterStatus>("problems");
  const [checkFloor, setCheckFloor] = useState("");
  const [checkRoom, setCheckRoom] = useState("");
  const [rectangleOpen, setRectangleOpen] = useState(false),
    [ready, setReady] = useState(false),
    [bootAttempt, setBootAttempt] = useState(0),
    [bootError, setBootError] = useState<string | null>(null),
    [bootPhase, setBootPhase] = useState("Lettura della sessione"),
    [newDialog, setNewDialog] = useState<false | "choose">(false);
  const [newCoefficient, setNewCoefficient] = useState(
    String(THERMAL_COEFFICIENT_W_M3),
  );
  const [comuneNuovo, setComuneNuovo] = useState<ComuneInfo | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [skpBusy, setSkpBusy] = useState(false);
  const [sheetsBusy, setSheetsBusy] = useState(false);
  const [sheetsNotice, setSheetsNotice] = useState("");
  const [dossierVariant, setDossierVariant] = useState<"complete" | "summary">(
    "complete",
  );
  const [dossierMonochrome, setDossierMonochrome] = useState(false);
  const [dossierPrices, setDossierPrices] = useState(false);
  const [dossierEngine, setDossierEngine] = useState<"photo" | "path" | "fast">(
    "path",
  );
  const [dossierScenarioChoice, setDossierScenarioChoice] =
    useState<string>("auto");
  const dossierFinalScenario =
    p?.scenarios.find((scenario) => scenario.id === p.finalScenarioId) ??
    null;
  const dossierActiveScenario =
    p?.scenarios.find((scenario) => scenario.id === p.activeScenarioId) ??
    null;
  // Scelta stale (scenario eliminato, o finale/attivo cambiati): il valore
  // effettivo ricade sempre su un'opzione esistente della select — v.
  // dossierScenarioChoiceEffectiveValue (modulo puro, testato a parte).
  const dossierScenarioChoiceEffective = dossierScenarioChoiceEffectiveValue(
    dossierScenarioChoice,
    p?.scenarios ?? [],
    p?.finalScenarioId,
    p?.activeScenarioId,
  );
  const [billOpen, setBillOpen] = useState(false);
  const [flexibleOpen, setFlexibleOpen] = useState(false);
  useEffect(
    () =>
      useProjectStore.subscribe((state, previous) => {
        if (
          (state.tool !== previous.tool ||
            state.planPlacementTool !== previous.planPlacementTool) &&
          (state.tool !== "select" || state.planPlacementTool !== "select")
        )
          setFlexibleOpen(false);
      }),
    [],
  );
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [navigationOpen, setNavigationOpen] = useState(true);
  const revealedCheck = useRef<Check | null>(null);
  const [pdfProgress, setPdfProgress] = useState("");
  const [pdfPreview, setPdfPreview] = useState<{
    blob: Blob;
    name: string;
    scope: "technical" | "quote";
  } | null>(null);
  const pdfController = useRef<AbortController | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [planFile, setPlanFile] = useState<File | undefined>(undefined);
  const [userName, setUserName] = useState("");
  const [identity, setIdentity] = useState<{
    username: string;
    role: "admin" | "operator";
  } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null),
    rasterInput = useRef<HTMLInputElement>(null),
    bootGeneration = useRef(0);
  const activeProjectId = p?.id;
  useEffect(() => {
    setDossierScenarioChoice("auto");
  }, [activeProjectId]);
  useEffect(() => {
    const access = () =>
      useProjectStore.setState({
        readOnly: activeProjectId
          ? repository.isReadOnly(activeProjectId)
          : false,
      });
    access();
    window.addEventListener("shared-project-access", access);
    return () => window.removeEventListener("shared-project-access", access);
  }, [activeProjectId]);
  // L'archivio locale può restare appeso (un'altra scheda bloccata, il browser
  // in stallo): dopo quindici secondi la pagina offre "Riprova" invece di
  // restare per sempre su un'attesa senza fine. Se l'archivio risponde più
  // tardi l'app si apre comunque.
  useEffect(() => {
    const controller = new AbortController();
    const generation = ++bootGeneration.current;
    const stale = () => generation !== bootGeneration.current;
    const stall = window.setTimeout(() => {
      if (!stale()) setBootError("L’archivio locale non risponde.");
    }, 15_000);
    void (async () => {
      try {
        const response = await fetch("/api/auth/session", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401) {
          router.replace("/accedi");
          return;
        }
        if (!response.ok)
          throw new Error(
            "Sessione utente non disponibile. Ricaricare l’applicazione.",
          );
        const identity = (await response.json()) as {
          username: string;
          displayName: string;
          role: "admin" | "operator";
          mustChangePassword: boolean;
        };
        if (identity.mustChangePassword) {
          router.replace("/accedi");
          return;
        }
        if (stale()) return;
        configureProjectSession(identity.username);
        setUserName(identity.displayName);
        setIdentity({ username: identity.username, role: identity.role });
        // Un progetto temporaneo della sessione precedente non va riaperto:
        // viene eliminato appena l'app è pronta.
        if (!stale()) setBootPhase("Lettura dei progetti salvati");
        const id = await repository.lastActiveId();
        if (id) {
          const saved = await repository.openStored(id);
          if (saved && !saved.temporary) {
            if (!stale()) setBootPhase("Caricamento dei cataloghi");
            await loadProjectCatalogs(saved);
            if (!stale()) useProjectStore.getState().loadStored(saved);
          }
        }
        if (!stale()) {
          setBootError(null);
          setReady(true);
        }
      } catch (e) {
        if (stale()) return;
        setBootError(
          e instanceof Error ? e.message : "Archivio locale non disponibile.",
        );
      } finally {
        window.clearTimeout(stall);
      }
    })();
    return () => {
      window.clearTimeout(stall);
      controller.abort();
      // Contatore intenzionale: invalida solo il boot ancora in corso.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      if (bootGeneration.current === generation) bootGeneration.current++;
    };
  }, [router, bootAttempt]);
  // Sessione sliding: il ping periodico fa rinnovare il cookie dal proxy
  // finché la pagina resta aperta; a sessione morta si torna al login.
  useEffect(() => {
    const check = () => {
      void fetch("/api/auth/session", { cache: "no-store" })
        .then((response) => {
          if (response.status === 401) router.replace("/accedi");
        })
        .catch(() => {});
    };
    const timer = window.setInterval(check, 5 * 60 * 1000);
    window.addEventListener("focus", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [router]);
  // Aperto o creato un altro progetto: i temporanei precedenti vengono cancellati.
  const activeProjectKey = s.project?.id;
  useEffect(() => {
    if (ready)
      void deleteTemporaryProjects(repository, activeProjectKey).catch(
        () => {},
      );
  }, [ready, activeProjectKey]);
  useEffect(() => {
    // Un salvataggio ogni 300 ms al massimo, sempre con lo stato più recente:
    // ogni revisione salvata subito costava 15-20 ms di serializzazione a ogni
    // modifica (e una richiesta HTTP intera per i progetti condivisi).
    let pending: ReturnType<typeof setTimeout> | null = null;
    const unsub = useProjectStore.subscribe((state, previous) => {
      if (!state.dirty || state.revision === previous.revision) return;
      if (pending) return;
      pending = setTimeout(() => {
        pending = null;
        void saveCurrent().catch(() => {});
      }, 300);
    });
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (useProjectStore.getState().dirty) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      unsub();
      if (pending) clearTimeout(pending);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, []);
  useEffect(() => {
    const check = revealedCheck.current;
    if (!check || page !== "editor") return;
    const panel = document.getElementById("proprieta-progetto");
    if (!panel) return;
    const kind = useProjectStore.getState().selection[0]?.kind;
    const section = check.code.startsWith("opening")
      ? "Porte e finestre"
      : kind === "device"
        ? "Posizione"
        : check.code === "thermal"
          ? "Dettagli tecnici"
          : ["geometry", "name", "overlap"].includes(check.code)
            ? "Modifica stanza"
            : "Configura impianto";
    panel.querySelectorAll<HTMLDetailsElement>("details").forEach((details) => {
      if (details.querySelector("summary")?.textContent?.includes(section))
        details.open = true;
    });
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "nearest" });
    revealedCheck.current = null;
  }, [page, s.selection]);
  useEffect(() => {
    const closeMenus = () => {
      document
        .querySelectorAll<HTMLDetailsElement>(
          'details[name="workspace-menus"][open], details[name="viewer-menus"][open]',
        )
        .forEach((menu) => {
          menu.open = false;
        });
    };
    const positionHeaderMenus = () => {
      document
        .querySelectorAll<HTMLDetailsElement>(
          ".azioni-testata .menu-progetto[open]",
        )
        .forEach((menu) => {
          const trigger = menu.querySelector("summary");
          if (!trigger) return;
          const box = trigger.getBoundingClientRect();
          menu.style.setProperty(
            "--header-menu-top",
            `${Math.ceil(box.bottom) + 4}px`,
          );
          // Bordo destro sul pulsante, ma mai sotto la barra laterale né fuori schermo.
          const side = document
            .querySelector(".hvac-app > .barra-lato")
            ?.getBoundingClientRect();
          const minLeft =
            side && side.height > window.innerHeight / 2 ? side.right + 8 : 12;
          const width = Math.min(300, window.innerWidth - 32);
          menu.style.setProperty(
            "--header-menu-left",
            `${Math.max(minLeft, Math.min(box.right - width, window.innerWidth - width - 12))}px`,
          );
        });
    };
    const outsideMenu = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        !event.target.closest(
          'details[name="workspace-menus"], details[name="viewer-menus"], [data-testid="controlli-esportazione"]',
        )
      )
        closeMenus();
    };
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (
        e.key === "Escape" &&
        document.querySelector(
          'details[name="workspace-menus"][open], details[name="viewer-menus"][open]',
        )
      ) {
        closeMenus();
        return;
      }
      if (
        e.target instanceof HTMLElement &&
        (e.target.matches("input,select,textarea") ||
          e.target.isContentEditable)
      )
        return;
      const store = useProjectStore.getState();
      if (e.altKey || (e.key !== "Escape" && hasVisibleModal())) return;
      if (e.key === " " && !e.ctrlKey && !e.metaKey) {
        if (
          e.target instanceof Element &&
          e.target.closest("button,summary,a,[role=button]") &&
          // Nelle barre strumenti Spazio è «Seleziona», non riattiva il pulsante
          // con focus; «Stanza rettangolare» apre un dialog, resta nativa.
          (e.target.closest(".strumento-stanza") ||
            !e.target.closest('[role="toolbar"], .strumenti-disegno'))
        )
          return;
        e.preventDefault();
        store.setTool("select");
        useProjectStore.setState({ planPlacementTool: "select" });
        return;
      }
      if (e.key === "Escape") {
        // In F4 l'Esc guida solo gli stadi (Viewer3D): azzerare qui la
        // selezione farebbe rifittare la camera sul globale all'uscita.
        if (useCustomerView.getState().photo) return;
        store.setTool("select");
        useProjectStore.setState({ planPlacementTool: "select" });
        store.select(null);
        setRectangleOpen(false);
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === "z") {
          e.preventDefault();
          if (e.shiftKey) store.redo();
          else store.undo();
        } else if (e.key.toLowerCase() === "y") {
          e.preventDefault();
          store.redo();
        } else if (e.key.toLowerCase() === "s") {
          e.preventDefault();
          void saveCurrent().catch(() => {});
        } else if (e.key.toLowerCase() === "c") {
          e.preventDefault();
          copySelection();
        }
        return;
      }
      // Numpad + / −: sezione di travi e false travi selezionate; altrimenti
      // spessore dei muri esterni verso l'esterno, a passi.
      if (
        (e.code === "NumpadAdd" || e.code === "NumpadSubtract") &&
        !store.presentation
      ) {
        e.preventDefault();
        const sign = e.code === "NumpadAdd" ? 1 : -1;
        const stepMm = sign * BEAM_SECTION_STEP_MM;
        const beams = store.project
          ? selectedBeams(store.project, store.selection)
          : [];
        if (beams.length) {
          // Selezione con una trave: il Numpad non tocca i muri, e al minimo
          // della sezione la pressione non sporca la cronologia.
          if (beams.some((beam) => beamSectionChanges(beam, stepMm)))
            store.commit((p) =>
              beams.reduce(
                (next, beam) => growBeamSection(next, beam.id, stepMm),
                p,
              ),
            );
          return;
        }
        store.commit((p) => growWallThickness(p, sign * WALL_THICKNESS_STEP_M));
        return;
      }
      const placement = equipmentShortcuts[e.key.toLowerCase()];
      if (
        placement &&
        store.project?.rooms.some(
          (room) => room.floorId === store.activeFloorId,
        )
      ) {
        e.preventDefault();
        if (placement !== "connect" && store.view === "3d") store.setView("2d");
        store.setTool("select");
        useProjectStore.setState({
          planPlacementTool: placement,
          selection: [],
        });
        return;
      }
      const tool = tools.find(
        (t) => t.shortcut.toLowerCase() === e.key.toLowerCase(),
      );
      if (tool) {
        e.preventDefault();
        store.setTool(tool.id);
        // La matita ricorda l'ultimo elemento: il tasto del muro torna al muro.
        if (tool.id === "wall") store.setDrawKind("wall");
      }
      if (e.key.toLowerCase() === "r" && store.view !== "3d") {
        e.preventDefault();
        store.setTool("select");
        useProjectStore.setState({ planPlacementTool: "select" });
        setRectangleOpen(true);
      }
      // Solo Canc: Backspace senza campo a fuoco (es. clic sull'altezza mostrata) cancellava la stanza.
      if (e.key === "Delete") {
        e.preventDefault();
        if (!e.repeat) deleteSelection();
      }
    };
    window.addEventListener("keydown", handler);
    window.addEventListener("pointerdown", outsideMenu);
    window.addEventListener("resize", positionHeaderMenus);
    document.addEventListener("toggle", positionHeaderMenus, true);
    // Il menu aperto segue il pulsante quando l'intestazione si riorganizza.
    const reflow = new ResizeObserver(positionHeaderMenus);
    reflow.observe(document.body);
    document
      .querySelectorAll(".azioni-testata")
      .forEach((header) => reflow.observe(header));
    return () => {
      reflow.disconnect();
      window.removeEventListener("keydown", handler);
      window.removeEventListener("pointerdown", outsideMenu);
      window.removeEventListener("resize", positionHeaderMenus);
      document.removeEventListener("toggle", positionHeaderMenus, true);
    };
  }, []);
  function copySelection() {
    const store = useProjectStore.getState();
    const displayed = store.project;
    store.commit((project) =>
      duplicateSelection(project, store.selection, undefined, displayed ?? undefined),
    );
  }
  /** Mostra i controlli prima di scrivere il file; senza segnalazioni esporta subito. */
  async function beforeExport(
    scope: "technical" | "quote",
    run: () => void | Promise<void>,
    mappings?: EasyfattMappings,
  ) {
    if (!p) return;
    if (p.projectSettings.exportChecksEnabled === false) {
      void run();
      return;
    }
    try {
      const { exportIssues } = await import("@/services/export/checks");
      exportGate.request(exportIssues(p, { scope, mappings }), run, () =>
        s.commit((project) => withExportChecks(project, false)),
      );
    } catch (error) {
      s.setError(
        error instanceof Error
          ? error.message
          : "Controlli di esportazione non riusciti.",
      );
    }
  }
  async function downloadTechnicalSheets() {
    if (!p || sheetsBusy) return;
    await beforeExport("technical", runTechnicalSheets);
  }
  async function runTechnicalSheets() {
    if (!p) return;
    setSheetsBusy(true);
    setSheetsNotice("");
    try {
      const scenarioId =
        dossierScenarioChoiceEffective === "auto"
          ? resolveDossierScenarioId(p)
          : dossierScenarioChoiceId(dossierScenarioChoiceEffective);
      const response = await fetch("/api/projects/technical-sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...p, scenarioId }),
      });
      if (!response.ok)
        throw new Error(
          (await response.json()).message ??
            "Scarica schede tecniche non riuscito.",
        );
      const blob = await response.blob();
      downloadFile(
        `${p.name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 70)}-schede-tecniche.zip`,
        blob,
      );
      const count = Number(response.headers.get("X-Sheet-Count"));
      const missing = Number(response.headers.get("X-Missing-Sheet-Count"));
      setSheetsNotice(
        `${count} documenti scaricati.${missing ? ` ${missing} apparati senza scheda: vedi l’indice nello ZIP.` : ""}`,
      );
    } catch (error) {
      s.setError(
        error instanceof Error
          ? error.message
          : "Scarica schede tecniche non riuscito.",
      );
    } finally {
      setSheetsBusy(false);
    }
  }
  function deleteSelection() {
    const store = useProjectStore.getState();
    if (
      !store.selection.length ||
      !window.confirm(
        "Eliminare la selezione? Eliminare una stanza rimuove i suoi apparecchi; aprire un contorno conserva i dispositivi. Ctrl+Z annulla.",
      )
    )
      return;
    store.commit((project) => removeSelection(project, store.selection));
  }
  function deleteSystems() {
    const activeScenario = p?.scenarios.find(
      (scenario) => scenario.id === p.activeScenarioId,
    );
    const message = activeScenario
      ? `Cancellare gli impianti della variante attiva "${activeScenario.label}" su tutti i piani? Verranno rimossi solo gli impianti di questa variante: apparecchi, plenum, bocchette e collegamenti. Le altre varianti restano intatte. Planimetria, muri, stanze, porte e finestre restano invariati. Sbloccare prima gli apparecchi bloccati. Ctrl+Z annulla.`
      : "Cancellare l’impianto su tutti i piani? Verranno rimossi apparecchi, plenum, bocchette e collegamenti. Planimetria, muri, stanze, porte e finestre restano invariati. Sbloccare prima gli apparecchi bloccati. Ctrl+Z annulla.";
    if (!window.confirm(message)) return;
    s.commit((project) =>
      clearProjectSystems(project, project.activeScenarioId),
    );
  }
  function retryBoot() {
    setBootError(null);
    setBootAttempt((attempt) => attempt + 1);
  }
  async function newProject(
    mode: "manual" | "import",
    name = "Nuovo progetto",
    temporary = false,
    options?: {
      address?: string;
      comune?: string;
      provincia?: string;
      climateZone?: string;
    },
  ) {
    try {
      await flushSave();
      const takenCodes = await takenProjectCodes();
      const next = createProject(
        name,
        numberFromForm(newCoefficient),
        takenCodes,
        options,
      );
      if (temporary) next.temporary = true;
      await repository.save(next);
      await repository.setActiveId(next.id);
      s.load(next);
      setPage("editor");
      setNewDialog(false);
      setComuneNuovo(null);
      if (mode === "manual") setRectangleOpen(true);
      else if (mode === "import") {
        setPlanFile(undefined);
        setPlanOpen(true);
      }
    } catch (e) {
      s.setError(
        e instanceof Error ? e.message : "Creazione progetto fallita.",
      );
    }
  }
  async function showProjects() {
    try {
      await flushSave();
      await refreshProjects();
      setPage("projects");
    } catch (e) {
      s.setError(e instanceof Error ? e.message : "Archivio non disponibile.");
    }
  }
  async function refreshProjects() {
    setProjects(await repository.listHeaders());
    setArchiveError(repository.listError);
  }
  const takenProjectCodes = async () =>
    (await repository.listHeaders()).map((project) => project.code);
  async function importFile(file: File) {
    useProjectStore.getState().beginBusy("Lettura del progetto", true);
    try {
      const incoming = await importProjectFile(file, (phase) =>
        useProjectStore
          .getState()
          .beginBusy(importPhaseLabels[phase] ?? "Lettura del progetto", true),
      );
      useProjectStore.getState().beginBusy("Salvataggio del progetto");
      await flushSave();
      // Solo esistenza: aprire il progetto trovato ricomputerebbe geometria
      // che qui non serve. Un record illeggibile conta come esistente, cosi
      // l'import continua con un id nuovo invece di fallire.
      const existing = await repository
        .getStored(incoming.id)
        .catch(() => true as const);
      const takenCodes = await takenProjectCodes();
      const incomingCode = normalizeProjectCode(incoming.code);
      const imported = existing
        ? duplicateProject(incoming, `${incoming.name} — importato`, takenCodes)
        : takenCodes.some((code) => normalizeProjectCode(code) === incomingCode)
          ? { ...incoming, code: uniqueProjectCode(takenCodes) }
          : { ...incoming, code: incomingCode };
      // Il file importato è già il dato: niente ricomputa prima di archiviarlo.
      await repository.save(imported, { asIs: true });
      await repository.setActiveId(imported.id);
      // Il progetto importato si apre così com'è: i valori sono già nel file.
      s.loadStored(imported);
      setPage("editor");
      useProjectStore.getState().repairImported();
    } catch (e) {
      s.setError(e instanceof Error ? e.message : "Importazione fallita.");
    } finally {
      useProjectStore.getState().endBusy();
    }
  }
  async function saveAs() {
    if (!p) return;
    const name = window.prompt("Salva con nome", p.name);
    if (!name?.trim()) return;
    try {
      await flushSave();
      const copy = duplicateProject(p, name.trim(), await takenProjectCodes());
      await repository.save(copy);
      await repository.setActiveId(copy.id);
      s.load(copy);
    } catch {
      s.setError("Salvataggio con nome fallito.");
    }
  }
  async function resolveSaveConflict(copy: boolean) {
    const current = useProjectStore.getState().project;
    if (!current) return;
    if (
      !copy &&
      !window.confirm(
        "Caricare la versione nell’archivio e sostituire le modifiche non salvate? Salva prima una copia se vuoi conservarle.",
      )
    )
      return;
    try {
      await settlePendingSaves();
      if (!copy) await repository.setActiveId(current.id);
      const next = copy
        ? duplicateProject(
            current,
            `${current.name} — copia locale`,
            await takenProjectCodes(),
          )
        : await repository.get(current.id);
      if (!next) {
        s.setError(
          "Il progetto è stato eliminato dall’archivio. Salva una copia delle tue modifiche per conservarle.",
        );
        return;
      }
      if (copy) {
        await repository.save(next);
        await repository.setActiveId(next.id);
      }
      s.load(next);
      setPage("editor");
    } catch (error) {
      s.setError(
        error instanceof Error
          ? error.message
          : "Recupero del progetto fallito. Esporta le tue modifiche per conservarle.",
      );
    }
  }
  async function downloadSkp() {
    if (!p || skpBusy) return;
    await beforeExport("technical", runSkp);
  }
  async function downloadObjectSkp(sketchupId: string, fileBase: string) {
    if (!p || skpBusy) return;
    await beforeExport("technical", () =>
      runSkp({ onlySketchupId: sketchupId, fileBase }),
    );
  }
  async function runSkp(opts?: { onlySketchupId?: string; fileBase?: string }) {
    if (!p) return;
    setSkpBusy(true);
    try {
      await (
        await import("@/services/render3d/sketchup")
      ).downloadSketchup(p, s.activeFloorId, opts);
    } catch (error) {
      s.setError(
        error instanceof Error
          ? error.message
          : "Esportazione SKP non riuscita.",
      );
    } finally {
      setSkpBusy(false);
    }
  }
  async function createPdf(
    preview: boolean,
    variant: "complete" | "summary" = dossierVariant,
  ) {
    if (!p) return;
    const scope = dossierPrices ? "quote" : "technical";
    const run = async () => {
      setPdfBusy(true);
      setPdfProgress("Preparazione documento");
      const controller = new AbortController();
      pdfController.current = controller;
      try {
        const { generateDossier, downloadDossier } =
          await import("@/services/pdf/download");
        const scenarioId =
          dossierScenarioChoiceEffective === "auto"
            ? resolveDossierScenarioId(p)
            : dossierScenarioChoiceId(dossierScenarioChoiceEffective);
        const options = {
          variant,
          monochrome: dossierMonochrome,
          includePrices: dossierPrices,
          scenarioId,
          quality: dossierEngine,
          floorId: s.activeFloorId,
          roomId: s.selection.find((item) => item.kind === "room")?.id,
          signal: controller.signal,
          onProgress: setPdfProgress,
        };
        if (preview) {
          const document = await generateDossier(p, options);
          setPdfPreview({ ...document, scope });
        } else await downloadDossier(p, options);
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError"))
          s.setError(
            error instanceof Error
              ? error.message
              : "PDF non generato. Riprovare.",
          );
      } finally {
        setPdfBusy(false);
        pdfController.current = null;
        setPdfProgress("");
      }
    };
    // L'anteprima resta libera; il file vero passa dai controlli.
    if (preview) await run();
    else await beforeExport(scope, run);
  }
  async function downloadPdfPreview() {
    if (!pdfPreview) return;
    await beforeExport(pdfPreview.scope, () =>
      downloadFile(pdfPreview.name, pdfPreview.blob),
    );
  }
  async function createPlenumsPdf() {
    if (!p || pdfBusy) return;
    await beforeExport("technical", async () => {
      setPdfBusy(true);
      try {
        const { downloadPlenums } = await import("@/services/pdf/download");
        const scenarioId =
          dossierScenarioChoiceEffective === "auto"
            ? resolveDossierScenarioId(p)
            : dossierScenarioChoiceId(dossierScenarioChoiceEffective);
        await downloadPlenums(p, { scenarioId });
      } catch (error) {
        s.setError(
          error instanceof Error
            ? error.message
            : "Plenum non generati. Riprovare.",
        );
      } finally {
        setPdfBusy(false);
      }
    });
  }
  async function createMaterialsPdf() {
    if (!p || pdfBusy) return;
    await beforeExport("technical", async () => {
      setPdfBusy(true);
      try {
        const { downloadMaterials } = await import("@/services/pdf/download");
        const scenarioId =
          dossierScenarioChoiceEffective === "auto"
            ? resolveDossierScenarioId(p)
            : dossierScenarioChoiceId(dossierScenarioChoiceEffective);
        await downloadMaterials(p, {
          monochrome: dossierMonochrome,
          scenarioId,
        });
      } catch (error) {
        s.setError(
          error instanceof Error
            ? error.message
            : "Distinta materiali non generata. Riprovare.",
        );
      } finally {
        setPdfBusy(false);
      }
    });
  }
  async function exportMaterialsEasyfatt() {
    if (!p || pdfBusy) return;
    try {
      const [{ materialsEasyfattXlsx }, { loadEasyfattMappings }] =
        await Promise.all([
          import("@/services/export/materials-easyfatt"),
          import("@/services/export/easyfatt-mappings"),
        ]);
      const mappings = await loadEasyfattMappings();
      await beforeExport(
        "quote",
        async () => {
          setPdfBusy(true);
          try {
            const scenarioId =
              dossierScenarioChoiceEffective === "auto"
                ? resolveDossierScenarioId(p)
                : dossierScenarioChoiceId(dossierScenarioChoiceEffective);
            const bytes = materialsEasyfattXlsx(
              scenarioProject(structuredClone(p), scenarioId),
              mappings,
            );
            const name =
              p.name.replace(/[^a-zA-Z0-9àèéìòù _-]/g, "").slice(0, 100) ||
              "progetto";
            downloadFile(
              `${name}-materiali-easyfatt.xlsx`,
              new Blob([new Uint8Array(bytes)], {
                type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              }),
            );
          } catch (error) {
            s.setError(
              error instanceof Error
                ? error.message
                : "Esportazione Easyfatt non riuscita.",
            );
          } finally {
            setPdfBusy(false);
          }
        },
        mappings,
      );
    } catch (error) {
      s.setError(
        error instanceof Error
          ? error.message
          : "Codici Easyfatt non disponibili.",
      );
    }
  }
  function importRaster(file: File) {
    setPlanFile(file);
    setPlanOpen(true);
  }
  function acceptPlan(plan: ImportedPlan) {
    const state = useProjectStore.getState();
    if (!state.project) return;
    if (
      plan.background &&
      state.project.floors.find((f) => f.id === state.activeFloorId)
        ?.background &&
      !window.confirm(
        "Sostituire lo sfondo del piano? La geometria resta conservata.",
      )
    )
      return;
    state.commit((project) =>
      applyPlanImport(project, state.activeFloorId, plan),
    );
    if (!useProjectStore.getState().error) {
      setPlanOpen(false);
      setPlanFile(undefined);
      setPage("editor");
      state.setTool("select");
      setInspectorOpen(true);
    }
  }
  // I controlli percorrono tutti i flessibili: girano fuori dal thread della
  // pagina, così ruotare o trascinare non blocca il disegno. Il progetto segue
  // con calma e i controlli precedenti restano finché non arriva il nuovo esito.
  // Stanno nello store: anche i pannelli delle proprietà li riusano invece di
  // ricalcolare l'intero progetto sul thread della pagina.
  const checkedProject = useDeferredValue(p);
  const checks = useProjectStore((state) => state.checks);
  const setChecks = useProjectStore((state) => state.setChecks);
  useEffect(() => {
    if (!checkedProject) {
      setChecks([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void validateProjectOffThread(checkedProject).then((next) => {
        if (!cancelled && next) setChecks(next);
      });
    }, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [checkedProject, setChecks]);
  const errors = useMemo(
      () => checks.filter((c) => c.status === "invalid"),
      [checks],
    ),
    warnings = useMemo(
      () => checks.filter((c) => c.status === "warning"),
      [checks],
    );
  const progress = useMemo(
    () => (checkedProject ? projectProgress(checkedProject, checks) : null),
    [checkedProject, checks],
  );
  // Stima Conto Termico unica per chip, sidebar e pagina (solo con comune):
  // i componenti la ricevono via prop, con fallback memoizzato proprio.
  const contoTermicoEstimate = useMemo(() => {
    if (!p?.comune?.trim()) return null;
    const cardState = contoTermicoCardState(p);
    return cardState.kind === "estimate"
      ? estimateContoTermico(scenarioProject(p, cardState.scenarioId))
      : null;
  }, [p]);
  const contoTermicoState = p
    ? headerAmountState(p, contoTermicoEstimate)
    : null;
  const contoTermicoAmount =
    contoTermicoState?.kind === "amount" ? contoTermicoState.euro : null;
  // Canali rimasti senza percorso memorizzato (file vecchi): un solo calcolo,
  // fuori dal thread della pagina. Il risultato diventa il dato e da lì non si
  // ricalcola più: la riparazione delle collisioni non gira a ogni revisione.
  const routeRevision = useRef(-1);
  // Giro corrente del calcolo percorsi: l'ultimo comanda la scheda d'attesa.
  const routeRun = useRef(0);
  // Canali già provati senza esito (curva impossibile, catalogo assente): non
  // si ritenta a ogni modifica, altrimenti ogni commit ricrea il worker.
  const attemptedRoutes = useRef(new Map<string, Set<string>>());
  useEffect(() => {
    if (!p || checkedProject !== p) return;
    if (page !== "editor" || s.readOnly) {
      // Fuori dall'editor nessun worker rifà i percorsi: non lasciare acceso
      // lo skeleton di un calcolo che non partirà.
      const busy = useProjectStore.getState().busy;
      if (
        busy?.label === "Ricalcolo percorsi…" ||
        busy?.label.startsWith("Calcolo dei percorsi dei flessibili")
      )
        useProjectStore.getState().endBusy();
      return;
    }
    // Chiave con updatedAt: un progetto ricaricato con lo stesso id non
    // eredita i canali già provati senza esito della revisione precedente.
    const attemptedKey = `${p.id}:${p.updatedAt}`;
    if (!attemptedRoutes.current.has(attemptedKey))
      attemptedRoutes.current.set(attemptedKey, new Set());
    const attempted = attemptedRoutes.current.get(attemptedKey)!;
    const ids = ductsNeedingRoute(p).filter((id) => !attempted.has(id));
    if (!ids.length || routeRevision.current === s.revision) {
      const busy = useProjectStore.getState().busy;
      if (busy?.label === "Ricalcolo percorsi…")
        useProjectStore.getState().endBusy();
      return;
    }
    // Prima di far partire il calcolo si aspetta: due rotazioni di fila non
    // devono mettere in coda due giri di percorsi, e l'operatore non resta
    // bloccato sullo skeleton dopo la prima.
    let cancelled = false;
    const delay = window.setTimeout(() => {
      if (cancelled) return;
      routeRevision.current = s.revision;
      const label = "Calcolo dei percorsi dei flessibili";
      const run = ++routeRun.current;
      useProjectStore.getState().beginBusy(label, true);
      void (async () => {
        // Id dei canali per cui il calcolo è tornato un risultato: solo questi
        // possono finire in `attempted`. Un giro perso (null per errore o
        // timeout del worker) lascia i canali ritentabili al giro successivo.
        let computedIds: Set<string> | null = null;
        try {
          const ducts = await calculateRoutesOffThread(
            p,
            ids,
            (done, total) => {
              if (routeRun.current === run)
                useProjectStore
                  .getState()
                  .beginBusy(`${label} (${done}/${total})`, true);
            },
          );
          const current = useProjectStore.getState();
          if (
            cancelled ||
            !ducts ||
            current.project?.id !== p.id ||
            current.project.updatedAt !== p.updatedAt
          )
            return;
          computedIds = new Set(ducts.map((duct) => duct.id));
          // Un risultato identico non deve creare una revisione: l'effetto
          // ripartirebbe e rifarebbe lo stesso calcolo.
          const changed = ducts.some((duct) => {
            const before = p.ducts?.find((item) => item.id === duct.id);
            return (
              !before ||
              before.routing !== duct.routing ||
              before.decisionOrigin !== duct.decisionOrigin ||
              JSON.stringify(before.waypoints) !==
                JSON.stringify(duct.waypoints)
            );
          });
          if (changed) current.applyCalculatedRoutes(ducts);
        } catch {
          // La validazione resta la fonte degli avvisi.
        } finally {
          const current = useProjectStore.getState();
          // Un giro più recente ha la sua scheda: non spegnerla con il
          // risultato vecchio. L'ultimo giro invece la spegne sempre.
          if (routeRun.current !== run) return;
          // "Ricalcolo percorsi…" acceso da un nuovo rilascio mentre questo
          // giro era in volo: lo spegnerà il giro del rilascio, non il vecchio.
          // Altrimenti la pianta ricalcolerebbe i percorsi sul thread della
          // pagina proprio nel momento che lo skeleton vuole evitare.
          if (current.busy?.label === "Ricalcolo percorsi…") return;
          if (current.project?.id === p.id && computedIds) {
            // Si segnano come provati solo i canali rimasti senza percorso: un
            // canale congelato non va ricordato, altrimenti una nuova opzione di
            // percorso (stanze, ventaglio) non lo rifarebbe. E solo se il giro
            // ha restituito un risultato: con `null` restano ritentabili.
            const pending = new Set(ductsNeedingRoute(current.project));
            for (const id of ids)
              if (computedIds.has(id) && pending.has(id)) attempted.add(id);
          }
          current.endBusy();
        }
      })();
    }, 900);
    return () => {
      cancelled = true;
      window.clearTimeout(delay);
    };
  }, [p, checkedProject, page, s.readOnly, s.revision]);
  const effectiveCheckFloor = p?.floors.some((item) => item.id === checkFloor)
    ? checkFloor
    : "";
  const checkRooms =
    p?.rooms.filter(
      (room) => !effectiveCheckFloor || room.floorId === effectiveCheckFloor,
    ) ?? [];
  const effectiveCheckRoom = checkRooms.some((room) => room.id === checkRoom)
    ? checkRoom
    : "";
  const errorCount = errors.length;
  const warningCount = warnings.length;
  const visibleChecks = useMemo(
    () =>
      p
        ? filterProjectChecks(p, checks, {
            status: checkStatus,
            floorId: effectiveCheckFloor,
            roomId: effectiveCheckRoom,
          })
        : [],
    [p, checks, checkStatus, effectiveCheckFloor, effectiveCheckRoom],
  );
  const visibleProjects = projects
    .filter((project) => {
      const needle = projectSearch.trim().toLocaleLowerCase("it-IT");
      return (
        project.name.toLocaleLowerCase("it-IT").includes(needle) ||
        project.code.toLocaleLowerCase("it-IT").includes(needle)
      );
    })
    .toSorted((a, b) =>
      projectOrder === "name"
        ? a.name.localeCompare(b.name, "it-IT")
        : b.updatedAt.localeCompare(a.updatedAt),
    );
  function showCheck(check: Check) {
    if (!p) return;
    const target = resolveCheckTarget(p, check.entityId);
    if (!target) {
      s.setError(
        "Elemento non più disponibile. Ricalcola i controlli del progetto.",
      );
      return;
    }
    s.setFloor(target.floorId);
    s.select(target.selection);
    s.setTool(
      check.code === "scale" &&
        p.floors.find((f) => f.id === target.floorId)?.background
        ? "calibrate"
        : "select",
    );
    s.setView("2d");
    if (p.ducts?.some((duct) => duct.id === check.entityId))
      setFlexibleOpen(true);
    useProjectStore.setState({ presentation: false, installationPlanId: null });
    setInspectorOpen(true);
    revealedCheck.current = check;
    setPage("editor");
  }
  // Vista scenario attivo: stesse stanze, systemType dei soli impianti visibili.
  const scenarioView = useMemo(
    () => (p ? scenarioProject(p, p.activeScenarioId) : null),
    [p],
  );
  const floor = p?.floors.find((f) => f.id === s.activeFloorId),
    rooms =
      (scenarioView?.rooms ?? []).filter(
        (r) => r.floorId === s.activeFloorId,
      ) ?? [];
  /** Muri del piano attivo scelti per la falsa trave continua. */
  const chainWallIds = p
    ? s.selection
        .filter((item) => item.kind === "wall")
        .map((item) => item.id)
        .filter((id) =>
          p.walls.some(
            (wall) => wall.id === id && wall.floorId === s.activeFloorId,
          ),
        )
    : [];
  /** I muri scelti formano davvero una fila? Il comando si spegne se no. */
  const chainReady = p ? canBeamChain(p, s.activeFloorId, chainWallIds) : false;
  const chainReason =
    chainWallIds.length < 2
      ? "servono almeno due muri del piano attivo"
      : chainReady
        ? "catena pronta"
        : "i muri scelti non sono una fila continua";
  const ductedSelection =
    s.selection.length > 0 &&
    s.selection.every(
      (item) =>
        item.kind === "device" &&
        (p?.airTerminals.some((terminal) => terminal.id === item.id) ||
          p?.ductedDrafts?.some((draft) => draft.id === item.id) ||
          p?.hydronicSystems?.some(
            (system) => system.outdoorUnit.id === item.id,
          ) ||
          p?.hvacSystems.some(
            (system) =>
              system.type === "ducted" &&
              system.indoorUnits.some((unit) => unit.id === item.id),
          )),
    );
  const propertySelection = p ? selectionWithProperties(p, s.selection) : [];
  const terminalOnlySelected =
    s.selection.length > 0 &&
    s.selection.every(
      (item) =>
        item.kind === "device" &&
        p?.airTerminals.some((terminal) => terminal.id === item.id),
    );
  const inspectorAvailable =
    propertySelection.length > 0 && (!ductedSelection || terminalOnlySelected);
  const pillarSelected = !!p?.pillars?.some((pillar) =>
    s.selection.some((item) => item.id === pillar.id),
  );
  useEffect(() => {
    // Falsa trave/pilastro: il clic apre subito la scheda dove si cambia lo
    // spessore, anche dalla vista 3D. Stesso per la bocchetta, le cui
    // proprietà vivono nel pannello destro anche in 3D.
    if (pillarSelected || terminalOnlySelected) setInspectorOpen(true);
  }, [pillarSelected, terminalOnlySelected]);
  const closeFlexible = () => {
    setFlexibleOpen(false);
    s.select(null);
  };
  const showInspector =
    inspectorOpen &&
    (s.view !== "3d" || pillarSelected || terminalOnlySelected) &&
    inspectorAvailable;
  const ActiveDrawingIcon =
    tools.find((tool) => tool.id === s.tool && tool.id !== "select")?.icon ??
    PencilSimple;
  const visibleTools = rooms.length
    ? tools.filter((tool) => tool.id !== "select")
    : tools;
  const toolButton = (t: (typeof tools)[number]) => (
    <button
      type="button"
      key={t.id}
      className="bottone"
      title={`${t.label} (${t.shortcut})`}
      aria-label={t.label}
      aria-keyshortcuts={t.id === "select" ? "Space" : t.shortcut}
      aria-pressed={
        t.id === "wall"
          ? s.tool === "wall" && s.drawKind === "wall"
          : s.tool === t.id
      }
      onClick={(event) => {
        s.setTool(t.id);
        if (t.id === "wall") s.setDrawKind("wall");
        closeMenu(event);
      }}
    >
      <t.icon size={18} aria-hidden="true" />
      <span>{t.id === "wall" ? "Muro dritto" : t.label}</span>
      <kbd>{t.shortcut}</kbd>
    </button>
  );
  // Banco da disegno: puntatore, poi i corpi che si tracciano, poi rilievo e
  // vista. Creare una stanza è un comando a sé, in fondo alla barra.
  const drawingPalette = (
    <>
      {visibleTools.filter((tool) => tool.id === "select").map(toolButton)}
      {!rooms.length && (
        <span className="divisore-strumenti" aria-hidden="true" />
      )}
      {visibleTools
        .filter((tool) => ["wall", "wall-curve", "beam"].includes(tool.id))
        .map(toolButton)}
      <button
        type="button"
        className="bottone"
        aria-label="Falsa trave"
        title="Disegna una falsa trave cava in cartongesso"
        aria-pressed={s.tool === "wall" && s.drawKind === "beamCasing"}
        onClick={(event) => {
          s.setDrawKind("beamCasing");
          s.setTool("wall");
          closeMenu(event);
        }}
      >
        <FrameCorners size={18} aria-hidden="true" />
        <span>Falsa trave</span>
      </button>
      <button
        type="button"
        className="bottone"
        aria-label="Falso pilastro"
        title="Disegna un finto pilastro cavo in cartongesso"
        aria-pressed={s.tool === "wall" && s.drawKind === "drywall"}
        onClick={(event) => {
          s.setDrawKind("drywall");
          s.setTool("wall");
          closeMenu(event);
        }}
      >
        <Columns size={18} aria-hidden="true" />
        <span>Falso pilastro</span>
      </button>
      {rooms.length > 0 && (
        <>
      <button
        type="button"
        className="bottone"
        aria-label="Falsa trave da bocchetta"
        title="Falsa trave da bocchetta: crea la trave cava sulla bocchetta a parete alta (resta attivo, Escape disarma)"
        aria-pressed={s.planPlacementTool === "terminalBeam"}
        onClick={(event) => {
          s.setTool("select");
          if (rooms.length) s.select(null);
          s.setError(null);
          // Riarmo stesso mode: transizione select -> terminalBeam fa scattare
          // la subscribe di reset in GDC (niente frame disarmato: stesso handler).
          if (s.planPlacementTool === "terminalBeam")
            useProjectStore.setState({ planPlacementTool: "select" });
          useProjectStore.setState({ planPlacementTool: "terminalBeam" });
          closeMenu(event);
        }}
      >
        <EquipmentIcon type="beam" />
        <span>Falsa trave da bocchetta</span>
      </button>
      <button
        type="button"
        className="bottone"
        aria-label="Finto pilastro da bocchetta"
        title="Finto pilastro da bocchetta: crea la cassa sulla bocchetta a parete (resta attivo, Escape disarma)"
        aria-pressed={s.planPlacementTool === "terminalCasing"}
        onClick={(event) => {
          s.setTool("select");
          if (rooms.length) s.select(null);
          s.setError(null);
          // Riarmo stesso mode: transizione select -> terminalCasing fa scattare
          // la subscribe di reset in GDC (niente frame disarmato: stesso handler).
          if (s.planPlacementTool === "terminalCasing")
            useProjectStore.setState({ planPlacementTool: "select" });
          useProjectStore.setState({ planPlacementTool: "terminalCasing" });
          closeMenu(event);
        }}
      >
        <EquipmentIcon type="drywall" />
        <span>Finto pilastro da bocchetta</span>
      </button>
        </>
      )}
      <span className="divisore-strumenti" aria-hidden="true" />
      {visibleTools
        .filter((tool) => ["measure", "pan"].includes(tool.id))
        .map(toolButton)}
      <button
        type="button"
        className="bottone strumento-stanza"
        aria-label="Stanza rettangolare"
        title="Stanza rettangolare (R)"
        aria-keyshortcuts="R"
        onClick={(event) => {
          closeMenu(event);
          setRectangleOpen(true);
        }}
      >
        <Square size={18} aria-hidden="true" />
        <span>Stanza rettangolare</span>
        <kbd>R</kbd>
      </button>
    </>
  );
  const drawingTools = (
    <details className="menu-progetto" name="workspace-menus">
      <summary
        className="bottone piccolo"
        aria-label="Disegno e misure"
        title={
          s.tool === "select"
            ? "Disegno e misure"
            : `${tools.find((tool) => tool.id === s.tool)?.label ?? "Disegno"} attivo · Disegno e misure`
        }
        data-active={s.tool !== "select"}
      >
        <ActiveDrawingIcon size={20} aria-hidden="true" />
      </summary>
      <div className="strumenti-disegno">{drawingPalette}</div>
    </details>
  );
  // Pianta con strumenti di posa (vista 2D).
  const planView = !p ? null : rooms.length > 0 ? (
    <GraphicalDuctedConfigurator
      key={`${p.id}-${s.activeFloorId}`}
      project={p}
      room={rooms[0]}
      mainPlan
      drawingTools={drawingTools}
      editFlexible={flexibleOpen}
      onCloseFlexible={closeFlexible}
    />
  ) : (
    <Editor2D key={`${p.id}-${s.activeFloorId}`} />
  );
  // Indicatore d'attesa: chip immediato al drop, scheda centrata dopo 150 ms
  // per non lampeggiare sulle operazioni veloci. Il salvataggio ha già il suo
  // stato in testata: qui coprirebbe la pianta a ogni tratto tracciato.
  // È un componente a sé: il progresso del ricalcolo aggiorna lui solo, non
  // l'applicazione intera, così la pianta resta navigabile.
  return (
    <div
      className={`app hvac-app ${navigationOpen ? "" : "navigazione-compatta"} ${s.presentation ? "modo-cliente" : ""}`}
    >
      <input
        ref={fileInput}
        type="file"
        accept=".hvacproj"
        hidden
        data-testid="project-file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importFile(file);
          e.target.value = "";
        }}
      />
      <input
        ref={rasterInput}
        type="file"
        accept=".dxf,.pdf,.dwg,image/png,image/jpeg,image/webp"
        hidden
        data-testid="raster-file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importRaster(file);
          e.target.value = "";
        }}
      />
      <aside className="barra-lato" id="navigazione-progetto">
        <div className="marchio">
          <span className="bollo">
            <Image
              src="/logo.svg"
              alt="Auris"
              width={44}
              height={36}
              unoptimized
            />
          </span>
          <span className="testo-marchio">
            <strong className="nome-marchio">Auris</strong>
            <small>Configuratore tecnico</small>
          </span>
        </div>
        <div className="gruppo-voci">Progettazione</div>
        <nav className="voci" aria-label="Navigazione principale">
          <button
            className={`voce-nav ${page === "editor" ? "attiva" : ""}`}
            aria-current={page === "editor" ? "page" : undefined}
            aria-label="Planimetria"
            title="Planimetria"
            onClick={() => setPage("editor")}
          >
            <Blueprint weight="bold" /> Planimetria
          </button>
          <button
            className={`voce-nav ${page === "projects" ? "attiva" : ""}`}
            aria-current={page === "projects" ? "page" : undefined}
            aria-label="Progetti"
            title="Progetti locali e condivisi"
            onClick={() => void showProjects()}
          >
            <FolderOpen weight="bold" /> Progetti
          </button>
          <button
            className={`voce-nav ${page === "checks" ? "attiva" : ""}`}
            aria-current={page === "checks" ? "page" : undefined}
            aria-label="Controlli"
            title="Controlli"
            onClick={() => setPage("checks")}
            disabled={!p}
          >
            <ListChecks weight="bold" /> Controlli{" "}
            {p && (
              <span className="conta">{errors.length + warnings.length}</span>
            )}
          </button>
          <button
            className={`voce-nav ${page === "conto-termico" ? "attiva" : ""}`}
            aria-current={page === "conto-termico" ? "page" : undefined}
            aria-label={
              contoTermicoAmount !== null
                ? `Conto Termico stimato ${formatNumber(contoTermicoAmount, 0)} €: apri la pagina Conto Termico`
                : "Conto Termico"
            }
            title="Conto Termico"
            onClick={() => setPage("conto-termico")}
            disabled={!p}
          >
            <Coins weight="bold" /> Conto Termico{" "}
            {contoTermicoAmount !== null && (
              <span className="importo-voce">
                {formatNumber(contoTermicoAmount, 0)} €
              </span>
            )}
          </button>
          <button
            className={`voce-nav ${page === "catalogs" ? "attiva" : ""}`}
            aria-current={page === "catalogs" ? "page" : undefined}
            aria-label="Cataloghi tecnici"
            title="Cataloghi tecnici"
            onClick={() => setPage("catalogs")}
          >
            <Books weight="bold" />
            Cataloghi tecnici
          </button>
          {identity?.role === "admin" && (
            <button
              className={`voce-nav ${page === "users" ? "attiva" : ""}`}
              aria-current={page === "users" ? "page" : undefined}
              aria-label="Gestione utenti"
              title="Gestione utenti"
              onClick={() => setPage("users")}
            >
              <Users weight="bold" />
              Gestione utenti
            </button>
          )}
          {identity?.role === "admin" && (
            <button
              className={`voce-nav ${page === "license" ? "attiva" : ""}`}
              aria-current={page === "license" ? "page" : undefined}
              aria-label="Licenza"
              title="Licenza"
              onClick={() => setPage("license")}
            >
              <Key weight="bold" />
              Licenza
            </button>
          )}
        </nav>
        {p && (
          <div className="navigazione-piano">
            <div className="gruppo-voci">Piani e ambienti</div>
            <SidebarSelect
              ariaLabel="Piano attivo"
              value={s.activeFloorId}
              options={p.floors.map((f) => ({ value: f.id, label: f.name }))}
              onChange={(value) => s.setFloor(value)}
            />
            {p.scenarios.length > 0 && (
              <>
                <SidebarSelect
                  ariaLabel="Scenario attivo"
                  value={
                    p.scenarios.some((s) => s.id === p.activeScenarioId)
                      ? (p.activeScenarioId as string)
                      : p.scenarios.some((s) => s.id === p.finalScenarioId)
                        ? (p.finalScenarioId as string)
                        : p.scenarios[0].id
                  }
                  options={[
                    ...p.scenarios.map((scenario) => ({
                      value: scenario.id,
                      label: `${scenario.label}${scenario.id === p.finalScenarioId ? " (finale)" : ""}${
                        scenario.approval?.status === "approved"
                          ? " ✓ approvata"
                          : scenario.approval?.status === "proposed"
                            ? " · proposta"
                            : scenario.approval?.status === "rejected"
                              ? " · rifiutata"
                              : ""
                      }`,
                    })),
                  ]}
                  onChange={(value) =>
                    s.commit((current) => ({
                      ...current,
                      activeScenarioId:
                        value ||
                        current.scenarios.find(
                          (s) => s.id === current.finalScenarioId,
                        )?.id ||
                        current.scenarios[0]?.id ||
                        null,
                    }))
                  }
                />
                {(() => {
                  const active = p.scenarios.find(
                    (scenario) => scenario.id === p.activeScenarioId,
                  );
                  return active?.approval ? (
                    <span className="nota-navigazione">
                      {active.label}:{" "}
                      {active.approval.status === "approved"
                        ? "✓ approvata"
                        : active.approval.status === "proposed"
                          ? "proposta"
                          : active.approval.status === "rejected"
                            ? "rifiutata"
                            : "bozza"}
                      {active.approval.by
                        ? ` da ${active.approval.by}`
                        : ""}
                    </span>
                  ) : null;
                })()}
              </>
            )}
            <ProposalDialog project={p} />
            <button
              className="aggiungi-piano"
              onClick={() => {
                const name = window.prompt(
                  "Nome nuovo piano",
                  `Piano ${p.floors.length}`,
                );
                if (name?.trim()) {
                  const id = newId();
                  s.commit((p) => ({
                    ...p,
                    floors: [
                      ...p.floors,
                      {
                        id,
                        name: name.trim(),
                        elevationM: p.floors.length * 3,
                        scaleVerified: true,
                        background: null,
                        importAnalysis: null,
                      },
                    ],
                  }));
                  s.setFloor(id);
                }
              }}
            >
              <Plus weight="bold" /> Aggiungi piano
            </button>
            <button
              className="aggiungi-piano"
              disabled={s.readOnly || p.scenarios.length >= 20}
              title={
                s.readOnly
                  ? "Progetto in sola lettura"
                  : p.scenarios.length >= 20
                    ? "Limite di 20 alternative raggiunto"
                    : undefined
              }
              onClick={() => {
                const used = new Set(
                  p.scenarios.map((scenario) =>
                    scenario.label.trim().toLowerCase(),
                  ),
                );
                // Con 0 scenari la prima creazione promuove il legacy ad
                // «Alternativa 1»: il nuovo scenario parte da 2.
                let nextNumber = p.scenarios.length === 0 ? 2 : 1;
                while (used.has(`alternativa ${nextNumber}`)) nextNumber += 1;
                const name = window.prompt(
                  "Nome nuova alternativa",
                  `Alternativa ${nextNumber}`,
                );
                if (name?.trim()) {
                  let label = name.trim().slice(0, 100);
                  // Niente surrogate solitario a fine nome dopo il taglio.
                  const lastCode = label.charCodeAt(label.length - 1);
                  if (lastCode >= 0xd800 && lastCode <= 0xdbff)
                    label = label.slice(0, -1);
                  // `createScenario` attiva già il nuovo scenario.
                  s.commit((cur) => createScenario(cur, label));
                }
              }}
            >
              <Plus weight="bold" /> Aggiungi alternativa
            </button>
            <div className="stanze-nav">
              {rooms.map((r) => (
                <button
                  key={r.id}
                  className={`stanza-nav ${s.selection.some((v) => v.id === r.id) ? "attiva" : ""}`}
                  aria-pressed={s.selection.some((v) => v.id === r.id)}
                  onClick={(e) => {
                    // Plenum in scelta percorso: il clic sulla stanza aggiunge o
                    // toglie quella stanza, come in pianta.
                    const store = useProjectStore.getState();
                    if (store.routePickPlenumId) {
                      store.toggleRouteRoom(r.id);
                      setPage("editor");
                      return;
                    }
                    s.select({ kind: "room", id: r.id }, e.shiftKey);
                    setPage("editor");
                  }}
                >
                  <span className="nome-ambiente-nav">
                    {r.systemType === "radiator" ? (
                      <Drop weight="bold" size={17} aria-hidden="true" />
                    ) : r.systemType === "ducted" ? (
                      <Wind weight="bold" size={17} aria-hidden="true" />
                    ) : r.systemType === "floorHeating" ? (
                      <Waves weight="bold" size={17} aria-hidden="true" />
                    ) : r.systemType === "split" || r.systemType === "vrv" ? (
                      <Snowflake weight="bold" size={17} aria-hidden="true" />
                    ) : (
                      <Door weight="bold" size={17} aria-hidden="true" />
                    )}
                    {r.name}
                  </span>
                  <small>{formatNumber(r.netAreaM2)} m²</small>
                </button>
              ))}
              {!rooms.length && (
                <p className="nessuna-stanza">
                  Nessun ambiente. Crea una stanza o chiudi un contorno.
                </p>
              )}
            </div>
          </div>
        )}
        <div className="piede-lato">
          <span className="locale-indicatore">{userName || "Auris"}</span>
          <small>Archivio sul dispositivo</small>
          <span className="credito-sviluppatore">
            realizzato da ivanbuonocore.dev
          </span>
        </div>
      </aside>
      <div className="contenuto contenuto-hvac">
        <header className="testata testata-hvac">
          <button
            className="bottone tenue comando-icona"
            aria-label="Pannello ambienti"
            title="Mostra o nascondi ambienti e navigazione"
            aria-expanded={navigationOpen}
            aria-controls="navigazione-progetto"
            onClick={() => setNavigationOpen((open) => !open)}
          >
            <SidebarSimple aria-hidden="true" />
          </button>
          <div className="titolo-progetto">
            <h1>
              {page === "projects"
                ? "Progetti"
                : page === "catalogs"
                  ? "Cataloghi tecnici"
                  : page === "checks"
                    ? "Controlli"
                    : page === "conto-termico"
                      ? "Conto Termico"
                      : page === "users"
                      ? "Gestione utenti"
                      : page === "license"
                        ? "Licenza"
                        : page === "settings"
                          ? "Impostazioni progetto"
                          : (p?.name ?? "Il tuo spazio di progettazione")}
            </h1>
            <p className="sottotitolo-progetto">
              {page === "editor"
                ? "Planimetrie, ambienti e impianti"
                : "Staiano Point"}
            </p>
          </div>
          <div className="azioni-testata">
            <UpdateControl />
            {p && identity && (
              <ProjectSharing
                key={p.id}
                project={p}
                username={identity.username}
              />
            )}
            {p && identity && (
              <ProjectComments
                project={p}
                author={userName || identity.username}
                username={identity.username}
                isAdmin={identity.role === "admin"}
                selection={s.selection}
              />
            )}
            {p && (
              <HeaderScenarioAmount
                project={p}
                estimate={contoTermicoEstimate}
                readOnly={s.readOnly}
                onSelectScenario={(id) =>
                  s.commit((current) => ({
                    ...current,
                    activeScenarioId: id,
                  }))
                }
                onRenameScenario={(id, label) =>
                  s.commit((current) => renameScenario(current, id, label))
                }
                onOpenContoTermico={() => setPage("conto-termico")}
              />
            )}
            {p && page === "editor" && (
              <div
                className="comandi-rapidi"
                role="group"
                aria-label="Comandi rapidi progetto"
              >
                <button
                  className="bottone tenue comando-icona"
                  aria-label="Salva"
                  title="Salva (Ctrl+S)"
                  onClick={() => void saveCurrent().catch(() => {})}
                >
                  <FloppyDisk aria-hidden="true" />
                </button>
                <button
                  className="bottone tenue comando-icona"
                  aria-label="Annulla"
                  title="Annulla (Ctrl+Z)"
                  disabled={!s.past.length || s.readOnly}
                  onClick={s.undo}
                >
                  <ArrowCounterClockwise aria-hidden="true" />
                </button>
                <button
                  className="bottone tenue comando-icona"
                  aria-label="Ripristina"
                  title="Ripristina (Ctrl+Y)"
                  disabled={!s.future.length || s.readOnly}
                  onClick={s.redo}
                >
                  <ArrowClockwise aria-hidden="true" />
                </button>
                <button
                  className="bottone tenue comando-icona"
                  aria-label="Scarica dossier sintetico PDF"
                  title={
                    pdfBusy ? pdfProgress : "Scarica dossier sintetico PDF"
                  }
                  disabled={pdfBusy}
                  aria-busy={pdfBusy}
                  onClick={() => void createPdf(false, "summary")}
                >
                  <FilePdf aria-hidden="true" />
                </button>
              </div>
            )}
            {/* Fuori dallo stato di salvataggio: lì il secondo testo sparisce
                nelle testate strette. */}
            {s.repairing && (
              <span
                className="stato-salvataggio"
                role="status"
                title="Ottimizzo i percorsi dei flessibili"
              >
                Ottimizzo…
              </span>
            )}
            <span
              className={`stato-salvataggio ${s.saveStatus === "error" ? "errore" : s.saveStatus === "saved" ? "salvato" : ""}`}
              role="status"
            >
              <span data-testid="save-status">
                {!p
                  ? "Locale"
                  : s.saveStatus === "saved"
                    ? "Salvato"
                    : s.saveStatus === "saving"
                      ? "Salvataggio…"
                      : s.saveStatus === "error"
                        ? "Non salvato"
                        : "Caricamento…"}
              </span>
              {p && (
                <span
                  className={
                    s.saveStatus === "saved" ? undefined : "segnaposto"
                  }
                >
                  {p && repository.isShared(p.id)
                    ? "sul server condiviso"
                    : "su questo dispositivo"}
                </span>
              )}
            </span>
            <button
              className="bottone nuovo-progetto"
              aria-label="Nuovo progetto"
              title="Nuovo progetto"
              onClick={() => {
                setComuneNuovo(null);
                setNewDialog("choose");
              }}
            >
              <FilePlus aria-hidden="true" />
              Nuovo
            </button>
            <details className="menu-progetto menu-file" name="workspace-menus">
              <summary className="bottone">
                <Files aria-hidden="true" /> File
              </summary>
              <div className="comandi-progetto">
                <header className="file-head">
                  <strong>File</strong>
                  <span>Progetto, documenti ed esportazioni</span>
                </header>

                <section className="file-section">
                  <h2 className="titolo-menu">Progetto</h2>
                  {p && (
                    <div className="file-primary">
                      <button
                        className="bottone pieno"
                        title="Salva (Ctrl+S)"
                        aria-label="Salva progetto"
                        onClick={(event) => {
                          void saveCurrent().catch(() => {});
                          closeMenu(event);
                        }}
                      >
                        <FloppyDisk aria-hidden="true" />
                        Salva progetto
                      </button>
                      <button
                        className="bottone chiara"
                        onClick={() => void saveAs()}
                      >
                        <FloppyDiskBack aria-hidden="true" />
                        Salva con nome
                      </button>
                    </div>
                  )}
                  <div className="file-list">
                    <button
                      className="bottone"
                      onClick={(event) => {
                        fileInput.current?.click();
                        closeMenu(event);
                      }}
                    >
                      <FolderOpen aria-hidden="true" />
                      Apri progetto
                    </button>
                    {p && (
                      <>
                        <button
                          className="bottone"
                          onClick={(event) => {
                            try {
                              exportProject(p);
                              closeMenu(event);
                            } catch {
                              s.setError(
                                "Esportazione non riuscita. Verificare il progetto.",
                              );
                            }
                          }}
                        >
                          <Export aria-hidden="true" />
                          Esporta copia del progetto
                        </button>
                        <button
                          className="bottone"
                          onClick={() => {
                            const name = window.prompt("Nome progetto", p.name);
                            if (name?.trim())
                              s.commit((p) => ({ ...p, name: name.trim() }));
                          }}
                        >
                          <PencilSimple aria-hidden="true" />
                          Rinomina progetto
                        </button>
                        <button
                          className="bottone"
                          onClick={(event) => {
                            void refreshProjects();
                            setPage("settings");
                            closeMenu(event);
                          }}
                        >
                          <GearSix aria-hidden="true" />
                          Impostazioni progetto e piani
                        </button>
                      </>
                    )}
                  </div>
                </section>

                {p && (
                  <section className="file-section">
                    <h2 className="titolo-menu">Documenti</h2>
                    <div className="file-options">
                      <label className="opzione-render-pdf">
                        Documento{" "}
                        <select
                          aria-label="Tipo dossier"
                          value={dossierVariant}
                          disabled={pdfBusy}
                          onChange={(e) =>
                            setDossierVariant(
                              e.target.value as "complete" | "summary",
                            )
                          }
                        >
                          <option value="complete">Dossier completo</option>
                          <option value="summary">Dossier sintetico</option>
                        </select>
                      </label>
                      {p.scenarios.length > 0 && (
                        <label className="opzione-render-pdf">
                          Scenario dossier{" "}
                          <select
                            aria-label="Scenario dossier"
                            value={dossierScenarioChoiceEffective}
                            disabled={pdfBusy}
                            onChange={(e) =>
                              setDossierScenarioChoice(e.target.value)
                            }
                          >
                            <option value="auto">
                              {dossierActiveScenario
                                ? `Automatico (attivo: ${dossierActiveScenario.label})`
                                : dossierFinalScenario
                                  ? `Automatico (finale: ${dossierFinalScenario.label})`
                                  : `Automatico (primo: ${p.scenarios[0]?.label ?? ""})`}
                            </option>
                            {dossierFinalScenario && (
                              <option value={`finale:${dossierFinalScenario.id}`}>
                                Finale — {dossierFinalScenario.label}
                              </option>
                            )}
                            {dossierActiveScenario && (
                              <option value={`attivo:${dossierActiveScenario.id}`}>
                                Attivo — {dossierActiveScenario.label}
                              </option>
                            )}
                            {p.scenarios.map((scenario) => (
                              <option
                                key={scenario.id}
                                value={`scenario:${scenario.id}`}
                              >
                                {scenario.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label className="opzione-render-pdf">
                        Motore{" "}
                        <select
                          aria-label="Motore del render"
                          value={dossierEngine}
                          disabled={pdfBusy}
                          onChange={(e) =>
                            setDossierEngine(
                              e.target.value as "photo" | "path" | "fast",
                            )
                          }
                        >
                          <option value="photo">Fotografico</option>
                          <option value="path">Path tracing (migliore)</option>
                          <option value="fast">Veloce</option>
                        </select>
                      </label>
                      <div className="file-checks">
                        <label className="opzione-render-pdf">
                          <input
                            type="checkbox"
                            checked={dossierMonochrome}
                            disabled={pdfBusy}
                            onChange={(e) =>
                              setDossierMonochrome(e.target.checked)
                            }
                          />
                          Stampa in bianco e nero
                        </label>
                        <label className="opzione-render-pdf">
                          <input
                            type="checkbox"
                            checked={dossierPrices}
                            disabled={pdfBusy}
                            onChange={(e) => setDossierPrices(e.target.checked)}
                          />
                          Includi prezzi di listino
                        </label>
                        <label className="opzione-render-pdf">
                          <input
                            type="checkbox"
                            checked={
                              p.projectSettings.exportChecksEnabled !== false
                            }
                            disabled={pdfBusy}
                            onChange={(e) =>
                              s.commit((project) =>
                                withExportChecks(project, e.target.checked),
                              )
                            }
                          />
                          Controlla prima di esportare
                        </label>
                      </div>
                    </div>
                    <div className="file-primary">
                      <button
                        className="bottone pieno"
                        disabled={pdfBusy}
                        onClick={() => void createPdf(false)}
                      >
                        <FilePdf aria-hidden="true" />{" "}
                        {pdfBusy ? "Generazione PDF…" : "Dossier PDF"}
                      </button>
                      <button
                        className="bottone chiara"
                        disabled={pdfBusy}
                        onClick={() => void createPdf(true)}
                      >
                        <Eye aria-hidden="true" />
                        Anteprima PDF
                      </button>
                    </div>
                    {pdfBusy && (
                      <div className="file-progress">
                        <span role="status" className="nota">
                          {pdfProgress}
                        </span>
                        <button
                          className="bottone piccolo tenue"
                          onClick={() => pdfController.current?.abort()}
                        >
                          Annulla documento
                        </button>
                      </div>
                    )}
                    <div className="file-list">
                      <button
                        className="bottone"
                        disabled={pdfBusy}
                        onClick={() => void createMaterialsPdf()}
                      >
                        <FilePdf aria-hidden="true" />
                        Distinta materiali PDF · per stanza
                      </button>
                      <button
                        className="bottone"
                        disabled={pdfBusy}
                        onClick={() => void createPlenumsPdf()}
                      >
                        <FilePdf aria-hidden="true" />
                        Plenum mandata e ripresa PDF · macchine canalizzate
                      </button>
                      <button
                        className="bottone"
                        onClick={() => setBillOpen(true)}
                      >
                        <Receipt aria-hidden="true" />
                        Preventivo materiali
                      </button>
                    </div>
                  </section>
                )}

                {p && (
                  <section className="file-section">
                    <h2 className="titolo-menu">Per altri programmi</h2>
                    <div className="file-list">
                      <button
                        className="bottone"
                        disabled={pdfBusy}
                        onClick={() => void exportMaterialsEasyfatt()}
                      >
                        <FileXls aria-hidden="true" />
                        Materiali per Danea Easyfatt · Excel
                      </button>
                      <EasyfattXmlExport project={p} disabled={pdfBusy} />
                      <button
                        className="bottone"
                        onClick={() => sketchupSync.connected ? sketchupSync.stop() : sketchupSync.connect()}
                      >
                        <Cube aria-hidden="true" />
                        {sketchupSync.connected ? "Interrompi Live Sync SketchUp" : "Live Sync SketchUp · sperimentale"}
                      </button>
                      <p role="status">{sketchupSync.status}</p>
                      <button
                        className="bottone"
                        disabled={skpBusy}
                        aria-busy={skpBusy}
                        title="Piano attivo: planimetria importata, muri, apparecchi e canali. Geometrie e colori di base in formato SketchUp."
                        onClick={(event) => {
                          closeMenu(event);
                          void downloadSkp();
                        }}
                      >
                        <Cube aria-hidden="true" />
                        {skpBusy ? "Preparazione SKP…" : "Scarica modello SKP"}
                      </button>
                      <button
                        className="bottone"
                        onClick={(event) => {
                          closeMenu(event);
                          setArMounted(true);
                          setArOpen(true);
                        }}
                      >
                        <Cube aria-hidden="true" />
                        Realtà aumentata
                      </button>
                      <button
                        className="bottone"
                        disabled={sheetsBusy}
                        onClick={() => void downloadTechnicalSheets()}
                      >
                        <FileArrowDown aria-hidden="true" />
                        {sheetsBusy
                          ? "Preparazione schede tecniche…"
                          : "Scarica schede tecniche"}
                      </button>
                    </div>
                    {sheetsNotice && (
                      <NotificationToast message={sheetsNotice} tone="info" />
                    )}
                    <p className="file-foot">
                      Il dossier include sempre il render 3D. I codici e i
                      prezzi mancanti restano vuoti nei file per Danea.
                    </p>
                  </section>
                )}

                <form
                  action="/api/auth/logout"
                  method="post"
                  className="file-logout"
                  onSubmit={async (event) => {
                    const form = event.currentTarget;
                    event.preventDefault();
                    try {
                      await prepareLogout();
                      form.submit();
                    } catch {
                      s.setError("Salvataggio fallito. Esporta il progetto o risolvi il conflitto prima di uscire.");
                    }
                  }}
                >
                  <button
                    className="bottone tenue"
                    type="submit"
                    aria-label="Esci"
                    title="Esci"
                  >
                    <SignOut aria-hidden="true" />
                    Esci
                  </button>
                </form>
              </div>
            </details>
          </div>
        </header>
        {p && arMounted && (
          <FullscreenDialog
            open={arOpen}
            title="Realtà aumentata"
            closeLabel="Chiudi realtà aumentata"
            onClose={() => setArOpen(false)}
          >
            <ArModes
              key={p.id}
              project={scenarioView ?? p}
              selectedRoomId={s.selection.find((item) => item.kind === "room")?.id}
            />
          </FullscreenDialog>
        )}
        {billOpen && p && (
          <FullscreenDialog
            open
            title="Preventivo materiali"
            closeLabel="Chiudi preventivo"
            onClose={() => setBillOpen(false)}
          >
            <EcoclimaBill project={p} />
          </FullscreenDialog>
        )}
        {(s.error || s.saveConflict) && (
          <NotificationToast
            message={
              s.error ??
              "Conflitto di salvataggio. Conserva una copia delle tue modifiche o carica la versione nell’archivio."
            }
            className="errore-app"
            persistent={s.saveConflict}
            onDismiss={() => s.setError(null)}
          >
            {s.saveConflict && (
              <div className="azioni">
                <button
                  className="bottone piccolo"
                  onClick={() => void resolveSaveConflict(true)}
                >
                  Salva copia delle mie modifiche
                </button>
                <button
                  className="bottone piccolo"
                  onClick={() => void resolveSaveConflict(false)}
                >
                  Carica versione archivio
                </button>
              </div>
            )}
          </NotificationToast>
        )}
        {!ready ? (
          <div className="avvio-archivio">
            {bootError ? (
              <>
                <p role="status">{bootError}</p>
                <p>
                  I progetti restano salvati sul dispositivo. Riprova; se non
                  basta, chiudi le altre schede di Auris o riavvia il browser.
                </p>
                <div
                  className="azioni"
                  role="group"
                  aria-label="Recupero archivio"
                >
                  <button className="bottone" onClick={retryBoot}>
                    Riprova
                  </button>
                  <button
                    className="bottone"
                    onClick={() => window.location.reload()}
                  >
                    Ricarica la pagina
                  </button>
                </div>
              </>
            ) : (
              <p role="status">{bootPhase}…</p>
            )}
          </div>
        ) : page === "catalogs" ? (
          <CatalogAdmin />
        ) : page === "settings" && p ? (
          <ProjectSettings
            project={p}
            takenCodes={projects.map((project) => project.code)}
            onBack={() => setPage("editor")}
          />
        ) : page === "conto-termico" && p ? (
          <ContoTermicoPage
            project={p}
            estimate={contoTermicoEstimate}
            onOpenSettings={() => setPage("settings")}
            onBack={() => setPage("editor")}
          />
        ) : page === "users" && identity?.role === "admin" ? (
          <AdminUsers username={identity.username} />
        ) : page === "license" && identity?.role === "admin" ? (
          <LicensePanel />
        ) : !p && page !== "projects" ? (
          <main className="inizio">
            <h2>Da misure reali a un progetto chiaro.</h2>
            <p>
              Costruisci la planimetria, definisci gli ambienti e verifica il
              fabbisogno. I progetti restano locali finché non li condividi.
            </p>
            <label className="campo" style={{ maxWidth: "24rem" }}>
              <span id="start-coefficient-label">
                Coefficiente termico (W/m³)
              </span>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={newCoefficient}
                onChange={(event) => setNewCoefficient(event.target.value)}
                aria-describedby="start-coefficient-help"
                aria-labelledby="start-coefficient-label"
              />
              <small id="start-coefficient-help">
                Fabbisogno = volume netto × coefficiente. Usato per tutti gli
                ambienti.
              </small>
            </label>
            <div className="scelte-inizio">
              <button
                className="inizio-manuale"
                onClick={() => void newProject("manual")}
              >
                <span className="icona-inizio">
                  <PencilRuler size={28} aria-hidden="true" />
                </span>
                <strong>Disegna manualmente</strong>
                <span>Parti da zero. Muri, quote esatte e stanze.</span>
                <span className="azione-inizio">
                  Crea progetto <ArrowRight size={18} aria-hidden="true" />
                </span>
              </button>
              <button
                className="inizio-import"
                onClick={() => void newProject("import")}
              >
                <span className="icona-inizio">
                  <FileArrowUp size={28} aria-hidden="true" />
                </span>
                <strong>Importa planimetria</strong>
                <span>
                  DWG, DXF, PDF o immagini. Verifica scala e geometrie.
                </span>
                <span className="azione-inizio">
                  Carica file <ArrowRight size={18} aria-hidden="true" />
                </span>
              </button>
            </div>
            <ol className="passi-inizio" aria-label="Fasi del progetto">
              <li>
                <span>01</span> Definisci gli ambienti
              </li>
              <li>
                <span>02</span> Verifica il fabbisogno
              </li>
              <li>
                <span>03</span> Configura l’impianto
              </li>
            </ol>
            <p className="nota">
              Altezza suggerita 3,00 m. Modificabile per ogni stanza.
            </p>
          </main>
        ) : page === "projects" ? (
          <main className="pagina archivio">
            <div className="titolo-archivio">
              <h2>Archivio progetti</h2>
              <button
                className="bottone chiara"
                onClick={() => {
                  setComuneNuovo(null);
                  setNewDialog("choose");
                }}
              >
                <Plus />
                Nuovo progetto
              </button>
            </div>
            <p className="nota">
              Progetti condivisi e progetti locali di questo browser. Esporta i
              progetti in .hvacproj per conservarne una copia.
            </p>
            {archiveError && (
              <div role="alert" className="warning">
                <p>{archiveError}</p>
                <button className="bottone" onClick={() => void showProjects()}>
                  Riprova
                </button>
              </div>
            )}
            <div
              className="filtri-progetto"
              role="search"
              aria-label="Ricerca progetti"
            >
              <label className="campo">
                <span>Cerca progetto (nome o codice)</span>
                <input
                  type="search"
                  value={projectSearch}
                  onChange={(event) => setProjectSearch(event.target.value)}
                />
              </label>
              <label className="campo">
                <span>Ordina progetti</span>
                <select
                  value={projectOrder}
                  onChange={(event) => setProjectOrder(event.target.value)}
                >
                  <option value="recent">Ultima modifica</option>
                  <option value="name">Nome A–Z</option>
                </select>
              </label>
            </div>
            <p className="nota" role="status">
              {visibleProjects.length} di {projects.length} progetti
            </p>
            {projects.length === 0 ? (
              <div className="vuoto">Nessun progetto salvato.</div>
            ) : !visibleProjects.length ? (
              <div className="vuoto">
                Nessun progetto corrisponde alla ricerca.
              </div>
            ) : (
              <div className="elenco">
                {visibleProjects.map((item) => (
                  <div className="voce progetto-voce" key={item.id}>
                    <div>
                      <strong>{item.name}</strong>
                      <p className="nota">
                        <span className="codice-progetto">{item.code}</span> ·{" "}
                        {item.roomCount} ambienti · {item.floorCount}{" "}
                        piani ·{" "}
                        {new Date(item.updatedAt).toLocaleString("it-IT")}
                      </p>
                    </div>
                    <div className="azioni-progetto">
                      <button
                        className="bottone"
                        onClick={() => {
                          void (async () => {
                            try {
                              await flushSave();
                              const loaded = await repository.openStored(
                                item.id,
                              );
                              if (loaded) {
                                await loadProjectCatalogs(loaded);
                                s.loadStored(loaded);
                                await repository.setActiveId(loaded.id);
                                setPage("editor");
                              } else throw new Error("Progetto assente.");
                            } catch {
                              s.setError("Impossibile aprire il progetto.");
                            }
                          })();
                        }}
                      >
                        <FolderOpen aria-hidden="true" />
                        Apri
                      </button>
                      <button
                        className="bottone"
                        onClick={() => {
                          void (async () => {
                            const name = window.prompt(
                              "Nome della copia",
                              `${item.name} — copia`,
                            );
                            if (!name?.trim()) return;
                            try {
                              await flushSave();
                              // La voce di elenco e solo un header: la copia
                              // parte dal progetto completo (quello condiviso
                              // si scarica dal server senza acquisire la
                              // modifica, quello locale si rilegge validato).
                              const source = await repository.getCopySource(item.id);
                              if (!source) throw new Error("Progetto assente.");
                              const copy = duplicateProject(
                                source,
                                name.trim(),
                                await takenProjectCodes(),
                              );
                              await repository.save(copy);
                              await refreshProjects();
                            } catch {
                              s.setError("Duplicazione fallita.");
                            }
                          })();
                        }}
                      >
                        <Copy />
                        Duplica
                      </button>
                      <button
                        className="bottone"
                        onClick={() => {
                          void (async () => {
                            try {
                              const previous = await repository.previous(
                                item.id,
                              );
                              if (!previous) {
                                s.setError(
                                  "Nessun autosave precedente disponibile.",
                                );
                                return;
                              }
                              if (
                                window.confirm(
                                  `Recuperare lo snapshot precedente di ${item.name}?`,
                                )
                              ) {
                                await flushSave();
                                await repository.setActiveId(previous.id);
                                await repository.get(previous.id);
                                s.load(previous);
                                s.commit((p) => p);
                                setPage("editor");
                              }
                            } catch {
                              s.setError("Recupero autosave fallito.");
                            }
                          })();
                        }}
                      >
                        <ClockCounterClockwise aria-hidden="true" />
                        Recupera autosave
                      </button>
                      <button
                        className="bottone pericolo"
                        aria-label={`Elimina ${item.name}`}
                        onClick={() => {
                          void (async () => {
                            if (
                              !window.confirm(
                                `Eliminare ${item.name} dall'archivio? Se condiviso, viene eliminato per tutti. Esportare prima se necessario.`,
                              )
                            )
                              return;
                            try {
                              await flushSave();
                              await repository.delete(item.id);
                              if (
                                useProjectStore.getState().project?.id ===
                                item.id
                              )
                                useProjectStore.setState({
                                  project: null,
                                  selection: [],
                                  dirty: false,
                                });
                              await refreshProjects();
                            } catch {
                              s.setError("Eliminazione progetto fallita.");
                            }
                          })();
                        }}
                      >
                        <Trash />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </main>
        ) : page === "checks" ? (
          <main className="pagina controlli">
            <h2>Controllo progetto</h2>
            <p className="nota">
              Geometria e completezza dell’impianto sono verificate
              separatamente. Il dossier resta preliminare e richiede verifica
              tecnica prima dell’esecuzione.
            </p>
            {progress && (
              <div className="stato-progetto" aria-label="Stato del progetto">
                <span
                  className={progress.geometryVerified ? "valid" : "warning"}
                >
                  {progress.geometryVerified
                    ? "Geometria verificata"
                    : "Geometria da verificare"}
                </span>
                <strong className={progress.status}>{progress.label}</strong>
              </div>
            )}
            <div className="filtri-progetto" aria-label="Filtri controlli">
              <label className="campo">
                <span>Esito controlli</span>
                <select
                  value={checkStatus}
                  onChange={(event) =>
                    setCheckStatus(event.target.value as CheckFilterStatus)
                  }
                >
                  <option value="problems">Errori e avvisi</option>
                  <option value="invalid">Solo errori</option>
                  <option value="warning">Solo avvisi</option>
                  <option value="all">Tutti i controlli</option>
                </select>
              </label>
              <label className="campo">
                <span>Piano dei controlli</span>
                <select
                  value={effectiveCheckFloor}
                  onChange={(event) => {
                    setCheckFloor(event.target.value);
                    setCheckRoom("");
                  }}
                >
                  <option value="">Tutti i piani</option>
                  {p?.floors.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="campo">
                <span>Ambiente dei controlli</span>
                <select
                  value={effectiveCheckRoom}
                  onChange={(event) => setCheckRoom(event.target.value)}
                >
                  <option value="">Tutti gli ambienti</option>
                  {checkRooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.name || "Senza nome"}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="riepilogo-controlli" role="status">
              <strong className="invalid">
                {errorCount} {errorCount === 1 ? "errore" : "errori"}
              </strong>
              <strong className="warning">
                {warningCount} {warningCount === 1 ? "avviso" : "avvisi"}
              </strong>
              <span>
                Ogni errore dice cosa significa e come risolverlo. Gli avvisi
                non bloccano il lavoro.
              </span>
            </p>
            <p className="nota">
              {visibleChecks.length} di {checks.length} controlli. I controlli
              generali restano visibili nei filtri per piano e ambiente.
            </p>
            {p && <SeasonalEstimates project={p} />}
            <div className="elenco lista-controlli">
              {!visibleChecks.length && (
                <p className="vuoto">
                  Nessun controllo corrisponde ai filtri selezionati.
                </p>
              )}
              {visibleChecks.map((c, i) => (
                <div
                  key={`${c.code}-${i}`}
                  className={`voce controllo ${c.status}`}
                >
                  <span>
                    {c.status === "valid" ? <CheckCircle /> : <WarningCircle />}
                  </span>
                  <div>
                    <strong>{c.message}</strong>
                    <small title={`Codice controllo: ${c.code}`}>
                      {c.status === "valid"
                        ? "Valido"
                        : c.status === "warning"
                          ? "Attenzione"
                          : "Errore"}
                    </small>
                  </div>
                  {p &&
                    c.status !== "valid" &&
                    resolveCheckTarget(p, c.entityId) && (
                      <button
                        className="bottone piccolo azione-controllo"
                        onClick={() => showCheck(c)}
                      >
                        Mostra nel progetto
                      </button>
                    )}
                  {c.status !== "valid" && (
                    <details className="soluzione-controllo">
                      <summary>Cosa significa e come risolvere</summary>
                      <p>{(checkHelp[c.code] ?? genericHelp).meaning}</p>
                      <ol>
                        {(checkHelp[c.code] ?? genericHelp).fix.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                    </details>
                  )}
                </div>
              ))}
            </div>
          </main>
        ) : p ? (
          <main
            className={`configuratore ${showInspector ? "" : "inspector-chiuso"} ${s.view === "3d" ? "modo-3d" : ""}`}
          >
            {s.view !== "3d" && !s.installationPlanId && rooms.length === 0 && (
              <div className="barra-strumenti">
                <div
                  className="strumenti-disegno"
                  role="group"
                  aria-label="Strumenti di disegno"
                >
                  {drawingPalette}
                </div>
              </div>
            )}
            {!s.installationPlanId && (
              <div className="barra-vista">
                <div className="titolo-vista">
                  <div className="piano-mobile">
                    <select
                      aria-label="Piano attivo su schermo ridotto"
                      value={s.activeFloorId}
                      onChange={(e) => s.setFloor(e.target.value)}
                    >
                      {p.floors.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Ambiente su schermo ridotto"
                      value={
                        s.selection[0]?.kind === "room" ? s.selection[0].id : ""
                      }
                      onChange={(e) =>
                        s.select(
                          e.target.value
                            ? { kind: "room", id: e.target.value }
                            : null,
                        )
                      }
                    >
                      <option value="">Seleziona ambiente</option>
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <strong>{floor?.name}</strong>
                  <span>
                    {s.view === "ibrida"
                      ? "3D con quote e codici della pianta"
                      : s.view === "3d"
                        ? "Ambienti e impianti"
                        : "Planimetria in metri"}
                  </span>
                </div>
                <div className="opzioni-vista">
                  <div
                    className="gruppo-comandi"
                    role="group"
                    aria-label="Comandi del progetto"
                  >
                    <details
                      className="menu-progetto menu-modifica"
                      name="workspace-menus"
                    >
                      <summary className="bottone piccolo">
                        Modifica
                        <CaretDown aria-hidden="true" />
                      </summary>
                      <div className="comandi-progetto">
                        <h2 className="titolo-menu">Aggiungi</h2>
                        <button
                          className="bottone piccolo tenue"
                          onClick={() => {
                            setPlanFile(undefined);
                            setPlanOpen(true);
                          }}
                        >
                          <FileArrowUp aria-hidden="true" />
                          Importa planimetria
                        </button>
                        {floor?.background && (
                          <button
                            className="bottone piccolo tenue"
                            onClick={() => s.setTool("calibrate")}
                          >
                            <Ruler aria-hidden="true" />
                            Ricalibra
                          </button>
                        )}
                        {s.view === "3d" && (
                          <button
                            className="bottone piccolo"
                            onClick={() => setRectangleOpen(true)}
                          >
                            <Square aria-hidden="true" />
                            Aggiungi stanza
                          </button>
                        )}
                        <button
                          className="bottone piccolo tenue strumento-pilastro"
                          onClick={() =>
                            useProjectStore.setState({ pillarDialog: true })
                          }
                        >
                          <Columns aria-hidden="true" />
                          Aggiungi pilastro
                        </button>
                        <button
                          className="bottone piccolo tenue strumento-trave"
                          onClick={() =>
                            useProjectStore.setState({ pillarDialog: "beam" })
                          }
                        >
                          <Columns aria-hidden="true" />
                          Aggiungi trave
                        </button>
                        <button
                          className="bottone piccolo tenue strumento-trave"
                          title={`Falsa trave continua sui muri selezionati: ${chainReason}.`}
                          aria-label={`Falsa trave sui muri: ${chainReason} (${chainWallIds.length} selezionati).`}
                          disabled={!chainReady}
                          onClick={(event) => {
                            const known = new Set(
                              (p.pillars ?? []).map((pillar) => pillar.id),
                            );
                            s.commit((project) =>
                              addBeamChain(
                                project,
                                s.activeFloorId,
                                chainWallIds,
                              ),
                            );
                            const created = (
                              useProjectStore.getState().project?.pillars ?? []
                            ).filter((pillar) => !known.has(pillar.id));
                            if (created.length)
                              useProjectStore.setState({
                                selection: created.map((pillar) => ({
                                  kind: "device" as const,
                                  id: pillar.id,
                                })),
                              });
                            event.currentTarget
                              .closest("details")
                              ?.removeAttribute("open");
                          }}
                        >
                          <Columns aria-hidden="true" />
                          Falsa trave sui muri · {chainWallIds.length}
                        </button>
                        <button
                          className="bottone piccolo tenue strumento-pilastro"
                          onClick={() =>
                            useProjectStore.setState({
                              pillarDialog: "drywall",
                            })
                          }
                        >
                          <Columns aria-hidden="true" />
                          Aggiungi finto pilastro
                        </button>
                        <h2 className="titolo-menu">Cronologia</h2>
                        <div className="strumenti-cronologia">
                          <button
                            className="bottone piccolo tenue"
                            aria-label="Annulla"
                            title="Annulla (Ctrl+Z)"
                            disabled={!s.past.length}
                            onClick={s.undo}
                          >
                            <ArrowCounterClockwise />
                            Annulla
                          </button>
                          <button
                            className="bottone piccolo tenue"
                            aria-label="Ripeti"
                            title="Ripeti (Ctrl+Y)"
                            disabled={!s.future.length}
                            onClick={s.redo}
                          >
                            <ArrowClockwise />
                            Ripeti
                          </button>
                        </div>
                        <h2 className="titolo-menu">Selezione</h2>
                        <select
                          aria-label="Elemento nel progetto"
                          value={
                            s.selection[0]?.kind === "device"
                              ? s.selection[0].id
                              : ""
                          }
                          onChange={(e) => {
                            const chosen = e.target.value,
                              pillar = p.pillars?.find(
                                (item) => item.id === chosen,
                              );
                            if (pillar?.chainId)
                              useProjectStore.setState({
                                selection: expandPillarSelection(
                                  p,
                                  pillar,
                                  false,
                                  [],
                                ),
                              });
                            else
                              s.select(
                                chosen ? { kind: "device", id: chosen } : null,
                              );
                            e.currentTarget
                              .closest("details")
                              ?.removeAttribute("open");
                          }}
                        >
                          <option value="">Seleziona apparecchio</option>
                          {[
                            ...p.radiators,
                            ...p.airTerminals,
                            ...(p.fanCoils ?? []),
                            ...p.plenums,
                            ...(p.pillars ?? []),
                            ...p.hvacSystems.flatMap(
                              (system) => system.indoorUnits,
                            ),
                            ...p.hvacSystems.flatMap((system) =>
                              system.outdoorUnit ? [system.outdoorUnit] : [],
                            ),
                            ...(p.hydronicSystems?.map(
                              (system) => system.outdoorUnit,
                            ) ?? []),
                          ]
                            .filter((o) => o.floorId === s.activeFloorId)
                            .map((o) => (
                              <option value={o.id} key={o.id}>
                                {deviceCodes(p).get(o.id)} ·{" "}
                                {"family" in o
                                  ? String(o.family)
                                  : "model" in o
                                    ? String(o.model ?? "Plenum")
                                    : "productId" in o
                                      ? String(o.productId)
                                      : "Oggetto"}
                              </option>
                            ))}
                        </select>
                        <div className="strumenti-cronologia">
                          <button
                            className="bottone piccolo tenue"
                            aria-label="Copia selezione"
                            title="Copia selezione (Ctrl+C)"
                            aria-keyshortcuts="Control+C"
                            disabled={!s.selection.length}
                            onClick={copySelection}
                          >
                            <Copy />
                            Copia
                          </button>
                          <button
                            className="bottone piccolo pericolo"
                            aria-label="Elimina selezione"
                            title="Elimina selezione (Canc / Backspace)"
                            aria-keyshortcuts="Delete Backspace"
                            disabled={!s.selection.length}
                            onClick={deleteSelection}
                          >
                            <Trash />
                            Elimina
                          </button>
                        </div>
                        <h2 className="titolo-menu">Impianto</h2>
                        <button
                          className="bottone piccolo pericolo"
                          onClick={deleteSystems}
                        >
                          <Trash aria-hidden="true" />
                          Cancella impianto
                        </button>
                      </div>
                    </details>
                    {s.view !== "3d" && (
                      <details className="menu-progetto" name="workspace-menus">
                        <summary className="bottone piccolo">
                          Opzioni 2D
                          <CaretDown aria-hidden="true" />
                        </summary>
                        <div className="comandi-progetto">
                          <label>
                            <input
                              type="checkbox"
                              checked={s.showGrid}
                              onChange={(e) =>
                                useProjectStore.setState({
                                  showGrid: e.target.checked,
                                })
                              }
                            />
                            Griglia
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              checked={s.snap.enabled}
                              onChange={(e) =>
                                useProjectStore.setState({
                                  snap: {
                                    ...s.snap,
                                    enabled: e.target.checked,
                                  },
                                })
                              }
                            />
                            Aggancio
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              checked={s.snap.angle45}
                              onChange={(e) =>
                                useProjectStore.setState({
                                  snap: {
                                    ...s.snap,
                                    angle45: e.target.checked,
                                  },
                                })
                              }
                            />
                            45°
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              checked={s.showDimensions}
                              onChange={(e) =>
                                useProjectStore.setState({
                                  showDimensions: e.target.checked,
                                })
                              }
                            />
                            Quote
                          </label>
                        </div>
                      </details>
                    )}
                    <button
                      type="button"
                      className="bottone piccolo chiara"
                      aria-pressed={flexibleOpen}
                      onClick={() => {
                        setFlexibleOpen(true);
                        s.setTool("select");
                        useProjectStore.setState({
                          planPlacementTool: "select",
                        });
                        const duct = p.ducts?.find(
                          (d) =>
                            d.kind === "flexible" &&
                            !d.locked &&
                            p.airTerminals.some(
                              (t) =>
                                t.id === d.terminalId && terminalPlenum(p, t),
                            ) &&
                            p.plenums.some(
                              (pl) =>
                                pl.id === d.plenumId &&
                                pl.floorId === s.activeFloorId,
                            ),
                        );
                        s.select(duct ? { kind: "device", id: duct.id } : null);
                      }}
                    >
                      <Path aria-hidden="true" />
                      Flessibili
                    </button>
                  </div>
                  <span className="divisore-vista" aria-hidden="true" />
                  <div
                    className="gruppo-vista"
                    role="group"
                    aria-label="Modalità di vista"
                  >
                    <div className="selettore-vista">
                      <button
                        aria-pressed={s.view === "2d"}
                        className={s.view === "2d" ? "attivo" : ""}
                        onClick={() => {
                          s.setView("2d");
                        }}
                      >
                        <GridFour />
                        2D
                      </button>
                      <button
                        aria-pressed={s.view === "3d"}
                        className={s.view === "3d" ? "attivo" : ""}
                        onClick={() => s.setView("3d")}
                      >
                        <Cube />
                        3D
                      </button>
                      <button
                        aria-pressed={s.view === "ibrida"}
                        className={s.view === "ibrida" ? "attivo" : ""}
                        title="Vista 3D con modellazione libera e gli elementi della pianta (quote, codici, portate) sopra"
                        onClick={() => s.setView("ibrida")}
                      >
                        <PencilRuler />
                        Ibrida
                      </button>
                    </div>
                  </div>
                  <span className="divisore-vista" aria-hidden="true" />
                  <div
                    className="gruppo-schermo"
                    role="group"
                    aria-label="Schermo e pannelli"
                  >
                    {s.view !== "3d" && (
                      <button
                        className={`bottone piccolo comando-trasparenza ${s.planTransparency ? "chiara" : "tenue"}`}
                        aria-label="Vista in trasparenza"
                        aria-pressed={s.planTransparency}
                        title="Vista in trasparenza: mostra la planimetria sotto il disegno"
                        onClick={() =>
                          useProjectStore.setState({
                            planTransparency: !s.planTransparency,
                          })
                        }
                      >
                        {s.planTransparency ? (
                          <EyeSlash aria-hidden="true" />
                        ) : (
                          <Eye aria-hidden="true" />
                        )}
                        <span className="etichetta-comando">Trasparenza</span>
                      </button>
                    )}
                    {(s.view !== "3d" || terminalOnlySelected) && (
                      <button
                        className={`bottone piccolo comando-proprieta ${showInspector ? "chiara" : "tenue"}`}
                        aria-label="Mostra proprietà"
                        title={
                          inspectorAvailable
                            ? "Mostra o nascondi proprietà"
                            : "Seleziona un elemento per vederne le proprietà"
                        }
                        disabled={!inspectorAvailable}
                        aria-expanded={showInspector}
                        aria-controls="proprieta-progetto"
                        onClick={() => setInspectorOpen((open) => !open)}
                      >
                        <SidebarSimple aria-hidden="true" mirrored />
                        Proprietà
                      </button>
                    )}
                    <CustomerViewButton />
                  </div>
                </div>
              </div>
            )}
            <div className="spazio-progetto">
              {s.view === "ibrida" ? (
                <div className="vista-ibrida" data-testid="hybrid-view">
                  <Viewer3D
                    hybrid
                    editFlexible={flexibleOpen}
                    onCloseFlexible={closeFlexible}
                    onDownloadObjectSkp={downloadObjectSkp}
                    skpBusy={skpBusy}
                  />
                </div>
              ) : s.view === "2d" ? (
                planView
              ) : (
                <Viewer3D
                  editFlexible={flexibleOpen}
                  onCloseFlexible={closeFlexible}
                  onDownloadObjectSkp={downloadObjectSkp}
                  skpBusy={skpBusy}
                />
              )}
              <div
                className="pannello-progetto"
                id="proprieta-progetto"
                tabIndex={-1}
                hidden={!showInspector || !!s.installationPlanId}
              >
                {propertySelection.length > 0 && <Properties />}
              </div>
            </div>
            <footer className="riepilogo-progetto">
              <div>
                <strong>{p.rooms.length}</strong> ambienti <span>·</span>{" "}
                <strong>
                  {formatNumber(
                    p.rooms
                      .filter((r) => r.geometryStatus === "closed")
                      .reduce((n, r) => n + r.netAreaM2, 0),
                  )}
                </strong>{" "}
                m² netti <span>·</span>{" "}
                <strong>
                  {formatNumber(
                    p.rooms
                      .filter((r) => r.geometryStatus === "closed")
                      .reduce((n, r) => n + r.designLoadW, 0) / 1000,
                  )}
                </strong>{" "}
                kW
                {p.activeScenarioId && (
                  <span>
                    {" "}
                    · Scenario:{" "}
                    <strong>
                      {
                        p.scenarios.find(
                          (scenario) => scenario.id === p.activeScenarioId,
                        )?.label
                      }
                    </strong>
                  </span>
                )}
                {p.rooms.some((r) => r.geometryStatus === "unresolved") && (
                  <span className="nota">
                    {" "}
                    · Totali dei soli ambienti chiusi
                  </span>
                )}
              </div>
              <button
                onClick={() => setPage("checks")}
                className={`esito-controlli ${progress?.status}`}
              >
                {progress?.status === "valid" ? (
                  <CheckCircle />
                ) : (
                  <WarningCircle />
                )}
                <span className="stato-progetto" data-testid="project-progress">
                  <span
                    className={progress?.geometryVerified ? "valid" : "warning"}
                  >
                    {progress?.geometryVerified
                      ? "Geometria verificata"
                      : "Geometria da verificare"}
                  </span>
                  <strong>{progress?.label}</strong>
                  {!!(errors.length + warnings.length) && (
                    <span>
                      {errors.length} errori · {warnings.length} avvisi
                    </span>
                  )}
                </span>
              </button>
            </footer>
          </main>
        ) : null}
      </div>
      {exportGate.dialog}
      {pdfPreview && (
        <FullscreenDialog
          open
          title="Anteprima dossier PDF"
          closeLabel="Chiudi anteprima PDF"
          onClose={() => setPdfPreview(null)}
        >
          <div className="anteprima-pdf">
            <p className="nota">
              Documento preliminare. Controlla tavole e avvisi prima della
              consegna.
            </p>
            <PdfPreview blob={pdfPreview.blob} />
            <div className="azioni">
              <button
                className="bottone pieno"
                onClick={() => void downloadPdfPreview()}
              >
                Scarica questo PDF
              </button>
            </div>
          </div>
        </FullscreenDialog>
      )}
      {rectangleOpen && p && (
        <div className="sfondo-dialogo">
          <section
            className="dialogo"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rectangle-title"
          >
            <div className="testata-dialogo">
              <div>
                <span className="occhiello">Creazione manuale</span>
                <h2 id="rectangle-title">Crea stanza rettangolare</h2>
              </div>
              <button
                aria-label="Chiudi stanza rettangolare"
                className="bottone tenue"
                onClick={() => setRectangleOpen(false)}
              >
                <X />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const previousRooms = p.rooms.length;
                s.commit((p) =>
                  addRectangle(p, s.activeFloorId, {
                    width: numberFromForm(data.get("width")),
                    length: numberFromForm(data.get("length")),
                    height: numberFromForm(data.get("height")),
                    name: String(data.get("name")),
                  }),
                );
                const updated = useProjectStore.getState().project;
                if (updated && updated.rooms.length > previousRooms) {
                  const room = updated.rooms.at(-1);
                  if (room) s.select({ kind: "room", id: room.id });
                  setRectangleOpen(false);
                }
              }}
            >
              <label className="campo">
                <span>Nome ambiente</span>
                <input
                  name="name"
                  defaultValue="Soggiorno"
                  maxLength={100}
                  autoFocus
                />
              </label>
              <div className="griglia-misure">
                <LengthInput
                  label="Larghezza netta"
                  name="width"
                  defaultValue={4.2}
                  step={0.01}
                  min={0.1}
                  max={100}
                  required
                />
                <LengthInput
                  label="Lunghezza netta"
                  name="length"
                  defaultValue={3.8}
                  step={0.01}
                  min={0.1}
                  max={100}
                  required
                />
              </div>
              <LengthInput
                label="Altezza"
                name="height"
                defaultValue={p.projectSettings.defaultHeightM}
                step={0.01}
                min={0.1}
                max={30}
                required
              />
              <p className="nota">
                {formatNumber(p.projectSettings.defaultHeightM)} m è il valore
                predefinito. Inserisci l&apos;altezza reale.
              </p>
              <p className="avviso">
                Le misure sono interne. Il sistema genera quattro muri esterni
                da {p.projectSettings.externalWallThicknessM * 1000} mm.
              </p>
              <div className="azioni">
                <button
                  type="button"
                  className="bottone"
                  onClick={() => setRectangleOpen(false)}
                >
                  Annulla
                </button>
                <button type="submit" className="bottone pieno">
                  Crea stanza
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {planOpen && (
        <PlanImportWizard
          initialFile={planFile}
          onClose={() => {
            setPlanOpen(false);
            setPlanFile(undefined);
          }}
          onImport={acceptPlan}
        />
      )}
      {s.view !== "3d" && <PillarDialog />}
      {newDialog && (
        <div className="sfondo-dialogo">
          <section
            className="dialogo"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-title"
          >
            <div className="testata-dialogo">
              <h2 id="new-title">Nuovo progetto</h2>
              <button
                aria-label="Chiudi nuovo progetto"
                className="bottone tenue"
                onClick={() => {
                  setComuneNuovo(null);
                  setNewDialog(false);
                }}
              >
                <X />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const mode =
                  (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                    "value",
                  ) === "import"
                    ? "import"
                    : "manual";
                void newProject(
                  mode,
                  String(data.get("name")),
                  data.get("temporary") === "on",
                  {
                    address: String(data.get("address") ?? ""),
                    comune: comuneNuovo?.nome,
                    provincia: comuneNuovo?.provincia,
                    climateZone: comuneNuovo?.zona,
                  },
                );
              }}
            >
              <label className="campo">
                <span>Nome progetto</span>
                <input
                  name="name"
                  defaultValue="Nuovo progetto"
                  required
                  maxLength={150}
                  autoFocus
                />
              </label>
              <label className="campo">
                <span>Indirizzo</span>
                <input
                  name="address"
                  maxLength={200}
                  autoComplete="street-address"
                  placeholder="Via e numero civico (facoltativo)"
                />
              </label>
              <ComuneField onSelect={setComuneNuovo} />
              <label className="campo campo-spunta">
                <input type="checkbox" name="temporary" />
                <span>Progetto temporaneo (si cancella alla chiusura)</span>
              </label>
              <label className="campo">
                <span id="new-coefficient-label">
                  Coefficiente termico (W/m³)
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={newCoefficient}
                  onChange={(event) => setNewCoefficient(event.target.value)}
                  aria-describedby="new-coefficient-help"
                  aria-labelledby="new-coefficient-label"
                />
                <small id="new-coefficient-help">
                  Fabbisogno = volume netto × coefficiente. Modificabile nelle
                  impostazioni del progetto.
                </small>
              </label>
              <div className="azioni">
                <button className="bottone pieno" type="submit" value="manual">
                  Disegna manualmente
                </button>
                <button className="bottone" type="submit" value="import">
                  Importa planimetria
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      <OperationStatus />
    </div>
  );
}

/** Attesa delle operazioni pesanti, isolata dall'app: il progresso non ridisegna la pianta. */
function OperationStatus() {
  const attesa = useProjectStore((state) => state.busy);
  if (!attesa) return null;
  return (
    <div
      className={`attesa-operazione${attesa.immediate ? " immediata" : ""}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="scheda-attesa">
        <span className="barra-attesa" aria-hidden="true" />
        <span className="testo-attesa">{attesa.label}</span>
      </span>
    </div>
  );
}
