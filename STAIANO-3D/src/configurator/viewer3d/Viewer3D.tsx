"use client";
import { WallControlPad } from "./WallControlPad";
import {
  addPlenumOnMachine,
  addTerminalPlenum,
  connectPlenum,
  syncAttachedPlenums,
} from "@/domain/ducted/attached-plenums";

import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import {
  ArrowClockwise,
  ArrowLineDown,
  ArrowsIn,
  ArrowsOut,
  Camera,
  CornersOut,
  Cube,
  Eye,
  EyeSlash,
  Lightbulb,
  MagnifyingGlassPlus,
  Pencil,
  Power,
  Scan,
  PlusCircle,
  ThermometerHot,
  Wind,
  SlidersHorizontal,
  LinkSimple,
  Door,
  Stack,
} from "@phosphor-icons/react";
import { rotateDevice90 } from "@/domain/geometry/rotate-device";
import {
  applyWallControlAction,
  connectWallControlToSystem,
  type WallControlAction,
} from "@/domain/wall-controls/apply";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { SketchScene } from "../sketch/SketchScene";
import { SketchToolbar } from "../sketch/SketchToolbar";
import { useSketchStore } from "@/stores/sketch-store";
import { useProjectStore } from "@/stores/project-store";
import { useShallow } from "zustand/react/shallow";
import { EquipmentIcon } from "../EquipmentIcon";
import { bounds, distance, pointInPolygon } from "@/domain/geometry/primitives";
import { pillarFootprint, pillarSpanM } from "@/domain/geometry/pillars";
import { splitCenterElevationM } from "@/domain/air-conditioning/elevation";
import { projectOutdoorUnits } from "@/domain/hydronic/placement";
import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import { formatNumber } from "@/utils/format";
import { deviceCodes } from "@/services/export/device-codes";
import { ArchitectureMeshes } from "./ArchitectureMeshes";
import { cameraInsideWall } from "./architecture-geometry";
import { ContextFloors, floorOffsetM } from "./ContextFloors";
import {
  SectionController,
  SectionPlaneGuides,
  SECTION_TARGET_TAG,
} from "./SectionController";
import {
  buildSectionPlanes,
  projectSectionBounds,
  SECTION_SIDES,
  sectionSpan,
  ZERO_SECTION_OFFSETS,
  type SectionOffsets,
} from "./section-planes";
import { DeviceMeshes } from "./DeviceMeshes";
import { grilleOpens } from "./EcoclimaGrille";
import { CameraRig } from "./CameraRig";
import { SceneLighting } from "./SceneLighting";
import { SiteBuildings, siteOverviewFrame, siteShadowDistance } from "./SiteBuildings";
import { INTERIOR_LEVELS } from "./InteriorLights";
import { XrayController } from "./XrayController";
import { ComponentColorController } from "./ComponentColorController";
import { brandPhoto } from "./photo-brand";
import { NavigationHint, CompassProbe } from "./NavigationHint";
import { viewerMode, type ViewerMode } from "./navigation-help";
import {
  DEFAULT_SUN_SETTINGS,
  SEASONS,
  clockLabel,
  sunCaption,
  type SunSettings,
} from "./sun";
import { RoomLabelProjection } from "./RoomLabels";
import type { LabelObstacle } from "@/domain/geometry/room-label";
import { roomTonePalette } from "@/domain/room-tone";
import { RoomCeiling3D } from "./RoomCeiling3D";
import { CeilingReference } from "./CeilingReference";
import { ProductTools, type ProductTool } from "./ProductTools";
import { FullscreenDialog } from "../FullscreenDialog";
import { installationLabels } from "@/domain/installations";
import { scenarioProject } from "@/domain/scenarios";
import { sceneFrame, type SceneFrame } from "./scene-layout";
import styles from "./Viewer3D.module.css";
import type { Project, Selection } from "@/schemas/project";
import { GraphicalDuctedConfigurator } from "../systems/GraphicalDuctedConfigurator";
import { Properties } from "../properties/Properties";
import { WallOpenings } from "../properties/WallOpenings";
import { connectTerminalOnPlan } from "@/domain/ducted/graphic-installation";
import { connectionSelection } from "./connection-selection";
import { connectFanCoilAirOnPlan } from "@/domain/fan-coils/connect";
import {
  configurationBlock,
  connectDraftOnPlan,
  connectHydronicOnPlan,
} from "@/domain/ducted/plan-connections";
import { DeviceTransform, type TransformMode } from "./DeviceTransform";
import { DuctRouteControls } from "./DuctRouteControls";
import { useWaypointDelete } from "../useWaypointDelete";
import { DuctMeshes } from "./DuctMeshes";
import { DuctPanel } from "@/configurator/systems/DuctPanel";
import {
  addDuctWaypoint,
  ductRoute,
  removeDuctWaypoint,
  setDuctKind,
  type RoutePoint,
} from "@/domain/ducted/routes";
import { LoadMap } from "./LoadMap";
import { LightMap } from "./LightMap";
import { PillarDialog } from "@/configurator/PillarDialog";
import { roomMeasuredSides } from "@/domain/geometry/dimensions";
import { systemLinearBalances } from "@/domain/air-terminals/linear-meters";
import { ComfortFlows } from "./ComfortFlows";
import type { ComfortMode } from "./comfort-fields";
import {
  photoMounted as resolvePhotoMounted,
  useCustomerView,
  type PhotoStage,
} from "./customer-view-state";
import { ViewShift } from "./ViewShift";
import {
  SOCIAL_MAX_SHOTS,
  fitSocialRoom,
  socialView,
  type SocialPoint,
} from "./social-shots";
import {
  socialScript,
  type SocialFacts,
  type SocialScene,
} from "./social-copy";
import { SocialCeiling } from "./SocialCeiling";
import { PlanAnnotations3D } from "./PlanAnnotations3D";
import { planAnnotations } from "./plan-annotations";

// Caricati solo all'attivazione della modalità: pathtracer, registratore video
// (mediabunny) e post-processing restano fuori dal bundle iniziale del viewer.
const SceneEffects = lazy(() =>
  import("./SceneEffects").then((m) => ({ default: m.SceneEffects })),
);
const PhotoMode = lazy(() =>
  import("./PhotoMode").then((m) => ({ default: m.PhotoMode })),
);
const SocialRecorder = lazy(() =>
  import("./SocialRecorder").then((m) => ({ default: m.SocialRecorder })),
);

class WebGLError extends Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="vuoto">
        Vista 3D non disponibile sul dispositivo. La planimetria resta
        modificabile in 2D.
      </div>
    ) : (
      this.props.children
    );
  }
}

// 100 campioni col denoise: la striscia LED non è più visibile, il rumore
// residuo dei rimbalzi sul perimetro scende e l'attesa resta sotto budget.
const PHOTO_SAMPLES = 100;

function RenderMarker({
  selected,
  cutWallCount,
  doorCount,
}: {
  selected: string;
  cutWallCount: number;
  doorCount: number;
}) {
  useFrame(({ gl, camera }) => {
    gl.domElement.dataset.rendered = "true";
    gl.domElement.dataset.scene = "realistic";
    gl.domElement.dataset.selection = selected;
    gl.domElement.dataset.cutWalls = String(cutWallCount);
    gl.domElement.dataset.doorCount = String(doorCount);
    gl.domElement.dataset.cameraPosition = camera.position
      .toArray()
      .map((n) => n.toFixed(3))
      .join(",");
    gl.domElement.dataset.cameraQuaternion = camera.quaternion
      .toArray()
      .join(",");
    if (camera instanceof THREE.PerspectiveCamera)
      gl.domElement.dataset.cameraFov = String(camera.fov);
  });
  return null;
}

export type PhotoPose = {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
};

/** Barra campioni: a render chiuso (anche a tempo, con campioni frazionari
 * sotto target) è piena; altrimenti campioni interi tappati al target. */
export function photoProgressValue(
  photoSamples: number,
  photoTarget: number,
  photoComplete: boolean,
) {
  return photoComplete
    ? photoTarget
    : Math.min(Math.floor(photoSamples), photoTarget);
}

/** Altezza della camera: serve a non mostrare il vuoto del controsoffitto da sotto. */
function CameraHeight({ onHeight }: { onHeight: (y: number) => void }) {
  const camera = useThree((state) => state.camera);
  const last = useRef(Number.NaN);
  useFrame(() => {
    if (Math.abs(camera.position.y - last.current) < 0.05) return;
    last.current = camera.position.y;
    onHeight(camera.position.y);
  });
  return null;
}

/**
 * Avviso «camera in una parete» per l'anteprima F4: lo stato cambia solo
 * al fronte del booleano, mai a ogni fotogramma.
 */
function WallProbe({
  walls,
  rooms,
  openings,
  defaultHeightM,
  onInside,
}: {
  walls: Project["walls"];
  rooms: Project["rooms"];
  openings: Project["openings"];
  defaultHeightM: number;
  onInside: (inside: boolean) => void;
}) {
  const camera = useThree((state) => state.camera);
  const last = useRef<boolean | null>(null);
  useFrame(() => {
    const inside = cameraInsideWall(
      { x: camera.position.x, y: camera.position.z },
      camera.position.y,
      walls,
      rooms,
      defaultHeightM,
      openings,
    );
    if (inside === last.current) return;
    last.current = inside;
    onInside(inside);
  });
  return null;
}

