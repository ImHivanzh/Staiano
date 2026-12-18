"use client";
import { ceilingBandPolygon } from "@/domain/geometry/ceilings";
import { roomLabelPointAvoiding } from "@/domain/geometry/room-label";
import { roomTone } from "@/domain/room-tone";
import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import { DrywallLayer } from "./DrywallLayer";
import { hasVisibleModal } from "@/configurator/visible-modal";
import { useWaypointDelete } from "../useWaypointDelete";
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { Point, Project, Selection } from "@/schemas/project";
import { useProjectStore } from "@/stores/project-store";
import { useShallow } from "zustand/react/shallow";
import { addWall, moveWall } from "@/domain/project";
import {
  stretchPoint,
  stretchWall,
  type WallEnd,
} from "@/domain/geometry/wall-stretch";
import { scenarioProject } from "@/domain/scenarios";
import {
  addPillarFromSegment,
  isCasing,
  isHollowBeam,
  structuralSnapSegments,
} from "@/domain/geometry/pillars";
import {
  addDrywallFromOutline,
  drywallOutline,
  drywallWallClosure,
} from "@/domain/geometry/drywall-outline";
import { addCurvedWall, curvedWallPoints } from "@/domain/geometry/curved-wall";
import { addTerminalCasing } from "@/domain/geometry/terminal-casing";
import { RecalibrationDialog } from "../RecalibrationDialog";
import {
  add,
  bounds,
  distance,
  samePoint,
  scale,
  snapPoint,
  subtract,
} from "@/domain/geometry/primitives";
import { formatNumber } from "@/utils/format";
import { movePlacedDevice } from "@/domain/geometry/move-device";
import { rotatePlenum180 } from "@/domain/geometry/rotate-device";
import {
  expandPillarSelection,
  translateSelection,
} from "@/domain/geometry/selection";
import { deviceCodes } from "@/services/export/device-codes";
import { ArrowsOut, ArrowsClockwise, Minus, Plus } from "@phosphor-icons/react";
import {
  wallJointExtensionM,
  wallRun,
  wallRunMeasuredLength,
  wallRunMeasuredLengthFromRun,
  type WallRun,
} from "@/domain/geometry/wall-runs";
import { snapTerminalPose } from "@/domain/geometry/terminal-snap";
import { WALL_THICKNESS_STEP_M } from "@/domain/geometry/wall-thickness";
import { linearRunMembers } from "@/domain/air-terminals/linear-run";
import {
  addDuctWaypoint,
  ductRoute,
  moveDuctWaypoint,
  removeDuctWaypoint,
} from "@/domain/ducted/routes";
import { flexibleDuctCurve } from "@/domain/ducted/flexible-curve";
import { ductScenePaths, findDuctCollisions } from "@/domain/ducted/collisions";
import { fanCoilAirSystem } from "@/domain/fan-coils/air";
import { fanCoilPlanDepthMm } from "@/domain/fan-coils/placement";
import { terminalAirflowBalance } from "@/domain/air-terminals/airflow-balance";
import { terminalUpdateAlert } from "../terminal-update-alert";
import { hydronicPipeRoute } from "@/domain/hydronic/routes";
import { refrigerantRoute } from "@/domain/air-conditioning/outdoor";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { pendingConnections } from "@/domain/ducted/plan-connections";
import { ductsNeedingRoute } from "@/domain/ducted/freeze-routes";
import { followAttachmentPose } from "@/domain/ducted/attached-plenums";
import { splitIndoorAtVersion } from "@/domain/catalogs/splits";

type View = { x: number; y: number; w: number; h: number };
type Drag = {
  baseProject?: Project | null;
  type: "pan" | "wall" | "wall-end" | "device" | "group" | "duct-waypoint";
  /** Capo del muro trascinato per allungarlo. */
  end?: WallEnd;
  pointerId: number;
  anchor: Point;
  view: View;
  wallId?: string;
  deviceId?: string;
  waypointIndex?: number;
  delta: Point;
  selection?: Selection[];
  /** Asse bloccato con le frecce: vive col gesto, il successivo parte libero. */
  axis?: "x" | "y";
  /** Ultimo puntatore del gesto: le frecce riapplicano l'asse bloccato subito. */
  lastClient?: { clientX: number; clientY: number };
};
/** Testo solidale all'elemento ma mai capovolto: a 180° torna leggibile. */
function readableLabel(rotation: number, centerY: number) {
  const degrees = ((((rotation * 180) / Math.PI) % 360) + 360) % 360;
  return degrees > 90 && degrees <= 270
    ? `rotate(180 0 ${centerY})`
    : undefined;
}
/** Dettaglio (font/placement) solo da selezionata o zoom forte; contenuto sempre residuale, 2 righe. */
function airflowDetailed(u: number, selected: boolean) {
  return selected || u < 0.005;
}
export type AirflowMode = "vertical" | "inside";
/**
 * Posizionamento sul bbox MONDO del corpo (w×d ruotati): mai fuori dal bbox.
 * - alto (H > W*1.4): verticale dentro (lettura dal basso);
 * - largo/quadrato: orizzontale dentro, font cappato al bbox anche <8px.
 */
export function airflowPlacement(
  rotation: number,
  widthMm: number,
  depthMm: number,
  candidate: number,
  longest: number,
  rows: number,
  _metersPerPixel: number,
): { mode: AirflowMode; font: number; W: number; H: number } {
  const w = widthMm / 1000,
    d = depthMm / 1000,
    cos = Math.abs(Math.cos(rotation)),
    sin = Math.abs(Math.sin(rotation)),
    W = w * cos + d * sin,
    H = w * sin + d * cos,
    horiz = Math.min(candidate, W / (longest * 0.58), H / (rows * 1.5)),
    vert = Math.min(candidate, W / (rows * 1.5), H / (longest * 0.6));
  // Orientamento col font cappato maggiore; a parità decide l'aspect.
  if (vert > horiz || (vert === horiz && H > W * 1.4))
    return { mode: "vertical", font: vert, W, H };
  return { mode: "inside", font: horiz, W, H };
}

/**
 * Gradini di accorciamento righe finché il font cappato (migliore tra le due
 * orientazioni dentro il bbox) non raggiunge il target ~7px a schermo.
 * `rowsByForm`: forme dalla piena alla minima, ognuna [mandata, ripresa].
 */
export function airflowLayout(
  rotation: number,
  widthMm: number,
  depthMm: number,
  candidate: number,
  rowsByForm: readonly (readonly [string, string])[],
  metersPerPixel: number,
): { mode: AirflowMode; font: number; W: number; H: number; form: number } {
  const target = Math.min(metersPerPixel * 7, 0.12);
  let best: ReturnType<typeof airflowPlacement> & { form: number } | undefined;
  for (let form = 0; form < rowsByForm.length; form++) {
    const rows = rowsByForm[form];
    const longest = Math.max(...rows.map((r) => r.length), 1);
    const placement = airflowPlacement(
      rotation,
      widthMm,
      depthMm,
      candidate,
      longest,
      rows.length,
      metersPerPixel,
    );
    best = { ...placement, form };
    if (placement.font >= target) break;
  }
  return best!;
}
type DuctLine = { valid: boolean; points: Point[] };
/**
 * OPT-RT-9 (subset): stringa `points` SVG memoizzata per identità dell'array.
 * Vale per gli array stabili fra render (polygon delle stanze del progetto,
 * punti delle ductLines memoizzate); per gli array ricreati a ogni render è
 * solo una miss in più, senza cambio di output.
 */
const polygonPointsCache = new WeakMap<object, string>();
function polygonPoints(points: readonly Point[]): string {
  let hit = polygonPointsCache.get(points);
  if (hit === undefined) {
    hit = points.map((p) => `${p.x},${p.y}`).join(" ");
    polygonPointsCache.set(points, hit);
  }
  return hit;
}
/** Polilinea di pianta di ogni canale: curve e campionamento una volta per progetto. */
function ductPolylines(project: Project): Map<string, DuctLine> {
  return new Map(
    (project.ducts ?? []).map((duct) => {
      const route = ductRoute(project, duct);
      const curve =
        duct.kind === "flexible"
          ? flexibleDuctCurve(
              route,
              duct.diameterMm ?? 160,
              duct.flexibleProductId,
            )?.curve
          : undefined;
      return [
        duct.id,
        {
          valid: duct.kind !== "flexible" || !!curve,
          points: curve
            ? curve
                .getSpacedPoints(
                  Math.max(16, Math.ceil(curve.getLength() * 12)),
                )
                .map((point) => ({ x: point.x, y: point.z }))
            : route,
        },
      ] as const;
    }),
  );
}
/** Residuo da coprire della macchina canalizzata, per mandata e ripresa (mai la nominale). */
function MachineAirflowText({
  project,
  systemId,
  rotation,
  fontSize,
  boxWidthMm,
  boxDepthMm,
  metersPerPixel,
  lift = 0,
  detailed = false,
}: {
  project: Project;
  systemId: string;
  rotation: number;
  fontSize: number;
  boxWidthMm: number;
  boxDepthMm: number;
  metersPerPixel: number;
  /** Shift anti-overlap lungo l'asse lungo mondo, dentro il bbox (m), da airflowLifts. */
  lift?: number;
  /** Solo font/placement: da selezionata/zoom forte dettaglio; contenuto sempre residuale. */
  detailed?: boolean;
}) {
  // Le due letture costano O(bocchette × stanze): una volta per progetto/sistema,
  // non a ogni render dell'etichetta.
  const balance = useMemo(
    () => ({
      supply: terminalAirflowBalance(project, systemId, "supply"),
      returned: terminalAirflowBalance(project, systemId, "return"),
    }),
    [project, systemId],
  );
  const supply = balance.supply;
  const returned = balance.returned;
  // Solo residuo da coprire, sempre visibile anche a 0 (coperta); n.d. per
  // lato senza required (lo shape non ha un available per-lato: required>0).
  // Gradini: piena → senza unità → abbreviata → minima, finché il font
  // cappato dentro il bbox non raggiunge ~7px (vedi airflowLayout).
  const sideForms = (label: string, value: typeof supply) => {
    const formatted = detailed
      ? formatNumber(value.remaining)
      : formatNumber(value.remaining, 0);
    const amount = value.required > 0 ? formatted : "n.d.";
    return [
      value.required > 0 ? `${label} da coprire: ${amount} m³/h` : `${label} da coprire: n.d.`,
      `${label} da coprire: ${amount}`,
    ];
  };
  const abbrev = (value: typeof supply, label: string) =>
    value.required > 0
      ? `${label} da coprire: ${detailed ? formatNumber(value.remaining) : formatNumber(value.remaining, 0)}`
      : `${label} da coprire: n.d.`;
  const rowsByForm: [string, string][] = [
    [sideForms("Mandata", supply)[0], sideForms("Ripresa", returned)[0]],
    [sideForms("Mandata", supply)[1], sideForms("Ripresa", returned)[1]],
    [abbrev(supply, "Mand."), abbrev(returned, "Ripr.")],
    [
      supply.required > 0
        ? `M. da coprire: ${detailed ? formatNumber(supply.remaining) : formatNumber(supply.remaining, 0)}`
        : "M. da coprire: n.d.",
      returned.required > 0
        ? `R. da coprire: ${detailed ? formatNumber(returned.remaining) : formatNumber(returned.remaining, 0)}`
        : "R. da coprire: n.d.",
    ],
  ];
  const placement = airflowLayout(
    rotation,
    boxWidthMm,
    boxDepthMm,
    fontSize,
    rowsByForm,
    metersPerPixel,
  );
  const rows = rowsByForm[placement.form];
  const font = placement.font;
  const degrees = (rotation * 180) / Math.PI;
  // Centro corpo + shift (da stagger) lungo l'asse lungo mondo, convertito
  // in locale: verticale → mondo (0,lift); inside → mondo (lift,0).
  const anchorX =
      placement.mode === "vertical"
        ? lift * Math.sin(rotation)
        : lift * Math.cos(rotation),
    anchorY =
      placement.mode === "vertical"
        ? lift * Math.cos(rotation)
        : -lift * Math.sin(rotation),
    // Verticale: lettura dal basso verso l'alto (-90° nel mondo).
    angle = placement.mode === "vertical" ? -90 - degrees : -degrees,
    firstDy = (-(rows.length - 1) * font * 1.3) / 2;
  return (
    <text
      data-testid="machine-airflow"
      data-system-id={systemId}
      data-mode={placement.mode}
      data-form={placement.form}
      x={anchorX}
      y={anchorY}
      transform={`rotate(${angle} ${anchorX} ${anchorY})`}
      textAnchor="middle"
      className="quota-pianta"
      fontSize={font}
      fontWeight={600}
      fill="var(--testo)"
      pointerEvents="none"
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      {rows.map((row, index) => (
        <tspan key={index} x={anchorX} dy={index ? font * 1.3 : firstDy}>
          {row}
        </tspan>
      ))}
    </text>
  );
}
/** Durata minima dello skeleton al rilascio: il ricalcolo reale è più breve. */
const SKELETON_MIN_MS = 260;
const floorPattern: Partial<Record<ReturnType<typeof roomTone>, string>> = {
  living: "floor-wood",
  bedroom: "floor-wood",
  study: "floor-wood",
  kitchen: "floor-tile",
  bath: "floor-tile",
};

export function Editor2D({
  placement,
  configuration,
  editFlexible = false,
  onCloseFlexible,
}: {
  editFlexible?: boolean;
  onCloseFlexible?: () => void;
  configuration?: {
    project?: Project;
    floorId: string;
    instruction?: string;
    overlay?: ReactNode;
    backgroundOverlay?: ReactNode;
    selectedDeviceIds?: string[];
    allowDrawing?: boolean;
    captureAll?: boolean;
    dragDevices?: boolean;
    /** Se true, con Muovi si trascinano anche le stanze. */
    dragRooms?: boolean;
    onMoveDevice?: (id: string, point: Point) => void;
    deviceIds?: string[];
    onHover?: (point: Point | null) => void;
    onPick: (
      point: Point,
      deviceId?: string,
      pointId?: string,
      activate?: boolean,
    ) => void;
  };
  placement?: {
    project: Project;
    terminalId: string;
    onMove: (point: Point) => void;
  };
} = {}) {
  const {
    project: savedProject,
    activeFloorId: savedFloorId,
    tool: savedTool,
    snap,
    busyImmediate,
    showGrid,
    showDimensions,
    selection: savedSelection,
    commit,
    select,
    readOnly,
    presentation,
    routePickPlenumId,
    toggleRouteRoom,
    planPreview,
  } = useProjectStore(
    useShallow((state) => ({
      project: state.project,
      activeFloorId: state.activeFloorId,
      tool: state.tool,
      snap: state.snap,
      // Solo il booleano: il progresso del ricalcolo cambia l'etichetta della
      // scheda d'attesa, non deve ridisegnare l'intera pianta.
      busyImmediate: Boolean(state.busy?.immediate),
      showGrid: state.showGrid,
      showDimensions: state.showDimensions,
      selection: state.selection,
      commit: state.commit,
      select: state.select,
      readOnly: state.readOnly,
      presentation: state.presentation,
      routePickPlenumId: state.routePickPlenumId,
      toggleRouteRoom: state.toggleRouteRoom,
      planPreview: state.planPreview,
    })),
  );
  // L'anteprima del plenum in modifica vince anche sul progetto di lavoro della configurazione.
  const project =
    placement?.project ??
    planPreview ??
    configuration?.project ??
    savedProject;
  // Solo rendering: gli elenchi in pianta seguono lo scenario attivo, mentre
  // hit-test e commit continuano sul progetto completo.
  const viewProject = useMemo(
    () =>
      project
        ? scenarioProject(project, project.activeScenarioId ?? null)
        : project,
    [project],
  );
  const editingFlexible = editFlexible && !readOnly && !presentation;
  // Da viewProject: con scenario attivo un flessibile escluso non deve
  // restare selezionato (toolbar, avvisi e commit waypoint sul completo
  // valgono solo per gli elementi visibili).
  const selectedDuct = viewProject?.ducts?.find(
    (duct) => duct.kind === "flexible" && savedSelection[0]?.id === duct.id,
  );
  const [ductWaypoint, setDuctWaypoint] = useState<{
    ductId: string;
    index: number;
  } | null>(null);
  const waypointIndex =
    ductWaypoint?.ductId === selectedDuct?.id ? ductWaypoint?.index : undefined;
  function addBend(ductId: string, point?: Point) {
    let index = -1;
    commit((current) => {
      const result = addDuctWaypoint(current, ductId, point);
      index = result.index;
      return result.project;
    });
    if (index >= 0 && !useProjectStore.getState().error)
      setDuctWaypoint({ ductId, index });
  }
  function removeBend() {
    if (!selectedDuct || waypointIndex === undefined) return;
    commit((current) =>
      removeDuctWaypoint(current, selectedDuct.id, waypointIndex),
    );
    setDuctWaypoint(null);
  }
  useWaypointDelete(
    editingFlexible && selectedDuct && waypointIndex !== undefined
      ? removeBend
      : null,
  );
  const activeFloorId = placement
    ? placement.project.airTerminals.find(
        (item) => item.id === placement.terminalId,
      )!.floorId
    : (configuration?.floorId ?? savedFloorId);
  const ductCollisions = useMemo(
    () =>
      editingFlexible && project && !busyImmediate
        ? findDuctCollisions(project, ductScenePaths(project, activeFloorId))
        : new Map(),
    [editingFlexible, project, activeFloorId, busyImmediate],
  );
  // Durante il ricalcolo fuori thread restano le polilinee precedenti: rifare
  // i percorsi per disegnare lo skeleton bloccherebbe la pagina per secondi.
  const ductLinesCache = useRef<Map<string, DuctLine>>(new Map());
  const ductLines = useMemo<Map<string, DuctLine>>(() => {
    if (!project) return new Map();
    if (busyImmediate) return ductLinesCache.current;
    const next = ductPolylines(project);
    ductLinesCache.current = next;
    return next;
  }, [project, busyImmediate]);
  const tool =
    placement || (configuration && !configuration.allowDrawing)
      ? "select"
      : savedTool;
  // Spostare stanze, muri e apparecchi richiede lo strumento Muovi. Nell'editor
  // strutturale, che non ha quel pulsante, resta il trascinamento diretto.
  const canMove = !configuration || !!configuration.dragDevices;
  const selection: Selection[] = placement
    ? [{ kind: "device", id: placement.terminalId }]
    : configuration?.selectedDeviceIds
      ? [
          ...(configuration.allowDrawing
            ? savedSelection.filter(
                (item) =>
                  item.kind !== "device" ||
                  !configuration.selectedDeviceIds?.includes(item.id),
              )
            : []),
          ...configuration.selectedDeviceIds.map((id) => ({
            kind: "device" as const,
            id,
          })),
        ]
      : savedSelection;
  const placing = useRef(false);
  const draggedClick = useRef(false);
  // La selezione può aprire l'ispettore e ridimensionare la pianta fra i due
  // clic: il secondo evento cade sullo sfondo pur avendo lo stesso schermo.
  const firstDeviceClick = useRef<{
    deviceId?: string;
    draftId?: string;
    x: number;
    y: number;
    point: Point;
    time: number;
  } | null>(null);
  useEffect(() => {
    if (!configuration || configuration.captureAll || tool !== "select") return;
    // Il secondo clic può cadere anche sul nuovo ispettore, fuori dall'SVG.
    // Lo intercettiamo prima dell'azione predefinita (ad esempio l'apertura
    // di un selettore colore), ricordando l'oggetto colpito prima del resize.
    const matchesFirst = (event: MouseEvent) => {
      const first = firstDeviceClick.current;
      return !!first && event.timeStamp - first.time <= 1000 &&
        Math.hypot(event.clientX - first.x, event.clientY - first.y) <= 4;
    };
    const activate = (event: MouseEvent) => {
      const first = firstDeviceClick.current;
      if (event.detail !== 2 || !matchesFirst(event)) return;
      firstDeviceClick.current = null;
      event.preventDefault();
      event.stopPropagation();
      configuration.onPick(first!.point, first!.deviceId, first!.draftId, true);
    };
    // Anche il secondo press va fermato al capture: sull'input colore già
    // solo il pointerdown prende il focus (e apre il percorso del selettore).
    const press = (event: PointerEvent) => {
      if (!matchesFirst(event)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("click", activate, true);
    window.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("click", activate, true);
      window.removeEventListener("pointerdown", press, true);
    };
  }, [configuration, tool]);
  // Clic consumato dalla matita sulla bocchetta: onClickCapture lo spegne,
  // così non riparte anche il pick del configuratore.
  const pencilCasingClick = useRef(false);
  // L'anteprima si ricalcola al massimo una volta per fotogramma: pointermove
  // arriva più spesso del paint e su progetti grandi si accumula in coda.
  const moveFrame = useRef(0);
  const pendingMove = useRef<{
    clientX: number;
    clientY: number;
    movementX: number;
    movementY: number;
  } | null>(null);
  // Stesso discorso per la rotellina: i passi si accumulano e si applicano in
  // fila su un solo render, così il progetto grande non ridisegna a ogni evento.
  const zoomFrame = useRef(0);
  const pendingZoom = useRef<{ x: number; y: number; steps: number[] } | null>(
    null,
  );
  function captures(target: EventTarget) {
    if (!configuration?.allowDrawing) return true;
    // Nello strumento Muovi valgono le regole della selezione: il trascinamento
    // di stanze e muri deve arrivare ai loro gestori, non essere catturato.
    if (configuration.captureAll && !configuration.dragDevices) return true;
    if (tool !== "select") return false;
    const hit = (target as Element).closest("[data-device-id],[data-point-id]");
    return (
      !!hit?.hasAttribute("data-point-id") ||
      !!configuration.deviceIds?.includes(
        hit?.getAttribute("data-device-id") ?? "",
      )
    );
  }
  const initialPlacementFit = useRef(true);
  const svg = useRef<SVGSVGElement>(null),
    drag = useRef<Drag | null>(null),
    // Rilascio più recente: il timeout del precedente non spegne il nuovo skeleton.
    busyToken = useRef(0);
  const [view, setView] = useState<View>({ x: -2, y: -2, w: 14, h: 10 });
  // La trasparenza è un comando della toolbar superiore: qui si legge lo stato.
  const transparent = useProjectStore((state) => state.planTransparency);
  // Strumento Gira: prima si preme, poi si clicca il plenum da ribaltare.
  const [turnPlenum, setTurnPlenum] = useState(false);
  const [anchor, setAnchor] = useState<Point | null>(null),
    [chainStart, setChainStart] = useState<Point | null>(null);
  /** Catena della falsa trave disegnata a tratti: stessa TRV fino alla chiusura. */
  const beamChainId = useRef<string | null>(null);
  /** Contorno del finto pilastro in traccia: l'elemento nasce solo a contorno chiuso. */
  const [outline, setOutline] = useState<Point[] | null>(null);
  const [curveEnd, setCurveEnd] = useState<Point | null>(null);
  const [cursor, setCursor] = useState<{ point: Point; kind: string } | null>(
      null,
    ),
    [measure, setMeasure] = useState<[Point, Point] | null>(null);
  const [delta, setDelta] = useState<Point | null>(null),
    [exact, setExact] = useState("");
  const exactInput = useRef<HTMLInputElement>(null);
  const [wallDirection, setWallDirection] = useState<Point | null>(null);
  // Lo strumento muro disegna anche travi, pilastri e cavi: stesso segmento, stesso snap.
  // Il tipo scelto vive nello store così menu e selettore in basso restano allineati.
  const drawKindChoice = useProjectStore((state) => state.drawKind);
  const setDrawKind = useProjectStore((state) => state.setDrawKind);
  // Lo strumento Trave (menu Disegno) è lo stesso gesto con il tipo già scelto.
  const drawKind = tool === "beam" ? "beam" : drawKindChoice;
  const drawing = tool === "wall" || tool === "beam";
  const [sectionMm, setSectionMm] = useState(300);
  // Spessore del muro in traccia: Numpad + / − lo cambia e la preview si allarga.
  const [draftThickness, setDraftThickness] = useState<number | null>(null);
  const pointer = useRef<Point | null>(null);
  const refreshCursor = useEffectEvent(() => {
    if (pointer.current) setCursor(targetPoint(pointer.current));
  });
  useEffect(() => {
    refreshCursor();
  }, [wallDirection, exact, anchor]);
  useEffect(() => {
    if (!turnPlenum) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTurnPlenum(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [turnPlenum]);
  const finishExactWall = useEffectEvent((end: Point) => finishWall(end));
  useEffect(() => {
    if (!drawing || readOnly) return;
    // Nuovo tratto: si parte dalla misura interna del progetto, poi il Numpad
    // può cambiarla senza toccare i muri già disegnati.
    setDraftThickness(project?.projectSettings.internalWallThicknessM ?? null);
  }, [drawing, readOnly, project?.projectSettings.internalWallThicknessM]);
  useEffect(() => {
    if (!drawing || readOnly || presentation) return;
    const handle = (event: KeyboardEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing ||
        hasVisibleModal()
      )
        return;
      const element = event.target instanceof HTMLElement ? event.target : null;
      const inField = element === exactInput.current;
      if (
        element &&
        (element.matches("input,textarea,select") ||
          element.isContentEditable) &&
        !inField
      )
        return;
      const direction = (
        {
          ArrowLeft: { x: -1, y: 0 },
          ArrowRight: { x: 1, y: 0 },
          ArrowUp: { x: 0, y: -1 },
          ArrowDown: { x: 0, y: 1 },
        } as Record<string, Point | undefined>
      )[event.key];
      if (!inField && anchor && direction) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat)
          setWallDirection((current) =>
            current && samePoint(current, direction) ? null : direction,
          );
      } else if (
        !inField &&
        drawKind === "wall" &&
        (event.code === "NumpadAdd" || event.code === "NumpadSubtract")
      ) {
        // Il Numpad cambia il muro che stai tracciando, non quelli già in pianta:
        // la preview si allarga subito e il nuovo tratto nasce con questa misura.
        event.preventDefault();
        event.stopPropagation();
        const step =
          event.code === "NumpadAdd"
            ? WALL_THICKNESS_STEP_M
            : -WALL_THICKNESS_STEP_M;
        setDraftThickness((value) => {
          const base =
            value ??
            project?.projectSettings.internalWallThicknessM ??
            WALL_THICKNESS_STEP_M;
          return Math.min(
            1,
            Math.max(0.05, Math.round((base + step) * 1000) / 1000),
          );
        });
      } else if (event.key === "Enter" && exact.trim()) {
        event.preventDefault();
        event.stopPropagation();
        const length = Number(exact.replace(",", "."));
        if (!Number.isFinite(length) || length < 0.05 || length > 100) {
          useProjectStore
            .getState()
            .setError("Lunghezza del muro compresa tra 0,05 e 100 m.");
          return;
        }
        if (!anchor || !cursor || distance(anchor, cursor.point) < 0.001) {
          useProjectStore
            .getState()
            .setError(
              "Scegli il punto iniziale e indica la direzione del muro con il cursore.",
            );
          return;
        }
        finishExactWall(
          add(
            anchor,
            scale(
              subtract(cursor.point, anchor),
              length / distance(cursor.point, anchor),
            ),
          ),
        );
      } else if (
        !inField &&
        (/^[0-9]$/.test(event.key) || event.key === "." || event.key === ",")
      ) {
        event.preventDefault();
        event.stopPropagation();
        setExact((value) =>
          /^[0-9]$/.test(event.key) || !/[.,]/.test(value)
            ? value + event.key
            : value,
        );
      } else if (
        !inField &&
        exact &&
        (event.key === "Backspace" || event.key === "Delete")
      ) {
        event.preventDefault();
        event.stopPropagation();
        setExact((value) => (event.key === "Delete" ? "" : value.slice(0, -1)));
      }
    };
    window.addEventListener("keydown", handle, true);
    return () => window.removeEventListener("keydown", handle, true);
  }, [tool, readOnly, presentation, exact, anchor, cursor, project]);
  const [calibrationDistance, setCalibrationDistance] = useState<number | null>(
    null,
  );
  const [size, setSize] = useState({ width: 900, height: 700 });
  const [terminalPose, setTerminalPose] = useState<ReturnType<
    typeof snapTerminalPose
  > | null>(null);
  const [runPreview, setRunPreview] = useState<Project["airTerminals"]>([]);
  const walls = useMemo(
      () => project?.walls.filter((w) => w.floorId === activeFloorId) ?? [],
      [project, activeFloorId],
    ),
    rooms = useMemo(
      () => project?.rooms.filter((r) => r.floorId === activeFloorId) ?? [],
      [project, activeFloorId],
    );
  // Plenum in scelta stanze: in pianta il clic acceso/spegne la stanza nel
  // percorso del suo flessibile, senza toccare la selezione.
  const routePickPlenum = routePickPlenumId
    ? project?.plenums.find((item) => item.id === routePickPlenumId)
    : undefined;
  const routePickTerminal = routePickPlenum?.attachmentId
    ? project?.airTerminals.find(
        (item) => item.id === routePickPlenum.attachmentId,
      )
    : undefined;
  const routeRooms = new Set(routePickPlenum?.routeRoomIds ?? []);
  const routeMandatory = (roomId: string) =>
    roomId === routePickPlenum?.roomId || roomId === routePickTerminal?.roomId;
  const floor = project?.floors.find((f) => f.id === activeFloorId);
  const planCenter = {
    x:
      walls.reduce((sum, wall) => sum + wall.start.x + wall.end.x, 0) /
      (2 * Math.max(1, walls.length)),
    y:
      walls.reduce((sum, wall) => sum + wall.start.y + wall.end.y, 0) /
      (2 * Math.max(1, walls.length)),
  };
  // Le portate sono della macchina: il testo vive solo sui corpi macchina
  // (ducted built-in e fan-coil), mai sui plenum. Stagger solo per loro.
  // Stagger anti-overlap dei blocchi portate: da sinistra a destra, chi
  // si sovrappone in x al precedente sale di (altezza blocco + 2px) a cascata.
  const airflowLifts = useMemo(() => {
    const systems = viewProject?.hvacSystems ?? project?.hvacSystems ?? [];
    const localU = Math.max(view.w / size.width, view.h / size.height);
    const candidate = Math.min(localU * 10, 0.12);
    type Block = {
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      font: number;
      lift: number;
      mode: AirflowMode;
      bodyW: number;
      bodyH: number;
    };
    const blocks: Block[] = [];
    const add = (
      id: string,
      position: Point,
      rotation: number,
      widthMm: number,
      depthMm: number,
      systemId: string,
    ) => {
      const detailed = selection.some((s) => s.id === id) || localU < 0.005;
      // Speculare al componente: sole righe residuali, stessa scelta di
      // forma/orientamento (airflowLayout) per rect coerenti col render.
      const rowCount = 2;
      let placement: ReturnType<typeof airflowLayout>;
      let chars = detailed ? 32 : 29;
      if (project) {
        const supply = terminalAirflowBalance(project, systemId, "supply");
        const returned = terminalAirflowBalance(project, systemId, "return");
        const amount = (value: typeof supply) =>
          value.required > 0
            ? detailed
              ? formatNumber(value.remaining)
              : formatNumber(value.remaining, 0)
            : "n.d.";
        const rowsByForm: [string, string][] = [
          [
            `Mandata da coprire: ${amount(supply)}${supply.required > 0 ? " m³/h" : ""}`,
            `Ripresa da coprire: ${amount(returned)}${returned.required > 0 ? " m³/h" : ""}`,
          ],
          [
            `Mandata da coprire: ${amount(supply)}`,
            `Ripresa da coprire: ${amount(returned)}`,
          ],
          [`Mand. da coprire: ${amount(supply)}`, `Ripr. da coprire: ${amount(returned)}`],
          [`M. da coprire: ${amount(supply)}`, `R. da coprire: ${amount(returned)}`],
        ];
        placement = airflowLayout(
          rotation,
          widthMm,
          depthMm,
          candidate,
          rowsByForm,
          localU,
        );
        chars = Math.max(
          ...rowsByForm[placement.form].map((row) => row.length),
          1,
        );
      } else {
        placement = {
          ...airflowPlacement(
            rotation,
            widthMm,
            depthMm,
            candidate,
            chars,
            rowCount,
            localU,
          ),
          form: 0,
        };
      }
      // Rect mondo del blocco: sempre centrato nel corpo (shift a parte).
      const font = placement.font;
      const blockH = (1.3 * (rowCount - 1) + 1.2) * font;
      blocks.push({
        id,
        x: position.x,
        y: position.y,
        w:
          placement.mode === "vertical"
            ? rowCount * 1.5 * font
            : chars * 0.58 * font,
        h: placement.mode === "vertical" ? chars * 0.6 * font : blockH,
        font,
        lift: 0,
        mode: placement.mode,
        bodyW: placement.W,
        bodyH: placement.H,
      });
    };
    for (const system of systems.filter(
      (s) => !s.fanCoilId && s.type === "ducted",
    ))
      for (const unit of system.indoorUnits)
        if (unit.floorId === activeFloorId)
          add(unit.id, unit.position, unit.rotation, unit.widthMm, unit.depthMm, system.id);
    for (const fanCoil of viewProject?.fanCoils ?? project?.fanCoils ?? []) {
      if (fanCoil.floorId !== activeFloorId || !project) continue;
      const system = fanCoilAirSystem(project, fanCoil.id);
      if (!system) continue;
      add(
        fanCoil.id,
        fanCoil.position,
        fanCoil.rotation,
        fanCoil.widthMm,
        fanCoilPlanDepthMm(fanCoil),
        system.id,
      );
    }
    blocks.sort((a, b) => a.x - b.x || a.y - b.y);
    const rectOf = (b: Block) => ({
      left: b.x - b.w / 2 + (b.mode === "vertical" ? 0 : b.lift),
      right: b.x + b.w / 2 + (b.mode === "vertical" ? 0 : b.lift),
      top: b.y - b.h / 2 + (b.mode === "vertical" ? b.lift : 0),
      bottom: b.y + b.h / 2 + (b.mode === "vertical" ? b.lift : 0),
    });
    const intersects = (
      a: { left: number; right: number; top: number; bottom: number },
      b: { left: number; right: number; top: number; bottom: number },
    ) =>
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const placed: Block[] = [];
    const lifts = new Map<string, number>();
    for (const block of blocks) {
      // Shift solo lungo l'asse lungo, clampato dentro il bbox del corpo:
      // se non c'è spazio resta l'overlap residuo (mai fuori dal corpo).
      const maxShift = Math.max(
        0,
        (block.mode === "vertical"
          ? block.bodyH - block.h
          : block.bodyW - block.w) / 2,
      );
      const overlapCount = (shift: number) => {
        const saved = block.lift;
        block.lift = shift;
        const rect = rectOf(block);
        const count = placed.filter((other) =>
          intersects(rect, rectOf(other)),
        ).length;
        block.lift = saved;
        return count;
      };
      for (let attempt = 0; attempt < 12 && overlapCount(block.lift) > 0; attempt++) {
        const step =
          (block.mode === "vertical" ? block.h : block.w) + 2 * localU;
        let moved = false;
        for (const dir of [1, -1] as const) {
          const next = Math.max(
            -maxShift,
            Math.min(maxShift, block.lift + dir * step),
          );
          if (
            next !== block.lift &&
            overlapCount(next) < overlapCount(block.lift)
          ) {
            block.lift = next;
            moved = true;
            break;
          }
        }
        if (!moved) break;
      }
      placed.push(block);
      lifts.set(block.id, block.lift);
    }
    return lifts;
  }, [
    project,
    viewProject,
    activeFloorId,
    view,
    size,
    selection,
  ]);
  // Proprietari del testo portate: corpi ducted built-in e fan-coil con
  // sistema aeraulico. Resi in overlay dopo i plenum (visibili, mai sotto).
  const airflowCarriers = useMemo(() => {
    const carriers: {
      id: string;
      systemId: string;
      item: { id: string; roomId: string; wallId: string | null; position: Point; rotation: number };
      widthMm: number;
      depthMm: number;
    }[] = [];
    for (const system of (viewProject?.hvacSystems ?? project?.hvacSystems ?? []).filter(
      (s) => !s.fanCoilId && s.type === "ducted",
    ))
      for (const unit of system.indoorUnits)
        if (unit.floorId === activeFloorId)
          carriers.push({
            id: unit.id,
            systemId: system.id,
            item: unit,
            widthMm: unit.widthMm,
            depthMm: unit.depthMm,
          });
    for (const fanCoil of viewProject?.fanCoils ?? project?.fanCoils ?? []) {
      if (fanCoil.floorId !== activeFloorId || !project) continue;
      const system = fanCoilAirSystem(project, fanCoil.id);
      if (!system) continue;
      carriers.push({
        id: fanCoil.id,
        systemId: system.id,
        item: fanCoil,
        widthMm: fanCoil.widthMm,
        depthMm: fanCoilPlanDepthMm(fanCoil),
      });
    }
    return carriers;
  }, [project, viewProject, activeFloorId]);
  const roomLabels = useMemo(() => {
    // Ostacoli: apparecchi della stanza, plenum e corpi macchina canalizzate
    // inclusi — senza, il nome cadeva sopra PLx e macchine a fit. Per i corpi
    // con blocco portate (fan-coil, plenum, canalizzate) l'ostacolo è la bbox
    // macchina espansa in alto dell'altezza del blocco testo (2 righe).
    // textBlock solo per i corpi che renderizzano davvero il blocco portate
    // (stesse dedupe di render/stagger): niente ostacoli fantasma.
    const rendersAirflow = (item: { id: string }) =>
      airflowLifts.has(item.id);
    const devices = [
      ...(project?.radiators ?? []).map((item) => ({ item, textBlock: false })),
      ...(project?.airTerminals ?? []).map((item) => ({
        item,
        textBlock: false,
      })),
      ...(project?.fanCoils ?? []).map((item) => ({
        item,
        textBlock: rendersAirflow(item),
      })),
      ...(project?.wallControls ?? []).map((item) => ({
        item,
        textBlock: false,
      })),
      ...(project?.plenums ?? []).map((item) => ({
        item,
        textBlock: rendersAirflow(item),
      })),
      ...(project?.hvacSystems.flatMap((system) => system.indoorUnits) ?? []).map(
        (item) => ({ item, textBlock: rendersAirflow(item) }),
      ),
    ];
    // Mezze misure reali dell'etichetta (nome a 14px, cap 0,26 m): i default
    // fissi di roomLabelPointAvoiding la facevano traboccare dal locale.
    const localU = Math.max(view.w / size.width, view.h / size.height);
    const nameFont = Math.min(localU * 14, 0.26);
    const airflowCandidate = Math.min(localU * 10, 0.12);
    return new Map(
      project?.rooms.map((room) => {
        const obstacles = devices
          .filter(({ item }) => item.roomId === room.id)
          .map(({ item, textBlock }) => {
            const radius =
              Math.max(item.widthMm ?? 0, item.depthMm ?? 0) / 2000;
            if (!textBlock) {
              return { x: item.position.x, y: item.position.y, radius };
            }
            // Testo sempre dentro il corpo: ostacolo = bbox corpo mondo
            // (mezza diagonale), shift interno incluso nel perimetro.
            const placement = airflowPlacement(
              item.rotation,
              item.widthMm ?? 0,
              item.depthMm ?? 0,
              airflowCandidate,
              selection.some((s) => s.id === item.id) || localU < 0.005
                ? 32
                : 29,
              2,
              localU,
            );
            return {
              x: item.position.x,
              y: item.position.y,
              radius: Math.hypot(placement.W, placement.H) / 2,
            };
          });
        const nameLength = Math.max(1, room.name?.length ?? 0);
        const roomWidth =
          Math.max(...room.polygon.map((p) => p.x)) -
          Math.min(...room.polygon.map((p) => p.x));
        let font = Math.min(nameFont, (roomWidth * 1.6) / nameLength);
        let point = roomLabelPointAvoiding(
          room.polygon,
          obstacles,
          nameLength * font * 0.3,
          40 * localU,
        );
        // Nome ancora sopra un ostacolo: riduci il font finché sta.
        const hitsObstacle = (f: number) =>
          obstacles.some(
            (o) =>
              Math.abs(o.x - point.x) < nameLength * f * 0.3 + o.radius &&
              Math.abs(o.y - point.y) < 40 * localU + o.radius,
          );
        for (let attempt = 0; attempt < 3 && hitsObstacle(font); attempt++) {
          font *= 0.75;
          point = roomLabelPointAvoiding(
            room.polygon,
            obstacles,
            nameLength * font * 0.3,
            40 * localU,
          );
        }
        return [room.id, { ...point, fontSize: font }] as const;
      }),
    );
  }, [
    project?.rooms,
    project?.radiators,
    project?.airTerminals,
    project?.fanCoils,
    project?.plenums,
    project?.hvacSystems,
    view,
    size,
    airflowLifts,
  ]);
  // Quote dei muri: wallRun è O(muri²) per chiamata, quindi si calcola una
  // volta per progetto e non a ogni render (cioè a ogni movimento del mouse).
  const wallMeasures = useMemo(() => {
    const map = new Map<
      string,
      { run: WallRun | null; value: number; thickness: number }
    >();
    if (!project || !showDimensions) return map;
    // Lo spessore massimo della fila serve alla quota; si calcola una volta
    // per fila, non per ogni muro a ogni render.
    const runThickness = new Map<string, number>();
    // OPT-RT-5: run calcolata una volta per gruppo collineare e riusata per i
    // muri membri (canonica alla prima calcolata; per-muro si riorienta solo
    // se il segmento è disegnato al contrario, come farebbe wallRun(wall)).
    // Il valore misurato deriva dalla run già calcolata, una volta per gruppo.
    const runByWallId = new Map<string, WallRun>();
    const runValues = new Map<string, number>();
    for (const wall of project.walls)
      if (wall.floorId === activeFloorId) {
        let run: WallRun | null = null;
        let canonical: WallRun | null = null;
        if (!wall.curveId) {
          canonical = runByWallId.get(wall.id) ?? null;
          if (canonical) {
            const dot =
              (wall.end.x - wall.start.x) *
                (canonical.end.x - canonical.start.x) +
              (wall.end.y - wall.start.y) *
                (canonical.end.y - canonical.start.y);
            run =
              dot >= 0
                ? canonical
                : {
                    walls: canonical.walls.toReversed(),
                    start: canonical.end,
                    end: canonical.start,
                    floorId: canonical.floorId,
                  };
          } else {
            run = wallRun(project, wall.id);
            canonical = run;
            if (run)
              for (const member of run.walls)
                if (!runByWallId.has(member.id))
                  runByWallId.set(member.id, run);
          }
        }
        const key = canonical?.walls[0].id;
        let thickness = wall.thickness;
        if (canonical && key) {
          thickness =
            runThickness.get(key) ??
            Math.max(...canonical.walls.map((item) => item.thickness));
          runThickness.set(key, thickness);
        }
        let value: number;
        if (run && key) {
          value =
            runValues.get(key) ??
            wallRunMeasuredLengthFromRun(project, run, "internal");
          runValues.set(key, value);
        } else {
          value = wallRunMeasuredLength(project, wall.id, "internal");
        }
        map.set(wall.id, { run, value, thickness });
      }
    return map;
  }, [project, activeFloorId, showDimensions]);
  const u = Math.max(view.w / size.width, view.h / size.height);
  // Le etichette restano sempre visibili: sotto una certa scala crescono in
  // metri e rimpiccioliscono sullo schermo insieme alla pianta, senza sparire.
  const labelSize = (pixels: number, maxMetres: number) =>
    Math.min(u * pixels, maxMetres);
  const fitRef = useRef(fit);
  fitRef.current = fit;
  useEffect(() => {
    const node = svg.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({
        width: Math.max(1, entry.contentRect.width),
        height: Math.max(1, entry.contentRect.height),
      });
      if (initialPlacementFit.current && entry.contentRect.width > 0) {
        initialPlacementFit.current = false;
        fitRef.current();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  function fit() {
    const b = bounds(walls.flatMap((w) => [w.start, w.end]));
    for (const unit of [
      ...(project?.hydronicSystems?.map((s) => s.outdoorUnit) ?? []),
      ...(project?.hvacSystems.flatMap((s) =>
        s.outdoorUnit ? [s.outdoorUnit] : [],
      ) ?? []),
      ...(project?.heatPumpDrafts ?? []).map((draft) => ({
        ...draft,
        widthMm: 800,
        depthMm: 240,
      })),
    ].filter((unit) => unit.floorId === activeFloorId)) {
      const radius = Math.hypot(unit.widthMm, unit.depthMm) / 2000;
      b.minX = Math.min(b.minX, unit.position.x - radius);
      b.maxX = Math.max(b.maxX, unit.position.x + radius);
      b.minY = Math.min(b.minY, unit.position.y - radius);
      b.maxY = Math.max(b.maxY, unit.position.y + radius);
    }
    if (floor?.background) {
      b.minX = Math.min(b.minX, floor.background.origin.x);
      b.minY = Math.min(b.minY, floor.background.origin.y);
      b.maxX = Math.max(
        b.maxX,
        floor.background.origin.x +
          floor.background.widthPx * floor.background.metersPerPixel,
      );
      b.maxY = Math.max(
        b.maxY,
        floor.background.origin.y +
          floor.background.heightPx * floor.background.metersPerPixel,
      );
    }
    const clientWidth = svg.current?.clientWidth ?? 0,
      clientHeight = svg.current?.clientHeight ?? 0;
    if (!clientWidth || !clientHeight) return;
    const ratio = clientWidth / clientHeight;
    const w = Math.min(
      500,
      Math.max(1, Math.max(b.maxX - b.minX + 2, (b.maxY - b.minY + 2) * ratio)),
    );
    const h = w / ratio;
    setView({
      x: (b.minX + b.maxX - w) / 2,
      y: (b.minY + b.maxY - h) / 2,
      w,
      h,
    });
  }
  // Fit iniziale anche in modalità principale, al mount e a ogni cambio piano.
  useEffect(() => {
    if (!svg.current?.clientWidth) return;
    initialPlacementFit.current = false;
    fit();
    // fit legge muri/piano correnti dalla chiusura del render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFloorId]);
  /** Zoom pulsanti attorno al centro vista, clamp w 1..500 come la rotella. */
  function zoomByCenter(factor: number) {
    setView((v) => {
      const w = Math.min(500, Math.max(1, v.w * factor));
      const h = (w * v.h) / v.w;
      return {
        x: v.x + v.w / 2 - w / 2,
        y: v.y + v.h / 2 - h / 2,
        w,
        h,
      };
    });
  }
  // Reset unfinished drawing when the tool or floor changes.
  useEffect(() => {
    const reset = () => {
      setAnchor(null);
      setChainStart(null);
      setCurveEnd(null);
      setMeasure(null);
      setExact("");
      setWallDirection(null);
      beamChainId.current = null;
      setOutline(null);
    };
    reset();
  }, [tool, activeFloorId, drawKind]);
  function flushZoom() {
    zoomFrame.current = 0;
    const pending = pendingZoom.current;
    pendingZoom.current = null;
    if (!pending?.steps.length) return;
    // Il punto sotto il cursore si legge una volta: passi attorno allo stesso
    // centro si compongono nel fattore totale, quindi il risultato coincide.
    const p = world(pending.x, pending.y);
    setView((v) => {
      let next = v;
      for (const factor of pending.steps) {
        // Il passo fuori dai limiti si scarta da solo, come l'evento singolo:
        // il clamp non taglia il totale accumulato.
        if (next.w * factor < 1 || next.w * factor > 500) continue;
        next = {
          x: p.x - (p.x - next.x) * factor,
          y: p.y - (p.y - next.y) * factor,
          w: next.w * factor,
          h: next.h * factor,
        };
      }
      return next;
    });
  }
  useEffect(() => {
    const node = svg.current;
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const pending = pendingZoom.current ?? { x: 0, y: 0, steps: [] };
      pending.x = e.clientX;
      pending.y = e.clientY;
      pending.steps.push(e.deltaY > 0 ? 1.12 : 1 / 1.12);
      pendingZoom.current = pending;
      if (zoomFrame.current) return;
      // Il frame parte dopo l'ultimo evento del raffico: nessun passo perso,
      // quindi non serve un flush separato a fine gesto.
      zoomFrame.current = requestAnimationFrame(flushZoom);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      node.removeEventListener("wheel", onWheel);
      if (zoomFrame.current) cancelAnimationFrame(zoomFrame.current);
      zoomFrame.current = 0;
      pendingZoom.current = null;
      // Un pan in corso non deve applicare la vista su un componente smontato.
      if (moveFrame.current) cancelAnimationFrame(moveFrame.current);
      moveFrame.current = 0;
      pendingMove.current = null;
    };
  }, []);
  function world(x: number, y: number): Point {
    const node = svg.current,
      matrix = node?.getScreenCTM();
    if (!node || !matrix) return { x: 0, y: 0 };
    const p = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    return { x: p.x, y: p.y };
  }
  function target(e: { clientX: number; clientY: number }) {
    const raw = world(e.clientX, e.clientY);
    pointer.current = raw;
    return targetPoint(raw);
  }
  function targetPoint(raw: Point) {
    if (tool === "calibrate" || tool === "pan")
      return { point: raw, kind: "libero" };
    const direction = drawing && anchor ? wallDirection : null;
    function constrain(point: Point) {
      if (!anchor || !direction) return point;
      const delta = subtract(point, anchor);
      return add(
        anchor,
        scale(
          direction,
          Math.max(0, delta.x * direction.x + delta.y * direction.y),
        ),
      );
    }
    const snapped = snapPoint(
      constrain(raw),
      [
        ...walls,
        ...(project ? structuralSnapSegments(project, activeFloorId) : []),
      ],
      anchor,
      {
        ...snap,
        ...(direction || (tool === "wall-curve" && curveEnd)
          ? { orthogonal: false, angle45: false, parallel: false }
          : {}),
        // La presa non deve crescere con lo zoom: al massimo 5 cm, e più fine
        // quando la pianta è molto ingrandita.
        toleranceM: Math.min(snap.toleranceM, Math.max(0.02, view.w / 250)),
      },
    );
    if (direction) {
      snapped.point = constrain(snapped.point);
      snapped.kind = "asse bloccato";
    }
    const length = Number(exact.replace(",", "."));
    if (
      anchor &&
      length >= 0.05 &&
      length <= 100 &&
      drawing &&
      (direction || distance(anchor, snapped.point) > 0.001)
    )
      return {
        ...snapped,
        point: add(
          anchor,
          direction
            ? scale(direction, length)
            : scale(
                subtract(snapped.point, anchor),
                length / distance(snapped.point, anchor),
              ),
        ),
      };
    return snapped;
  }
  function onDown(e: React.PointerEvent<SVGSVGElement>) {
    // Dopo l'importazione planimetria il focus può restare su un campo nascosto:
    // il Numpad + / − deve tornare al muro in traccia, non al campo.
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== exactInput.current &&
      (active.matches("input,select,textarea") || active.isContentEditable)
    )
      active.blur();
    if (e.button === 1 || tool === "pan") {
      e.preventDefault();
      svg.current?.setPointerCapture(e.pointerId);
      drag.current = {
        type: "pan",
        pointerId: e.pointerId,
        anchor: world(e.clientX, e.clientY),
        view,
        delta: { x: 0, y: 0 },
      };
      return;
    }
    if (e.button !== 0) return;
    if (tool === "select") {
      select(null);
      return;
    }
    if (!anchor) {
      const hitId = (e.target as Element).closest?.(
        "[data-device-id]",
      )?.getAttribute("data-device-id");
      if (hitId && pencilCasingFromClick(hitId)) {
        e.stopPropagation();
        return;
      }
    }
    const hit = target(e).point;
    if (!anchor) {
      setAnchor(hit);
      setChainStart(hit);
      setMeasure(null);
      return;
    }
    if (tool === "wall-curve") {
      if (!curveEnd) {
        const end =
          chainStart && distance(hit, chainStart) <= view.w / 100
            ? chainStart
            : hit;
        if (distance(anchor, end) >= 0.05) setCurveEnd(end);
        return;
      }
      commit((p) => addCurvedWall(p, activeFloorId, anchor, curveEnd, hit));
      if (useProjectStore.getState().error) return;
      if (chainStart && samePoint(curveEnd, chainStart)) {
        setAnchor(null);
        setChainStart(null);
      } else setAnchor(curveEnd);
      setCurveEnd(null);
    } else if (drawing) {
      const end =
        chainStart &&
        !exact.trim() &&
        (!wallDirection ||
          (wallDirection.x
            ? chainStart.y === anchor.y
            : chainStart.x === anchor.x)) &&
        distance(hit, chainStart) <= view.w / 100
          ? chainStart
          : hit;
      finishWall(end);
    } else if (tool === "measure") {
      setMeasure([anchor, hit]);
      setAnchor(null);
    } else if (tool === "calibrate") {
      if (distance(anchor, hit) > 0.01 && floor?.background) {
        setCalibrationDistance(distance(anchor, hit));
      } else
        useProjectStore
          .getState()
          .setError("Distanza reale positiva e due punti distinti richiesti.");
      setAnchor(null);
    }
  }
  function finishWall(end: Point) {
    if (!anchor || distance(anchor, end) < 0.05) return;
    if (drawKind === "drywall") {
      // Come una stanza: ogni clic è un vertice e l'elemento nasce solo quando
      // il contorno si chiude sul punto iniziale o contro i muri esistenti.
      const draft = outline ?? [anchor];
      const closingAtStart = samePoint(end, draft[0]);
      const ring = closingAtStart
        ? drywallOutline(draft)
        : project && drywallWallClosure(project, activeFloorId, [...draft, end]);
      if (ring) {
        commit((p) => addDrywallFromOutline(p, activeFloorId, ring));
        if (useProjectStore.getState().error) return;
        setOutline(null);
        setAnchor(null);
        setChainStart(null);
      } else if (closingAtStart) {
        // Un solo segmento non chiude un contorno: non duplicare il punto
        // iniziale, così si può continuare dal vertice finale esistente.
        setAnchor(draft.at(-1) ?? null);
      } else {
        setOutline([...draft, end]);
        setAnchor(end);
      }
      setExact("");
      setWallDirection(null);
      return;
    }
    if (drawKind !== "wall") {
      // La falsa trave disegnata a tratti è una sola: stessa catena finché il
      // contorno non si chiude, come una stanza che stanza non è.
      const chainId =
        drawKind === "beamCasing"
          ? (beamChainId.current ?? crypto.randomUUID())
          : undefined;
      if (chainId) beamChainId.current = chainId;
      commit((p) =>
        addPillarFromSegment(
          p,
          activeFloorId,
          drawKind,
          anchor,
          end,
          sectionMm,
          chainId,
        ),
      );
      if (useProjectStore.getState().error) return;
      // Travi e false travi si concatenano come i muri; gli altri ripartono dal clic successivo.
      if (
        (drawKind === "beam" || drawKind === "beamCasing") &&
        !(chainStart && samePoint(end, chainStart))
      )
        setAnchor(end);
      else {
        setAnchor(null);
        setChainStart(null);
        beamChainId.current = null;
      }
      setExact("");
      setWallDirection(null);
      return;
    }
    commit((p) =>
      addWall(
        p,
        activeFloorId,
        anchor,
        end,
        "INTERNO",
        draftThickness ?? undefined,
      ),
    );
    if (useProjectStore.getState().error) return;
    if (chainStart && samePoint(end, chainStart)) {
      setAnchor(null);
      setChainStart(null);
    } else setAnchor(end);
    setExact("");
    setWallDirection(null);
  }
  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    // Dopo il rilascio il corpo resta fermo mentre parte il ricalcolo; senza un
    // trascinamento in corso il movimento serve all'anteprima degli strumenti.
    if (e.buttons === 0 && drag.current) return;
    const d = drag.current;
    if (!d) {
      applyMove(e);
      return;
    }
    // Pixel di pan sommati: la traslazione è lineare, il totale dà la stessa
    // vista di N applicazioni; un solo render per fotogramma.
    const previous = d.type === "pan" ? pendingMove.current : null;
    const pan = d.type === "pan";
    pendingMove.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      movementX: pan ? (previous?.movementX ?? 0) + e.movementX : 0,
      movementY: pan ? (previous?.movementY ?? 0) + e.movementY : 0,
    };
    if (moveFrame.current) return;
    moveFrame.current = requestAnimationFrame(() => {
      moveFrame.current = 0;
      flushPendingMove();
    });
  }
  function flushPendingMove() {
    const pending = pendingMove.current;
    pendingMove.current = null;
    if (pending && drag.current) applyMove(pending);
  }
  function applyMove(e: {
    clientX: number;
    clientY: number;
    movementX: number;
    movementY: number;
  }) {
    const d = drag.current;
    if (d) {
      if (d.type === "pan") {
        const node = svg.current!,
          rect = node.getBoundingClientRect();
        // Scala dalla vista corrente dentro l'updater: se il pannello viene
        // ridimensionato durante il trascinamento, la vista non "salta".
        setView((v) => ({
          ...v,
          x: v.x - (e.movementX / rect.width) * v.w,
          y: v.y - (e.movementY / rect.height) * v.h,
        }));
      } else {
        const raw = world(e.clientX, e.clientY),
          step = snap.enabled && snap.grid ? snap.stepM : 0;
        d.lastClient = { clientX: e.clientX, clientY: e.clientY };
        let v = subtract(raw, d.anchor);
        // Frecce: il muro (o il gruppo che lo contiene) scorre su un solo asse.
        const wallDrag =
          d.type === "wall" ||
          (d.type === "group" && !!d.selection?.some((s) => s.kind === "wall"));
        if (d.axis && wallDrag)
          v = d.axis === "x" ? { x: v.x, y: 0 } : { x: 0, y: v.y };
        d.delta = step
          ? {
              x: Math.round(v.x / step) * step,
              y: Math.round(v.y / step) * step,
            }
          : v;
        const stretched =
          d.type === "wall-end" &&
          project?.walls.find((w) => w.id === d.wallId);
        if (project && stretched && d.end)
          d.delta = subtract(
            stretchPoint(
              project,
              stretched.id,
              d.end,
              add(stretched[d.end], d.delta),
            ),
            stretched[d.end],
          );
        if (d.type === "device" && d.deviceId && project) {
          const terminal = project.airTerminals.find(
            (t) => t.id === d.deviceId,
          );
          if (terminal) {
            if (linearRunMembers(project, terminal).length > 1) {
              try {
                const moved = movePlacedDevice(
                  project,
                  terminal.id,
                  add(terminal.position, d.delta),
                  snap,
                );
                setRunPreview(
                  linearRunMembers(
                    moved,
                    moved.airTerminals.find((item) => item.id === terminal.id)!,
                  ),
                );
              } catch {
                setRunPreview([]);
              }
              setTerminalPose(null);
              setDelta(d.delta);
              return;
            }
            const pose = snapTerminalPose(
              project,
              terminal.id,
              add(terminal.position, d.delta),
              snap,
            );
            d.delta = subtract(pose.position, terminal.position);
            setTerminalPose(pose);
          }
        }
        setDelta(d.delta);
      }
      return;
    }
    // Con lo strumento selezione il cursore non si disegna: aggiornarlo
    // ridisegnerebbe l'intera pianta a ogni movimento del mouse.
    if (tool !== "select") setCursor(target(e));
    else pointer.current = world(e.clientX, e.clientY);
  }
  function onUp(e: React.PointerEvent<SVGSVGElement>) {
    dropPendingMove();
    const d = drag.current;
    let deferred = false;
    if (
      d?.type === "duct-waypoint" &&
      d.deviceId &&
      d.waypointIndex !== undefined &&
      project &&
      distance(d.delta, { x: 0, y: 0 }) > 0.001
    ) {
      draggedClick.current = true;
      const point = project.ducts?.find((duct) => duct.id === d.deviceId)
        ?.waypoints[d.waypointIndex];
      if (point)
        commit((current) =>
          moveDuctWaypoint(
            current,
            d.deviceId!,
            d.waypointIndex!,
            add(point, d.delta),
          ),
        );
    }
    if (d?.type === "group" && d.selection && distance(d.delta, { x: 0, y: 0 }) > 0.001) {
      // Base stantia solo se la GEOMETRIA è cambiata durante il gesto
      // (commit interleave): sostituzioni solo-ducts (route calcolate in
      // arrivo) non abortano il drag. Abort = nessun commit, reset sotto.
      const captured = d.baseProject;
      const currentProject = useProjectStore.getState().project;
      const geometryChanged =
        !!captured &&
        !!currentProject &&
        (currentProject.plenums !== captured.plenums ||
          currentProject.airTerminals !== captured.airTerminals ||
          currentProject.pillars !== captured.pillars ||
          currentProject.rooms !== captured.rooms ||
          currentProject.walls !== captured.walls ||
          currentProject.hvacSystems !== captured.hvacSystems ||
          currentProject.fanCoils !== captured.fanCoils ||
          currentProject.radiators !== captured.radiators ||
          currentProject.ductedDrafts !== captured.ductedDrafts ||
          currentProject.heatPumpDrafts !== captured.heatPumpDrafts ||
          currentProject.equipmentDrafts !== captured.equipmentDrafts ||
          currentProject.hydronicSystems !== captured.hydronicSystems);
      // Le posizioni di partenza sono quelle visualizzate a pointerdown
      // (`baseProject` catturato nel drag), non la baseline già
      // normalizzata: come il drag singolo, target assoluti dal mostrato.
      if (!geometryChanged)
        commit((current) =>
          translateSelection(current, d.selection!, d.delta, captured ?? project ?? undefined),
        );
    }
    if (d?.type === "device" && d.deviceId && project) {
      const item = [
        ...(project.ductedDrafts ?? []),
        ...(project.equipmentDrafts ?? []),
        ...(project.heatPumpDrafts ?? []),
        ...project.radiators,
        ...(project.fanCoils ?? []),
        ...(project.wallControls ?? []),
        ...project.airTerminals,
        ...project.plenums,
        ...(project.pillars ?? []),
        ...(project.hydronicSystems ?? []).map((s) => s.outdoorUnit),
        ...project.hvacSystems.flatMap((system) => [
          ...system.indoorUnits,
          ...(system.outdoorUnit ? [system.outdoorUnit] : []),
        ]),
      ].find((r) => r.id === d.deviceId);
      if (item && distance(d.delta, { x: 0, y: 0 }) > 0.001) {
        const target = add(item.position, d.delta);
        // Il corpo resta dipinto dove è stato rilasciato: prima due fotogrammi,
        // poi il commit (che ricalcola percorsi e agganci) e la dissolvenza.
        deferred = true;
        settleDevice(d, () => {
          if (configuration?.onMoveDevice)
            configuration.onMoveDevice(item.id, target);
          else commit((p) => movePlacedDevice(p, d.deviceId!, target, snap));
        });
      }
      if (configuration && item) {
        draggedClick.current = true;
        if (distance(d.delta, { x: 0, y: 0 }) <= 0.001) {
          const isDraft = [
            ...(project.ductedDrafts ?? []),
            ...(project.equipmentDrafts ?? []),
            ...(project.heatPumpDrafts ?? []),
          ].some((draft) => draft.id === item.id);
          configuration.onPick(
            item.position,
            isDraft ? undefined : item.id,
            isDraft ? item.id : undefined,
          );
        }
      }
    }
    if (
      d?.type === "wall" &&
      d.wallId &&
      distance(d.delta, { x: 0, y: 0 }) > 0.001
    )
      commit((p) => moveWall(p, d.wallId!, d.delta));
    if (
      d?.type === "wall-end" &&
      d.wallId &&
      d.end &&
      distance(d.delta, { x: 0, y: 0 }) > 0.001
    )
      commit((p) => {
        const wall = p.walls.find((w) => w.id === d.wallId)!;
        return stretchWall(p, wall.id, d.end!, add(wall[d.end!], d.delta));
      });
    if (!deferred) {
      drag.current = null;
      setDelta(null);
      setTerminalPose(null);
      setRunPreview([]);
    }
    if (svg.current?.hasPointerCapture(e.pointerId))
      svg.current.releasePointerCapture(e.pointerId);
  }
  function dropPendingMove() {
    // flush: l'ultimo movimento ancora in coda (pointerup o cancel) non si perde.
    flushPendingMove();
    if (moveFrame.current) cancelAnimationFrame(moveFrame.current);
    moveFrame.current = 0;
    pendingMove.current = null;
  }
  /** Drop "ottimistico": il corpo resta visibile, il ricalcolo parte dopo il paint. */
  function settleDevice(dragged: Drag, apply: () => void) {
    const started = performance.now();
    const token = ++busyToken.current;
    const revisionBefore = useProjectStore.getState().revision;
    useProjectStore.getState().beginBusy("Ricalcolo percorsi…", true);
    const frames = () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    void frames().then(() => {
      try {
        apply();
      } finally {
        // Ricalcolo di pochi millisecondi: sotto la soglia minima lo skeleton
        // resterebbe un solo fotogramma e non si vedrebbe.
        const remaining = Math.max(
          0,
          SKELETON_MIN_MS - (performance.now() - started),
        );
        window.setTimeout(() => {
          // Un nuovo rilascio, o un'altra operazione pesante avviata nel
          // frattempo, comanda il proprio indicatore.
          if (busyToken.current !== token) return;
          const current = useProjectStore.getState();
          if (current.busy?.label !== "Ricalcolo percorsi…") return;
          // Canali ancora da calcolare dopo un commit riuscito: lo skeleton
          // resta finché il worker non consegna i percorsi, così la pianta non
          // li rifà sul thread della pagina mentre l'operatore si muove.
          if (
            current.revision !== revisionBefore &&
            current.project &&
            ductsNeedingRoute(current.project).length
          )
            return;
          current.endBusy();
        }, remaining);
        // Un nuovo trascinamento nel frattempo comanda la propria anteprima.
        if (drag.current === dragged) {
          drag.current = null;
          setDelta(null);
        }
        setTerminalPose(null);
        setRunPreview([]);
      }
    });
  }
  // Matita su bocchetta: con finto pilastro o falsa trave scelti e nessun
  // tratto iniziato, il clic sul terminale (o sul suo plenum) crea la cassa
  // dimensionata invece di piantare il primo vertice. Solo nel piano del
  // configuratore (`configuration`): in standalone il clic resta un tratto.
  function pencilCasingFromClick(id: string): boolean {
    if (pencilCasingClick.current) return true;
    if (!configuration || !project || anchor) return false;
    if (drawKind !== "drywall" && drawKind !== "beamCasing") return false;
    const plenum = project.plenums.find((p) => p.id === id);
    const terminal =
      project.airTerminals.find((t) => t.id === id) ??
      project.airTerminals.find((t) => t.id === plenum?.attachmentId) ??
      project.airTerminals.find((t) => t.id === plenum?.directTerminalId);
    if (!terminal) return false;
    const variant = drawKind === "beamCasing" ? "beam" : "casing";
    // Pre-validazione sul progetto mostrato (pattern Graphical): il rifiuto va
    // nel banner senza consumare il click successivo né impostare il ref.
    try {
      addTerminalCasing(project, terminal.id, variant);
    } catch (e) {
      useProjectStore
        .getState()
        .setError(e instanceof Error ? e.message : "Operazione non riuscita.");
      return false;
    }
    pencilCasingClick.current = true;
    try {
      commit((current) => addTerminalCasing(current, terminal.id, variant).project);
    } finally {
      pencilCasingClick.current = false;
    }
    return true;
  }
  function beginDeviceDrag(e: React.PointerEvent, id: string) {
    if (turnPlenum) {
      const plenum = project?.plenums.find((item) => item.id === id);
      if (!plenum) return;
      e.stopPropagation();
      e.preventDefault();
      // Resta attivo: si possono girare più plenum di seguito.
      commit((current) => rotatePlenum180(current, id));
      return;
    }
    if (pencilCasingFromClick(id)) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    // Travi e pilastri non sono estremi di un canale: anche nel piano della
    // configurazione grafica il clic deve aprire la loro scheda.
    const structural = project?.pillars?.find((p) => p.id === id);
    if (configuration && structural) {
      e.stopPropagation();
      useProjectStore.setState({
        selection: structural.chainId
          ? expandPillarSelection(
              project!,
              structural,
              e.shiftKey,
              useProjectStore.getState().selection,
            )
          : [{ kind: "device", id }],
      });
      return;
    }
    if (tool !== "select" || !canMove) return;
    e.stopPropagation();
    // Falsa trave continua: il clic su un segmento sceglie tutta la catena.
    const chainPillar = project?.pillars?.find((p) => p.id === id);
    if (chainPillar?.chainId && !configuration) {
      const selected = expandPillarSelection(
        project!,
        chainPillar,
        e.shiftKey,
        useProjectStore.getState().selection,
      );
      useProjectStore.setState({ selection: selected });
      if (
        e.shiftKey ||
        (project?.pillars ?? []).some(
          (p) => p.chainId === chainPillar.chainId && p.locked,
        )
      )
        return;
      svg.current?.setPointerCapture(e.pointerId);
      drag.current = {
        type: "group",
        baseProject: project ?? null,
        selection: selected,
        deviceId: id,
        pointerId: e.pointerId,
        anchor: world(e.clientX, e.clientY),
        view,
        delta: { x: 0, y: 0 },
      };
      return;
    }
    const prior = useProjectStore.getState().selection;
    const group =
      !e.shiftKey && prior.length > 1 && prior.some((s) => s.id === id);
    if (!group && (!configuration || e.shiftKey))
      select({ kind: "device", id }, e.shiftKey);
    if (
      [
        ...(project?.radiators ?? []),
        ...(project?.fanCoils ?? []),
        ...(project?.wallControls ?? []),
        ...(project?.hydronicSystems?.map((s) => s.outdoorUnit) ?? []),
        ...(project?.hvacSystems.flatMap((s) =>
          s.outdoorUnit ? [s.outdoorUnit] : [],
        ) ?? []),
        ...(project?.airTerminals ?? []),
        ...(project?.plenums ?? []),
        ...(project?.pillars ?? []),
        ...(project?.hvacSystems.flatMap((s) => s.indoorUnits) ?? []),
      ].find((o) => o.id === id)?.locked
    )
      return;
    if (e.shiftKey) return;
    svg.current?.setPointerCapture(e.pointerId);
    drag.current = {
      type: group ? "group" : "device",
      baseProject: project ?? null,
      selection: group ? prior : undefined,
      deviceId: id,
      pointerId: e.pointerId,
      anchor: world(e.clientX, e.clientY),
      view,
      delta: { x: 0, y: 0 },
    };
  }
  // Allungando un capo gli altri muri collegati non si muovono.
  const selectedWall =
    drag.current?.type === "wall-end"
      ? undefined
      : walls.find((w) => w.id === drag.current?.wallId);
  const groupSelection =
    drag.current?.type === "group" ? (drag.current.selection ?? []) : [];
  const groupWalls = walls.filter(
    (w) =>
      groupSelection.some((s) => s.kind === "wall" && s.id === w.id) ||
      rooms.some(
        (r) =>
          groupSelection.some((s) => s.kind === "room" && s.id === r.id) &&
          r.wallIds.includes(w.id),
      ),
  );
  const codes = useMemo(
    () => (project ? deviceCodes(project) : new Map<string, string>()),
    [project],
  );
  const selectedDuctRoute =
    editingFlexible && selectedDuct && project && !busyImmediate
      ? ductRoute(project, selectedDuct)
      : [];
  const ductWarning =
    editingFlexible && selectedDuct
      ? !flexibleDuctCurve(
          selectedDuctRoute,
          selectedDuct.diameterMm ?? 160,
          selectedDuct.flexibleProductId,
        )
        ? "Percorso non realizzabile: sposta curve o plenum."
        : ductCollisions.get(selectedDuct.id)?.message
      : undefined;
  /** L'elemento segue il cursore: anteprima in movimento, quindi classe di trascinamento. */
  const dragging = !!delta && distance(delta, { x: 0, y: 0 }) > 0.001;
  const movingDevice = (device: {
    id: string;
    roomId: string;
    wallId: string | null;
  }) =>
    dragging &&
    (drag.current?.deviceId === device.id ||
      groupSelection.some(
        (s) =>
          s.id === device.id || (s.kind === "room" && s.id === device.roomId),
      ) ||
      groupWalls.some((w) => w.id === device.wallId));
  const previewDevice = (device: {
    id: string;
    roomId: string;
    wallId: string | null;
    position: Point;
  }) =>
    movingDevice(device) && delta
      ? add(device.position, delta)
      : device.position;
  const movingWall = (wallId: string) =>
    dragging &&
    (drag.current?.wallId === wallId ||
      groupWalls.some((w) => w.id === wallId));
  // Mentre si trascina un muro l'asse si blocca con le frecce: la stessa
  // freccia lo sblocca, come nel tratto dello strumento muro.
  const reapplyMove = useEffectEvent(() => {
    const d = drag.current;
    if (!d?.lastClient) return;
    applyMove({ ...d.lastClient, movementX: 0, movementY: 0 });
  });
  // Sempre in ascolto: la freccia vale anche premuta prima di muovere il mouse.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const d = drag.current;
      if (!d) return;
      const wallDrag =
        d.type === "wall" ||
        (d.type === "group" && !!d.selection?.some((s) => s.kind === "wall"));
      if (!wallDrag) return;
      const axis =
        event.key === "ArrowLeft" || event.key === "ArrowRight"
          ? "x"
          : event.key === "ArrowUp" || event.key === "ArrowDown"
            ? "y"
            : null;
      if (!axis) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      d.axis = d.axis === axis ? undefined : axis;
      reapplyMove();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const previewPoint = (p: Point) =>
    delta &&
    ((selectedWall &&
      (samePoint(p, selectedWall.start) || samePoint(p, selectedWall.end))) ||
      groupWalls.some((w) => samePoint(p, w.start) || samePoint(p, w.end)))
      ? add(p, delta)
      : p;
  // Plenum agganciato: durante lo spostamento del titolare si muove con lui,
  // come il plenum della macchina canalizzata.
  const followedPlenums = new Map<
    string,
    { position: Point; rotation: number }
  >();
  const draggedOwnerId = drag.current?.deviceId;
  if (delta && draggedOwnerId && project) {
    const terminalOwner = project.airTerminals.find(
      (t) => t.id === draggedOwnerId,
    );
    // Punto composto: tutte le bocchette della fila si spostano, quindi anche
    // i plenums agganciati ai moduli oltre il primo devono seguirle.
    const owners = terminalOwner
      ? linearRunMembers(project, terminalOwner)
      : project.hvacSystems
          .flatMap((s) => s.indoorUnits)
          .filter((u) => u.id === draggedOwnerId);
    for (const owner of owners) {
      const pose = runPreview.find((t) => t.id === owner.id) ??
        (terminalOwner && owner.id === terminalOwner.id && terminalPose
          ? { ...terminalOwner, ...terminalPose }
          : null) ?? { ...owner, position: add(owner.position, delta) };
      for (const plenum of viewProject?.plenums ?? []) {
        const attached =
          plenum.attachmentId === owner.id ||
          (plenum.attachmentId === undefined &&
            !!plenum.systemId &&
            project.hvacSystems.some(
              (s) =>
                s.id === plenum.systemId &&
                s.indoorUnits.some((u) => u.id === owner.id),
            ));
        if (attached)
          followedPlenums.set(
            plenum.id,
            followAttachmentPose(plenum, owner, pose),
          );
      }
    }
  }
  const instructions =
    configuration?.instruction ??
    (placement
      ? "Clicca nell’ambiente e trascina la bocchetta. Conferma posizione per aggiornare il totale."
      : turnPlenum
        ? "Gira plenum: clicca il plenum da ribaltare di 180°. Esc per uscire."
        : tool === "wall-curve"
          ? !anchor
            ? "Muro curvo: scegli il punto iniziale."
            : !curveEnd
              ? "Muro curvo: scegli il punto finale."
              : "Scegli un punto attraversato dalla curva. Esc annulla."
          : drawing
            ? drawKind === "wall"
              ? "Clic per iniziare. Chiudi sul punto iniziale. Esc termina il tratto. Numpad + / −: spessore del nuovo muro."
              : drawKind === "drywall"
                ? "Finto pilastro: clicca i vertici del contorno, poi chiudilo sul punto iniziale o contro i muri. Clicca una bocchetta a parete per creare la cassa dimensionata. Esc annulla."
                : `${drawKind === "beam" ? "Trave" : drawKind === "beamCasing" ? "Falsa trave" : "Pilastro"}: clic sul punto iniziale e su quello finale${drawKind === "beam" || drawKind === "beamCasing" ? ", poi continua a cliccare per concatenare" : ""}. Aggancio su muri, travi e pilastri.${drawKind === "beamCasing" ? " Clicca una bocchetta a parete per creare la cassa dimensionata." : ""}`
            : tool === "measure"
              ? "Seleziona due punti per misurare."
              : tool === "calibrate"
                ? "Seleziona due punti noti della planimetria."
                : "Seleziona una stanza o trascina una parete. Rotella per zoom.");
  let curvePreview: Point[] = [];
  if (tool === "wall-curve" && anchor && curveEnd && cursor) {
    try {
      curvePreview = curvedWallPoints(anchor, curveEnd, cursor.point);
    } catch {
      curvePreview = [anchor, curveEnd];
    }
  }
  const curveGroups = useMemo(() => {
    const groups = new Map<string, typeof walls>();
    for (const wall of walls)
      if (wall.curveId) {
        const group = groups.get(wall.curveId) ?? [];
        group.push(wall);
        groups.set(wall.curveId, group);
      }
    return groups;
  }, [walls]);
  // Plenum agganciati a una bocchetta: si disegnano sotto la faccia, altrimenti
  // la coprono e la bocchetta non si può più selezionare dalla pianta (succedeva
  // con gli EDSC-C, plenum della stessa misura). Restano sopra i plenum della
  // macchina, che il loro corpo non copre e che si scelgono dalla pianta.
  const attachedPlenumIds = new Set(
    (viewProject?.plenums ?? [])
      .filter(
        (plenum) =>
          !!plenum.attachmentId &&
          !!viewProject?.airTerminals.some((t) => t.id === plenum.attachmentId),
      )
      .map((plenum) => plenum.id),
  );
  // Traccia fantasma nella posizione di partenza dell'elemento trascinato.
  const draggedBody = (() => {
    const id = drag.current?.deviceId;
    if (!delta || !id || !project || distance(delta, { x: 0, y: 0 }) < 0.001)
      return null;
    const terminal = project.airTerminals.find((t) => t.id === id);
    if (terminal)
      return {
        body: terminal,
        widthMm:
          terminal.mounting === "wall" && terminal.wallVertical
            ? terminal.heightMm
            : airTerminalFaceWidthMm(terminal),
        depthMm:
          terminal.mounting === "ceiling"
            ? terminal.heightMm
            : Math.max(terminal.depthMm ?? 0, 40),
        circle: terminal.shape === "circle" && terminal.mounting === "ceiling",
      };
    const body = [
      ...project.radiators,
      ...(project.fanCoils ?? []),
      ...(project.hydronicSystems ?? []).map((s) => s.outdoorUnit),
      ...project.hvacSystems.flatMap((s) => [
        ...s.indoorUnits,
        ...(s.outdoorUnit ? [s.outdoorUnit] : []),
      ]),
      ...project.plenums,
      ...(project.pillars ?? []),
    ].find((item) => item.id === id);
    return body && "widthMm" in body
      ? {
          body,
          widthMm: body.widthMm,
          depthMm: body.depthMm,
          circle: false,
          profile: "profile" in body ? body.profile : undefined,
        }
      : null;
  })();
  const plenumOutline = (
    o: Project["plenums"][number] | NonNullable<Project["pillars"]>[number],
  ) => {
    const followed = followedPlenums.get(o.id);
    const position =
      followed?.position ??
      previewDevice({
        ...o,
        roomId: "roomId" in o && typeof o.roomId === "string" ? o.roomId : "",
        wallId: null,
      });
    const rotation = followed?.rotation ?? o.rotation;
    const plenum = "systemId" in o;
    const hollow = "kind" in o && isHollowBeam(o);
    const casing = hollow || ("kind" in o && isCasing(o));
    // Una falsa trave a catena è un solo oggetto: l'etichetta sta su un
    // segmento, non ripetuta su ogni lato del perimetro.
    const chainLabel =
      !hollow || !("chainId" in o) || !o.chainId
        ? true
        : project?.pillars?.find((p) => p.chainId === o.chainId)?.id === o.id;
    const moving =
      !!followed ||
      movingDevice({
        id: o.id,
        roomId: "roomId" in o && typeof o.roomId === "string" ? o.roomId : "",
        wallId: null,
      });
    return (
      <g
        key={o.id}
        data-testid={plenum ? "plenum-2d" : "pillar-2d"}
        data-device-id={o.id}
        className={moving ? "trascinamento" : undefined}
        role="button"
        tabIndex={0}
        aria-label={`${plenum ? "Plenum" : hollow ? "Falsa trave" : casing ? "Finto pilastro" : "Pilastro"} ${codes.get(o.id) ?? ""}`}
        onKeyDown={(e) => {
          if (configuration && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            configuration.onPick(o.position, o.id, undefined, true);
          }
        }}
        transform={`translate(${position.x} ${position.y}) rotate(${(rotation * 180) / Math.PI})`}
        onPointerDown={(e) => beginDeviceDrag(e, o.id)}
      >
        {(() => {
          const profile =
            "profile" in o && o.profile?.length ? o.profile : null;
          const fill = plenum ? "#d2f0f4" : casing ? "#d6edf0" : "#929b9b";
          const stroke = selection.some((s) => s.id === o.id)
            ? "var(--tinta)"
            : casing
              ? "#6f9ca4"
              : "#43656e";
          // Falsa trave e finto pilastro non chiudono il locale: il riempimento
          // resta un velo, così il pavimento dentro le quattro mura è un blocco
          // solo e l'oggetto si prende comunque dal centro.
          // Un corpo unico: filo continuo e sottile, il tratteggio lo faceva
          // leggere come due linee con due maniglie.
          return profile ? (
            <polygon
              points={profile.map((point) => `${point.x},${point.y}`).join(" ")}
              fill={fill}
              fillOpacity={casing ? 0.1 : undefined}
              stroke={stroke}
              strokeWidth={casing ? u * 1.2 : u * 2}
            />
          ) : (
            <rect
              x={-o.widthMm / 2000}
              y={-o.depthMm / 2000}
              width={o.widthMm / 1000}
              height={o.depthMm / 1000}
              fill={fill}
              fillOpacity={casing ? 0.1 : undefined}
              stroke={stroke}
              strokeWidth={casing ? u * 1.2 : u * 2}
            />
          );
        })()}
        {chainLabel && (
          <text
            fontSize={labelSize(11, 0.13)}
            className="quota-pianta"
            textAnchor="middle"
            dominantBaseline="central"
            y={0}
            transform={`rotate(${(-rotation * 180) / Math.PI} 0 0)`}
          >
            {codes.get(o.id)}
          </text>
        )}
      </g>
    );
  };
  return (
    <div className="area-editor">
      <svg
        ref={svg}
        style={{ "--contorno-quota": u * 2 } as CSSProperties}
        role="application"
        aria-label="Editor planimetrico 2D"
        data-testid="editor-2d"
        tabIndex={placement ? 0 : undefined}
        onKeyDown={
          editingFlexible
            ? (event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  select(null);
                }
              }
            : placement
              ? (event) => {
                  const movement = {
                    ArrowLeft: [-1, 0],
                    ArrowRight: [1, 0],
                    ArrowUp: [0, -1],
                    ArrowDown: [0, 1],
                  }[event.key];
                  if (!movement) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const item = placement.project.airTerminals.find(
                    (terminal) => terminal.id === placement.terminalId,
                  )!;
                  placement.onMove({
                    x: item.position.x + movement[0] * snap.stepM,
                    y: item.position.y + movement[1] * snap.stepM,
                  });
                }
              : undefined
        }
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        onPointerDownCapture={
          placement
            ? (event) => {
                event.stopPropagation();
                if (event.button !== 0) return;
                placing.current = true;
                svg.current?.setPointerCapture(event.pointerId);
                placement.onMove(world(event.clientX, event.clientY));
              }
            : configuration
              ? (event) => {
                  if (event.button !== 0) return;
                  if (
                    editingFlexible &&
                    (event.target as Element).closest("[data-duct-edit]")
                  )
                    return;
                  draggedClick.current = false;
                  if (captures(event.target)) {
                    event.stopPropagation();
                    const hit = (event.target as Element).closest(
                      "[data-device-id],[data-point-id]",
                    );
                    const id =
                      hit?.getAttribute("data-device-id") ??
                      hit?.getAttribute("data-point-id");
                    if (configuration.dragDevices && id)
                      beginDeviceDrag(event, id);
                  }
                }
              : undefined
        }
        onClickCapture={
          configuration
            ? (event) => {
                if (event.button !== 0) return;
                // Scelta delle stanze del percorso: il clic sulla stanza è già
                // stato usato dal suo gestore, non deve aprire altro.
                if (
                  routePickPlenum &&
                  (event.target as Element).closest("[data-room-id]")
                ) {
                  event.stopPropagation();
                  return;
                }
                if (
                  editingFlexible &&
                  (event.target as Element).closest("[data-duct-edit]")
                )
                  return;
                if (pencilCasingClick.current) {
                  pencilCasingClick.current = false;
                  event.stopPropagation();
                  return;
                }
                if (draggedClick.current) {
                  draggedClick.current = false;
                  event.stopPropagation();
                  return;
                }
                const hit = (event.target as Element).closest(
                  "[data-device-id],[data-point-id]",
                );
                const deviceId = hit?.getAttribute("data-device-id") ?? undefined;
                const draftId = hit?.getAttribute("data-point-id") ?? undefined;
                firstDeviceClick.current = event.detail === 1 && !configuration.captureAll && tool === "select" && (deviceId || draftId) && captures(event.target)
                  ? { deviceId, draftId, x: event.clientX, y: event.clientY, point: world(event.clientX, event.clientY), time: event.timeStamp }
                  : null;
                if (!captures(event.target)) {
                  if (tool === "select")
                    configuration.onPick(
                      world(event.clientX, event.clientY),
                      undefined,
                      undefined,
                      event.detail === 2,
                    );
                  return;
                }
                event.stopPropagation();
                configuration.onPick(
                  world(event.clientX, event.clientY),
                  deviceId,
                  draftId,
                  event.detail === 2,
                );
              }
            : undefined
        }
        onPointerDown={onDown}
        onPointerMove={
          placement
            ? (event) => {
                if (placing.current)
                  placement.onMove(world(event.clientX, event.clientY));
              }
            : configuration
              ? (event) => {
                  if (
                    drag.current ||
                    (configuration.allowDrawing && !configuration.captureAll)
                  )
                    onMove(event);
                  configuration.onHover?.(world(event.clientX, event.clientY));
                }
              : onMove
        }
        onPointerLeave={() => configuration?.onHover?.(null)}
        onPointerUp={
          placement
            ? (event) => {
                placing.current = false;
                if (svg.current?.hasPointerCapture(event.pointerId))
                  svg.current.releasePointerCapture(event.pointerId);
              }
            : onUp
        }
        onPointerCancel={() => {
          dropPendingMove();
          placing.current = false;
          drag.current = null;
          setDelta(null);
          setTerminalPose(null);
          setRunPreview([]);
        }}
        onContextMenu={(e) => e.preventDefault()}
        className={`pianta strumento-${tool}${canMove ? " strumento-muovi" : ""}${turnPlenum ? " strumento-gira-plenum" : ""}${busyImmediate ? " ricalcolo-percorsi" : ""}${transparent ? " vista-trasparente" : ""}`}
      >
        <defs>
          <pattern
            id={placement ? "placement-grid" : "grid"}
            width="0.5"
            height="0.5"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 0.5 0 L 0 0 0 0.5"
              className="griglia-pianta"
              strokeWidth={u * 0.6}
              fill="none"
            />
          </pattern>
          <pattern
            id="floor-wood"
            width="2.4"
            height="0.28"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M0 0H2.4 M0 0.14H2.4 M1.6 0V0.14 M0.5 0.14V0.28"
              className="trama-parquet"
              strokeWidth={u * 0.7}
              fill="none"
            />
          </pattern>
          <pattern
            id="floor-tile"
            width="0.6"
            height="0.6"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M0 0H0.6 M0 0V0.6"
              className="trama-piastrelle"
              strokeWidth={u * 0.8}
              fill="none"
            />
          </pattern>
          <pattern
            id="wall-hatch"
            width={u * 7}
            height={u * 7}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2={u * 7}
              className="trama-muro"
              strokeWidth={u * 1.1}
            />
          </pattern>
        </defs>
        <rect
          x={view.x - 100}
          y={view.y - 100}
          width={view.w + 200}
          height={view.h + 200}
          className="fondo-pianta"
        />
        {floor?.background && (
          <image
            href={floor.background.dataUrl}
            x={floor.background.origin.x}
            y={floor.background.origin.y}
            width={floor.background.widthPx * floor.background.metersPerPixel}
            height={floor.background.heightPx * floor.background.metersPerPixel}
            opacity={floor.background.opacity}
            pointerEvents="none"
          />
        )}
        {showGrid && (
          <rect
            x={view.x - 100}
            y={view.y - 100}
            width={view.w + 200}
            height={view.h + 200}
            fill={placement ? "url(#placement-grid)" : "url(#grid)"}
            pointerEvents="none"
          />
        )}
        {rooms.map((r) => (
          <g
            key={r.id}
            data-room-id={r.id}
            className={
              delta &&
              groupSelection.some((s) => s.kind === "room" && s.id === r.id)
                ? "trascinamento"
                : undefined
            }
            transform={
              delta &&
              groupSelection.some((s) => s.kind === "room" && s.id === r.id)
                ? `translate(${delta.x} ${delta.y})`
                : undefined
            }
            onPointerDown={(e) => {
              if (routePickPlenum && tool === "select") {
                e.stopPropagation();
                toggleRouteRoom(r.id);
                return;
              }
              if (tool === "select") {
                e.stopPropagation();
                const prior = useProjectStore.getState().selection;
                const group = !e.shiftKey && prior.some((s) => s.id === r.id);
                if (!group) select({ kind: "room", id: r.id }, e.shiftKey);
                if (
                  !e.shiftKey &&
                  canMove &&
                  (!configuration || configuration.dragRooms)
                ) {
                  svg.current?.setPointerCapture(e.pointerId);
                  drag.current = {
                    type: "group",
                    baseProject: project ?? null,
                    pointerId: e.pointerId,
                    anchor: world(e.clientX, e.clientY),
                    view,
                    delta: { x: 0, y: 0 },
                    selection: group ? prior : [{ kind: "room", id: r.id }],
                  };
                }
              }
            }}
          >
            <polygon
              points={polygonPoints(r.polygon)}
              className={
                selection.some((s) => s.id === r.id)
                  ? "stanza-pianta scelta"
                  : routeRooms.has(r.id)
                    ? "stanza-pianta percorso"
                    : routePickPlenum && routeMandatory(r.id)
                      ? "stanza-pianta percorso obbligatoria"
                      : "stanza-pianta"
              }
              data-tone={roomTone(r.name, r.usage)}
              strokeWidth={u * 1.5}
            />
            {floorPattern[roomTone(r.name, r.usage)] && (
              <polygon
                points={polygonPoints(r.polygon)}
                fill={`url(#${floorPattern[roomTone(r.name, r.usage)]})`}
                pointerEvents="none"
              />
            )}
            <text
              x={roomLabels.get(r.id)!.x}
              y={roomLabels.get(r.id)!.y - u * 15}
              fontSize={roomLabels.get(r.id)!.fontSize}
              textAnchor="middle"
              className="nome-stanza"
            >
              {r.name}
            </text>
            {(Math.max(...r.polygon.map((p) => p.x)) -
              Math.min(...r.polygon.map((p) => p.x))) /
              u >=
              180 && (
              <>
                <text
                  x={roomLabels.get(r.id)!.x}
                  y={roomLabels.get(r.id)!.y + u * 5}
                  fontSize={labelSize(12, 0.16)}
                  textAnchor="middle"
                  className="dato-stanza"
                >
                  {formatNumber(r.netAreaM2)} m²
                </text>
                <text
                  x={roomLabels.get(r.id)!.x}
                  y={roomLabels.get(r.id)!.y + u * 24}
                  fontSize={labelSize(12, 0.16)}
                  textAnchor="middle"
                  className="potenza-stanza"
                >
                  {formatNumber(r.designLoadW / 1000)} kW
                </text>
              </>
            )}
          </g>
        ))}
        {project &&
          rooms.flatMap((room) =>
            (room.ceilingBands ?? []).map((band) => (
              <g
                key={band.id}
                pointerEvents="none"
                data-testid="ceiling-band-2d"
              >
                <polygon
                  points={ceilingBandPolygon(project, room, band)
                    .map((p) => `${p.x},${p.y}`)
                    .join(" ")}
                  fill="#c9d9df"
                  fillOpacity={0.3}
                  stroke="#527987"
                  strokeWidth={u}
                  strokeDasharray={`${u * 5} ${u * 3}`}
                />
              </g>
            )),
          )}
        {walls.map((w) => {
          const endPoint = (end: WallEnd) =>
            delta &&
            drag.current?.type === "wall-end" &&
            drag.current.wallId === w.id &&
            drag.current.end === end
              ? add(w[end], delta)
              : previewPoint(w[end]);
          const a = endPoint("start"),
            b = endPoint("end"),
            chosen = selection.some((s) => s.id === w.id);
          const x = (a.x + b.x) / 2,
            y = (a.y + b.y) / 2;
          const measure = wallMeasures.get(w.id);
          let quota: { x: number; y: number; value: number } | null = null;
          if (showDimensions) {
            const members = w.curveId ? curveGroups.get(w.curveId) : undefined;
            if (members) {
              if (members[Math.floor(members.length / 2)].id === w.id)
                quota = {
                  x,
                  y: y - w.thickness / 2 - u * 30,
                  value: members.reduce(
                    (sum, wall) => sum + distance(wall.start, wall.end),
                    0,
                  ),
                };
            } else if (
              measure?.run &&
              measure.run.walls[0].id === w.id &&
              project &&
              // I divisori interni attraversano le stanze: la quota coprirebbe
              // etichette e apparecchi, quindi compare solo con il muro selezionato.
              (w.type !== "INTERNO" || chosen)
            ) {
              const from = previewPoint(measure.run.start),
                to = previewPoint(measure.run.end);
              // La quota sta sul lato esterno del muro: su un muro verticale
              // il testo orizzontale finirebbe sotto lo spessore del muro.
              const length = distance(from, to) || 1;
              let nx = -(to.y - from.y) / length,
                ny = (to.x - from.x) / length;
              const mx = (from.x + to.x) / 2,
                my = (from.y + to.y) / 2;
              if ((mx - planCenter.x) * nx + (my - planCenter.y) * ny < 0)
                [nx, ny] = [-nx, -ny];
              const offset =
                measure.thickness / 2 + u * 10 + Math.abs(nx) * u * 22;
              quota = {
                x: mx + nx * offset,
                y: my + ny * offset + (ny > 0 ? u * 9 : 0),
                value: measure.value,
              };
            }
          }
          // Il corpo si allunga solo verso la faccia del muro innestato: non
          // sbuca oltre una parete sottile e non cresce quando lo spessore sale.
          const capStart = wallJointExtensionM(w, walls, w.start),
            capEnd = wallJointExtensionM(w, walls, w.end);
          const axisLength = distance(a, b) || 1;
          const ux = (b.x - a.x) / axisLength,
            uy = (b.y - a.y) / axisLength;
          const a2 = { x: a.x - ux * capStart, y: a.y - uy * capStart };
          const b2 = { x: b.x + ux * capEnd, y: b.y + uy * capEnd };
          return (
            <g
              key={w.id}
              data-testid="wall"
              className={
                [
                  movingWall(w.id) ? "trascinamento" : "",
                  drag.current?.axis && dragging ? "asse-bloccato" : "",
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              onPointerDown={(e) => {
                if (tool !== "select") return;
                e.stopPropagation();
                if (w.curveId && !e.shiftKey) {
                  const members = curveGroups.get(w.curveId)!;
                  const selected = members.map((w) => ({
                    kind: "wall" as const,
                    id: w.id,
                  }));
                  useProjectStore.setState({ selection: selected });
                  if (members.some((w) => w.locked)) return;
                  if (!canMove) return;
                  svg.current?.setPointerCapture(e.pointerId);
                  drag.current = {
                    type: "group",
                    baseProject: project ?? null,
                    selection: selected,
                    wallId: w.id,
                    pointerId: e.pointerId,
                    anchor: world(e.clientX, e.clientY),
                    view,
                    delta: { x: 0, y: 0 },
                  };
                  return;
                }
                const prior = useProjectStore.getState().selection;
                const group =
                  !e.shiftKey &&
                  prior.length > 1 &&
                  prior.some((s) => s.id === w.id);
                if (!group) select({ kind: "wall", id: w.id }, e.shiftKey);
                if (w.locked) return;
                // Il muro si sposta da sé: non serve trascinare anche le stanze.
                if (!e.shiftKey && canMove) {
                  svg.current?.setPointerCapture(e.pointerId);
                  drag.current = {
                    type: group ? "group" : "wall",
                    baseProject: project ?? null,
                    selection: group ? prior : undefined,
                    wallId: w.id,
                    pointerId: e.pointerId,
                    anchor: world(e.clientX, e.clientY),
                    view,
                    delta: { x: 0, y: 0 },
                  };
                }
              }}
            >
              <line
                x1={a2.x}
                y1={a2.y}
                x2={b2.x}
                y2={b2.y}
                strokeWidth={Math.max(w.thickness, u * 7)}
                className="presa-muro"
              />
              <line
                x1={a2.x}
                y1={a2.y}
                x2={b2.x}
                y2={b2.y}
                strokeWidth={w.thickness}
                className={chosen ? "muro-pianta scelto" : "muro-pianta"}
              />
              <line
                x1={a2.x}
                y1={a2.y}
                x2={b2.x}
                y2={b2.y}
                strokeWidth={w.thickness}
                stroke="url(#wall-hatch)"
                strokeLinecap="butt"
                pointerEvents="none"
              />
              {movingWall(w.id) && (
                <line
                  x1={w.start.x}
                  y1={w.start.y}
                  x2={w.end.x}
                  y2={w.end.y}
                  className="traccia-fantasma"
                  strokeWidth={w.thickness}
                  pointerEvents="none"
                />
              )}
              {chosen &&
                [a, b].map((v, i) => (
                  <circle
                    key={i}
                    cx={v.x}
                    cy={v.y}
                    r={u * 6}
                    className={
                      w.curveId ? "estremo-muro" : "estremo-muro allungabile"
                    }
                    strokeWidth={u}
                    onPointerDown={(e) => {
                      if (tool !== "select" || w.locked || w.curveId) return;
                      e.stopPropagation();
                      svg.current?.setPointerCapture(e.pointerId);
                      drag.current = {
                        type: "wall-end",
                        end: i ? "end" : "start",
                        baseProject: project ?? null,
                        wallId: w.id,
                        pointerId: e.pointerId,
                        anchor: world(e.clientX, e.clientY),
                        view,
                        delta: { x: 0, y: 0 },
                      };
                    }}
                  >
                    <title>Trascina per allungare o accorciare il muro</title>
                  </circle>
                ))}
              {quota && (
                <text
                  x={quota.x}
                  y={quota.y}
                  textAnchor="middle"
                  fontSize={labelSize(11, 0.13)}
                  className="quota-pianta"
                >
                  {formatNumber(quota.value)} m
                </text>
              )}
            </g>
          );
        })}
        {project?.openings
          .filter((o) => o.floorId === activeFloorId)
          .map((opening) => {
            const wall = walls.find((w) => w.id === opening.wallId);
            if (!wall) return null;
            const a = previewPoint(wall.start),
              b = previewPoint(wall.end);
            const length = distance(a, b);
            if (length < 1e-7) return null;
            const x = a.x + ((b.x - a.x) / length) * opening.offsetM;
            const y = a.y + ((b.y - a.y) / length) * opening.offsetM;
            const width = Math.min(
              opening.widthM,
              Math.max(0, length - opening.offsetM),
            );
            return (
              <g
                key={opening.id}
                data-testid="opening-2d"
                transform={`translate(${x} ${y}) rotate(${(Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI})`}
                onPointerDown={(e) => {
                  if (tool !== "select") return;
                  e.stopPropagation();
                  select({ kind: "wall", id: wall.id });
                }}
              >
                <title>
                  {opening.type === "door" ? "Porta" : "Finestra"} ·{" "}
                  {formatNumber(opening.widthM)} ×{" "}
                  {formatNumber(opening.heightM)} m
                </title>
                <line
                  x1={0}
                  x2={width}
                  y1={0}
                  y2={0}
                  stroke="var(--carta)"
                  strokeWidth={wall.thickness + 0.012}
                />
                {opening.type === "window" ? (
                  <>
                    <rect
                      x={0}
                      y={-wall.thickness / 2}
                      width={width}
                      height={wall.thickness}
                      className="vetro-pianta"
                      strokeWidth={u * 1.2}
                    />
                    <line
                      x1={0}
                      x2={width}
                      y1={0}
                      y2={0}
                      className="vetro-pianta-asse"
                      strokeWidth={u * 1.2}
                    />
                  </>
                ) : (
                  <g
                    transform={`translate(${opening.hinge === "end" ? width : 0} 0) scale(${opening.hinge === "end" ? -1 : 1} ${opening.swing === "left" ? -1 : 1})`}
                  >
                    <path
                      d={`M 0 0 L ${width} 0 A ${width} ${width} 0 0 1 0 ${width} Z`}
                      className="battente-pianta"
                      strokeWidth={u}
                    />
                    <line
                      x1={0}
                      x2={0}
                      y1={0}
                      y2={width}
                      stroke="#5f7064"
                      strokeWidth={u * 2.2}
                      strokeLinecap="round"
                    />
                  </g>
                )}
              </g>
            );
          })}
        {project && (
          <DrywallLayer
            project={project}
            floorId={activeFloorId}
            width={u}
            enabled={tool === "select"}
            onSelect={(selection) => {
              if (tool === "select") select(selection);
            }}
          />
        )}
        {viewProject?.ducts
          ?.filter((d) =>
            viewProject!.plenums.some(
              (pl) => pl.id === d.plenumId && pl.floorId === activeFloorId,
            ),
          )
          .map((d) => {
            const line = ductLines.get(d.id);
            if (!line) return null;
            return (
              <polyline
                key={d.id}
                className="percorso-pianta"
                points={polygonPoints(line.points)}
                fill="none"
                stroke={!line.valid ? "var(--rosso)" : "#2589ac"}
                strokeWidth={Math.max(
                  u * 2.5,
                  (d.diameterMm ?? d.widthMm ?? 50) / 1000,
                )}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.4}
                pointerEvents="none"
              >
                <title>
                  {codes.get(d.id)} ·{" "}
                  {d.terminalId ? codes.get(d.terminalId) : "Macchina → plenum"}
                </title>
              </polyline>
            );
          })}
        {configuration?.backgroundOverlay}
        {draggedBody && (
          <g
            data-testid="traccia-trascinamento"
            className="traccia-fantasma"
            transform={`translate(${draggedBody.body.position.x} ${draggedBody.body.position.y}) rotate(${(draggedBody.body.rotation * 180) / Math.PI})`}
            pointerEvents="none"
          >
            {draggedBody.circle ? (
              <circle r={draggedBody.widthMm / 2000} strokeWidth={u * 1.5} />
            ) : draggedBody.profile?.length ? (
              <polygon
                points={draggedBody.profile
                  .map((point) => `${point.x},${point.y}`)
                  .join(" ")}
                strokeWidth={u * 1.5}
              />
            ) : (
              <rect
                x={-draggedBody.widthMm / 2000}
                y={-draggedBody.depthMm / 2000}
                width={draggedBody.widthMm / 1000}
                height={draggedBody.depthMm / 1000}
                strokeWidth={u * 1.5}
              />
            )}
          </g>
        )}
        {viewProject?.radiators
          .filter((d) => d.floorId === activeFloorId)
          .map((d) => {
            const pos = previewDevice(d);
            return (
              <g
                key={d.id}
                data-testid="radiator-2d"
                data-device-id={d.id}
                className={movingDevice(d) ? "trascinamento" : undefined}
                role={configuration ? "button" : undefined}
                tabIndex={configuration ? 0 : undefined}
                aria-label={
                  configuration ? `Radiatore ${codes.get(d.id)}` : undefined
                }
                onKeyDown={(event) => {
                  if (
                    configuration &&
                    (event.key === "Enter" || event.key === " ")
                  ) {
                    event.preventDefault();
                    configuration.onPick(d.position, d.id, undefined, true);
                  }
                }}
                transform={`translate(${pos.x} ${pos.y}) rotate(${(d.rotation * 180) / Math.PI})`}
                onPointerDown={(e) => beginDeviceDrag(e, d.id)}
              >
                <rect
                  x={-d.widthMm / 2000}
                  y={-d.depthMm / 2000}
                  width={d.widthMm / 1000}
                  height={d.depthMm / 1000}
                  strokeWidth={u * 1.5}
                  className={
                    selection.some((s) => s.id === d.id)
                      ? "radiatore-pianta scelto"
                      : "radiatore-pianta"
                  }
                />
                <text
                  x={0}
                  y={d.depthMm / 2000 + u * 13}
                  textAnchor="middle"
                  transform={
                    configuration
                      ? `rotate(${(-d.rotation * 180) / Math.PI} 0 ${d.depthMm / 2000 + u * 13})`
                      : readableLabel(
                          d.rotation,
                          d.depthMm / 2000 + u * 13 - u * 4.5,
                        )
                  }
                  fontSize={labelSize(11, 0.13)}
                  className="quota-pianta"
                >
                  {codes.get(d.id)}
                </text>
              </g>
            );
          })}
        {/* Travi e pilastri sotto i corpi: un plenum che passa sotto una falsa
            trave deve restare cliccabile. */}
        {project?.pillars
          ?.filter((o) => o.floorId === activeFloorId)
          .map(plenumOutline)}
        {viewProject?.plenums
          .filter(
            (plenum) =>
              plenum.floorId === activeFloorId &&
              attachedPlenumIds.has(plenum.id),
          )
          .map(plenumOutline)}
        {viewProject?.airTerminals
          .filter((t) => t.floorId === activeFloorId)
          .map((t) => {
            const runPose = runPreview.find((item) => item.id === t.id);
            const pos = runPose?.position ?? previewDevice(t),
              faceWidth =
                t.mounting === "wall" && t.wallVertical
                  ? t.heightMm
                  : airTerminalFaceWidthMm(t),
              faceDepth =
                t.mounting === "ceiling" ? t.heightMm : (t.depthMm ?? 0),
              code = codes.get(t.id);
            return (
              <g
                key={t.id}
                data-testid={`terminal-${t.use}`}
                data-device-id={t.id}
                className={movingDevice(t) ? "trascinamento" : undefined}
                role={configuration ? "button" : undefined}
                aria-label={
                  configuration
                    ? `Bocchetta ${t.family} ${code}${needsTerminalReconfiguration(t) ? " · Da configurare" : !t.systemId ? " · Da collegare" : ""}`
                    : undefined
                }
                tabIndex={configuration ? 0 : undefined}
                onKeyDown={(event) => {
                  if (
                    configuration &&
                    (event.key === "Enter" || event.key === " ")
                  ) {
                    event.preventDefault();
                    configuration.onPick(t.position, t.id, undefined, true);
                  }
                }}
                transform={`translate(${pos.x} ${pos.y}) rotate(${((runPose?.rotation ?? (drag.current?.deviceId === t.id && terminalPose ? terminalPose.rotation : t.rotation)) * 180) / Math.PI})`}
                onPointerDown={(e) => beginDeviceDrag(e, t.id)}
              >
                {t.shape === "circle" && t.mounting === "ceiling" ? (
                  <circle
                    r={faceWidth / 2000}
                    className={`terminale-pianta ${t.use} ${selection.some((s) => s.id === t.id) ? "scelto" : ""}`}
                    strokeWidth={u * 1.5}
                  />
                ) : (
                  <rect
                    x={-faceWidth / 2000}
                    y={-faceDepth / 2000}
                    width={faceWidth / 1000}
                    height={Math.max(faceDepth / 1000, u * 3)}
                    className={`terminale-pianta ${t.use} ${selection.some((s) => s.id === t.id) ? "scelto" : ""}`}
                    strokeWidth={u * 1.5}
                  />
                )}
                <text
                  x={0}
                  y={faceDepth / 2000 + u * 14}
                  transform={
                    configuration
                      ? `rotate(${(-t.rotation * 180) / Math.PI} 0 ${faceDepth / 2000 + u * 14})`
                      : readableLabel(
                          t.rotation,
                          faceDepth / 2000 + u * 14 - u * 4.5,
                        )
                  }
                  textAnchor="middle"
                  fontSize={labelSize(11, 0.13)}
                  className="quota-pianta"
                >
                  {code}
                  {needsTerminalReconfiguration(t)
                    ? " · Da configurare"
                    : !t.systemId
                      ? " · Da collegare"
                      : ""}
                </text>
                {(() => {
                  // Macchina cambiata: le bocchette non coprono più la sua portata.
                  if (!t.systemId) return null;
                  const balance = terminalAirflowBalance(
                    project!,
                    t.systemId,
                    t.use,
                  );
                  const alert = terminalUpdateAlert(balance.remaining);
                  if (!alert) return null;
                  return (
                    <circle
                      data-testid="terminal-needs-update"
                      cx={faceWidth / 2000}
                      cy={-faceDepth / 2000}
                      r={u * 5}
                      fill="#e8890c"
                      stroke="#fff"
                      strokeWidth={u}
                    >
                      <title>{alert}</title>
                    </circle>
                  );
                })()}
              </g>
            );
          })}
        {viewProject?.hvacSystems
          .filter((system) => !system.fanCoilId)
          .flatMap((system) => system.indoorUnits.map((d) => ({ d, system })))
          .filter(({ d }) => d.floorId === activeFloorId)
          .map(({ d, system }) => {
            const pos = previewDevice(d);
            const roundCassette =
              system.type === "split" &&
              splitIndoorAtVersion(d.productId, d.catalogVersion)?.shape ===
                "round";
            return (
              <g
                key={d.id}
                data-testid={system.type === "vrv" ? "vrv-2d" : "split-2d"}
                data-device-id={d.id}
                className={movingDevice(d) ? "trascinamento" : undefined}
                role={configuration ? "button" : undefined}
                aria-label={
                  configuration ? `Macchina ${codes.get(d.id)}` : undefined
                }
                tabIndex={configuration ? 0 : undefined}
                onKeyDown={(event) => {
                  if (
                    configuration &&
                    (event.key === "Enter" || event.key === " ")
                  ) {
                    event.preventDefault();
                    configuration.onPick(d.position, d.id, undefined, true);
                  }
                }}
                transform={`translate(${pos.x} ${pos.y}) rotate(${(d.rotation * 180) / Math.PI})`}
                onPointerDown={(e) => beginDeviceDrag(e, d.id)}
              >
                {roundCassette ? (
                  <circle
                    data-testid="split-cassette-circle"
                    cx={0}
                    cy={0}
                    r={d.widthMm / 2000}
                    fill={
                      selection.some((s) => s.id === d.id)
                        ? "#b3ddef"
                        : "var(--tinta-tenue)"
                    }
                    stroke="var(--tinta)"
                    strokeWidth={
                      selection.some((s) => s.id === d.id) ? u * 3 : u * 1.5
                    }
                  />
                ) : (
                  <rect
                    x={-d.widthMm / 2000}
                    y={-d.depthMm / 2000}
                    width={d.widthMm / 1000}
                    height={d.depthMm / 1000}
                    rx={0.025}
                    strokeWidth={
                      selection.some((s) => s.id === d.id) ? u * 3 : u * 1.5
                    }
                    fill={
                      selection.some((s) => s.id === d.id)
                        ? "#b3ddef"
                        : "#ffffff"
                    }
                    stroke={
                      selection.some((s) => s.id === d.id)
                        ? "var(--tinta)"
                        : "#365aa8"
                    }
                  />
                )}
                {roundCassette ? (
                  <circle
                    cx={0}
                    cy={0}
                    r={(d.widthMm * 0.36) / 1000}
                    fill="none"
                    stroke="var(--tinta)"
                    strokeWidth={u}
                    pointerEvents="none"
                  />
                ) : (
                  <>
                    <line
                      x1={-d.widthMm / 2000 + 0.04}
                      x2={d.widthMm / 2000 - 0.04}
                      y1={d.depthMm / 2000 - 0.035}
                      y2={d.depthMm / 2000 - 0.035}
                      stroke="#00aeef"
                      strokeWidth={u}
                    />
                    {/* Fronte della macchina: a 180° deve essere visibile il cambio di lato. */}
                    <path
                      d={`M 0 ${d.depthMm / 2000 - 0.015} L ${-u * 7} ${d.depthMm / 2000 - 0.075} L ${u * 7} ${d.depthMm / 2000 - 0.075} Z`}
                      fill="#00aeef"
                      pointerEvents="none"
                    />
                  </>
                )}
                <text
                  x={0}
                  y={d.depthMm / 2000 + u * 13}
                  transform={
                    configuration
                      ? `rotate(${(-d.rotation * 180) / Math.PI} 0 ${d.depthMm / 2000 + u * 13})`
                      : readableLabel(
                          d.rotation,
                          d.depthMm / 2000 + u * 13 - u * 4.5,
                        )
                  }
                  textAnchor="middle"
                  fontSize={labelSize(11, 0.13)}
                  className="quota-pianta"
                >
                  {codes.get(d.id)}
                </text>
              </g>
            );
          })}
        {viewProject?.fanCoils
          ?.filter((u) => u.floorId === activeFloorId)
          .map((unit) => {
            const pos = previewDevice(unit),
              depth = fanCoilPlanDepthMm(unit);
            return (
              <g
                key={unit.id}
                data-testid="fan-coil-2d"
                data-device-id={unit.id}
                className={movingDevice(unit) ? "trascinamento" : undefined}
                role={configuration ? "button" : undefined}
                tabIndex={configuration ? 0 : undefined}
                aria-label={
                  configuration
                    ? `Ventilconvettore ${codes.get(unit.id)}`
                    : undefined
                }
                onKeyDown={(event) => {
                  if (
                    configuration &&
                    (event.key === "Enter" || event.key === " ")
                  ) {
                    event.preventDefault();
                    configuration.onPick(unit.position, unit.id, undefined, true);
                  }
                }}
                transform={`translate(${pos.x} ${pos.y}) rotate(${(unit.rotation * 180) / Math.PI})`}
                onPointerDown={(e) => beginDeviceDrag(e, unit.id)}
              >
                <rect
                  x={-unit.widthMm / 2000}
                  y={-depth / 2000}
                  width={unit.widthMm / 1000}
                  height={depth / 1000}
                  fill={
                    selection.some((s) => s.id === unit.id)
                      ? "#b3ddef"
                      : "var(--tinta-tenue)"
                  }
                  stroke="var(--tinta)"
                  strokeWidth={
                    selection.some((s) => s.id === unit.id) ? u * 3 : u * 1.5
                  }
                />
                <text
                  textAnchor="middle"
                  className="quota-pianta"
                  fontSize={labelSize(11, 0.13)}
                  y={depth / 2000 + u * 13}
                  transform={
                    configuration
                      ? `rotate(${(-unit.rotation * 180) / Math.PI} 0 ${depth / 2000 + u * 13})`
                      : readableLabel(
                          unit.rotation,
                          depth / 2000 + u * 13 - u * 4.5,
                        )
                  }
                >
                  {codes.get(unit.id)}
                </text>
              </g>
            );
          })}
        {viewProject?.wallControls
          ?.filter((u) => u.floorId === activeFloorId)
          .map((unit) => {
            const pos = previewDevice(unit);
            return (
              <g
                key={unit.id}
                data-testid="wall-control-2d"
                data-device-id={unit.id}
                className={movingDevice(unit) ? "trascinamento" : undefined}
                role={configuration ? "button" : undefined}
                tabIndex={configuration ? 0 : undefined}
                aria-label={
                  configuration
                    ? `Comando a parete ${unit.name || ""}`.trim()
                    : undefined
                }
                onKeyDown={(event) => {
                  if (
                    configuration &&
                    (event.key === "Enter" || event.key === " ")
                  ) {
                    event.preventDefault();
                    configuration.onPick(unit.position, unit.id, undefined, true);
                  }
                }}
                transform={`translate(${pos.x} ${pos.y}) rotate(${(unit.rotation * 180) / Math.PI})`}
                onPointerDown={(e) => beginDeviceDrag(e, unit.id)}
              >
                <rect
                  x={-unit.widthMm / 2000}
                  y={-unit.depthMm / 2000}
                  width={unit.widthMm / 1000}
                  height={unit.depthMm / 1000}
                  fill={
                    selection.some((s) => s.id === unit.id)
                      ? "#b3ddef"
                      : "var(--tinta-tenue)"
                  }
                  stroke="var(--tinta)"
                  strokeWidth={
                    selection.some((s) => s.id === unit.id) ? u * 3 : u * 1.5
                  }
                />
                <text
                  textAnchor="middle"
                  className="quota-pianta"
                  fontSize={labelSize(11, 0.13)}
                  y={unit.depthMm / 2000 + u * 13}
                  transform={
                    configuration
                      ? `rotate(${(-unit.rotation * 180) / Math.PI} 0 ${unit.depthMm / 2000 + u * 13})`
                      : readableLabel(
                          unit.rotation,
                          unit.depthMm / 2000 + u * 13 - u * 4.5,
                        )
                  }
                >
                  {unit.name || `${unit.setpointC.toFixed(1)}°`}
                </text>
              </g>
            );
          })}
        {viewProject?.hydronicSystems
          ?.filter((s) => s.outdoorUnit.floorId === activeFloorId)
          .map((system) => {
            const unit = system.outdoorUnit;
            const pos = previewDevice({ ...unit, roomId: "", wallId: null });
            return (
              <g key={system.id}>
                {system.fanCoilIds.map((id) => (
                  <polyline
                    key={id}
                    className="percorso-pianta"
                    points={hydronicPipeRoute(project!, system, id)
                      .map((p) => `${p.x},${p.y}`)
                      .join(" ")}
                    fill="none"
                    stroke="#a87357"
                    strokeWidth={u * 1.5}
                    strokeDasharray={`${u * 5} ${u * 3}`}
                    opacity={0.55}
                    pointerEvents="none"
                  />
                ))}
                <g
                  data-testid="heat-pump-2d"
                  data-device-id={unit.id}
                  className={
                    movingDevice({ ...unit, roomId: "", wallId: null })
                      ? "trascinamento"
                      : undefined
                  }
                  role={configuration ? "button" : undefined}
                  tabIndex={configuration ? 0 : undefined}
                  aria-label={
                    configuration
                      ? `Pompa di calore ${codes.get(unit.id)}`
                      : undefined
                  }
                  onKeyDown={(event) => {
                    if (
                      configuration &&
                      (event.key === "Enter" || event.key === " ")
                    ) {
                      event.preventDefault();
                      configuration.onPick(unit.position, unit.id, undefined, true);
                    }
                  }}
                  transform={`translate(${pos.x} ${pos.y}) rotate(${(unit.rotation * 180) / Math.PI})`}
                  onPointerDown={(e) => beginDeviceDrag(e, unit.id)}
                >
                  <rect
                    x={-unit.widthMm / 2000}
                    y={-unit.depthMm / 2000}
                    width={unit.widthMm / 1000}
                    height={unit.depthMm / 1000}
                    fill="#f1e9dc"
                    stroke={
                      selection.some((s) => s.id === unit.id)
                        ? "var(--tinta)"
                        : "#9b7858"
                    }
                    strokeWidth={u * 1.5}
                  />
                  <path
                    d={`M ${-unit.widthMm / 3000} ${unit.depthMm / 2000} h ${unit.widthMm / 1500}`}
                    stroke="#374047"
                    strokeWidth={u * 4}
                    pointerEvents="none"
                  />
                  <text
                    textAnchor="middle"
                    className="quota-pianta"
                    fontSize={labelSize(11, 0.13)}
                    y={unit.depthMm / 2000 + u * 13}
                    transform={
                      configuration
                        ? `rotate(${(-unit.rotation * 180) / Math.PI} 0 ${unit.depthMm / 2000 + u * 13})`
                        : readableLabel(
                            unit.rotation,
                            unit.depthMm / 2000 + u * 13 - u * 4.5,
                          )
                    }
                  >
                    {codes.get(unit.id)} · esterna
                  </text>
                </g>
              </g>
            );
          })}
        {viewProject?.hvacSystems
          .filter((system) => system.outdoorUnit?.floorId === activeFloorId)
          .map((system) => {
            const unit = system.outdoorUnit!;
            const pos = previewDevice({ ...unit, roomId: "", wallId: null });
            return (
              <g key={system.id}>
                {system.indoorUnits.map((indoor) => {
                  const route = refrigerantRoute(project!, system, indoor.id);
                  return route.length > 1 ? (
                    <polyline
                      key={indoor.id}
                      className="percorso-pianta"
                      points={route
                        .map((point) => `${point.x},${point.y}`)
                        .join(" ")}
                      fill="none"
                      stroke="#7f9da0"
                      strokeWidth={u * 1.5}
                      strokeDasharray={`${u * 5} ${u * 3}`}
                      opacity={0.55}
                      pointerEvents="none"
                    />
                  ) : null;
                })}
                <g
                  data-testid="air-outdoor-2d"
                  data-device-id={unit.id}
                  className={
                    movingDevice({ ...unit, roomId: "", wallId: null })
                      ? "trascinamento"
                      : undefined
                  }
                  role={configuration ? "button" : undefined}
                  tabIndex={configuration ? 0 : undefined}
                  aria-label={
                    configuration
                      ? `Unità esterna ${codes.get(unit.id)}`
                      : undefined
                  }
                  onKeyDown={(event) => {
                    if (
                      configuration &&
                      (event.key === "Enter" || event.key === " ")
                    ) {
                      event.preventDefault();
                      configuration.onPick(unit.position, unit.id, undefined, true);
                    }
                  }}
                  transform={`translate(${pos.x} ${pos.y}) rotate(${(unit.rotation * 180) / Math.PI})`}
                  onPointerDown={(e) => beginDeviceDrag(e, unit.id)}
                >
                  <rect
                    x={-unit.widthMm / 2000}
                    y={-unit.depthMm / 2000}
                    width={unit.widthMm / 1000}
                    height={unit.depthMm / 1000}
                    fill="#eef4f2"
                    stroke={
                      selection.some((s) => s.id === unit.id)
                        ? "var(--tinta)"
                        : "#4f7f83"
                    }
                    strokeWidth={u * 1.5}
                  />
                  <circle
                    cx={-unit.widthMm / 5000}
                    cy={0}
                    r={unit.depthMm / 3500}
                    fill="none"
                    stroke="#374047"
                    strokeWidth={u * 1.5}
                    pointerEvents="none"
                  />
                  <text
                    textAnchor="middle"
                    className="quota-pianta"
                    fontSize={labelSize(11, 0.13)}
                    y={unit.depthMm / 2000 + u * 13}
                    transform={
                      configuration
                        ? `rotate(${(-unit.rotation * 180) / Math.PI} 0 ${unit.depthMm / 2000 + u * 13})`
                        : readableLabel(
                            unit.rotation,
                            unit.depthMm / 2000 + u * 13 - u * 4.5,
                          )
                    }
                  >
                    {codes.get(unit.id)} · esterna
                  </text>
                </g>
              </g>
            );
          })}
        {(viewProject?.plenums ?? [])
          .filter(
            (plenum) =>
              plenum.floorId === activeFloorId &&
              !attachedPlenumIds.has(plenum.id),
          )
          .map(plenumOutline)}
        {/* Portate macchina in overlay: dopo plenums e corpi, mai sotto le rect. */}
        {project &&
          airflowCarriers.map((carrier) => {
            const pos = previewDevice(carrier.item);
            return (
              <g
                key={carrier.id}
                data-testid="machine-airflow-overlay"
                pointerEvents="none"
                transform={`translate(${pos.x} ${pos.y}) rotate(${(carrier.item.rotation * 180) / Math.PI})`}
              >
                <MachineAirflowText
                  project={project}
                  systemId={carrier.systemId}
                  rotation={carrier.item.rotation}
                  fontSize={labelSize(10, 0.12)}
                  boxWidthMm={carrier.widthMm}
                  boxDepthMm={carrier.depthMm}
                  metersPerPixel={u}
                  lift={airflowLifts.get(carrier.id) ?? 0}
                  detailed={airflowDetailed(
                    u,
                    selection.some((s) => s.id === carrier.id),
                  )}
                />
              </g>
            );
          })}
        {curvePreview.length > 0 && (
          <polyline
            data-testid="curve-preview"
            points={curvePreview.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            className="tratto-provvisorio"
            strokeWidth={u * 2}
            strokeDasharray={`${u * 5} ${u * 4}`}
            pointerEvents="none"
          />
        )}
        {outline && (
          <polyline
            data-testid="drywall-preview"
            points={[...outline, ...(cursor ? [cursor.point] : [])]
              .map((point) => `${point.x},${point.y}`)
              .join(" ")}
            fill="none"
            className="tratto-provvisorio"
            strokeWidth={u * 2}
            strokeDasharray={`${u * 5} ${u * 4}`}
            pointerEvents="none"
          />
        )}
        {anchor && cursor && !curveEnd && (
          <>
            {drawKind === "wall" && (
              <line
                data-testid="wall-preview"
                x1={anchor.x}
                y1={anchor.y}
                x2={cursor.point.x}
                y2={cursor.point.y}
                className="tratto-provvisorio"
                strokeWidth={draftThickness ?? 0.1}
                opacity={0.22}
                pointerEvents="none"
              />
            )}
            <line
              x1={anchor.x}
              y1={anchor.y}
              x2={cursor.point.x}
              y2={cursor.point.y}
              className={`tratto-provvisorio${wallDirection ? " asse-bloccato" : ""}`}
              strokeWidth={u * (wallDirection ? 3 : 2)}
              strokeDasharray={`${u * 5} ${u * 4}`}
              pointerEvents="none"
            />
            <text
              x={(anchor.x + cursor.point.x) / 2}
              y={(anchor.y + cursor.point.y) / 2 - u * 14}
              textAnchor="middle"
              fontSize={labelSize(13, 0.16)}
              className="quota-pianta"
            >
              {formatNumber(distance(anchor, cursor.point))} m
              {drawKind === "wall" && draftThickness
                ? ` · sp. ${formatNumber(draftThickness)} m`
                : ""}
            </text>
          </>
        )}
        {cursor && tool !== "select" && (
          <circle
            cx={cursor.point.x}
            cy={cursor.point.y}
            r={u * 5}
            className="punto-snap"
            strokeWidth={u * 1.5}
            pointerEvents="none"
          />
        )}
        {chainStart && (
          <circle
            cx={chainStart.x}
            cy={chainStart.y}
            r={u * 7}
            className="punto-inizio"
            strokeWidth={u * 2}
            pointerEvents="none"
          />
        )}
        {measure && (
          <g pointerEvents="none">
            <line
              x1={measure[0].x}
              y1={measure[0].y}
              x2={measure[1].x}
              y2={measure[1].y}
              className="tratto-provvisorio"
              strokeWidth={u * 2}
            />
            <text
              x={(measure[0].x + measure[1].x) / 2}
              y={(measure[0].y + measure[1].y) / 2 - u * 14}
              fontSize={labelSize(14, 0.18)}
              textAnchor="middle"
              className="quota-pianta"
            >
              {formatNumber(distance(...measure))} m
            </text>
          </g>
        )}
        {project &&
          pendingConnections(project)
            .filter((line) => line.floorId === activeFloorId)
            .map((line) => (
              <polyline
                key={line.id}
                data-testid="pending-connection"
                className="percorso-pianta"
                points={line.points.map((p) => `${p.x},${p.y}`).join(" ")}
                fill="none"
                stroke="var(--ambra)"
                strokeWidth={u * 2}
                strokeDasharray={`${u * 5} ${u * 4}`}
                pointerEvents="none"
              />
            ))}
        {[
          ...(viewProject?.ductedDrafts ?? []),
          ...(viewProject?.equipmentDrafts ?? []).map((item) => ({
            ...item,
            kind: item.type,
            use: "supply" as const,
            installationId: null,
          })),
          ...(viewProject?.heatPumpDrafts ?? []).map((item) => ({
            ...item,
            kind: "heatPump" as const,
            use: "supply" as const,
            installationId: null,
          })),
        ]
          .filter((item) => item.floorId === activeFloorId)
          .map((item, index) => (
            <g
              key={item.id}
              transform={
                drag.current?.deviceId === item.id && delta
                  ? `translate(${delta.x} ${delta.y})`
                  : undefined
              }
              data-point-id={item.id}
              data-testid={`draft-${item.kind}`}
              role="button"
              tabIndex={0}
              aria-label={
                item.kind === "radiator"
                  ? `Radiatore da configurare ${index + 1}`
                  : item.kind === "fanCoil"
                    ? `Ventilconvettore da configurare ${index + 1}`
                    : item.kind === "split"
                      ? `Split da configurare ${index + 1}`
                      : item.kind === "vrv"
                        ? `VRV/VRF da configurare ${index + 1}`
                        : item.kind === "heatPump"
                          ? `Pompa di calore da configurare ${index + 1}`
                          : item.kind === "machine"
                            ? `Macchina da configurare ${index + 1}`
                            : `Bocchetta da configurare ${index + 1}`
              }
              onClick={
                configuration
                  ? undefined
                  : () => select({ kind: "device", id: item.id })
              }
              onDoubleClick={
                configuration
                  ? undefined
                  : () =>
                      item.installationId &&
                      useProjectStore
                        .getState()
                        .openInstallationPlan(item.installationId)
              }
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                if (configuration)
                  configuration.onPick(item.position, undefined, item.id, true);
                else if (item.installationId)
                  useProjectStore
                    .getState()
                    .openInstallationPlan(item.installationId);
              }}
            >
              <path
                d={`M ${item.position.x - (item.kind !== "terminal" ? 0.4 : 0.25)} ${item.position.y - 0.4} h ${item.kind !== "terminal" ? 0.8 : 0.5} v 0.56 h ${item.kind !== "terminal" ? -0.8 : -0.5} Z`}
                fill="transparent"
                stroke="none"
                pointerEvents="all"
              />
              <rect
                x={item.position.x - (item.kind !== "terminal" ? 0.4 : 0.25)}
                y={item.position.y - 0.12}
                width={item.kind !== "terminal" ? 0.8 : 0.5}
                height={0.24}
                fill="var(--ambra-tenue)"
                stroke={
                  selection.some((s) => s.id === item.id)
                    ? "var(--tinta)"
                    : "var(--ambra)"
                }
                strokeWidth={
                  selection.some((s) => s.id === item.id) ? 3 * u : 1.5 * u
                }
                strokeDasharray={`${6 * u} ${4 * u}`}
              />
              <text
                x={item.position.x}
                y={item.position.y - 0.2}
                fontSize={labelSize(11, 0.13)}
                textAnchor="middle"
                fill="var(--ambra)"
                paintOrder="stroke"
                stroke="var(--carta)"
                strokeWidth={2 * u}
              >
                {item.kind === "radiator"
                  ? "Radiatore"
                  : item.kind === "fanCoil"
                    ? "Ventilconvettore"
                    : item.kind === "split"
                      ? "Split"
                      : item.kind === "vrv"
                        ? "VRV/VRF"
                        : item.kind === "heatPump"
                          ? "Pompa di calore"
                          : item.kind === "machine"
                            ? "Macchina"
                            : item.use === "supply"
                              ? "Mandata"
                              : "Ripresa"}{" "}
                · Da configurare
              </text>
            </g>
          ))}
        {configuration?.overlay}
        {editingFlexible &&
          project?.ducts
            ?.filter(
              (duct) =>
                duct.kind === "flexible" &&
                (viewProject?.ducts ?? []).some((item) => item.id === duct.id) &&
                (viewProject?.plenums ?? project.plenums).some(
                  (plenum) =>
                    plenum.id === duct.plenumId &&
                    plenum.floorId === activeFloorId,
                ),
            )
            .map((duct) => {
              const dragged =
                !!delta &&
                drag.current?.type === "duct-waypoint" &&
                drag.current.deviceId === duct.id;
              const points = dragged
                ? duct.waypoints.map((point, index) =>
                    drag.current?.waypointIndex === index
                      ? { ...point, ...add(point, delta) }
                      : point,
                  )
                : duct.waypoints;
              // Solo il flessibile in trascinamento si ricalcola: gli altri
              // arrivano dal percorso già calcolato per il progetto.
              let path = ductLines.get(duct.id);
              if (!path || dragged) {
                const raw = ductRoute(project, {
                  ...duct,
                  waypoints: points,
                });
                const curve = flexibleDuctCurve(
                  raw,
                  duct.diameterMm ?? 160,
                  duct.flexibleProductId,
                )?.curve;
                path = {
                  valid: !!curve,
                  points: curve
                    ? curve
                        .getSpacedPoints(
                          Math.max(16, Math.ceil(curve.getLength() * 12)),
                        )
                        .map((p) => ({ x: p.x, y: p.z }))
                    : raw,
                };
              }
              const selected = selectedDuct?.id === duct.id;
              return (
                <g key={duct.id} data-duct-edit="true">
                  <polyline
                    data-testid="editable-duct-2d"
                    data-duct-id={duct.id}
                    data-collision={
                      ductCollisions.has(duct.id) ? "true" : undefined
                    }
                    points={polygonPoints(path.points)}
                    fill="none"
                    stroke={
                      !path.valid || ductCollisions.has(duct.id)
                        ? "var(--rosso)"
                        : selected
                          ? "var(--tinta)"
                          : "#2589ac"
                    }
                    strokeWidth={Math.max(
                      2.5 * u,
                      (duct.diameterMm ?? 160) / 1000,
                    )}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    role="button"
                    tabIndex={0}
                    aria-label={`Flessibile ${codes.get(duct.id) ?? duct.id}`}
                    aria-pressed={selected}
                    onPointerDown={(event) => {
                      if (event.button === 0) {
                        event.stopPropagation();
                        select({ kind: "device", id: duct.id });
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        event.stopPropagation();
                        select({ kind: "device", id: duct.id });
                      }
                    }}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      if (!duct.locked)
                        addBend(duct.id, world(event.clientX, event.clientY));
                    }}
                  />
                  {selected &&
                    points.map((point, index) => (
                      <g
                        key={index}
                        data-testid="duct-waypoint-2d"
                        role="button"
                        tabIndex={0}
                        aria-label={`Curva ${index + 1}`}
                        aria-pressed={waypointIndex === index}
                        aria-disabled={duct.locked}
                        onPointerDown={(event) => {
                          if (event.button !== 0) return;
                          event.stopPropagation();
                          const hit = world(event.clientX, event.clientY);
                          const nearest = points.reduce(
                            (best, candidate, i) =>
                              distance(candidate, hit) <
                              distance(points[best], hit)
                                ? i
                                : best,
                            index,
                          );
                          setDuctWaypoint({ ductId: duct.id, index: nearest });
                          if (duct.locked) return;
                          svg.current?.setPointerCapture(event.pointerId);
                          drag.current = {
                            type: "duct-waypoint",
                            deviceId: duct.id,
                            waypointIndex: nearest,
                            pointerId: event.pointerId,
                            anchor: world(event.clientX, event.clientY),
                            view,
                            delta: { x: 0, y: 0 },
                          };
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") return;
                          event.stopPropagation();
                          setDuctWaypoint({ ductId: duct.id, index });
                          if (duct.locked) return;
                          if (
                            event.key === "Delete" ||
                            event.key === "Backspace"
                          ) {
                            event.preventDefault();
                            commit((current) =>
                              removeDuctWaypoint(current, duct.id, index),
                            );
                            setDuctWaypoint(null);
                          }
                          const movement = {
                            ArrowLeft: [-1, 0],
                            ArrowRight: [1, 0],
                            ArrowUp: [0, -1],
                            ArrowDown: [0, 1],
                          }[event.key];
                          if (movement) {
                            event.preventDefault();
                            const step =
                              snap.enabled && snap.grid ? snap.stepM : 0.1;
                            commit((current) =>
                              moveDuctWaypoint(current, duct.id, index, {
                                x: point.x + movement[0] * step,
                                y: point.y + movement[1] * step,
                              }),
                            );
                          }
                        }}
                      >
                        <circle
                          className="duct-waypoint-hit"
                          cx={point.x}
                          cy={point.y}
                          r={22 * u}
                          fill="transparent"
                        />
                        <circle
                          cx={point.x}
                          cy={point.y}
                          r={Math.max(8 * u, 0.055)}
                          fill={
                            waypointIndex === index
                              ? "var(--ambra)"
                              : "var(--carta)"
                          }
                          stroke="var(--tinta)"
                          strokeWidth={2 * u}
                        />
                        <title>{`Curva ${index + 1} · quota ${formatNumber(point.elevationM)} m`}</title>
                      </g>
                    ))}
                </g>
              );
            })}
      </svg>
      {editingFlexible && (
        <div
          className="strumenti-flessibili-2d"
          role="region"
          aria-label="Modifica grafica flessibili 2D"
        >
          <strong>
            {selectedDuct ? codes.get(selectedDuct.id) : "Flessibili"}
          </strong>
          <span>
            {selectedDuct
              ? "Trascina i punti · doppio clic sul tubo per aggiungere una curva"
              : "Seleziona un flessibile in pianta"}
          </span>
          <button
            className="bottone piccolo"
            disabled={!selectedDuct || selectedDuct.locked}
            onClick={() => selectedDuct && addBend(selectedDuct.id)}
          >
            Aggiungi curva
          </button>
          <button
            className="bottone piccolo"
            disabled={
              !selectedDuct ||
              selectedDuct.locked ||
              waypointIndex === undefined
            }
            onClick={removeBend}
            title="Rimuovi il punto selezionato (Canc)"
            aria-keyshortcuts="Delete Backspace"
          >
            Rimuovi curva
          </button>
          <button className="bottone piccolo tenue" onClick={onCloseFlexible}>
            Termina modifica
          </button>
          {ductWarning && (
            <span className="avviso-flessibile-2d" role="status">
              {ductWarning}
            </span>
          )}
        </div>
      )}
      {turnPlenum ? (
        <div className="indicazione-editor" role="status">
          Gira plenum: clicca il plenum da ribaltare di 180° · Esc per uscire
        </div>
      ) : (
        !!instructions &&
        (!editingFlexible || !!configuration?.instruction) && (
          <div className="indicazione-editor">{instructions}</div>
        )
      )}
      {calibrationDistance !== null && project && (
        <RecalibrationDialog
          key={`${project.id}-${activeFloorId}`}
          project={project}
          floorId={activeFloorId}
          measuredM={calibrationDistance}
          onClose={() => setCalibrationDistance(null)}
        />
      )}
      {drawing && (
        <label className="quota-esatta">
          {tool === "wall" && (
            <select
              aria-label="Elemento da disegnare"
              value={drawKindChoice}
              onChange={(e) =>
                setDrawKind(e.target.value as typeof drawKindChoice)
              }
            >
              <option value="wall">Muro</option>
              <option value="beam">Trave</option>
              <option value="beamCasing">Falsa trave</option>
              <option value="pillar">Pilastro</option>
              <option value="drywall">Finto pilastro</option>
            </select>
          )}
          {drawKind !== "wall" && (
            <input
              aria-label="Sezione (mm)"
              type="number"
              min={50}
              step={10}
              value={sectionMm}
              onChange={(e) => setSectionMm(Number(e.target.value))}
              title="Sezione in mm"
            />
          )}
          Lunghezza esatta (m)
          <input
            aria-label="Lunghezza esatta nuovo muro"
            ref={exactInput}
            value={exact}
            onChange={(e) => setExact(e.target.value)}
            placeholder="Libera"
            inputMode="decimal"
          />
          <small>
            Digita misura · Invio conferma
            <br />
            {wallDirection
              ? "Asse bloccato · stessa freccia sblocca"
              : "Frecce: blocca direzione"}
          </small>
        </label>
      )}
      <div className="zoom-editor">
        <button
          className="bottone piccolo"
          aria-label="Gira plenum di 180°"
          aria-pressed={turnPlenum}
          title="Gira plenum: premi qui, poi clicca il plenum da ribaltare di 180°"
          onClick={() => {
            setTurnPlenum((value) => !value);
            if (!turnPlenum) useProjectStore.getState().setTool("select");
          }}
        >
          <ArrowsClockwise />
        </button>
        <button
          className="bottone piccolo"
          aria-label="Riduci zoom"
          onClick={() => zoomByCenter(1.2)}
        >
          <Minus />
        </button>
        <button
          className="bottone piccolo"
          aria-label="Adatta planimetria"
          onClick={fit}
        >
          <ArrowsOut />
        </button>
        <button
          className="bottone piccolo"
          aria-label="Aumenta zoom"
          onClick={() => zoomByCenter(1 / 1.2)}
        >
          <Plus />
        </button>
      </div>
      <ScaleBar metersPerPixel={u} />
      <div className="stato-editor">
        Quote interne · Unità: metri
        {showGrid ? " · Griglia 50 cm" : " · Griglia nascosta"}
        {snap.enabled ? "" : " · Aggancio disattivato"}
        {terminalPose && ` · ${terminalPose.label}`}
        {cursor && tool !== "select" ? ` · Aggancio: ${cursor.kind}` : ""}
      </div>
    </div>
  );
}

/** Barra di scala: lunghezza tonda in metri che occupa tra 70 e 170 pixel. */
function ScaleBar({ metersPerPixel }: { metersPerPixel: number }) {
  const length = [
    0.1, 0.2, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 7.5, 10, 20, 30, 50, 100, 200,
  ].find(
    (meters) => meters / metersPerPixel >= 70,
  );
  if (!length || length / metersPerPixel > 170) return null;
  return (
    <div
      className="scala-pianta"
      style={{ width: length / metersPerPixel }}
      aria-hidden="true"
    >
      <span>{formatNumber(length)} m</span>
    </div>
  );
}