function PoseProbe({ onPose }: { onPose: (pose: PhotoPose | null) => void }) {
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as {
    target?: THREE.Vector3;
  } | null;
  useFrame(() => {
    const target = controls?.target;
    onPose({
      position: [camera.position.x, camera.position.y, camera.position.z],
      target: target ? [target.x, target.y, target.z] : [0, 0, 0],
      fov: camera instanceof THREE.PerspectiveCamera ? camera.fov : 90,
    });
  });
  return null;
}
export default function Viewer3D({
  readOnly = false,
  editFlexible = false,
  onCloseFlexible,
  hybrid = false,
  onDownloadObjectSkp,
  skpBusy = false,
}: {
  readOnly?: boolean;
  editFlexible?: boolean;
  onCloseFlexible?: () => void;
  /** Vista ibrida: modellazione libera tipo SketchUp, assente nel 3D semplice. */
  hybrid?: boolean;
  /** Export SKP del solo oggetto selezionato; assente = nessun pulsante. */
  onDownloadObjectSkp?: (sketchupId: string, fileBase: string) => void;
  skpBusy?: boolean;
}) {
  const {
    project: p,
    activeFloorId,
    selection,
    select,
    commit,
    setError,
    setView,
    presentation,
    planPlacementTool,
  } = useProjectStore(
    useShallow((state) => ({
      project: state.project,
      activeFloorId: state.activeFloorId,
      selection: state.selection,
      select: state.select,
      commit: state.commit,
      setError: state.setError,
      setView: state.setView,
      presentation: state.presentation,
      planPlacementTool: state.planPlacementTool,
    })),
  );
  const [top, setTop] = useState(false);
  const [printMode, setPrintMode] = useState(false);
  const [isolated, setIsolated] = useState(false);
  const [cutaway, setCutaway] = useState(true);
  // Piani di sezione stile SketchUp: stato effimero del viewer, mai nel progetto.
  const [sectionPlanes, setSectionPlanes] = useState<{
    on: boolean;
    offsets: SectionOffsets;
  }>({ on: false, offsets: ZERO_SECTION_OFFSETS });
  // Luci d'ambiente dei locali: tasto L, stato condiviso PC↔TV (vedi sotto).
  const [labels, setLabels] = useState(true);
  // Vista ibrida: quote, codici e portate della pianta sopra il 3D.
  const [planLayer, setPlanLayer] = useState(true);
  const [ceilingGuide, setCeilingGuide] = useState(true);
  const [openGrilleIds, setOpenGrilleIds] = useState<Set<string>>(new Set());
  const toggleGrille = useCallback(
    (id: string) =>
      setOpenGrilleIds((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const [interior, setInterior] = useState(false);
  const [suspendedCeiling, setSuspendedCeiling] = useState(true);
  const [ceilingTransparent, setCeilingTransparent] = useState(true);
  const labelElements = useRef(new Map<string, HTMLButtonElement>());
  const floorFinish = p?.floorFinish ?? "oak";
  const [cutWallIds, setCutWallIds] = useState<Set<string>>(new Set());
  // Sotto il controsoffitto il vuoto tecnico non si mostra: il cliente vede
  // la faccia finita, non la cavità sopra la lastra.
  const [cameraY, setCameraY] = useState(Number.POSITIVE_INFINITY);
  const [fitNonce, setFitNonce] = useState(0);
  const [focused, setFocused] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [productTool, setProductTool] = useState<ProductTool | null>(null);
  const [configurationTarget, setConfigurationTarget] = useState<{
    id: string;
    nonce: number;
  } | null>(null);
  const [wallOpen, setWallOpen] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [renderBusy, setRenderBusy] = useState(false);
  const [renderProgress, setRenderProgress] = useState("");
  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );
  // I canali fanno parte del risultato: visibili subito, disattivabili.
  const [channelView, setChannelView] = useState(true);
  // La visibilità dei tubi acqua è indipendente dai canali aria.
  const [showHydronicPipes, setShowHydronicPipes] = useState(false);
  const [channelPanel, setChannelPanel] = useState(false);
  // F4: path tracing progressivo sull'inquadratura corrente (stile D5).
  const photoMode = useCustomerView((state) => state.photo);
  const syncedPhotoStage = useCustomerView((state) => state.photoStage);
  const [photoSamples, setPhotoSamples] = useState(0);
  const [photoComplete, setPhotoComplete] = useState(false);
  const [photoDenoise, setPhotoDenoise] = useState<{
    ready: boolean;
    method: "pending" | "oidn" | "bilateral";
  }>({ ready: false, method: "pending" });
  const [photoError, setPhotoError] = useState("");
  // F4 in due tempi: il 1° accende il look foto in anteprima (camera libera,
  // niente tracer), il 2° monta il path tracer. Lo stage vive locale sul PC
  // e viaggia nello store condiviso (`photoStage`): la TV segue la fase
  // sincronizzata, così Esc dal render spegne il tracer anche lì.
  const [photoStage, setPhotoStage] = useState<PhotoStage>("preview");
  const photoStageRef = useRef<PhotoStage>("preview");
  // Stage effettivo: sulla TV conta solo quello sincronizzato dal PC.
  const effectivePhotoStage = readOnly ? syncedPhotoStage : photoStage;
  const [cameraInWall, setCameraInWall] = useState(false);
  /** Chiesto dal pulsante «Salva immagine», eseguito nel frame del tracer. */
  const photoCapture = useRef<(() => void) | null>(null);
  const poseRef = useRef<PhotoPose | null>(null);
  const compassNeedle = useRef<HTMLSpanElement>(null);
  /** Impostazioni di sezione/soffitto da ripristinare uscendo dalla Vista interna. */
  const interiorView = useRef<{
    cutaway: boolean;
    ceilingTransparent: boolean;
  } | null>(null);
  /** Impostazioni da ripristinare uscendo da F4 in interna (stesso pattern della Vista interna). */
  const photoView = useRef<{ cutaway: boolean; xray: boolean } | null>(null);
  /** Xray letto in advancePhoto prima di spegnerlo: l'effect F4 lo salva da qui. */
  const photoXray = useRef<boolean | null>(null);
  // Smontaggio con F4 attiva: lo store globale non resta con xray spento
  // né con `photo` acceso (al rimontaggio stage e look ripartono da zero).
  // Lo store è esterno al componente: scriverlo in cleanup è sicuro.
  useEffect(
    () => () => {
      const prev = photoView.current;
      photoView.current = null;
      const savedXray = prev?.xray ?? photoXray.current;
      photoXray.current = null;
      if (prev) setCutaway(prev.cutaway);
      const state = useCustomerView.getState();
      const patch: Partial<typeof state> = {};
      if (savedXray !== null && state.xray !== savedXray)
        patch.xray = savedXray;
      if (state.photo) patch.photo = false;
      if (state.photoStage !== "preview") patch.photoStage = "preview";
      if (Object.keys(patch).length) useCustomerView.setState(patch);
    },
    [],
  );
  /** Stanza fissata entrando nella Vista interna: un clic non deve teletrasportare. */
  const interiorRoomId = useRef<string | null>(null);
  const currentRoomId = useRef<string | null>(null);
  const mode = viewerMode({ interior, top });
  const restoreInteriorView = useCallback(() => {
    setInterior(false);
    interiorRoomId.current = null;
    const previous = interiorView.current;
    if (!previous) return;
    interiorView.current = null;
    setCutaway(previous.cutaway);
    // F4 attiva: il suo ripristino deve ritrovare questo valore, non riscriverlo.
    if (photoView.current) photoView.current.cutaway = previous.cutaway;
    setCeilingTransparent(previous.ceilingTransparent);
  }, []);
  // Le tre inquadrature sono un comando primario del 3D: stanno in barra, non
  // dentro il menu "Vista 3D". La vista interna prepara anche soffitto e sezione.
  const chooseViewMode = useCallback(
    (next: ViewerMode) => {
      if (next === "interior") {
        if (!interior) {
          // Con F4 attiva il valore pre-interna è quello salvato da F4, non lo
          // stato già forzato: all'uscita il ripristino non deve perderlo.
          interiorView.current = {
            cutaway: photoView.current?.cutaway ?? cutaway,
            ceilingTransparent,
          };
          interiorRoomId.current = currentRoomId.current;
        }
        setInterior(true);
        setTop(false);
        setCutaway(false);
        setCeilingTransparent(false);
        setFitNonce((n) => n + 1);
        return;
      }
      restoreInteriorView();
      setTop(next === "top");
    },
    [interior, cutaway, ceilingTransparent, restoreInteriorView],
  );
  const [showSiteBuildings, setShowSiteBuildings] = useState(true);
  const [fitSite, setFitSite] = useState(false);
  const [loadMap, setLoadMap] = useState(false);
  const [lightMap, setLightMap] = useState(false);
  // Vista di lavoro: impianto (canali) oppure progetto dell'illuminazione.
  // Entrando nelle luci si ricorda lo stato dell'impianto e lo si ripristina uscendo.
  const [lightingMode, setLightingMode] = useState(false);
  const hvacView = useRef({ channelView: true, loadMap: false });
  const chooseWorkView = (lighting: boolean) => {
    if (lighting === lightingMode) return;
    if (lighting) {
      hvacView.current = { channelView, loadMap };
      setChannelView(false);
      setChannelPanel(false);
      setLoadMap(false);
      setLightMap(true);
    } else {
      setChannelView(hvacView.current.channelView);
      setLoadMap(hvacView.current.loadMap);
      setLightMap(false);
    }
    setLightingMode(lighting);
  };
  // Livello "Porte": spento resta il vano vuoto con il solo telaio.
  const [doorsVisible, setDoorsVisible] = useState(true);
  // Ante chiuse a click in F4: stato effimero del viewer (come le griglie), mai nel progetto.
  // All'ingresso in F4 partono tutte chiuse (advancePhoto); click sulla singola
  // anta la riapre. Resettato all'uscita, conservato tra anteprima e render.
  const [closedDoorIds, setClosedDoorIds] = useState<Set<string>>(new Set());
  const doorPressRef = useRef<{ id: string; at: number } | null>(null);
  // Stesso scudo per le griglie PUSH in F4-render (vedi leave più sotto).
  const grillePressRef = useRef<{ id: string; at: number } | null>(null);
  // Stesso scudo per il comando a parete in F4-render: il press non esce dalla foto.
  const wallControlPressRef = useRef<{ id: string; at: number } | null>(null);
  // Click grafico sul display del comando (3D normale e F4): aggiorna lo
  // stato salvato; se cambia on/off, riflesso immediato su systemOn
  // (globale in v1: con più impianti comanda l'ultimo azionato).
  const changeWallControlDevice = useCallback(
    (id: string, action: WallControlAction) => {
      const before = useProjectStore
        .getState()
        .project?.wallControls?.find((c) => c.id === id);
      if (!before) return;
      useProjectStore
        .getState()
        .commit((proj) => applyWallControlAction(proj, id, action));
      const after = useProjectStore
        .getState()
        .project?.wallControls?.find((c) => c.id === id);
      if (after && after.on !== before.on)
        useCustomerView.setState({ systemOn: after.on });
    },
    [],
  );
  const toggleDoor = useCallback(
    (id: string) =>
      setClosedDoorIds((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  // Gli altri piani si vedono sopra/sotto quello attivo e si possono nascondere.
  const [hiddenFloorIds, setHiddenFloorIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  // Impianto, comfort e tour sono condivisi con la Vista Cliente (la TV).
  const switchedOn = useCustomerView((state) => state.systemOn);
  const chosenComfort = useCustomerView((state) => state.comfort);
  const tour = useCustomerView((state) => state.tour);
  const explain = useCustomerView((state) => state.explain);
  const social = useCustomerView((state) => state.social);
  const xray = useCustomerView((state) => state.xray);
  const light = useCustomerView((state) => state.light);
  // Luci interne nello store condiviso (come il sole): PC e TV leggono lo
  // stesso valore, il BroadcastChannel della Vista Cliente lo propaga.
  const interiorLights = useCustomerView((state) => state.interiorLights);
  const interiorLevel = useCustomerView((state) => state.interiorLevel);
  const toggleInteriorLights = useCallback(() => {
    useCustomerView.setState({
      interiorLights: !useCustomerView.getState().interiorLights,
    });
  }, []);
  // Il sole accesso nasce dall'ultimo valore scelto, così i cursori non tornano a mezzogiorno.
  const effectiveLight = useMemo(() => light && p?.siteContext
    ? { ...light, latitude: p.siteContext.latitude, northDeg: p.siteContext.northDeg }
    : light, [light, p?.siteContext]);
  const setLight = (patch: Partial<SunSettings>) =>
    useCustomerView.setState({
      light: { ...(effectiveLight ?? DEFAULT_SUN_SETTINGS), ...patch, ...(p?.siteContext ? { latitude: p.siteContext.latitude, northDeg: p.siteContext.northDeg } : {}) },
    });
  // Nel video social l'impianto è sempre acceso, qualunque cosa arrivi dal PC.
  const systemOn = switchedOn || (readOnly && social);
  // Impianto spento: nessun flusso d'aria, in nessuna vista.
  // Con soli radiatori il video non ha nulla da mostrare in "aria fresca": passa al calore.
  const heatOnly =
    !!p &&
    p.radiators.length > 0 &&
    !p.airTerminals.length &&
    !p.hvacSystems.some((system) => system.indoorUnits.length);
  const comfort = readOnly && social && heatOnly ? "heat" : chosenComfort;
  // In radiografia i flussi servono a leggere l'impianto anche a macchina spenta.
  const comfortMode: ComfortMode | "off" = systemOn || xray ? comfort : "off";
  const tourIndex = useRef(0);
  const [transformChoice, setTransformChoice] = useState<{
    id?: string;
    mode: TransformMode | null;
  } | null>(null);
  const [ductWaypoint, setDuctWaypoint] = useState<{
    ductId: string;
    index: number;
  } | null>(null);
  const [preview, setPreview] = useState<Project | null>(null);
  const [dragGuide, setDragGuide] = useState("");
  const transforming = useRef(false);
  const onPreview = useCallback((next: Project | null) => {
    if (next) transforming.current = true;
    else
      requestAnimationFrame(() => {
        transforming.current = false;
      });
    setPreview(next);
  }, []);
  // Rilascio perso fuori dalla scena (barra strumenti, fuori finestra): il
  // preview non deve restare appeso, altrimenti ombra e trascinamento restano
  // congelati.
  useEffect(() => {
    const release = () => {
      if (!transforming.current) return;
      requestAnimationFrame(() => {
        if (!transforming.current) return;
        transforming.current = false;
        setPreview(null);
      });
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, []);
  const sceneProjectRaw = preview
    ? syncAttachedPlenums(preview, p ?? undefined)
    : p;
  // Solo rendering: con uno scenario attivo la scena mostra i suoi impianti;
  // i commit continuano a ricevere il progetto completo dallo store.
  const sceneProject = useMemo(
    () =>
      sceneProjectRaw
        ? scenarioProject(sceneProjectRaw, sceneProjectRaw.activeScenarioId)
        : sceneProjectRaw,
    [sceneProjectRaw],
  );
  const container = useRef<HTMLDivElement>(null);
  const selectedId = selection[0]?.id;
  const selectedWall = p?.walls.find((wall) => wall.id === selectedId);
  const configurationRoom = p?.rooms.find(
    (room) => room.floorId === activeFloorId,
  );
  const pickDevice = (
    target: Selection,
    configure = false,
    activate = false,
  ) => {
    if (!p) return;
    if (transforming.current) return;
    if (editFlexible) {
      return;
    }
    if (planPlacementTool === "plenum" && !readOnly && !presentation) {
      const existing = p.plenums.find((item) => item.id === target.id);
      if (existing) {
        select(target);
        setPropertiesOpen(true);
        return;
      }
      const terminal = p.airTerminals.find((item) => item.id === target.id);
      const existingTerminalPlenum = terminal
        ? p.plenums.find(
            (item) =>
              item.attachmentId === terminal.id ||
              item.directTerminalId === terminal.id,
          )
        : undefined;
      if (existingTerminalPlenum) {
        select({ kind: "device", id: existingTerminalPlenum.id });
        setPropertiesOpen(true);
        return;
      }
      useProjectStore
        .getState()
        .commit((project) =>
          terminal
            ? addTerminalPlenum(project, terminal.id)
            : addPlenumOnMachine(project, target.id),
        );
      const saved = useProjectStore.getState();
      if (!saved.error) {
        saved.select({ kind: "device", id: saved.project!.plenums.at(-1)!.id });
        setPropertiesOpen(true);
      }
      return;
    }
    if (planPlacementTool === "connect" && !readOnly && !presentation) {
      const pair = connectionSelection(p, selectedId, target.id);
      if (pair) {
        useProjectStore
          .getState()
          .commit((project) =>
            pair.wallControlId && pair.wallControlSystemId
              ? connectWallControlToSystem(
                  project,
                  pair.wallControlId,
                  pair.wallControlSystemId,
                )
              : pair.plenumId
                ? connectPlenum(project, pair.plenumId, pair.machineId)
                : pair.fanCoilId
                  ? connectFanCoilAirOnPlan(
                    project,
                    pair.terminalId,
                    pair.fanCoilId,
                  )
                : pair.hydronic
                  ? connectHydronicOnPlan(
                      project,
                      pair.terminalId,
                      pair.machineId,
                    )
                  : project.ductedDrafts?.some(
                        (t) =>
                          t.id === pair.terminalId || t.id === pair.systemId,
                      )
                    ? connectDraftOnPlan(
                        project,
                        pair.terminalId,
                        pair.systemId,
                      )
                    : connectTerminalOnPlan(
                        project,
                        pair.terminalId,
                        pair.systemId,
                      ),
          );
        if (!useProjectStore.getState().error) {
          select({
            kind: "device",
            id: pair.wallControlId ?? pair.machineId,
          });
        }
      } else if (
        p.wallControls?.some((item) => item.id === target.id) ||
        p.plenums.some((item) => item.id === target.id) ||
        p.ductedDrafts?.some((item) => item.id === target.id) ||
        p.heatPumpDrafts?.some((item) => item.id === target.id) ||
        p.hydronicSystems?.some((item) => item.outdoorUnit.id === target.id) ||
        p.radiators.some((item) => item.id === target.id) ||
        p.fanCoils?.some((item) => item.id === target.id) ||
        p.airTerminals.some((item) => item.id === target.id) ||
        p.hvacSystems.some(
          (item) =>
            item.type === "ducted" &&
            item.indoorUnits.some((unit) => unit.id === target.id),
        ) ||
        p.hvacSystems.some((item) => item.outdoorUnit?.id === target.id)
      ) {
        select(target);
        setError(null);
      } else setError("Seleziona una macchina e un terminale da collegare.");
      return;
    }
    select(target);
    if (readOnly || presentation) return;
    // Un clic seleziona soltanto; la configurazione si apre col doppio clic
    // (o col pulsante «Configura bocchetta»). Con uno strumento sketch diverso
    // da «Seleziona» il doppio clic resta allo sketch (chiudi linea/push-pull).
    const sketch = useSketchStore.getState();
    const open =
      (activate || configure) &&
      !(sketch.active && sketch.session.tool !== "select");
    if (!open) return;
    const blocked = configurationBlock(p, target.id);
    if (blocked) {
      setConfigurationTarget(null);
      setError(blocked);
      return;
    }
    useProjectStore.setState({ planPlacementTool: "select" });
    if (
      p.plenums.some((item) => item.id === target.id) ||
      p.pillars?.some((item) => item.id === target.id) ||
      p.wallControls?.some((item) => item.id === target.id)
    )
      setPropertiesOpen(true);
    else
      setConfigurationTarget((previous) => ({
        id: target.id,
        nonce: (previous?.nonce ?? 0) + 1,
      }));
  };
  const chosenWallControl = p?.wallControls?.find(
    (item) => item.id === selectedId,
  );
  const chosenDevice =
    p &&
    [
      ...p.radiators,
      ...p.airTerminals,
      ...(p.fanCoils ?? []),
      ...(p.wallControls ?? []),
      ...(p.hydronicSystems ?? []).map((s) => ({
        ...s.outdoorUnit,
        roomId: "",
        wallId: null,
        kind: "heatPump",
      })),
      ...p.hvacSystems.flatMap((s) =>
        s.outdoorUnit
          ? [
              {
                ...s.outdoorUnit,
                roomId: "",
                wallId: null,
                kind: "heatPump",
              },
            ]
          : [],
      ),
      ...p.plenums.map((pl) => ({
        ...pl,
        wallId: null,
        roomId: pl.roomId ?? "",
      })),
      ...(p.pillars ?? []).map((c) => ({
        ...c,
        wallId: null,
        roomId: "",
        kind: "pillar",
      })),
      ...p.hvacSystems.flatMap((s) => s.indoorUnits),
    ].find((d) => d.id === selectedId);
  const selectedOutdoor =
    p?.hydronicSystems?.find((s) => s.outdoorUnit.id === selectedId)
      ?.outdoorUnit ??
    p?.hvacSystems.find((s) => s.outdoorUnit?.id === selectedId)?.outdoorUnit;
  const chosenTerminal = p?.airTerminals.find(
    (terminal) => terminal.id === chosenDevice?.id,
  );
  // Terminale legacy da riconfigurare: escluso dai gruppi export in
  // DeviceMeshes, quindi niente pulsante SKP. I draft "da configurare" non
  // entrano in chosenDevice: il pulsante è assente per costruzione.
  const skpBlocked = chosenTerminal
    ? needsTerminalReconfiguration(chosenTerminal)
    : false;
  const outdoorEditable = !!selectedOutdoor && !selectedOutdoor.locked;
  const transformMode =
    transformChoice && transformChoice.id === selectedId
      ? transformChoice.mode
      : outdoorEditable
        ? "translate"
        : null;
  const setTransformMode = (mode: TransformMode | null) =>
    setTransformChoice({ id: selectedId, mode });
  const selectedRoom = p?.rooms.find(
    (r) => r.id === selectedId || r.id === chosenDevice?.roomId,
  );
  const isolatedRoomId = isolated ? selectedRoom?.id : undefined;
  const selectedDuct = p?.ducts?.find((duct) => duct.id === selectedId);
  const selectedDuctWaypoint =
    ductWaypoint && ductWaypoint.ductId === selectedId
      ? ductWaypoint.index
      : null;
  const addDuctBend = useCallback((ductId: string, point?: RoutePoint) => {
    let inserted = -1;
    useProjectStore.getState().commit((current) => {
      const result = addDuctWaypoint(current, ductId, point);
      inserted = result.index;
      return result.project;
    });
    if (inserted >= 0 && !useProjectStore.getState().error)
      setDuctWaypoint({ ductId, index: inserted });
  }, []);
  const removeDuctBend = useCallback(() => {
    if (!selectedDuct || selectedDuctWaypoint === null) return;
    useProjectStore
      .getState()
      .commit((current) =>
        removeDuctWaypoint(current, selectedDuct.id, selectedDuctWaypoint),
      );
    setDuctWaypoint(
      selectedDuctWaypoint > 0
        ? { ductId: selectedDuct.id, index: selectedDuctWaypoint - 1 }
        : null,
    );
  }, [selectedDuct, selectedDuctWaypoint]);
  useWaypointDelete(
    !readOnly && !presentation && selectedDuct && selectedDuctWaypoint !== null
      ? removeDuctBend
      : null,
  );
  const toggleDuctKind = useCallback(() => {
    if (!selectedDuct) return;
    useProjectStore
      .getState()
      .commit((current) =>
        setDuctKind(
          current,
          selectedDuct.id,
          selectedDuct.kind === "flexible" ? "rigid" : "flexible",
        ),
      );
  }, [selectedDuct]);
  const rooms = useMemo(
    () =>
      p?.rooms.filter(
        (r) =>
          r.floorId === activeFloorId &&
          (!isolatedRoomId || r.id === isolatedRoomId),
      ) ?? [],
    [p?.rooms, activeFloorId, isolatedRoomId],
  );
  const roomColors = useMemo(() => roomTonePalette(rooms), [rooms]);
  // Ostacoli delle pill stanza in 3D: stessi device della 2D (Editor2D),
  // raggio = mezza diagonale dell'ingombro in pianta (come LabelObstacle).
  const roomLabelObstacles = useMemo(() => {
    const source = sceneProject ?? p;
    const byRoom = new Map<string, LabelObstacle[]>();
    if (!source) return byRoom;
    const add = (roomId: string, x: number, y: number, radius: number) => {
      const list = byRoom.get(roomId) ?? [];
      list.push({ x, y, radius });
      byRoom.set(roomId, list);
    };
    const devices = [
      ...(source.radiators ?? []),
      ...(source.airTerminals ?? []),
      ...(source.fanCoils ?? []),
      ...(source.wallControls ?? []),
      ...(source.plenums ?? []),
      ...(source.hvacSystems.flatMap((system) => system.indoorUnits) ?? []),
    ];
    for (const item of devices) {
      if (!item.roomId) continue;
      const radius = Math.hypot(item.widthMm ?? 0, item.depthMm ?? 0) / 2000;
      add(item.roomId, item.position.x, item.position.y, radius);
    }
    // I pilastri non hanno roomId: piano attivo, stanza che contiene il
    // centro; raggio = distanza massima centro-vertice dell'impronta
    // reale (include profile e rotazione, = mezza diagonale se rettangolare).
    for (const pillar of source.pillars ?? []) {
      if (pillar.floorId !== activeFloorId) continue;
      const room = source.rooms.find(
        (r) =>
          r.floorId === activeFloorId &&
          pointInPolygon(pillar.position, r.polygon),
      );
      if (!room) continue;
      const radius = Math.max(
        0,
        ...pillarFootprint(pillar).map((point) =>
          distance(point, pillar.position),
        ),
      );
      add(room.id, pillar.position.x, pillar.position.y, radius);
    }
    return byRoom;
  }, [sceneProject, p, activeFloorId]);
  useEffect(() => {
    currentRoomId.current = selectedRoom?.id ?? rooms[0]?.id ?? null;
  }, [selectedRoom, rooms]);
  // La stanza della Vista interna resta quella scelta entrando: selezionare un
  // apparecchio non deve spostare la camera in un'altra stanza.
  const interiorRoom = interior
    ? (rooms.find((room) => room.id === interiorRoomId.current) ??
      selectedRoom ??
      rooms[0])
    : undefined;
  const walls = useMemo(
    () =>
      p?.walls.filter(
        (w) =>
          w.floorId === activeFloorId &&
          (!isolatedRoomId || rooms.some((r) => r.wallIds.includes(w.id))),
      ) ?? [],
    [p?.walls, activeFloorId, isolatedRoomId, rooms],
  );
  // Chiave delle ContactShadows: cambia solo con la geometria che le proietta (muri, stanze,
  // apparecchi, piano, sezione), non a ogni commit; coordinate arrotondate a 10 cm per non
  // rimontare a ogni fotogramma durante un trascinamento.
  const shadowKey = useMemo(() => {
    const q = (n: number) => Math.round(n * 10) / 10;
    const placed = (item: {
      id: string;
      position: { x: number; y: number };
      rotation: number;
      elevationM?: number | null;
    }) =>
      `${item.id}:${q(item.position.x)},${q(item.position.y)},${q(item.rotation)},${q(item.elevationM ?? 0)}`;
    const devices = [
      ...(p?.hvacSystems.flatMap((s) => [
        ...s.indoorUnits,
        ...(s.outdoorUnit ? [s.outdoorUnit] : []),
      ]) ?? []),
      ...(p?.hydronicSystems?.map((s) => s.outdoorUnit) ?? []),
      ...(p?.airTerminals ?? []),
      ...(p?.radiators ?? []),
      ...(p?.fanCoils ?? []),
    ];
    // Canali e plenum cambiano l'ombra proiettata quanto un apparecchio.
    const ducted = [
      ...(p?.plenums ?? []).map(
        (plenum) =>
          `${plenum.id}:${q(plenum.position.x)},${q(plenum.position.y)},${q(plenum.rotation)},${q(plenum.elevationM ?? 0)}`,
      ),
      ...(p?.ducts ?? []).map(
        (duct) =>
          `${duct.id}:${duct.kind}:${duct.diameterMm ?? ""}:${duct.routing ?? ""}:${duct.waypoints.length}:${q(duct.waypoints.at(-1)?.elevationM ?? 0)}`,
      ),
    ];
    return [
      activeFloorId,
      cutaway ? "sezione" : "",
      printMode ? "stampa" : "",
      // Quali muri sono tagliati nella sezione: cambia l'ombra anche a pari
      // numero di tagli.
      [...cutWallIds].sort().join(","),
      walls
        .map(
          (w) =>
            `${w.id}:${q(w.start.x)},${q(w.start.y)},${q(w.end.x)},${q(w.end.y)},${q(w.height ?? 0)}`,
        )
        .join(";"),
      rooms.map((r) => `${r.id}:${q(r.heightM)}`).join(";"),
      devices.map(placed).join(";"),
      ducted.join(";"),
    ].join("|");
  }, [p, walls, rooms, activeFloorId, cutaway, printMode, cutWallIds]);
  // L'ombra di contatto si rifà solo a gesto concluso: durante il trascinamento
  // resterebbe un passaggio in profondità a ogni movimento.
  const [committedShadowKey, setCommittedShadowKey] = useState(shadowKey);
  useEffect(() => {
    if (!preview) setCommittedShadowKey(shadowKey);
  }, [preview, shadowKey]);
  // Video social stanza per stanza: una panoramica per ogni stanza con apparecchi (le vuote si saltano),
  // dal lato in cui si vede il fronte dell'apparecchio principale. Con poche stanze si aggiungono
  // primi piani degli apparecchi, sempre dal davanti. Didascalie in social-copy.ts.
  const socialPlan = useMemo<{
    shots: SocialPoint[];
    hook: string;
    invite: string;
  }>(() => {
    if (!p) return { shots: [], hook: "", invite: "" };
    const here = (item: { floorId: string }) => item.floorId === activeFloorId;
    const heating = comfort === "heat";
    type Device = {
      roomId: string;
      kind: "split" | "grille" | "radiator";
      at: { x: number; y: number };
      rotation: number;
      /** Altezza della camera per il primo piano e inquadratura (davanti, raggio, angolo). */
      eye: number;
      /** Quota del centro dell'apparecchio, per sapere se sta in quadro. */
      height: number;
      close: { ahead: number; radius: number; polar: number };
      /** Per i testi: bocchetta a soffitto, termosifone sotto una finestra. */
      ceiling?: boolean;
      underWindow?: boolean;
    };
    // Il termosifone sta sotto una finestra se è sullo stesso muro e dentro il suo tratto.
    const underWindow = (item: {
      wallId: string | null;
      position: { x: number; y: number };
      widthMm: number;
    }) => {
      const wall = p.walls.find((w) => w.id === item.wallId);
      if (!wall) return false;
      const length = Math.hypot(
        wall.end.x - wall.start.x,
        wall.end.y - wall.start.y,
      );
      if (!length) return false;
      const along =
        ((item.position.x - wall.start.x) * (wall.end.x - wall.start.x) +
          (item.position.y - wall.start.y) * (wall.end.y - wall.start.y)) /
        length;
      return p.openings.some(
        (o) =>
          o.type === "window" &&
          o.wallId === item.wallId &&
          Math.abs(along - (o.offsetM + o.widthM / 2)) <= o.widthM / 2 + 0.1,
      );
    };
    const devices: Device[] = [
      ...p.hvacSystems.flatMap((system) =>
        system.indoorUnits.filter(here).flatMap((unit): Device[] => {
          const room = p.rooms.find((r) => r.id === unit.roomId);
          return room
            ? [
                {
                  roomId: room.id,
                  kind: "split",
                  at: unit.position,
                  rotation: unit.rotation,
                  eye: splitCenterElevationM(room, unit, p) + 0.1,
                  height: splitCenterElevationM(room, unit, p),
                  close: { ahead: 0.9, radius: 1.45, polar: 1.2 },
                },
              ]
            : [];
        }),
      ),
      ...p.airTerminals
        .filter((item) => here(item) && item.use !== "return")
        .flatMap((item): Device[] => {
          const room = p.rooms.find((r) => r.id === item.roomId);
          if (!room) return [];
          const ceiling = item.mounting === "ceiling";
          const elevation = ceiling
            ? (item.elevationM ?? room.ceilingHeightM ?? room.heightM)
            : (item.elevationM ?? 1.2);
          // A soffitto la camera sta sotto, ad altezza d'occhi, e guarda verso la bocchetta.
          return [
            {
              roomId: room.id,
              kind: "grille",
              at: item.position,
              rotation: item.rotation,
              eye: ceiling ? elevation - 0.5 : elevation,
              height: elevation,
              close: ceiling
                ? { ahead: 0.8, radius: 1.25, polar: 1.5 }
                : { ahead: 0.6, radius: 1.2, polar: 1.45 },
              ceiling,
            },
          ];
        }),
      // Senza flussi (modo freddo) il radiatore non ha nulla da mostrare.
      ...(heating
        ? p.radiators.filter(here).map((item): Device => ({
            roomId: item.roomId,
            kind: "radiator",
            at: item.position,
            rotation: item.rotation,
            eye: 0.7,
            height: 0.7,
            close: { ahead: 0.5, radius: 1.1, polar: 1.3 },
            underWindow: underWindow(item),
          }))
        : []),
    ];
    const rank = { split: 0, grille: 1, radiator: 2 };
    const byRoom = p.rooms
      .map((room) => ({
        room,
        devices: devices
          .filter((device) => device.roomId === room.id)
          .sort((a, b) => rank[a.kind] - rank[b.kind]),
      }))
      .filter((entry) => entry.devices.length);
    // Oltre il limite si prendono stanze distribuite su tutta la casa, nell'ordine del progetto: non
    // sempre le stesse (quelle con più apparecchi).
    const chosenRooms =
      byRoom.length <= SOCIAL_MAX_SHOTS
        ? byRoom
        : Array.from(
            { length: SOCIAL_MAX_SHOTS },
            (_, k) =>
              byRoom[
                Math.floor(((k + 0.5) * byRoom.length) / SOCIAL_MAX_SHOTS)
              ],
          );
    const factsOf = (inside: Device[]): SocialFacts => {
      const count = (kind: Device["kind"]) =>
        inside.filter((d) => d.kind === kind).length;
      return {
        splits: count("split"),
        grilles: count("grille"),
        radiators: count("radiator"),
        ceiling: inside.some((d) => d.kind === "grille" && d.ceiling),
        underWindow: inside.some((d) => d.underWindow),
      };
    };
    const scenes: { point: SocialPoint; scene: SocialScene }[] =
      chosenRooms.map(({ room, devices: inside }) => {
        const main = inside[0];
        const mean = (pick: (device: Device) => number) =>
          inside.reduce((sum, device) => sum + pick(device), 0) / inside.length;
        const box = bounds(room.polygon);
        // Si guarda il centro della stanza, alla quota media degli apparecchi.
        const target: [number, number, number] = [
          (box.minX + box.maxX) / 2,
          Math.min(
            2,
            Math.max(
              0.9,
              mean((d) => d.height),
            ),
          ),
          (box.minY + box.maxY) / 2,
        ];
        // Raggio minimo con cui tutti gli apparecchi stanno nella parte libera del quadro.
        const view = fitSocialRoom(
          target,
          inside.map((d): [number, number, number] => [
            d.at.x,
            d.height,
            d.at.y,
          ]),
          -main.rotation,
          0.85,
          5,
          22,
        );
        return {
          point: {
            position: target,
            radius: view.radius,
            polar: 0.85,
            azimuth: view.azimuth,
            label: "",
          },
          scene: {
            room: room.name,
            kind: inside.every((d) => d.kind === main.kind)
              ? main.kind
              : "generic",
            facts: factsOf(inside),
          },
        };
      });
    // Poche stanze: primi piani degli apparecchi (prima da davanti, poi di tre quarti).
    const closeUps = (variant: 0 | 1) =>
      chosenRooms.flatMap(({ room, devices: inside }) =>
        inside.slice(0, 1).map((device) => ({
          point: socialView(device.at, device.rotation, device.eye, "", {
            ahead: device.close.ahead,
            radius: device.close.radius * (variant ? 0.85 : 1),
            polar: device.close.polar,
            side: variant ? 0.55 : 0,
          }),
          scene: {
            room: room.name,
            kind: device.kind,
            detail: true,
            facts: factsOf(inside),
          },
        })),
      );
    for (const extra of [...closeUps(0), ...closeUps(1)])
      if (scenes.length < 3) scenes.push(extra);
    // Le didascalie si assegnano a scelta fatta: nessun messaggio si ripete nel video.
    const script = socialScript(
      scenes.map((entry) => entry.scene),
      heating,
      p.id,
    );
    return {
      shots: scenes.map((entry, index) => ({
        ...entry.point,
        label: script.captions[index],
      })),
      hook: script.hook,
      invite: script.invite,
    };
  }, [p, activeFloorId, comfort]);
  const frame = useMemo(() => {
    if (isolatedRoomId && rooms[0]) {
      const box = bounds(rooms[0].polygon);
      const margin = Math.max(0.15, ...walls.map((w) => w.thickness));
      return {
        minX: box.minX - margin,
        maxX: box.maxX + margin,
        minZ: box.minY - margin,
        maxZ: box.maxY + margin,
        height: rooms[0].roof?.ridgeHeightM ?? rooms[0].heightM,
      };
    }
    return sceneFrame(
      walls,
      rooms,
      p?.projectSettings.defaultHeightM ?? 2.7,
      p
        ? projectOutdoorUnits(p).filter(
            (unit) => unit.floorId === activeFloorId,
          )
        : [],
    );
  }, [walls, rooms, isolatedRoomId, p, activeFloorId]);
  const siteFrame = useMemo(() => p ? sceneFrame(p.walls, p.rooms, p.projectSettings.defaultHeightM) : frame, [p, frame]);
  const siteOverview = useMemo(
    () => p?.siteContext?.buildings ? siteOverviewFrame(p.siteContext, siteFrame) : null,
    [p?.siteContext, siteFrame],
  );
  const mappedRadius =
    showSiteBuildings && !interior && siteOverview && p?.siteContext?.buildings
      ? Math.max(
          p.siteContext.buildings.radiusM,
          siteOverview.maxX - siteOverview.minX,
          siteOverview.maxZ - siteOverview.minZ,
        )
      : undefined;
  const siteShadow = useMemo(() => effectiveLight && !photoMode && showSiteBuildings && !interior && p?.siteContext?.buildings
    ? siteShadowDistance(p.siteContext, siteFrame, effectiveLight) : undefined,
    [effectiveLight, photoMode, showSiteBuildings, interior, p?.siteContext, siteFrame]);
  // Bounds dei piani di sezione: tutte le stanze di tutti i piani, con gli
  // offset mondo dei piani di contesto (stessa regola di ContextFloors).
  const sectionFloorOffsets = useMemo(() => {
    if (!p?.floors.length) return {};
    const activeFloor =
      p.floors.find((floor) => floor.id === activeFloorId) ?? p.floors[0];
    return Object.fromEntries(
      p.floors.map((floor) => [
        floor.id,
        floorOffsetM(
          p.floors,
          floor,
          activeFloor,
          p.projectSettings.defaultHeightM,
        ),
      ]),
    );
  }, [p, activeFloorId]);
  const sectionBounds = useMemo(
    () => (p ? projectSectionBounds(p, sectionFloorOffsets) : null),
    [p, sectionFloorOffsets],
  );
  const builtSectionPlanes = useMemo(
    () =>
      sectionBounds
        ? buildSectionPlanes(sectionBounds, sectionPlanes.offsets)
        : null,
    [sectionBounds, sectionPlanes.offsets],
  );
  const codes = useMemo(
    () => (p ? deviceCodes(p) : new Map<string, string>()),
    [p],
  );
  const annotations = useMemo(
    () =>
      hybrid && planLayer && sceneProject
        ? planAnnotations(
            sceneProject,
            activeFloorId,
            preview ? deviceCodes(sceneProject) : codes,
          ).filter((item) => !isolatedRoomId || item.kind !== "wall")
        : [],
    [
      hybrid,
      planLayer,
      sceneProject,
      activeFloorId,
      codes,
      preview,
      isolatedRoomId,
    ],
  );
  const focusFrame = useMemo<SceneFrame>(() => {
    if (editFlexible && p && selectedDuct) {
      const points = ductRoute(p, selectedDuct);
      if (points.length > 1) {
        const box = bounds(points);
        return {
          minX: box.minX - 0.5,
          maxX: box.maxX + 0.5,
          minZ: box.minY - 0.5,
          maxZ: box.maxY + 0.5,
          base: Math.max(
            0,
            Math.min(...points.map((point) => point.elevationM)) - 0.3,
          ),
          height: Math.max(...points.map((point) => point.elevationM)) + 0.3,
        };
      }
    }
    if (!focused || !p) return frame;
    if (chosenDevice) {
      // Pilastro vero cercato in p.pillars: chosenDevice gli forza
      // kind "pillar" e per le travi widthMm è la lunghezza, quindi quota e
      // raggio vanno dall'ingombro reale, non dal rettangolo width×height.
      const pillar = (p.pillars ?? []).find(
        (item) => item.id === chosenDevice.id,
      );
      let elevation = 0.1 + chosenDevice.heightMm / 2000;
      let radius =
        Math.max(chosenDevice.widthMm, chosenDevice.heightMm) / 2000 + 0.15;
      let halfHeight =
        "mounting" in chosenDevice && chosenDevice.mounting === "ceiling"
          ? 0.12
          : chosenDevice.heightMm / 2000;
      if (pillar) {
        const [low, high] = pillarSpanM(p, pillar);
        elevation = (low + high) / 2;
        halfHeight = (high - low) / 2;
        radius =
          Math.max(
            ...pillarFootprint(pillar).map((point) =>
              distance(point, pillar.position),
            ),
          ) + 0.15;
      } else if ("mounting" in chosenDevice && "elevationM" in chosenDevice) {
        if (
          chosenDevice.elevationM === null ||
          chosenDevice.mounting === "unknown"
        )
          return frame;
        elevation = Number(chosenDevice.elevationM);
      } else if ("setpointC" in chosenDevice) {
        elevation = chosenDevice.elevationM;
      } else if ("systemId" in chosenDevice) {
        elevation = chosenDevice.elevationM ?? 2;
      } else if (
        "kind" in chosenDevice &&
        chosenDevice.kind === "heatPump" &&
        "elevationM" in chosenDevice
      ) {
        elevation = Number(chosenDevice.elevationM);
      } else if (
        "productId" in chosenDevice &&
        !("elements" in chosenDevice) &&
        selectedRoom &&
        sceneProject
      )
        elevation = splitCenterElevationM(
          selectedRoom,
          chosenDevice,
          sceneProject,
        );
      return {
        minX: chosenDevice.position.x - radius,
        maxX: chosenDevice.position.x + radius,
        minZ: chosenDevice.position.y - radius,
        maxZ: chosenDevice.position.y + radius,
        base: Math.max(0, elevation - halfHeight - 0.1),
        height: elevation + halfHeight + 0.1,
      };
    }
    if (selectedRoom)
      return sceneFrame(
        walls.filter((w) => selectedRoom.wallIds.includes(w.id)),
        [selectedRoom],
        selectedRoom.heightM,
      );
    const wall = p.walls.find((w) => w.id === selectedId);
    return wall
      ? sceneFrame(
          [wall],
          rooms.filter((r) => r.wallIds.includes(wall.id)),
          frame.height,
        )
      : frame;
  }, [
    editFlexible,
    selectedDuct,
    focused,
    p,
    frame,
    chosenDevice,
    selectedRoom,
    sceneProject,
    walls,
    rooms,
    selectedId,
  ]);
  useEffect(() => {
    if (!readOnly || !tour || !p) return;
    const targets = [
      ...rooms.map((r) => ({ kind: "room" as const, id: r.id })),
      ...p.plenums
        .filter((pl) => pl.floorId === activeFloorId)
        .map((pl) => ({ kind: "device" as const, id: pl.id })),
    ];
    if (!targets.length) return;
    const advance = () => {
      select(targets[tourIndex.current++ % targets.length]);
      setFocused(true);
      setIsolated(false);
      setTop(false);
    };
    const first = setTimeout(advance, 0);
    const timer = setInterval(advance, 5500);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [readOnly, tour, p, rooms, activeFloorId, select]);
  const selectedPlenum = p?.plenums.find((pl) => pl.id === selectedId);
  const internalSides =
    p && selectedRoom ? roomMeasuredSides(p, selectedRoom, "internal") : null;
  useEffect(() => {
    const media = window.matchMedia("print");
    const update = () => setPrintMode(media.matches);
    const beforePrint = () => setPrintMode(true);
    const afterPrint = () => setPrintMode(false);
    media.addEventListener("change", update);
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    update();
    return () => {
      media.removeEventListener("change", update);
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, []);
  useEffect(() => {
    const changed = () =>
      setFullscreen(document.fullscreenElement === container.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement === container.current)
        await document.exitFullscreen();
      else await container.current?.requestFullscreen();
    } catch {
      setError(
        "Schermo intero non disponibile nel browser. La vista resta utilizzabile.",
      );
    }
  }
  async function saveRender() {
    if (!p) return;
    setRenderBusy(true);
    setRenderProgress("");
    try {
      const { renderProjectPanoramas } =
        await import("@/services/render3d/export");
      const images = await renderProjectPanoramas(structuredClone(p), {
        floorId: activeFloorId,
        roomId: isolatedRoomId,
        floorFinish,
        onProgress: setRenderProgress,
        sun: light,
      });
      const image = images.at(-1);
      if (!image) throw new Error("Nessun ambiente renderizzabile nel piano.");
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(image.bytes)], { type: image.mimeType }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `${p.name.replace(/[^a-zA-Z0-9àèéìòù _-]/g, "").slice(0, 80) || "progetto"}-render.jpg`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Render non generato. Riprovare.",
      );
    } finally {
      setRenderBusy(false);
      setRenderProgress("");
    }
  }
  /** Il canvas smontato dal tracer si porterebbe dietro l'ultimo dataset.denoise. */
  const clearDenoiseDataset = useCallback(() => {
    container.current
      ?.querySelector("canvas")
      ?.removeAttribute("data-denoise");
  }, []);
  const resetPhotoProgress = useCallback(() => {
    setPhotoSamples(0);
    setPhotoComplete(false);
    setPhotoDenoise({ ready: false, method: "pending" });
    setPhotoError("");
  }, []);
  // Luci toggolate durante il render: sceneKey cambia e PhotoMode rifà
  // setScene azzerando l'accumulo; qui riparte pulito anche il progresso HUD,
  // che altrimenti resterebbe fermo ai valori vecchi fino al primo campione.
  const prevInteriorLights = useRef(interiorLights);
  useEffect(() => {
    if (prevInteriorLights.current === interiorLights) return;
    prevInteriorLights.current = interiorLights;
    if (resolvePhotoMounted(photoMode, effectivePhotoStage, readOnly))
      resetPhotoProgress();
  }, [
    interiorLights,
    photoMode,
    effectivePhotoStage,
    readOnly,
    resetPhotoProgress,
  ]);
  /** Propaga la fase F4 alla TV solo su cambio reale (niente eco a vuoto). */
  const syncPhotoStage = useCallback((stage: PhotoStage) => {
    if (useCustomerView.getState().photoStage !== stage)
      useCustomerView.setState({ photoStage: stage });
  }, []);
  const exitPhoto = useCallback(() => {
    resetPhotoProgress();
    setClosedDoorIds(new Set());
    doorPressRef.current = null;
    grillePressRef.current = null;
    wallControlPressRef.current = null;
    photoStageRef.current = "preview";
    setPhotoStage("preview");
    setCameraInWall(false);
    clearDenoiseDataset();
    const state = useCustomerView.getState();
    if (state.photo || state.photoStage !== "preview")
      useCustomerView.setState({ photo: false, photoStage: "preview" });
  }, [clearDenoiseDataset, resetPhotoProgress]);
  /** Render → anteprima: smonta il tracer, look e camera restano. */
  const backToPreview = useCallback(() => {
    grillePressRef.current = null;
    resetPhotoProgress();
    photoStageRef.current = "preview";
    setPhotoStage("preview");
    setCameraInWall(false);
    clearDenoiseDataset();
    syncPhotoStage("preview");
  }, [clearDenoiseDataset, resetPhotoProgress, syncPhotoStage]);
  /**
   * F4 in due tempi: off → anteprima (look foto, camera libera) → render
   * (monta il tracer sull'inquadratura) → off. Il fronte di `photo` resta
   * uno solo (ingresso in anteprima): il salvataggio del ripristino avviene
   * lì, il secondo F4 non lo ripete.
   */
  const advancePhoto = useCallback(() => {
    const state = useCustomerView.getState();
    if (!state.photo) {
      resetPhotoProgress();
      // Porte chiuse di default in F4: si riaprono col click sulla singola anta.
      setClosedDoorIds(
        new Set(
          (useProjectStore.getState().project?.openings ?? [])
            .filter((opening) => opening.type === "door")
            .map((opening) => opening.id),
        ),
      );
      doorPressRef.current = null;
      grillePressRef.current = null;
      wallControlPressRef.current = null;
      photoStageRef.current = "preview";
      setPhotoStage("preview");
      setCameraInWall(false);
      clearDenoiseDataset();
      // Xray spento PRIMA di accendere F4: niente dissolvenza di radiografia
      // catturata nei primi campioni del tracer.
      photoXray.current = state.xray;
      if (state.xray) useCustomerView.setState({ xray: false });
      useCustomerView.setState({ photo: true, photoStage: "preview" });
      return;
    }
    if (photoStageRef.current === "preview") {
      grillePressRef.current = null;
      resetPhotoProgress();
      photoStageRef.current = "render";
      setPhotoStage("render");
      syncPhotoStage("render");
      return;
    }
    exitPhoto();
  }, [clearDenoiseDataset, exitPhoto, resetPhotoProgress, syncPhotoStage]);
  /** Esc: dal render torna all'anteprima, dall'anteprima esce del tutto. */
  const escapePhoto = useCallback(() => {
    if (!useCustomerView.getState().photo) return;
    if (photoStageRef.current === "render") backToPreview();
    else exitPhoto();
  }, [backToPreview, exitPhoto]);
  // Cambi remoti di fase (TV/altra finestra): il PC allinea lo stage locale.
  // Solo con photo attiva e solo su differenza reale: nessun ciclo, perché
  // le callback scrivono lo store solo in transizione e questo non lo scrive.
  useEffect(() => {
    if (readOnly) return;
    if (!useCustomerView.getState().photo) return;
    if (syncedPhotoStage === photoStageRef.current) return;
    photoStageRef.current = syncedPhotoStage;
    setPhotoStage(syncedPhotoStage);
  }, [syncedPhotoStage, readOnly]);
  useEffect(() => {
    if (photoMode) {
      if (photoView.current) return;
      const pose = poseRef.current?.position;
      // La stanza della soglia è quella che contiene la camera, non la selezionata.
      const room =
        (pose
          ? rooms.find((r) =>
              pointInPolygon({ x: pose[0], y: pose[2] }, r.polygon),
            )
          : undefined) ??
        rooms.find(
          (r) => r.id === (interiorRoomId.current ?? currentRoomId.current),
        ) ??
        rooms[0];
      const y = pose?.[1] ?? cameraY;
      if (!room || !(y < (room.ceilingHeightM ?? room.heightM))) return;
      photoView.current = { cutaway, xray: photoXray.current ?? xray };
      setCutaway(false);
      if (xray) useCustomerView.setState({ xray: false });
    } else {
      // Uscita: cutaway solo se salvato (camera sotto soffitto all'ingresso);
      // l'xray spento in advancePhoto va ripristinato comunque, anche quando
      // il check soffitto sopra è uscito prima di salvare photoView.
      const prev = photoView.current;
      photoView.current = null;
      const savedXray = prev?.xray ?? photoXray.current;
      photoXray.current = null;
      // In Vista interna il ripristino cutaway è di interiorView: qui resta
      // forzato spento, e interiorView ha già il valore giusto (ingresso F4/interna).
      if (prev && !interiorView.current) setCutaway(prev.cutaway);
      if (savedXray !== null) useCustomerView.setState({ xray: savedXray });
    }
    // Solo il fronte di photoMode conta: i valori salvati sono quelli del render di ingresso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoMode]);
  /** PNG del canvas dentro la cornice del marchio; senza cornice resta il raw. */
  const savePhoto = useCallback((dataUrl: string) => {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const download = (href: string) => {
      const link = document.createElement("a");
      link.download = `staiano-render-${stamp}.png`;
      link.href = href;
      document.body.append(link);
      link.click();
      link.remove();
    };
    void brandPhoto(dataUrl).then(
      // Canvas troppo grande: toDataURL restituisce "data:," e il file sarebbe vuoto.
      (png) => download(png.startsWith("data:image/png") ? png : dataUrl),
      () => download(dataUrl),
    );
  }, []);
  // advancePhoto/escapePhoto sono stabili (useCallback su soli ref e setter):
  // l'effect tastiera li chiama in chiusura senza ref di comodo.
  useEffect(() => {
    if (readOnly) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        (event.key !== "F4" && event.key !== "Escape") ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        target?.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "") ||
        document.querySelector("dialog[open]")
      )
        return;
      // Esc fuori da F4 resta degli altri: nessun preventDefault a vuoto.
      if (event.key === "Escape" && !useCustomerView.getState().photo)
        return;
      // Tasto tenuto premuto: una sola transizione per pressione (come
      // KeyL), ma il default sui repeat va comunque soppresso — dopo le
      // guardie, così in un input non intercettiamo nulla.
      if (event.repeat) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      if (event.key === "Escape") escapePhoto();
      else advancePhoto();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readOnly, advancePhoto, escapePhoto]);
  // 1/2/3 cambiano inquadratura anche senza aprire il menu. Con un dialogo
  // aperto i tasti restano suoi.
  useEffect(() => {
    if (readOnly) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "") ||
        document.querySelector("dialog[open]")
      )
        return;
      if (event.code === "KeyL") {
        if (event.repeat) return;
        event.preventDefault();
        toggleInteriorLights();
        return;
      }
      // In foto (F4) 1/2/3 non devono accodare un refit che scatterebbe
      // all'uscita: la camera resta quella dell'inquadratura renderizzata.
      // L resta attivo in anteprima e in render (il leave-effect sotto lo
      // esclude): il cambio di sceneKey fa ripartire l'accumulo; non tocca
      // fitKey/poseKey.
      if (photoMode) return;
      const next =
        event.key === "1"
          ? "perspective"
          : event.key === "2"
            ? "interior"
            : event.key === "3"
              ? "top"
              : null;
      if (!next) return;
      event.preventDefault();
      chooseViewMode(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readOnly, chooseViewMode, photoMode, toggleInteriorLights]);
  // Col tracer montato qualsiasi gesto sulla scena chiude la foto e
  // riporta il 3D vivo. In anteprima i gesti sono liberi: servono a
  // inquadrare. La condizione segue lo stage effettivo: sulla TV è quello
  // sincronizzato dal PC (Esc a preview spegne anche la regola gesti lì).
  useEffect(() => {
    if (!resolvePhotoMounted(photoMode, effectivePhotoStage, readOnly))
      return;
    const leave = (event: Event) => {
      if (
        event instanceof KeyboardEvent &&
        (event.isComposing ||
          event.key === "F4" ||
          event.key === "Escape" ||
          // L toggla le luci interne anche in render: il cambio di sceneKey
          // fa ripartire l'accumulo, non è un gesto di uscita.
          event.code === "KeyL" ||
          // Modificatori puri, Tab e tasti di composizione/IME non sono
          // gesti sulla scena (Dead = accenti morti).
          event.key === "Shift" ||
          event.key === "Control" ||
          event.key === "Alt" ||
          event.key === "Meta" ||
          event.key === "Tab" ||
          event.key === "CapsLock" ||
          event.key === "Dead" ||
          event.key === "Process")
      )
        return;
      // HUD, summary Vista 3D e pulsante F4 in toolbar non sono gesti:
      // senza scudo, il loro pointerdown uscirebbe dal render e il click
      // rientrerebbe in preview.
      if (
        event.target instanceof Element &&
        event.target.closest('[data-photo="on"]')
      )
        return;
      // Press iniziato su un'anta (R3F sul canvas la vede prima del bubble
      // su window): il click la chiude/riapre, non è un gesto di uscita.
      const doorPress = doorPressRef.current;
      if (doorPress && Date.now() - doorPress.at < 1000) {
        doorPressRef.current = null;
        return;
      }
      // Press iniziato su una griglia PUSH: il click la aziona, non esce.
      const grillePress = grillePressRef.current;
      if (grillePress && Date.now() - grillePress.at < 1000) {
        grillePressRef.current = null;
        return;
      }
      // Press iniziato su un comando a parete: il click lo accende/spegne.
      const wallControlPress = wallControlPressRef.current;
      if (wallControlPress && Date.now() - wallControlPress.at < 1000) {
        wallControlPressRef.current = null;
        return;
      }
      exitPhoto();
    };
    const options = { passive: true } as const;
    for (const type of ["pointerdown", "wheel", "keydown"])
      window.addEventListener(type, leave, options);
    return () => {
      for (const type of ["pointerdown", "wheel", "keydown"])
        window.removeEventListener(type, leave);
    };
  }, [photoMode, effectivePhotoStage, readOnly, exitPhoto]);
  const floorName = p?.floors.find((f) => f.id === activeFloorId)?.name ?? "";
  const sketchOn = useSketchStore((s) => s.active);
  const sketchTool = useSketchStore((s) => s.session.tool);
  const sketchActive = hybrid && sketchOn && !readOnly && !editFlexible;
  // La vista ibrida apre già con gli strumenti; uscendo si spengono e il gesto in corso non sopravvive.
  useEffect(() => {
    if (hybrid) useSketchStore.getState().setActive(true);
    return () => useSketchStore.getState().setActive(false);
  }, [hybrid]);
  const unknownWindows =
    p?.openings.filter(
      (o) =>
        o.floorId === activeFloorId &&
        o.type === "window" &&
        o.sillHeightM === null,
    ).length ?? 0;
  // Soglia di trasparenza del soffitto per stanza: sotto la propria lastra è opaco.
  const roomCeilingTransparent = (room: (typeof rooms)[number]) =>
    readOnly || photoMode
      ? cameraY >= (room.ceilingHeightM ?? room.heightM) - 0.2
      : ceilingTransparent && !presentation;
  const ceilingTransparentBucket = rooms
    .map((room) => (roomCeilingTransparent(room) ? "t" : "o"))
    .join("");
  // Sotto il soffitto l'interno accumula rumore da rimbalzi: a 100 campioni
  // OIDN spalma le fessure sottili (diffusori) pur di pulire. Più campioni
  // solo in interna, il render esterno resta a 100.
  const photoPose = poseRef.current?.position;
  const photoRoom = photoPose
    ? rooms.find((r) =>
        pointInPolygon({ x: photoPose[0], y: photoPose[2] }, r.polygon),
      )
    : undefined;
  const photoTarget =
    photoRoom &&
    (photoPose?.[1] ?? cameraY) <
      (photoRoom.ceilingHeightM ?? photoRoom.heightM)
      ? 256
      : PHOTO_SAMPLES;
  // Anteprima F4 sul PC: look foto senza tracer, camera libera. Il tracer si
  // monta solo in fase render; sulla TV la fase è quella sincronizzata dal
  // PC (payload legacy senza fase = render, comportamento storico).
  const photoPreview =
    photoMode && effectivePhotoStage === "preview" && !readOnly;
  const photoMounted = resolvePhotoMounted(
    photoMode,
    effectivePhotoStage,
    readOnly,
  );
  return (
    <div
      ref={container}
      className={`area-editor vista-3d ${styles.viewer} ${presentation ? styles.presentation : ""} ${readOnly ? styles.customer : ""}`}
      data-testid="viewer-3d"
    >
      {!walls.length && !(p?.solids?.length || sketchActive) ? (
        <div className={styles.empty}>
          <strong>Il tuo progetto in tre dimensioni</strong>
          <span>
            Disegna i muri o crea una stanza per costruire il modello.
          </span>
          {!readOnly && (
            <>
              <button className="bottone" onClick={() => setView("2d")}>
                Disegna in 2D
              </button>
              <button
                className="bottone"
                onClick={() =>
                  hybrid
                    ? useSketchStore.getState().setActive(true)
                    : setView("ibrida")
                }
              >
                Modella liberamente
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          {!readOnly && (
            <div className={styles.toolbar}>
              <div
                className={styles.viewModes}
                role="group"
                aria-label="Inquadratura"
              >
                <button
                  type="button"
                  aria-pressed={mode === "perspective"}
                  aria-label="Vista prospettiva"
                  title="Vista prospettiva (1)"
                  onClick={() => chooseViewMode("perspective")}
                >
                  <Cube size={16} aria-hidden="true" />
                  <span>Prospettiva</span>
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "interior"}
                  aria-label="Vista interna"
                  title="Vista interna: guarda e cammina dentro la stanza (2)"
                  onClick={() => chooseViewMode("interior")}
                >
                  <Eye size={16} aria-hidden="true" />
                  <span>Interna</span>
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "top"}
                  aria-label="Vista dall'alto"
                  title="Vista dall'alto (3)"
                  onClick={() => chooseViewMode("top")}
                >
                  <ArrowLineDown size={16} aria-hidden="true" />
                  <span>Alto</span>
                </button>
              </div>
              <div
                className={styles.viewModes}
                role="group"
                aria-label="Vista di lavoro"
              >
                <button
                  type="button"
                  aria-pressed={!lightingMode}
                  title="Vista impianto: canali, bocchette e percorsi"
                  onClick={() => chooseWorkView(false)}
                >
                  <Wind size={16} aria-hidden="true" />
                  <span>Impianto</span>
                </button>
                <button
                  type="button"
                  aria-pressed={lightingMode}
                  title="Vista illuminazione: apparecchi e mappa dei lux"
                  data-testid="lighting-view"
                  onClick={() => chooseWorkView(true)}
                >
                  <Lightbulb size={16} aria-hidden="true" />
                  <span>Illuminazione</span>
                </button>
              </div>
              {(p?.installations.length ?? 0) > 0 && (
                <details
                  className={styles.settings}
                  name="viewer-menus"
                  data-testid="installation-overview"
                >
                  <summary>
                    <Stack size={18} aria-hidden="true" />
                    Impianti · {p?.installations.length}
                  </summary>
                  <div className={styles.settingsBody}>
                    <p>
                      Vista complessiva: tutti gli impianti sono visibili
                      insieme.
                    </p>
                    {p?.installations.map((item) => (
                      <p key={item.id}>
                        <strong>
                          {item.name} · {installationLabels[item.type]}
                        </strong>
                        <br />
                        {p.rooms
                          .filter((room) => item.roomIds.includes(room.id))
                          .map((room) => room.name)
                          .join(" · ")}
                      </p>
                    ))}
                  </div>
                </details>
              )}
              {hybrid && !presentation && (
                <button
                  className="bottone"
                  aria-pressed={sketchActive}
                  data-testid="sketch-toggle"
                  onClick={() =>
                    useSketchStore.getState().setActive(!sketchActive)
                  }
                >
                  <Pencil size={18} aria-hidden="true" /> Modella
                </button>
              )}
              <details className={styles.settings} name="viewer-menus">
                {/* Scudo come il pulsante F4: aprire il menu da render non
                    deve uscire dalla foto (il click dopo rientrerebbe). */}
                <summary data-photo="on">
                  <Cube size={18} aria-hidden="true" />
                  Vista 3D
                </summary>
                <div className={styles.viewBody}>
                  <div className={`${styles.group} ${styles.modeTools}`}>
                    <span className={styles.menuTitle}>Impianto</span>
                    <button
                      aria-pressed={channelView}
                      onClick={() => {
                        setChannelView(!channelView);
                        setChannelPanel(false);
                      }}
                    >
                      <Wind size={16} aria-hidden="true" />
                      Vista Canale
                    </button>
                    <button
                      aria-pressed={showHydronicPipes}
                      onClick={() => setShowHydronicPipes((value) => !value)}
                    >
                      {showHydronicPipes ? (
                        <Eye size={16} aria-hidden="true" />
                      ) : (
                        <EyeSlash size={16} aria-hidden="true" />
                      )}
                      Tubi acqua
                    </button>
                    <button
                      aria-pressed={systemOn}
                      onClick={() =>
                        useCustomerView.setState({ systemOn: !systemOn })
                      }
                    >
                      <Power size={16} aria-hidden="true" />
                      Impianto {systemOn ? "acceso" : "spento"}
                    </button>
                    <button
                      aria-pressed={xray}
                      title="Pareti e controsoffitti trasparenti: si vede l'impianto dentro la casa"
                      onClick={() => useCustomerView.setState({ xray: !xray })}
                    >
                      <Scan size={16} aria-hidden="true" />
                      Radiografia
                    </button>
                    <button
                      aria-pressed={loadMap}
                      onClick={() => setLoadMap(!loadMap)}
                    >
                      <ThermometerHot size={16} aria-hidden="true" />
                      Mappa fabbisogno
                    </button>
                    <button
                      aria-pressed={lightMap}
                      title="Illuminamento sul piano di lavoro delle stanze con luci progettate"
                      onClick={() => setLightMap(!lightMap)}
                    >
                      <Lightbulb size={16} aria-hidden="true" />
                      Mappa luce
                    </button>
                    <span className={styles.menuTitle}>Livelli</span>
                    {p?.siteContext?.buildings && <>
                      <button aria-pressed={showSiteBuildings} onClick={() => setShowSiteBuildings((value) => !value)}>Edifici circostanti</button>
                      <button onClick={() => { setShowSiteBuildings(true); setFitSite((value) => !value); setFitNonce((n) => n + 1); }}>
                        {fitSite ? "Inquadra casa" : "Inquadra contesto"}
                      </button>
                    </>}
                    <button
                      aria-pressed={doorsVisible}
                      title={
                        doorsVisible
                          ? "Nascondi le porte: resta il vano vuoto"
                          : "Mostra le porte"
                      }
                      onClick={() => setDoorsVisible((value) => !value)}
                    >
                      {doorsVisible ? (
                        <Eye size={16} aria-hidden="true" />
                      ) : (
                        <EyeSlash size={16} aria-hidden="true" />
                      )}
                      Porte
                    </button>
                    {p && p.floors.length > 1 && (
                      <>
                        <span className={styles.menuTitle}>Piani</span>
                        {p.floors.map((floor) => {
                          const active = floor.id === activeFloorId;
                          const visible =
                            active || !hiddenFloorIds.has(floor.id);
                          return (
                            <button
                              key={floor.id}
                              aria-pressed={visible}
                              disabled={active}
                              title={
                                active
                                  ? "Piano attivo: sempre visibile"
                                  : visible
                                    ? "Nascondi questo piano"
                                    : "Mostra questo piano"
                              }
                              onClick={() =>
                                setHiddenFloorIds((current) => {
                                  const next = new Set(current);
                                  if (!next.delete(floor.id))
                                    next.add(floor.id);
                                  return next;
                                })
                              }
                            >
                              {visible ? (
                                <Eye size={16} aria-hidden="true" />
                              ) : (
                                <EyeSlash size={16} aria-hidden="true" />
                              )}
                              {floor.name}
                            </button>
                          );
                        })}
                      </>
                    )}
                  </div>
                  <div
                    className={`${styles.group} ${styles.editingTools} ${styles.cameraTools}`}
                  >
                    <span className={styles.menuTitle}>Inquadratura</span>
                    <button
                      onClick={() => {
                        restoreInteriorView();
                        setFocused(false);
                        setFitNonce((n) => n + 1);
                      }}
                    >
                      <CornersOut size={16} aria-hidden="true" />
                      Adatta vista
                    </button>
                    <button
                      disabled={!selectedId}
                      onClick={() => {
                        setFocused(true);
                        setFitNonce((n) => n + 1);
                      }}
                    >
                      <MagnifyingGlassPlus size={16} aria-hidden="true" />
                      Avvicina selezione
                    </button>
                    <span className={styles.menuTitle}>Schermo e immagine</span>
                    <button onClick={toggleFullscreen}>
                      {fullscreen ? (
                        <ArrowsIn size={16} aria-hidden="true" />
                      ) : (
                        <ArrowsOut size={16} aria-hidden="true" />
                      )}
                      {fullscreen ? "Esci da schermo intero" : "Schermo intero"}
                    </button>
                    <button onClick={saveRender} disabled={renderBusy}>
                      <Camera size={16} aria-hidden="true" />
                      {renderBusy ? "Generazione render…" : "Salva render"}
                    </button>
                    <button
                      onClick={advancePhoto}
                      data-photo="on"
                      aria-pressed={photoMode}
                      title={
                        !photoMode
                          ? "Anteprima del render di questa inquadratura (F4): muovi la vista, poi di nuovo F4 per il render completo."
                          : photoPreview
                            ? "Render completo di questa inquadratura (F4). Esc esce dall'anteprima."
                            : "Chiudi il render (F4). Esc torna all'anteprima."
                      }
                    >
                      <Scan size={16} aria-hidden="true" />
                      {!photoMode
                        ? "Anteprima F4"
                        : photoPreview
                          ? "Render completo"
                          : "Chiudi render"}
                    </button>
                    {renderBusy && (
                      <small className={styles.renderStatus} role="status">
                        {renderProgress || "Preparazione render…"}
                      </small>
                    )}
                  </div>
                </div>
              </details>
              <details
                className={`${styles.settings} ${styles.editingTools}`}
                name="viewer-menus"
              >
                <summary>
                  <SlidersHorizontal size={18} aria-hidden="true" />
                  Aspetto
                </summary>
                <div className={`${styles.settingsBody} ${styles.appearance}`}>
                  <section className={styles.aspectGroup}>
                    <span className={styles.groupTitle}>Vista</span>
                    <label className={styles.checkRow}>
                      <input
                        type="checkbox"
                        checked={cutaway}
                        onChange={(e) => setCutaway(e.target.checked)}
                      />
                      Muri in sezione
                    </label>
                    <label className={styles.checkRow}>
                      <input
                        type="checkbox"
                        data-testid="section-planes-toggle"
                        checked={sectionPlanes.on}
                        onChange={(e) => {
                          const on = e.target.checked;
                          setSectionPlanes((prev) => ({ ...prev, on }));
                          // Il piano taglia i muri da sé: niente doppio taglio.
                          if (on) setCutWallIds(new Set());
                        }}
                      />
                      Piani di sezione
                    </label>
                    {sectionPlanes.on &&
                      sectionBounds &&
                      SECTION_SIDES.map(({ side, label }) => (
                        <label
                          key={side}
                          className={`${styles.rangeRow} ${styles.sectionRange}`}
                        >
                          <span>{label}</span>
                          <input
                            type="range"
                            aria-label={label}
                            min={0}
                            max={sectionSpan(sectionBounds, side)}
                            step={0.05}
                            value={sectionPlanes.offsets[side]}
                            onChange={(e) =>
                              setSectionPlanes((prev) => ({
                                ...prev,
                                offsets: {
                                  ...prev.offsets,
                                  [side]: Number(e.target.value),
                                },
                              }))
                            }
                          />
                          <output>
                            {formatNumber(sectionPlanes.offsets[side])} m
                          </output>
                        </label>
                      ))}
                    <label className={styles.checkRow}>
                      <input
                        type="checkbox"
                        checked={isolated}
                        disabled={!selectedRoom}
                        onChange={(e) => {
                          setIsolated(e.target.checked);
                          setFocused(false);
                          // Refit intenzionale solo all'attivazione: la chiave
                          // isolata non è più in fitKey, la deselezione (ESC)
                          // non rifitta.
                          setFitNonce((n) => n + 1);
                        }}
                      />
                      Isola selezione
                    </label>
                    <label className={styles.checkRow}>
                      <input
                        type="checkbox"
                        checked={labels}
                        onChange={(e) => setLabels(e.target.checked)}
                      />
                      Nomi ambienti
                    </label>
                    {hybrid && (
                      <label className={styles.checkRow}>
                        <input
                          type="checkbox"
                          data-testid="plan-layer-toggle"
                          checked={planLayer}
                          onChange={(e) => setPlanLayer(e.target.checked)}
                        />
                        Elementi della pianta (quote, codici, portate)
                      </label>
                    )}
                    <label className={styles.checkRow}>
                      <input
                        type="checkbox"
                        checked={ceilingGuide}
                        onChange={(e) => setCeilingGuide(e.target.checked)}
                      />
                      Quota soffitto
                    </label>
                    <label className={styles.checkRow}>
                      <input
                        type="checkbox"
                        checked={suspendedCeiling}
                        onChange={(e) => setSuspendedCeiling(e.target.checked)}
                      />
                      Controsoffitto
                    </label>
                    <label className={styles.checkRow}>
                      <input
                        type="checkbox"
                        checked={ceilingTransparent}
                        onChange={(e) =>
                          setCeilingTransparent(e.target.checked)
                        }
                      />
                      Tetto e controsoffitto trasparenti
                    </label>
                  </section>
                  <section className={styles.aspectGroup}>
                    <span className={styles.groupTitle}>Pavimento</span>
                    <select
                      className={styles.select}
                      aria-label="Finitura pavimento"
                      value={floorFinish}
                      onChange={(e) =>
                        commit((project) => ({
                          ...project,
                          floorFinish: e.target.value as "oak" | "stone",
                        }))
                      }
                    >
                      <option value="oak">Rovere chiaro</option>
                      <option value="stone">Pietra chiara</option>
                    </select>
                  </section>
                  <section className={styles.aspectGroup}>
                    <div className={styles.groupHead}>
                      <span className={styles.groupTitle}>Luce</span>
                      <button
                        className={styles.studioSwitch}
                        aria-pressed={light === null}
                        title="Luce da studio, la stessa dei dossier: sole spento"
                        onClick={() =>
                          useCustomerView.setState({ light: null })
                        }
                      >
                        Studio
                      </button>
                    </div>
                    <button aria-pressed={light !== null} onClick={() => setLight({})}>Sole geografico</button>
                    <div
                      className={styles.lightModes}
                      role="group"
                      aria-label="Stagione del sole"
                    >
                      {SEASONS.map((season) => (
                        <button
                          key={season.id}
                          aria-pressed={light?.dayOfYear === season.dayOfYear}
                          onClick={() =>
                            setLight({ dayOfYear: season.dayOfYear })
                          }
                        >
                          {season.label}
                        </button>
                      ))}
                    </div>
                    <small className={styles.hint}>
                      Sole per stagione e ora solare locale.
                    </small>
                    <label className={styles.rangeRow}>
                      <span>Ora</span>
                      <input
                        type="range"
                        min={5}
                        max={22}
                        step={0.25}
                        value={light?.hour ?? 12}
                        aria-label="Ora del giorno"
                        onChange={(e) =>
                          setLight({ hour: Number(e.target.value) })
                        }
                      />
                      <output>{clockLabel(light?.hour ?? 12)}</output>
                    </label>
                    <label className={styles.rangeRow}>
                      <span>Nord</span>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        step={15}
                        value={effectiveLight?.northDeg ?? p?.siteContext?.northDeg ?? 0}
                        disabled={!!p?.siteContext}
                        aria-label="Rotazione del nord"
                        onChange={(e) =>
                          setLight({ northDeg: Number(e.target.value) })
                        }
                      />
                      <output>{Math.round(effectiveLight?.northDeg ?? p?.siteContext?.northDeg ?? 0)}°</output>
                    </label>
                    {p?.siteContext && <small className={styles.hint}>Modifica il nord in Impostazioni progetto → Posizione e contesto.</small>}
                    <small className={styles.sunReadout}>
                      {effectiveLight
                        ? `${sunCaption(effectiveLight)} · ombre reali dalle aperture`
                        : "Luce da studio: il sole è spento."}
                    </small>
                    <label className={styles.checkRow}>
                      <input
                        type="checkbox"
                        checked={interiorLights}
                        aria-keyshortcuts="L"
                        onChange={(e) =>
                          useCustomerView.setState({
                            interiorLights: e.target.checked,
                          })
                        }
                      />
                      Luci interne (L)
                    </label>
                  </section>
                </div>
              </details>
              {!presentation && (
                <>
                  <button
                    className={
                      planPlacementTool === "connect"
                        ? `bottone ${styles.active}`
                        : "bottone"
                    }
                    aria-pressed={planPlacementTool === "connect"}
                    aria-keyshortcuts="C"
                    title="Collega macchina e bocchetta (C)"
                    onClick={() => {
                      setConfigurationTarget(null);
                      useProjectStore.setState({
                        planPlacementTool:
                          planPlacementTool === "connect"
                            ? "select"
                            : "connect",
                      });
                      setChannelView(true);
                    }}
                  >
                    <LinkSimple size={18} aria-hidden="true" /> Collega
                  </button>
                  {selectedWall && (
                    <button
                      className="bottone"
                      onClick={() => setWallOpen(true)}
                    >
                      <Door size={18} aria-hidden="true" />
                      Porte e finestre
                    </button>
                  )}
                  <details className={styles.settings} name="viewer-menus">
                    <summary>
                      <PlusCircle size={18} aria-hidden="true" />
                      Aggiungi apparecchio
                    </summary>
                    <div
                      className={styles.productMenu}
                      onClick={(event) =>
                        event.currentTarget
                          .closest("details")
                          ?.removeAttribute("open")
                      }
                    >
                      <span className={styles.menuGroup}>Riscaldamento</span>
                      <button
                        className={
                          productTool === "radiator" ? styles.active : undefined
                        }
                        onClick={() => setProductTool("radiator")}
                      >
                        <EquipmentIcon type="radiator" />
                        Radiatori
                      </button>
                      <button
                        className={
                          productTool === "heatPump" ? styles.active : undefined
                        }
                        onClick={() => setProductTool("heatPump")}
                      >
                        <EquipmentIcon type="heatPump" />
                        Pompa di calore
                      </button>
                      <button
                        className={
                          productTool === "fanCoil" ? styles.active : undefined
                        }
                        onClick={() => setProductTool("fanCoil")}
                      >
                        <EquipmentIcon type="fanCoil" />
                        Ventilconvettori
                      </button>
                      <span className={styles.menuGroup}>Climatizzazione</span>
                      <button
                        className={
                          productTool === "split" ? styles.active : undefined
                        }
                        onClick={() => setProductTool("split")}
                      >
                        <EquipmentIcon type="split" />
                        Climatizzatori
                      </button>
                      <button
                        className={
                          productTool === "machine" ? styles.active : undefined
                        }
                        onClick={() => setProductTool("machine")}
                      >
                        <EquipmentIcon type="machine" />
                        Macchina manuale
                      </button>
                      <span className={styles.menuGroup}>
                        Distribuzione aria
                      </span>
                      <button
                        className={
                          productTool === "terminal" ? styles.active : undefined
                        }
                        onClick={() => setProductTool("terminal")}
                      >
                        <EquipmentIcon type="terminal" />
                        Bocchette
                      </button>
                      <button
                        className={
                          planPlacementTool === "plenum"
                            ? styles.active
                            : undefined
                        }
                        onClick={() => {
                          useProjectStore.setState({
                            planPlacementTool: "plenum",
                          });
                          setError(null);
                        }}
                      >
                        <EquipmentIcon type="plenum" />
                        Plenum
                      </button>
                      <span className={styles.menuGroup}>Struttura</span>
                      <button
                        onClick={() =>
                          useProjectStore.setState({ pillarDialog: true })
                        }
                      >
                        <EquipmentIcon type="pillar" />
                        Pilastro
                      </button>
                      <button
                        onClick={() =>
                          useProjectStore.setState({ pillarDialog: "beam" })
                        }
                      >
                        <EquipmentIcon type="beam" />
                        Trave
                      </button>
                      <button
                        onClick={() =>
                          useProjectStore.setState({ pillarDialog: "drywall" })
                        }
                      >
                        <EquipmentIcon type="drywall" />
                        Finto pilastro
                      </button>
                    </div>
                  </details>
                </>
              )}
            </div>
          )}
          {!readOnly && !presentation && chosenDevice && (
            <div className={`${styles.transformBar} ${styles.transformStack}`}>
              <div className={styles.transformRow}>
              {(["translate", "rotate", "scale"] as const).map((mode) => (
                <button
                  key={mode}
                  aria-pressed={transformMode === mode}
                  disabled={
                    chosenDevice.locked ||
                    (mode === "scale" && !!selectedOutdoor) ||
                    (mode !== "translate" && "elements" in chosenDevice)
                  }
                  onClick={() =>
                    setTransformMode(transformMode === mode ? null : mode)
                  }
                >
                  {
                    {
                      translate: "Sposta 3D",
                      rotate: "Ruota 3D",
                      scale: "Lunghezza 3D",
                    }[mode]
                  }
                </button>
              ))}
              <button
                aria-label="Ruota 90°"
                title="Ruota elemento di 90°"
                disabled={chosenDevice.locked}
                onClick={() =>
                  useProjectStore
                    .getState()
                    .commitRoutes((p) => rotateDevice90(p, chosenDevice.id))
                }
              >
                <ArrowClockwise size={18} aria-hidden="true" /> Ruota 90°
              </button>
              {onDownloadObjectSkp && !skpBlocked && (
                <button
                  type="button"
                  disabled={skpBusy}
                  aria-busy={skpBusy}
                  onClick={() =>
                    onDownloadObjectSkp(
                      chosenDevice.id,
                      codes.get(chosenDevice.id) ?? chosenDevice.id,
                    )
                  }
                >
                  <Cube size={18} aria-hidden="true" />{" "}
                  {skpBusy ? "Preparazione SKP…" : "Scarica SKP"}
                </button>
              )}
              {selectedOutdoor && (
                <button
                  onClick={() => {
                    setFocused(true);
                    setTop(false);
                    setIsolated(false);
                    setFitNonce((value) => value + 1);
                  }}
                >
                  Vista ventilatore
                </button>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={useProjectStore.getState().snap.enabled}
                  onChange={(e) =>
                    useProjectStore.setState((s) => ({
                      snap: { ...s.snap, enabled: e.target.checked },
                    }))
                  }
                />
                Snap
              </label>
              <button type="button" onClick={() => setPropertiesOpen(true)}>
                Tutte le proprietà
              </button>
              </div>
            </div>
          )}
          {!readOnly && !presentation && editFlexible && !selectedDuct && (
            <div
              className={styles.transformBar}
              role="region"
              aria-label="Modifica grafica flessibili"
            >
              <strong>Flessibili</strong>
              <span>
                Clicca un tubo, aggiungi curve e trascina i punti nel modello.
              </span>
              <button type="button" onClick={onCloseFlexible}>
                Termina modifica
              </button>
            </div>
          )}
          {!readOnly && !presentation && selectedDuct && (
            <div
              className={styles.transformBar}
              role="region"
              aria-label="Modifica grafica flessibili"
            >
              <strong>{codes.get(selectedDuct.id) ?? "Canale"}</strong>
              <span>
                {selectedDuct.kind === "flexible" ? "Flessibile" : "Rigido"} ·{" "}
                {selectedDuct.waypoints.length}{" "}
                {selectedDuct.waypoints.length === 1 ? "curva" : "curve"}
              </span>
              <button
                type="button"
                disabled={selectedDuct.locked}
                onClick={() => addDuctBend(selectedDuct.id)}
              >
                Aggiungi curva
              </button>
              <button
                type="button"
                disabled={selectedDuct.locked || selectedDuctWaypoint === null}
                onClick={removeDuctBend}
                title="Rimuovi il punto selezionato (Canc)"
                aria-keyshortcuts="Delete"
              >
                Rimuovi curva
              </button>
              {!editFlexible && (
                <button
                  type="button"
                  disabled={selectedDuct.locked}
                  onClick={toggleDuctKind}
                >
                  {selectedDuct.kind === "flexible"
                    ? "Rendi rigido"
                    : "Rendi flessibile"}
                </button>
              )}
              {onDownloadObjectSkp && (
                <button
                  type="button"
                  disabled={skpBusy}
                  aria-busy={skpBusy}
                  onClick={() =>
                    onDownloadObjectSkp(
                      selectedDuct.id,
                      codes.get(selectedDuct.id) ?? "Canale",
                    )
                  }
                >
                  <Cube size={18} aria-hidden="true" />{" "}
                  {skpBusy ? "Preparazione SKP…" : "Scarica SKP"}
                </button>
              )}
              <label>
                Doppio clic sul tubo per una curva · trascina i punti
              </label>
              {editFlexible && (
                <button type="button" onClick={onCloseFlexible}>
                  Termina modifica
                </button>
              )}
            </div>
          )}
          {channelPanel && p && !presentation && (
            <FullscreenDialog
              open
              title="Canalizzazione collegata"
              closeLabel="Chiudi canali"
              onClose={() => setChannelPanel(false)}
            >
              <div>
                {p.hvacSystems
                  .filter((s) => s.type === "ducted")
                  .map((s) => (
                    <details key={s.id} className={styles.channelSystem}>
                      <summary>
                        {codes.get(s.id)} ·{" "}
                        {p.ducts?.filter(
                          (duct) => duct.systemId === s.id && duct.terminalId,
                        ).length ?? 0}{" "}
                        rami
                      </summary>
                      <DuctPanel
                        project={p}
                        systemId={s.id}
                        onEdit3D={() => {
                          setChannelPanel(false);
                          setChannelView(true);
                        }}
                      />
                    </details>
                  ))}
              </div>
            </FullscreenDialog>
          )}
          {channelView && !presentation && !channelPanel && !editFlexible && (
            <button
              className={styles.channelConfig}
              onClick={() => setChannelPanel(true)}
            >
              Configura percorsi
            </button>
          )}
          {!readOnly && presentation && p && (
            <div className={styles.clientHeader}>
              <span>STAIANO POINT / PROGETTAZIONE 3D</span>
              <h2>{p.name}</h2>
              <p>
                {channelView
                  ? "La distribuzione dell’aria, ambiente per ambiente"
                  : loadMap
                    ? "Il fabbisogno di ogni ambiente"
                    : "Il tuo impianto prende forma"}
              </p>
            </div>
          )}
          {!readOnly && <PillarDialog />}
          {productTool && p && (
            <ProductTools
              type={productTool}
              onClose={() => setProductTool(null)}
            />
          )}
          {!readOnly && !presentation && planPlacementTool === "connect" && (
            <p className="nota" role="status">
              Collega: seleziona una macchina e una bocchetta (o un comando a
              parete e una macchina) da collegare, in qualsiasi ordine. Escape
              termina.
            </p>
          )}
          {!readOnly && !presentation && planPlacementTool === "plenum" && (
            <p className="nota" role="status">
              Clicca una bocchetta o una macchina per creare il plenum già
              collegato. Escape annulla.
            </p>
          )}
          {!readOnly &&
            !presentation &&
            p &&
            configurationRoom &&
            configurationTarget &&
            planPlacementTool !== "connect" && (
              <GraphicalDuctedConfigurator
                key={`${configurationTarget.id}-${configurationTarget.nonce}`}
                project={p}
                room={configurationRoom}
                mainPlan
                configurationOnly
              />
            )}
          {!readOnly && !presentation && p && selectedWall && wallOpen && (
            <FullscreenDialog
              open
              title="Porte e finestre nella parete"
              onClose={() => setWallOpen(false)}
            >
              <WallOpenings
                key={selectedWall.id}
                project={p}
                wall={selectedWall}
                standalone
              />
            </FullscreenDialog>
          )}
          {!readOnly && !presentation && propertiesOpen && (
            <FullscreenDialog
              open
              size="compact"
              title="Configura elemento 3D"
              onClose={() => setPropertiesOpen(false)}
            >
              <Properties />
            </FullscreenDialog>
          )}
          <div className={styles.scene}>
            <WebGLError>
              <Canvas
                shadows={{ type: THREE.PCFShadowMap }}
                dpr={[1, 2]}
                gl={{
                  antialias: true,
                  alpha: true,
                  localClippingEnabled: true,
                  toneMapping: THREE.ACESFilmicToneMapping,
                  toneMappingExposure: 1.05,
                }}
                camera={{
                  fov: 90,
                  near: 0.02,
                  far: Math.max(
                    2000,
                    (frame.maxX -
                      frame.minX +
                      frame.maxZ -
                      frame.minZ +
                      frame.height) *
                      8,
                  ),
                }}
                frameloop="demand"
                onPointerMissed={(event) => {
                  // Le etichette della pianta sono HTML sopra il canvas: il
                  // loro clic arriva qui come «a vuoto» e cancellerebbe la
                  // selezione appena fatta (scheda TRV1 vuota). Solo il canvas
                  // vero deseleziona.
                  if (
                    event.target instanceof HTMLCanvasElement &&
                    !transforming.current &&
                    !editFlexible
                  )
                    select(null);
                }}
                fallback={
                  <div className="vuoto">
                    WebGL non disponibile. Usare la vista 2D.
                  </div>
                }
              >
                <SceneLighting
                  frame={frame}
                  rooms={rooms}
                  shadowKey={committedShadowKey}
                  shadowFrozen={preview !== null}
                  printMode={printMode}
                  ground="garden"
                  planting={!photoMode && !(showSiteBuildings && !interior && p?.siteContext?.buildings)}
                  sun={effectiveLight}
                  siteShadowDistance={siteShadow}
                  mappedRadius={mappedRadius}
                  photoLight={photoMode}
                  interiorLights={interiorLights}
                  interiorLevel={interiorLevel}
                  fixtures={p?.lightingFixtures}
                />
                {showSiteBuildings && !interior && p?.siteContext?.buildings && <SiteBuildings site={p.siteContext} frame={siteFrame} />}
                <group userData={{ [SECTION_TARGET_TAG]: true }}>
                <ArchitectureMeshes
                  walls={walls}
                  rooms={rooms}
                  openings={p?.openings ?? []}
                  terminalProject={sceneProject ?? undefined}
                  project={
                    channelView || editFlexible || !!selectedDuct || systemOn
                      ? (sceneProject ?? undefined)
                      : undefined
                  }
                  doors={doorsVisible}
                  // Click sull'anta solo in F4 (anteprima o render), mai in
                  // edit (lì il click seleziona il muro) né in Vista Cliente.
                  closedDoorIds={photoMode && !readOnly ? closedDoorIds : undefined}
                  onDoorToggle={photoMode && !readOnly ? toggleDoor : undefined}
                  doorPressRef={photoMode && !readOnly ? doorPressRef : undefined}
                  defaultHeightM={p?.projectSettings.defaultHeightM ?? 2.7}
                  selection={selection}
                  onSelect={(target) => {
                    if (!transforming.current && !editFlexible) select(target);
                  }}
                  cutWallIds={
                    cutaway && !sectionPlanes.on
                      ? new Set(
                          [...cutWallIds].filter(
                            (id) => !focused || id !== chosenDevice?.wallId,
                          ),
                        )
                      : new Set()
                  }
                  // Render d'autore: sezione più alta, le pareti si leggono
                  // senza chiudere la vista dentro gli ambienti.
                  cutHeightM={photoMode ? 1.5 : 0.74}
                  floorFinish={floorFinish}
                  realistic={photoMode}
                  technicalVoids={!photoMode && (channelView || editFlexible)}
                  isolatedRoom={isolated ? selectedRoom : undefined}
                />
                </group>
                {p && !isolatedRoomId && p.floors.length > 1 && (
                  <group userData={{ [SECTION_TARGET_TAG]: true }}>
                  <ContextFloors
                    project={p}
                    activeFloorId={activeFloorId}
                    hiddenFloorIds={hiddenFloorIds}
                    floorFinish={floorFinish}
                    realistic={photoMode}
                  />
                  </group>
                )}
                {sceneProject && (
                  <group userData={{ [SECTION_TARGET_TAG]: true }}>
                  <DeviceMeshes
                    project={sceneProject}
                    activeFloorId={activeFloorId}
                    selection={selection}
                    isolatedRoomId={isolatedRoomId}
                    onSelect={(target, activate) =>
                      pickDevice(target, false, activate)
                    }
                    showHydronicPipes={showHydronicPipes}
                    showRefrigerantPipes={channelView || systemOn || xray}
                    systemRunning={systemOn}
                    openGrilleIds={openGrilleIds}
                    onGrilleToggle={toggleGrille}
                    ghostBeams={photoMode}
                    realistic={photoMode}
                    // Click griglia PUSH in F4 come le ante: aziona senza
                    // selezionare. Solo F4 interattivo, mai Vista Cliente.
                    photoMode={photoMode && !readOnly}
                    photoRender={photoMounted && !readOnly}
                    grillePressRef={photoMode && !readOnly ? grillePressRef : undefined}
                    onWallControlAction={
                      photoMode && !readOnly
                        ? changeWallControlDevice
                        : !readOnly &&
                            !presentation &&
                            !editFlexible &&
                            planPlacementTool === "select" &&
                            (!sketchActive || sketchTool === "select")
                          ? changeWallControlDevice
                          : undefined
                    }
                    wallControlPressRef={
                      photoMode && !readOnly ? wallControlPressRef : undefined
                    }
                  />
                  </group>
                )}
                {sceneProject &&
                  (channelView || editFlexible || !!selectedDuct || xray) && (
                    <group userData={{ [SECTION_TARGET_TAG]: true }}>
                    <DuctMeshes
                      project={sceneProject}
                      activeFloorId={activeFloorId}
                      animated={systemOn || xray}
                      editable={!readOnly && !presentation}
                      flowMode={comfortMode === "heat" ? "heat" : "cool"}
                      onAddWaypoint={addDuctBend}
                      realistic={photoMode}
                    />
                    </group>
                  )}
                {p &&
                  (channelView || editFlexible || !!selectedDuct) &&
                  !readOnly &&
                  !presentation &&
                  selectedId && (
                    <DuctRouteControls
                      project={p}
                      id={selectedId}
                      index={selectedDuctWaypoint}
                      onSelect={(index) =>
                        setDuctWaypoint(
                          index === null || !selectedId
                            ? null
                            : { ductId: selectedId, index },
                        )
                      }
                      onPreview={onPreview}
                    />
                  )}
                {loadMap && <LoadMap rooms={rooms} />}
                {lightMap && p && <LightMap project={p} rooms={rooms} />}
                {sceneProject && comfortMode !== "off" && (
                  <ComfortFlows
                    project={sceneProject}
                    floorId={activeFloorId}
                    mode={comfortMode}
                    roomId={isolatedRoomId}
                    includeDucted={readOnly && social}
                  />
                )}
                {p && selectedId && transformMode && !presentation && (
                  <DeviceTransform
                    project={p}
                    id={selectedId}
                    mode={transformMode}
                    onPreview={onPreview}
                    onGuide={setDragGuide}
                  />
                )}
                <RoomLabelProjection
                  rooms={rooms}
                  elements={labelElements}
                  obstacles={roomLabelObstacles}
                />
                {annotations.length > 0 && (
                  <PlanAnnotations3D
                    items={annotations}
                    selectedId={selectedId}
                    interactive={
                      (!sketchActive || sketchTool === "select") && !readOnly
                    }
                    onSelect={(target, activate) =>
                      target.kind === "device"
                        ? pickDevice(target, false, activate)
                        : select(target)
                    }
                  />
                )}
                {p && (
                  <group userData={{ [SECTION_TARGET_TAG]: true }}>
                  {rooms.map((room) => (
                    <RoomCeiling3D
                      key={room.id}
                      project={sceneProject ?? p}
                      room={room}
                      transparent={roomCeilingTransparent(room)}
                      occluder={photoMode}
                      showCeiling={suspendedCeiling && !printMode}
                    />
                  ))}
                  </group>
                )}
                {readOnly &&
                  social &&
                  rooms
                    .filter(
                      (room) => !room.roof && room.ceilingHeightM === null,
                    )
                    .map((room) => <SocialCeiling key={room.id} room={room} />)}
                {ceilingGuide &&
                  !(readOnly && social) &&
                  rooms
                    .filter(
                      (room) =>
                        // Sotto la lastra occludente F4 il piano di riferimento
                        // sarebbe complanare: niente z-fighting.
                        !(
                          photoMode &&
                          !roomCeilingTransparent(room) &&
                          room.ceilingHeightM === null &&
                          !room.ceilingBands?.length
                        ) &&
                        // Il guscio piatto di default sta a heightM sullo
                        // stesso perimetro: la tratteggiata della guida
                        // sarebbe una doppia linea complanare.
                        !(
                          suspendedCeiling &&
                          !printMode &&
                          !room.roof &&
                          room.ceilingHeightM === null
                        ) &&
                        p?.airTerminals.some(
                          (t) =>
                            t.roomId === room.id &&
                            t.mounting === "ceiling" &&
                            !t.legacyUnverified,
                        ),
                    )
                    .map((room) => (
                      <CeilingReference key={room.id} room={room} />
                    ))}
                {chosenDevice &&
                  "mounting" in chosenDevice &&
                  "elevationM" in chosenDevice &&
                  chosenDevice.elevationM !== null && (
                    <Line
                      points={[
                        [
                          chosenDevice.position.x,
                          0.03,
                          chosenDevice.position.y,
                        ],
                        [
                          chosenDevice.position.x,
                          chosenDevice.elevationM,
                          chosenDevice.position.y,
                        ],
                      ]}
                      color="#0b7ea8"
                      transparent
                      opacity={0.35}
                      lineWidth={1}
                      dashed
                      dashSize={0.05}
                      gapSize={0.04}
                    />
                  )}
                <SketchScene readOnly={readOnly || presentation} />
                {/* fitKey senza selezione: un clic non rifitta la vista;
                    «Avvicina selezione» rifitta via fitNonce. */}
                <CameraRig
                  sketch={sketchActive ? sketchTool : undefined}
                  sync={
                    p
                      ? {
                          projectId: p.id,
                          floorId: activeFloorId,
                          follow: readOnly && !tour && !social,
                        }
                      : undefined
                  }
                  interiorRoom={interiorRoom}
                  frame={fitSite && showSiteBuildings && !interior && siteOverview ? siteOverview : focusFrame}
                  preserveView={editFlexible}
                  holdFit={photoMode}
                  top={top}
                  fitKey={`${activeFloorId}|${readOnly && tour ? (selectedId ?? "") : ""}|${editFlexible}|${fitNonce}`}
                  walls={walls}
                  rooms={rooms}
                  cutaway={cutaway}
                  onCutWalls={setCutWallIds}
                  viewRotation={focused ? chosenDevice?.rotation : undefined}
                  underside={
                    focused &&
                    !!chosenDevice &&
                    "mounting" in chosenDevice &&
                    chosenDevice.mounting === "ceiling"
                  }
                  animate={readOnly && tour}
                  orbit={readOnly && social}
                  shots={socialPlan.shots}
                  hook={socialPlan.hook}
                />
                <RenderMarker
                  selected={selectedId ?? ""}
                  cutWallCount={cutaway ? cutWallIds.size : 0}
                  doorCount={
                    p?.openings.filter(
                      (opening) =>
                        opening.type === "door" &&
                        walls.some((wall) => wall.id === opening.wallId),
                    ).length ?? 0
                  }
                />
                {walls.length < 150 && !readOnly && (
                  <Suspense fallback={null}>
                    <SceneEffects
                      enabled
                      ao
                      suspended={photoMode && photoSamples > 0}
                    />
                  </Suspense>
                )}
                {photoMounted && (
                  <Suspense fallback={null}>
                    <PhotoMode
                      active={photoMounted}
                      sceneKey={`${p?.id ?? ""}|${activeFloorId}|${shadowKey}|${interiorLights ? interiorLevel : "buio"}|tubi-acqua:${showHydronicPipes ? "1" : "0"}|${effectiveLight ? `${effectiveLight.hour}|${effectiveLight.dayOfYear}|${effectiveLight.latitude}|${effectiveLight.northDeg}` : "studio"}|site:${showSiteBuildings && !interior ? JSON.stringify(p?.siteContext ?? null) : "hidden"}|soffitti:${ceilingTransparentBucket}|${suspendedCeiling ? "sosp" : "nososp"}|${xray ? "xray" : "noxray"}|porte:${doorsVisible ? "1" : "0"}:${[...closedDoorIds].sort().join(",")}`}
                      frame={frame}
                      target={photoTarget}
                      floorSamples={Math.min(64, photoTarget)}
                      budgetMs={10000}
                      onSamples={(samples, complete) => {
                        setPhotoSamples(samples);
                        setPhotoComplete(complete);
                      }}
                      onError={setPhotoError}
                      onDenoise={setPhotoDenoise}
                      capture={photoCapture}
                      onImage={savePhoto}
                    />
                  </Suspense>
                )}
                <ComponentColorController colors={sceneProject?.componentColors} />
                <XrayController
                  active={xray}
                  reducedMotion={reducedMotion}
                  instantRestore={photoMode}
                  revision={activeFloorId}
                />
                <SectionController
                  active={sectionPlanes.on && !photoMode}
                  planes={
                    sectionPlanes.on && !photoMode ? builtSectionPlanes : null
                  }
                  revision={`${activeFloorId}|${channelView}|tubi-acqua:${showHydronicPipes ? "1" : "0"}|${editFlexible}|${!!selectedDuct}|${photoMode}|${isolatedRoomId ?? ""}|${suspendedCeiling}|${p?.updatedAt ?? ""}|${p?.radiators.length ?? 0}|${p?.airTerminals.length ?? 0}|${p?.installations?.length ?? 0}|piani-nascosti:${[...hiddenFloorIds].sort().join(",")}|porte:${doorsVisible ? "1" : "0"}|xray:${xray ? "1" : "0"}|soffitti:${ceilingTransparentBucket}`}
                />
                {sectionPlanes.on && !photoMode && sectionBounds && (
                  <SectionPlaneGuides
                    bounds={sectionBounds}
                    offsets={sectionPlanes.offsets}
                  />
                )}
                <ViewShift pixels={readOnly && explain ? 240 : 0} />
                <PoseProbe onPose={(next) => (poseRef.current = next)} />
                {photoPreview && (
                  <WallProbe
                    walls={walls}
                    rooms={rooms}
                    openings={p?.openings ?? []}
                    defaultHeightM={
                      p?.projectSettings.defaultHeightM ?? 2.7
                    }
                    onInside={setCameraInWall}
                  />
                )}
                <CompassProbe needle={compassNeedle} northDeg={p?.siteContext?.northDeg ?? 0} />
                <CameraHeight onHeight={setCameraY} />
                {readOnly && social && (
                  <Suspense fallback={null}>
                    <SocialRecorder invite={socialPlan.invite} />
                  </Suspense>
                )}
              </Canvas>
            </WebGLError>
            {photoMode && (
              <div className={styles.photoHud} role="status" data-photo="on">
                <div
                  className={styles.photoHudRow}
                  role="group"
                  aria-label="Luci del render"
                >
                  <button
                    type="button"
                    aria-pressed={interiorLights}
                    aria-keyshortcuts="L"
                    disabled={readOnly}
                    onClick={toggleInteriorLights}
                  >
                    Luci interne
                  </button>
                  {INTERIOR_LEVELS.map((level) => (
                    <button
                      key={level.id}
                      type="button"
                      aria-pressed={
                        interiorLights && interiorLevel === level.id
                      }
                      disabled={readOnly}
                      onClick={() =>
                        useCustomerView.setState({
                          interiorLights: true,
                          interiorLevel: level.id,
                        })
                      }
                    >
                      {level.label}
                    </button>
                  ))}
                  <span aria-hidden="true">·</span>
                  {[
                    { label: "Studio", hour: null },
                    { label: "Giorno", hour: 12 },
                    { label: "Tramonto", hour: 18.5 },
                    { label: "Sera", hour: 21 },
                  ].map(({ label, hour }) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={
                        hour === null ? light === null : light?.hour === hour
                      }
                      disabled={readOnly}
                      onClick={() =>
                        hour === null
                          ? useCustomerView.setState({ light: null })
                          : setLight({ hour })
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {effectivePhotoStage === "preview" ? (
                  <>
                    <div className={styles.photoHudRow}>
                      <strong>Anteprima render</strong>
                      <button type="button" onClick={advancePhoto}>
                        Render completo (F4)
                      </button>
                      <button
                        type="button"
                        disabled
                        title="Disponibile nel render completo"
                      >
                        Salva immagine
                      </button>
                      <button type="button" onClick={exitPhoto}>
                        Torna al 3D
                      </button>
                    </div>
                    <small>
                      Muovi la vista per inquadrare · F4: render completo ·
                      Esc: esci
                    </small>
                    {cameraInWall && (
                      <small>
                        Attenzione: la camera sembra dentro una parete —
                        sposta la vista prima del render.
                      </small>
                    )}
                  </>
                ) : (
                  <>
                    <div className={styles.photoHudRow}>
                      <strong>Path tracing</strong>
                      <small>luce radente</small>
                      <progress
                        aria-label="Campioni accumulati"
                        value={photoProgressValue(
                          photoSamples,
                          photoTarget,
                          photoComplete,
                        )}
                        max={photoTarget}
                      />
                      <span>
                        {photoError
                          ? "non disponibile"
                          : photoComplete
                            ? photoDenoise.ready
                              ? photoDenoise.method === "oidn"
                                ? "denoise OIDN"
                                : "denoise bilaterale"
                              : "denoise…"
                            : photoSamples > 0
                              ? `${Math.floor(photoSamples)} campioni`
                              : "compilazione shader…"}
                      </span>
                      <button
                        type="button"
                        onClick={() => photoCapture.current?.()}
                        disabled={photoSamples <= 0 || !photoDenoise.ready}
                        title={
                          photoComplete && !photoDenoise.ready
                            ? "Attendi la fine del denoise"
                            : undefined
                        }
                      >
                        Salva immagine
                      </button>
                      <button type="button" onClick={exitPhoto}>
                        Torna al 3D
                      </button>
                    </div>
                    <small>
                      {photoError ||
                        (photoComplete && !photoDenoise.ready
                          ? "Denoise in corso: il salvataggio si sblocca alla fine."
                          : "Muovi la vista per uscire · F4 per chiudere · Esc: torna all'anteprima")}
                    </small>
                  </>
                )}
              </div>
            )}
            {sketchActive && !presentation && <SketchToolbar />}
            {dragGuide && (
              <output className={styles.dragGuide}>{dragGuide}</output>
            )}
            <div
              className={`${styles.sceneLabels} ${sketchActive ? styles.sketching : ""}`}
            >
              {labels &&
                rooms.map((room) => (
                  <button
                    key={room.id}
                    ref={(el) => {
                      if (el) labelElements.current.set(room.id, el);
                      else labelElements.current.delete(room.id);
                    }}
                    className={styles.roomLabel}
                    style={
                      {
                        "--tono": roomColors.get(room.id)?.solid,
                      } as React.CSSProperties
                    }
                    aria-label={`Seleziona ${room.name} nel 3D`}
                    aria-pressed={selection.some((s) => s.id === room.id)}
                    onClick={() => select({ kind: "room", id: room.id })}
                  >
                    <strong>{room.name}</strong>
                    <span>
                      {formatNumber(room.netAreaM2)} m² · h{" "}
                      {formatNumber(room.heightM)} m
                      {loadMap &&
                        ` · ${formatNumber(room.designLoadW / 1000)} kW`}
                    </span>
                  </button>
                ))}
            </div>
          </div>
          <div
            className={`${styles.bottom} ${sketchActive ? styles.bottomSketch : ""}`}
          >
            {chosenTerminal && grilleOpens(chosenTerminal) && (
              <>
                <button
                  type="button"
                  className="bottone piccolo"
                  aria-pressed={openGrilleIds.has(chosenTerminal.id)}
                  onClick={() => toggleGrille(chosenTerminal.id)}
                >
                  {openGrilleIds.has(chosenTerminal.id)
                    ? "Chiudi botola"
                    : "Apri botola"}
                </button>
                <button
                  type="button"
                  className="bottone piccolo"
                  onClick={() =>
                    pickDevice({ kind: "device", id: chosenTerminal.id }, true)
                  }
                >
                  Configura bocchetta
                </button>
              </>
            )}
            {!readOnly && presentation && p && (
              <div className={styles.clientStats}>
                <strong>
                  {selectedPlenum
                    ? `${codes.get(selectedPlenum.id)} · ${selectedPlenum.model}`
                    : selectedRoom?.name || `${rooms.length} ambienti`}
                </strong>
                {selectedPlenum ? (
                  <p>
                    {sceneProject &&
                      `${sceneProject.ducts?.filter((d) => d.plenumId === selectedPlenum.id && d.terminalId).length ?? 0} rami collegati`}{" "}
                    · plenum esclusivo di{" "}
                    {codes.get(selectedPlenum.systemId ?? "")}
                  </p>
                ) : (
                  <p>
                    {internalSides
                      ? `${formatNumber(internalSides.width)} × ${formatNumber(internalSides.length)} m interni · `
                      : ""}
                    {formatNumber(
                      selectedRoom?.netAreaM2 ??
                        rooms.reduce((sum, r) => sum + r.netAreaM2, 0),
                    )}{" "}
                    m² utili
                  </p>
                )}
                {loadMap && (
                  <small>
                    Fabbisogno convenzionale volume ×{" "}
                    {p.projectSettings.coefficientWm3.toLocaleString("it-IT")}{" "}
                    W/m³; non una mappa di temperature.
                  </small>
                )}
                {channelView && (
                  <small>
                    Percorsi proposti · flusso illustrativo · verifica esecutiva
                    richiesta
                  </small>
                )}
                {comfortMode !== "off" && (
                  <small>
                    {comfortMode === "heat"
                      ? "Calore e convezione"
                      : "Mandata e ripresa aria"}{" "}
                    · getto, Coandă e galleggiamento illustrati
                  </small>
                )}
                {p.hvacSystems
                  .filter((s) => s.type === "ducted")
                  .flatMap((s) =>
                    systemLinearBalances(p, s.id).map((b) => (
                      <small key={`${s.id}-${b.use}`}>
                        {codes.get(s.id)} ·{" "}
                        {b.use === "supply" ? "Mandata" : "Ripresa"}:{" "}
                        {formatNumber(b.installedM)} m installati /{" "}
                        {formatNumber(b.requiredM)} m richiesti
                        {b.status === "deficit"
                          ? " · metratura da completare"
                          : ""}
                      </small>
                    )),
                  )}
              </div>
            )}
            <div className={styles.caption}>
              <strong>
                {chosenDevice
                  ? `${codes.get(chosenDevice.id) ?? ""} · ${
                      selectedPlenum
                        ? `Plenum ${selectedPlenum.model}`
                        : selectedOutdoor
                          ? "Pompa di calore"
                          : "family" in chosenDevice
                            ? chosenDevice.family
                            : (p?.fanCoils ?? []).some(
                                  (unit) => unit.id === chosenDevice.id,
                                )
                              ? "Ventilconvettore"
                              : (p?.wallControls ?? []).some(
                                  (unit) => unit.id === chosenDevice.id,
                                )
                              ? "Comando a parete"
                              : (p?.hvacSystems ?? []).some(
                                    (system) =>
                                      system.type === "vrv" &&
                                      system.indoorUnits.some(
                                        (unit) => unit.id === chosenDevice.id,
                                      ),
                                  )
                                ? "VRV/VRF"
                                : "Split"
                    }`
                  : `${floorName} · ${rooms.length} ${rooms.length === 1 ? "ambiente" : "ambienti"}`}
              </strong>
              {chosenDevice
                ? `${formatNumber(chosenTerminal ? airTerminalFaceWidthMm(chosenTerminal) : chosenDevice.widthMm, 0)} × ${formatNumber(chosenDevice.heightMm, 0)}${chosenDevice.depthMm !== null ? ` × ${formatNumber(chosenDevice.depthMm, 0)}` : " · profondità da verificare"} mm`
                : "Dimensioni di progetto · finiture illustrative · soffitti in sezione"}
              {unknownWindows > 0 && (
                <span>
                  {" "}
                  · {unknownWindows}{" "}
                  {unknownWindows === 1
                    ? "finestra con quota da verificare"
                    : "finestre con quote da verificare"}
                </span>
              )}
              {showSiteBuildings && !interior && p?.siteContext?.buildings?.items.some((item) => !item.hidden) && (
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                  © OpenStreetMap contributors
                </a>
              )}
            </div>
            <NavigationHint mode={mode} needle={compassNeedle} />
          </div>
          {chosenWallControl && !readOnly && !photoMode && (
            <WallControlPad
              control={chosenWallControl}
              room={
                p?.rooms.find((r) => r.id === chosenWallControl.roomId)?.name
              }
              onAction={changeWallControlDevice}
              onZoom={() => {
                setFocused(true);
                setFitNonce((n) => n + 1);
              }}
              onClose={() => select(null)}
            />
          )}
        </>
      )}
    </div>
  );
}
