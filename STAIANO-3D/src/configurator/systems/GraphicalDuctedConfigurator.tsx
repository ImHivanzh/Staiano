"use client";
import {
  addPlenumOnMachine,
  addTerminalPlenum,
  attachedPlenumPorts,
  connectPlenum,
  terminalPlenum,
} from "@/domain/ducted/attached-plenums";
import { ductedMachineForDevice } from "@/domain/ducted/machine";
import { missingMachinePlenums } from "@/domain/ducted/placement";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ductScenePaths, findDuctCollisions } from "@/domain/ducted/collisions";
import {
  Cursor,
  ArrowsOutCardinal,
  LinkSimple,
  DotsThree,
  ArrowClockwise,
  ArrowCounterClockwise,
  LinkBreak,
  Copy,
  Path as PathIcon,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import type { Point, Project, Room } from "@/schemas/project";
import type { Installation } from "@/domain/installations";
import {
  createInstallation,
  assignInstallationRooms,
} from "@/domain/installations";
import { Editor2D } from "../editor2d/Editor2D";
import { FullscreenDialog } from "../FullscreenDialog";
import { EquipmentIcon } from "../EquipmentIcon";
import { RoomAirTerminals } from "./RoomAirTerminals";
import { NotificationToast } from "../NotificationToast";
import { DuctedMachinePicker } from "./DuctedMachinePicker";
import { DuctPanel } from "./DuctPanel";
import { RadiatorPanel } from "./RadiatorPanel";
import { FanCoilPanel } from "./FanCoilPanel";
import { SplitPanel } from "./SplitPanel";
import { VrvPanel } from "./VrvPanel";
import { HydronicPanel } from "./HydronicPanel";
import {
  placeHeatPumpDraft,
  removeHydronicSystem,
} from "@/domain/hydronic/apply";
import { DeviceQuickPanel } from "../properties/DeviceQuickPanel";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import {
  useProjectStore,
  type PlanPlacementTool,
} from "@/stores/project-store";
import { useShallow } from "zustand/react/shallow";
import { pointInPolygon } from "@/domain/geometry/primitives";
import { indoorRoute } from "@/domain/geometry/indoor-route";
import { nearestFootprintEdge } from "@/domain/geometry/footprint";
import { connectionFootprintEdge } from "@/domain/geometry/footprint";
import { linearRunMembers } from "@/domain/air-terminals/linear-run";
import { ductRoute, createDuctFromEndpoints } from "@/domain/ducted/routes";
import { validateProject } from "@/domain/validation";
import { flexibleDuctCurve } from "@/domain/ducted/flexible-curve";
import {
  placeMachineOnPlan,
  configureMachineOnPlan,
  MACHINE_OUTSIDE_ROOM,
  connectTerminalOnPlan,
  moveDuctedDraft,
  placeDuctedDraft,
} from "@/domain/ducted/graphic-installation";
import { terminalAirflowBalance } from "@/domain/air-terminals/airflow-balance";
import { scenarioProject } from "@/domain/scenarios";
import {
  configurationBlock,
  connectedRoomIds,
  connectDraftOnPlan,
  connectHydronicOnPlan,
  hydronicTargets,
  hydronicRoomIds,
} from "@/domain/ducted/plan-connections";
import { connectionSelection } from "../viewer3d/connection-selection";
import { connectFanCoilAirOnPlan } from "@/domain/fan-coils/connect";
import {
  copyCategory,
  copyCategoryLabels,
  copyDeviceProperties,
} from "@/domain/copy-properties";
import {
  addWallControlAt,
  connectWallControlToSystem,
  resolveWallControlTarget,
} from "@/domain/wall-controls/apply";
import { removeSelection } from "@/domain/geometry/selection";
import { rotateDevice90 } from "@/domain/geometry/rotate-device";
import { movePlacedDevice } from "@/domain/geometry/move-device";
import { addTerminalCasing } from "@/domain/geometry/terminal-casing";
import { placeEquipmentDraft } from "@/domain/geometry/equipment-draft";
import { formatNumber } from "@/utils/format";
import { deviceCodes } from "@/services/export/device-codes";
import styles from "./GraphicalDuctedConfigurator.module.css";

/** Contorno del tratto di canale, largo quanto il canale in pianta. */
function ductSegmentPolygon(start: Point, end: Point, widthM: number) {
  const dx = end.x - start.x,
    dy = end.y - start.y,
    length = Math.hypot(dx, dy);
  if (length < 1e-6) return null;
  const half = widthM / 2,
    nx = (-dy / length) * half,
    ny = (dx / length) * half;
  return [
    `${start.x + nx},${start.y + ny}`,
    `${end.x + nx},${end.y + ny}`,
    `${end.x - nx},${end.y - ny}`,
    `${start.x - nx},${start.y - ny}`,
  ].join(" ");
}

/**
 * Problemi dei canali tra una bocchetta e una macchina, nel progetto dato.
 * OPT-RT-6: con `revision` (solo per il progetto corrente dello store) la
 * cache di validateProject firma sulla revision invece che sul contenuto.
 */
function ductProblems(
  saved: Project,
  terminalId: string,
  systemId: string,
  revision?: number,
) {
  const ductIds = (saved.ducts ?? [])
    .filter(
      (item) => item.terminalId === terminalId && item.systemId === systemId,
    )
    .map((item) => item.id);
  return {
    ductIds,
    problems: validateProject(saved, revision).filter(
      (check) =>
        check.status !== "valid" && ductIds.includes(check.entityId ?? ""),
    ),
  };
}

/** La macchina che sporge dalla stanza si inserisce solo se confermata. */
function confirmOutsideRoom<T>(place: (force: boolean) => T): T {
  try {
    return place(false);
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.message !== MACHINE_OUTSIDE_ROOM ||
      !window.confirm(
        "La macchina non entra per intero nella stanza. Inserirla comunque?",
      )
    )
      throw error;
    return place(true);
  }
}

export function GraphicalDuctedConfigurator({
  project,
  room,
  installation: requestedInstallation,
  mainPlan = false,
  drawingTools,
  configurationOnly = false,
  editFlexible = false,
  onCloseFlexible,
}: {
  project: Project;
  room: Room;
  installation?: Installation;
  mainPlan?: boolean;
  drawingTools?: ReactNode;
  configurationOnly?: boolean;
  editFlexible?: boolean;
  onCloseFlexible?: () => void;
}) {
  const {
    commit,
    commitRoutes,
    error,
    busyImmediate,
    undo,
    past,
    tool: drawingTool,
    selection: projectSelection,
  } = useProjectStore(
    useShallow((state) => ({
      commit: state.commit,
      commitRoutes: state.commitRoutes,
      error: state.error,
      // Il progresso del ricalcolo aggiorna solo la scheda d'attesa.
      busyImmediate: Boolean(state.busy?.immediate),
      undo: state.undo,
      past: state.past,
      tool: state.tool,
      selection: state.selection,
    })),
  );
  const activeInstallationId = useProjectStore(
    (state) => state.ductedInstallationId,
  );
  const installation = requestedInstallation ??
    project.installations.find(
      (item) => item.id === activeInstallationId && item.type === "ducted",
    ) ??
    project.installations.find(
      (item) =>
        item.type === "ducted" &&
        project.rooms.some(
          (r) => item.roomIds.includes(r.id) && r.floorId === room.floorId,
        ),
    ) ?? {
      id: "",
      name: "Canalizzato",
      type: "ducted" as const,
      roomIds: project.rooms
        .filter((r) => r.floorId === room.floorId)
        .map((r) => r.id),
    };
  const systems = project.hvacSystems.filter(
    (item) =>
      item.type === "ducted" &&
      (mainPlan
        ? item.indoorUnits.some((unit) => unit.floorId === room.floorId) ||
          item.roomIds.some((id) =>
            project.rooms.some(
              (r) => r.id === id && r.floorId === room.floorId,
            ),
          )
        : item.installationId === installation.id),
  );
  const machineCodes = useMemo(() => deviceCodes(project), [project]);
  const drafts = (project.ductedDrafts ?? []).filter((item) =>
    mainPlan
      ? item.floorId === room.floorId
      : item.installationId === installation.id,
  );
  const terminals = project.airTerminals.filter(
    (item) =>
      (mainPlan && item.floorId === room.floorId) ||
      item.installationId === installation.id ||
      systems.some(
        (system) => system.id === (item.systemId ?? item.pendingSystemId),
      ) ||
      (!item.installationId &&
        !item.systemId &&
        !item.pendingSystemId &&
        installation.roomIds.includes(item.roomId)),
  );
  const initialId =
    mainPlan && projectSelection[0]?.kind === "device"
      ? projectSelection[0].id
      : null;
  const initialTerminal = terminals.find((item) => item.id === initialId);
  const initialSystem = systems.find(
    (item) =>
      item.indoorUnits.some((unit) => unit.id === initialId) ||
      item.id ===
        (initialTerminal?.systemId ?? initialTerminal?.pendingSystemId),
  );
  const [activeSystemId, setActiveSystemId] = useState(
    initialSystem?.id ?? systems[0]?.id ?? "",
  );
  const system =
    systems.find((item) => item.id === activeSystemId) ?? systems[0];
  // Il bilancio segue l'ultima stanza scelta: la macchina che la serve diventa
  // quella attiva. La scelta manuale nel selettore resta finché non cambia la
  // stanza, così non viene sovrascritta a ogni render.
  const lastRoom = [...projectSelection]
    .reverse()
    .find((item) => item.kind === "room");
  const roomSystem = lastRoom
    ? systems.find(
        (item) =>
          item.roomIds.includes(lastRoom.id) ||
          item.indoorUnits.some((unit) => unit.roomId === lastRoom.id),
      )
    : undefined;
  useEffect(() => {
    if (roomSystem) setActiveSystemId(roomSystem.id);
  }, [roomSystem?.id, lastRoom?.id]);
  const mode = useProjectStore((state) => state.planPlacementTool);
  const setMode = (planPlacementTool: PlanPlacementTool) =>
    useProjectStore.setState({ planPlacementTool });
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  // Lo strumento Muovi sposta gli apparecchi; le stanze si muovono solo dopo
  // aver premuto questo tasto, per non trascinare l'ambiente per sbaglio.
  const [moveRooms, setMoveRooms] = useState(false);
  // Bocchetta modello per lo strumento Copia proprietà: resta scelta finché
  // l'operatore non preme Escape o clicca un altro modello.
  const [copySourceId, setCopySourceId] = useState<string | null>(null);
  const [hydronicOpen, setHydronicOpen] = useState(false);
  const [equipmentTarget, setEquipmentTarget] = useState<{
    point: Point;
    installation: Installation;
    roomId: string;
    deviceId?: string;
    draftId?: string;
  } | null>(null);
  const equipmentRoom = project.rooms.find(
    (item) => item.id === equipmentTarget?.roomId,
  );
  const equipmentProject =
    equipmentTarget &&
    !project.installations.some(
      (item) => item.id === equipmentTarget.installation.id,
    )
      ? {
          ...project,
          installations: [
            ...project.installations,
            equipmentTarget.installation,
          ],
        }
      : project;
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [machineOpen, setMachineOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [cursor, setCursor] = useState<Point | null>(null);
  // Canale: plenum della bocchetta e macchina scelti in pianta. Il primo
  // punto è già lo stacco del plenum; il percorso viene proposto dal motore.
  const [ductAnchor, setDuctAnchor] = useState<{
    kind: "terminal" | "machine";
    id: string;
    rawId: string;
  } | null>(null);
  const saveTerminalButton = useRef<HTMLButtonElement>(null);
  const saveEquipmentButton = useRef<HTMLButtonElement>(null);
  const selectedDraft = drafts.find((item) => item.id === selectedId);
  const selectedHeatPumpDraft = project.heatPumpDrafts?.find(
    (item) => item.id === selectedId,
  );
  const selectedHydronic = project.hydronicSystems?.find(
    (item) => item.outdoorUnit.id === selectedId,
  );
  const selectedTerminal = terminals.find((item) => item.id === selectedId);
  const copySourceCategory = copyCategory(project, copySourceId);
  const selectedEquipmentDraft = project.equipmentDrafts?.find(
    (item) => item.id === selectedId,
  );
  const selectedRadiator = project.radiators.find(
    (item) => item.id === selectedId,
  );
  const selectedFanCoil = project.fanCoils?.find(
    (item) => item.id === selectedId,
  );
  const selectedSplitSystem = project.hvacSystems.find(
    (item) =>
      (item.type === "split" || item.type === "vrv") &&
      item.indoorUnits.some((unit) => unit.id === selectedId),
  );
  const selectedEquipment =
    selectedRadiator ??
    selectedFanCoil ??
    selectedSplitSystem?.indoorUnits.find((item) => item.id === selectedId);
  const selectedMachineSystem = systems.find((item) =>
    item.indoorUnits.some((unit) => unit.id === selectedId),
  );
  const selectedMachine = selectedMachineSystem?.indoorUnits.find(
    (item) => item.id === selectedId,
  );
  const selectedBeam = project.pillars?.find(
    (item) =>
      item.kind === "beam" &&
      projectSelection.some((picked) => picked.id === item.id),
  );
  const members = selectedTerminal
    ? linearRunMembers(project, selectedTerminal)
    : [];
  const totalLength = members.reduce((sum, item) => sum + item.widthMm, 0);
  const position =
    selectedDraft?.position ??
    (members.length
      ? members.reduce(
          (sum, item) => ({
            x: sum.x + (item.position.x * item.widthMm) / totalLength,
            y: sum.y + (item.position.y * item.widthMm) / totalLength,
          }),
          { x: 0, y: 0 },
        )
      : selectedMachine?.position);
  const selectedRoom = project.rooms.find(
    (item) =>
      item.id ===
      (selectedDraft?.roomId ??
        selectedTerminal?.roomId ??
        selectedMachine?.roomId),
  );
  const pointTerminals = terminals.filter(
    (item) => linearRunMembers(project, item)[0]?.id === item.id,
  );
  const ductCollisions = useMemo(
    () =>
      busyImmediate
        ? new Map()
        : findDuctCollisions(project, ductScenePaths(project, room.floorId)),
    [project, room.floorId, busyImmediate],
  );
  // Bilanciamento bocchette: una volta per progetto, non a ogni render.
  const airflowBalance = useMemo(
    () => ({
      supply: system
        ? terminalAirflowBalance(project, system.id, "supply")
        : null,
      return: system
        ? terminalAirflowBalance(project, system.id, "return")
        : null,
    }),
    [project, system?.id],
  );
  const balance = airflowBalance.supply;
  const returnBalance = airflowBalance.return;
  const visibleProject = mainPlan
    ? project
    : {
        ...project,
        hvacSystems: systems,
        airTerminals: terminals,
        ductedDrafts: drafts,
        plenums: project.plenums.filter((item) =>
          systems.some((system) => system.id === item.systemId),
        ),
        ducts: project.ducts?.filter((item) =>
          systems.some((system) => system.id === item.systemId),
        ),
        radiators: [],
        fanCoils: [],
        floorHeatingSystems: [],
        hydronicSystems: [],
        equipmentDrafts: [],
      };
  // Solo rendering in pianta principale: canali e collegamenti seguono lo
  // scenario attivo; fuori mainPlan resta il progetto dell'installazione.
  // Memoizzato come viewProject in Editor2D: niente scenarioProject a ogni
  // render (es. pointermove). Fuori mainPlan visibleProject deriva da
  // systems/terminals/drafts, funzioni di project, installation.id e
  // room.floorId (i roomIds dell'installazione cambiano solo con project).
  const renderingProject = useMemo(
    () =>
      mainPlan
        ? scenarioProject(project, project.activeScenarioId ?? null)
        : visibleProject,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mainPlan, project, installation.id, room.floorId],
  );
  // Canali sul piano, disegnati a doppia linea come in officina. Il percorso
  // dei flessibili costa: si calcola una volta per progetto, non a ogni render.
  const planDuctsCache = useRef<
    {
      duct: NonNullable<Project["ducts"]>[number];
      points: { x: number; y: number; elevationM: number }[];
      widthM: number;
    }[]
  >([]);
  const planDucts = useMemo(
    () =>
      busyImmediate
        ? planDuctsCache.current
        : (() => {
            const next = (renderingProject.ducts ?? []).flatMap((duct) => {
              const plenum = renderingProject.plenums.find(
                (pl) => pl.id === duct.plenumId,
              );
              if (!plenum || plenum.floorId !== room.floorId) return [];
              const route = ductRoute(project, duct);
              const curve =
                duct.kind === "flexible"
                  ? flexibleDuctCurve(
                      route,
                      duct.diameterMm ?? 160,
                      duct.flexibleProductId,
                    )?.curve
                  : null;
              const points =
                duct.kind === "flexible"
                  ? curve
                    ? curve
                        .getSpacedPoints(
                          Math.max(16, Math.ceil(curve.getLength() * 12)),
                        )
                        .map((p) => ({ x: p.x, y: p.z, elevationM: p.y }))
                    : route
                  : route;
              if (points.length < 2) return [];
              return [
                {
                  duct,
                  points,
                  widthM: (duct.widthMm ?? duct.diameterMm ?? 100) / 1000,
                },
              ];
            });
            planDuctsCache.current = next;
            return next;
          })(),
    // renderingProject deriva da project (copre activeScenarioId) e, fuori
    // mainPlan, da visibleProject: installation.id ne copre il filtro;
    // mainPlan sceglie il ramo, room.floorId il piano.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, room.floorId, busyImmediate, installation.id, mainPlan],
  );
  const instruction =
    mode === "duct"
      ? ductAnchor
        ? ductAnchor.kind === "terminal"
          ? "Plenum selezionato: il primo punto è già sullo stacco. Clicca la macchina o il suo plenum."
          : "Macchina selezionata: clicca il plenum della bocchetta."
        : "Canale: clicca il plenum della bocchetta, poi la macchina. Il percorso è proposto e modificabile."
      : mode === "wallControl"
        ? "Clicca una parete di una stanza servita dall'impianto per inserire il comando a parete. Escape annulla."
        : mode === "plenum"
        ? "Clicca una bocchetta o una macchina per creare il plenum già collegato. Escape annulla."
        : mode === "terminalCasing"
          ? "Finto pilastro da bocchetta: clicca una bocchetta a parete configurata (o il suo plenum). Lo strumento resta attivo per le altre bocchette; Escape lo disarma."
          : mode === "terminalBeam"
            ? "Falsa trave da bocchetta: clicca una bocchetta a parete alta configurata (o il suo plenum). Lo strumento resta attivo per le altre bocchette; Escape lo disarma."
            : mode === "heatPump"
          ? "Clicca per inserire la pompa all’esterno. Escape annulla."
          : mode === "radiator" ||
              mode === "fanCoil" ||
              mode === "split" ||
              mode === "vrv"
            ? "Clicca per inserire l’apparecchio. Escape annulla."
            : mode === "machine"
              ? "Clicca per inserire la macchina. Escape annulla."
              : mode === "point"
                ? "Clicca per inserire la bocchetta. Escape annulla."
                : mode === "connect"
                  ? selectedTerminal
                    ? "Bocchetta selezionata: clicca la macchina. Escape annulla."
                    : selectedMachine
                      ? "Macchina selezionata: clicca la bocchetta. Escape annulla."
                      : "Seleziona macchina e bocchetta, in qualsiasi ordine. Escape annulla."
                  : mode === "move"
                    ? "Trascina l’oggetto nella nuova posizione e rilascia per confermare. Escape termina."
                    : mode === "copyProperties"
                      ? copySourceCategory
                        ? `Modello scelto: clicca ${copyCategoryLabels[copySourceCategory]} da rendere uguali. Escape termina.`
                        : "Copia proprietà: clicca l’apparecchio già configurato da usare come modello. Escape annulla."
                      : selectedTerminal
                      ? `Bocchetta ${selectedTerminal.family} selezionata. Trascina per spostarla; usa Ruota 90° a soffitto. A parete si orienta spostandola su un’altra parete.`
                      : selectedMachine
                        ? "Macchina selezionata. Clicca per modificarla."
                        : selectedBeam
                          ? `${selectedBeam.hollow ? "Falsa trave" : "Trave"} selezionata: Numpad + / − per la profondità.`
                          : "Seleziona un elemento oppure usa gli strumenti Inserisci e Collega.";
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() === "m" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !document.querySelector(
          'dialog[open],[role="dialog"][aria-modal="true"]',
        ) &&
        !(
          event.target instanceof HTMLElement &&
          (event.target.matches("input,select,textarea") ||
            event.target.isContentEditable)
        )
      ) {
        event.preventDefault();
        useProjectStore.getState().setTool("select");
        setMode("move");
        setCursor(null);
        setNotice("");
        useProjectStore.getState().setError(null);
        return;
      }
      if (
        event.key.toLowerCase() === "k" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !document.querySelector(
          'dialog[open],[role="dialog"][aria-modal="true"]',
        ) &&
        !(
          event.target instanceof HTMLElement &&
          (event.target.matches("input,select,textarea") ||
            event.target.isContentEditable)
        )
      ) {
        event.preventDefault();
        useProjectStore.getState().setTool("select");
        setMode("duct");
        setDuctAnchor(null);
        setCursor(null);
        setNotice("");
        useProjectStore.getState().setError(null);
        return;
      }
      if (
        event.key !== "Escape" ||
        document.querySelector("dialog[open]") ||
        // Escape mentre si scrive in un campo dell'inspector non annulla la posa.
        (event.target instanceof HTMLElement &&
          (event.target.matches("input,select,textarea") ||
            event.target.isContentEditable))
      )
        return;
      setMode("select");
      setSelectedId(null);
      setCursor(null);
      setDuctAnchor(null);
      setCopySourceId(null);
      setNotice("Operazione annullata.");
      useProjectStore.getState().setError(null);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, []);
  useEffect(
    () =>
      useProjectStore.subscribe((state, previous) => {
        if (state.tool !== previous.tool && state.tool !== "select") {
          setMode("select");
          setSelectedId(null);
          setCursor(null);
        }
      }),
    [],
  );
  // Reset locali condivisi tra start() (tastiera/barra GDC) e l'armamento
  // da palette CFG, che imposta planPlacementTool senza passare da start().
  function resetPlacementSelection(clearSelected = true) {
    setNotice("");
    setCursor(null);
    setDuctAnchor(null);
    setCopySourceId(null);
    if (clearSelected) setSelectedId(null);
  }
  // Solo al passaggio di planPlacementTool ai mode da bocchetta (stesso
  // pattern subscribe del disarmo su tool qui sotto): i setter locali non
  // cambiano lo store, niente loop ne' interferenza con Escape/disarmo.
  useEffect(
    () =>
      useProjectStore.subscribe((state, previous) => {
        if (
          state.planPlacementTool !== previous.planPlacementTool &&
          (state.planPlacementTool === "terminalBeam" ||
            state.planPlacementTool === "terminalCasing")
        )
          resetPlacementSelection();
      }),
    [],
  );
  function start(next: typeof mode) {
    useProjectStore.getState().setTool("select");
    if (mainPlan && next !== "move" && next !== "connect")
      useProjectStore.getState().select(null);
    setMode(next);
    resetPlacementSelection(next !== "move" && next !== "connect");
    useProjectStore.getState().setError(null);
  }
  function prepareInstallation(current: Project, roomId: string) {
    const next = installation.id
      ? assignInstallationRooms(current, installation.id, "ducted", [roomId])
      : createInstallation(current, "ducted", roomId);
    const id = installation.id || next.installations.at(-1)!.id;
    return { project: next, id };
  }
  function moveDevice(id: string, point: Point) {
    commit((current) =>
      current.ductedDrafts?.some((item) => item.id === id)
        ? moveDuctedDraft(current, id, point)
        : movePlacedDevice(current, id, point, useProjectStore.getState().snap),
    );
    setSelectedId(id);
    if (mainPlan) useProjectStore.getState().select({ kind: "device", id });
    if (!useProjectStore.getState().error) setCursor(null);
  }
  /** Plenum della bocchetta, macchina o plenum macchina scelti in pianta. */
  function ductEndpoint(id: string) {
    const terminal =
      terminals.find((item) => item.id === id) ??
      terminals.find((item) =>
        project.plenums.some(
          (plenum) => plenum.id === id && plenum.attachmentId === item.id,
        ),
      );
    if (terminal)
      return { kind: "terminal" as const, id: terminal.id, rawId: id };
    const plenum = project.plenums.find((item) => item.id === id);
    const system =
      systems.find(
        (item) =>
          item.id === plenum?.systemId &&
          (plenum?.attachmentId === undefined ||
            plenum?.attachmentId === null ||
            item.indoorUnits.some((unit) => unit.id === plenum.attachmentId)),
      ) ??
      systems.find((item) => item.indoorUnits.some((unit) => unit.id === id));
    return system
      ? { kind: "machine" as const, id: system.id, rawId: id }
      : null;
  }
  function pick(
    point: Point,
    deviceId?: string,
    draftId?: string,
    activate = false,
  ) {
    useProjectStore.getState().setError(null);
    const selecting =
      mode === "select" ||
      (!!(deviceId || draftId) &&
        [
          "machine",
          "point",
          "radiator",
          "fanCoil",
          "split",
          "vrv",
          "heatPump",
        ].includes(mode));
    const clickedSystem = systems.find((item) =>
      item.indoorUnits.some((unit) => unit.id === deviceId),
    );
    const clickedTerminal = terminals.find((item) => item.id === deviceId);
    const clickedDraft = drafts.find((item) => item.id === draftId);
    if (mode === "plenum") {
      if (!deviceId) {
        setNotice(
          "Clicca una bocchetta o una macchina per creare il plenum già collegato.",
        );
        return;
      }
      const existing = project.plenums.find((item) => item.id === deviceId);
      if (existing) {
        useProjectStore.getState().select({ kind: "device", id: existing.id });
        setSelectedId(existing.id);
        setNotice("Plenum selezionato.");
        return;
      }
      const plenumTerminal = project.airTerminals.find(
        (item) => item.id === deviceId,
      );
      const create = plenumTerminal
        ? (p: Project) => addTerminalPlenum(p, plenumTerminal.id)
        : ductedMachineForDevice(project, deviceId) ||
            project.fanCoils?.some((item) => item.id === deviceId)
          ? (p: Project) => addPlenumOnMachine(p, deviceId)
          : null;
      if (!create) {
        setNotice(
          "Clicca una bocchetta o una macchina per creare il plenum già collegato.",
        );
        return;
      }
      const already = plenumTerminal
        ? project.plenums.find((pl) => pl.attachmentId === plenumTerminal.id)
        : null;
      if (already) {
        useProjectStore.getState().select({ kind: "device", id: already.id });
        setSelectedId(already.id);
        setNotice("La bocchetta ha già il suo plenum: selezionato.");
        return;
      }
      commit(create);
      const saved = useProjectStore.getState();
      if (!saved.error) {
        const id = saved.project!.plenums.at(-1)!.id;
        saved.select({ kind: "device", id });
        setSelectedId(id);
        setNotice(
          plenumTerminal
            ? "Plenum creato e collegato alla bocchetta: spostalo in pianta o in 3D."
            : "Plenum creato e collegato alla macchina.",
        );
      }
      return;
    }
    if (mode === "terminalCasing" || mode === "terminalBeam") {
      // Prima del blocco activate: un doppio clic crea la cassa, non apre la
      // configurazione della bocchetta. Lo strumento resta armato.
      const variant = mode === "terminalBeam" ? "beam" : "casing";
      const label =
        variant === "beam"
          ? "Falsa trave da bocchetta"
          : "Finto pilastro da bocchetta";
      const clickedId = deviceId ?? draftId;
      const clickedPlenum = clickedId
        ? project.plenums.find((item) => item.id === clickedId)
        : undefined;
      const casingTerminal = clickedId
        ? (project.airTerminals.find((item) => item.id === clickedId) ??
          project.airTerminals.find(
            (item) =>
              item.id === clickedPlenum?.attachmentId ||
              item.id === clickedPlenum?.directTerminalId,
          ))
        : undefined;
      if (!casingTerminal) {
        setNotice(
          clickedDraft?.kind === "terminal"
            ? `Bozza di bocchetta non configurata: posizionala e configurala a parete prima di creare il ${variant === "beam" ? "la falsa trave" : "il finto pilastro"}.`
            : `Clicca una bocchetta a parete configurata o il suo plenum per creare il ${label.toLowerCase()}.`,
        );
        return;
      }
      if (casingTerminal.mounting === "ceiling") {
        setNotice(
          `${label} solo a parete: questa bocchetta è a soffitto.`,
        );
        return;
      }
      if (casingTerminal.mounting !== "wall" || !casingTerminal.wallId) {
        setNotice(
          `Bocchetta non agganciata a una parete: agganciala al muro (o è già sulla faccia frontale della sua cassa) prima di creare il ${label.toLowerCase()}.`,
        );
        return;
      }
      const holder: { notice?: string } = {};
      try {
        // Pre-validazione sul progetto mostrato: i rifiuti diventano notice,
        // senza toccare lo store. Il commit ricalcola poi sulla baseline.
        addTerminalCasing(project, casingTerminal.id, variant);
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "Operazione non riuscita.");
        return;
      }
      commit((current) => {
        const created = addTerminalCasing(current, casingTerminal.id, variant);
        holder.notice = created.notice;
        return created.project;
      });
      const commitError = useProjectStore.getState().error;
      if (commitError) {
        setNotice(commitError);
        return;
      }
      setSelectedId(casingTerminal.id);
      if (mainPlan)
        useProjectStore
          .getState()
          .select({ kind: "device", id: casingTerminal.id });
      setCursor(null);
      setNotice(holder.notice ?? "");
      return;
    }
    if (mode === "wallControl") {
      // Prima del fallback targetRoom: il click sta sulla mezzeria del muro,
      // sul bordo del poligono stanza. Lo strumento resta armato.
      if (
        !installation.id ||
        !project.installations.some((item) => item.id === installation.id)
      ) {
        setNotice(
          "Nessun impianto canalizzato attivo su questo piano: crea o seleziona un impianto prima di inserire il comando a parete.",
        );
        return;
      }
      let target: ReturnType<typeof resolveWallControlTarget>;
      try {
        target = resolveWallControlTarget(
          project,
          installation.id,
          point,
          room.floorId,
        );
        if (!target) {
          setNotice(
            "Clicca una parete di una stanza servita dall'impianto per inserire il comando a parete.",
          );
          return;
        }
        // Pre-validazione sul progetto mostrato: i rifiuti diventano notice,
        // senza toccare lo store. Il commit ricalcola poi sulla baseline.
        addWallControlAt(project, installation.id, target);
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "Operazione non riuscita.");
        return;
      }
      const before = new Set(
        (useProjectStore.getState().project?.wallControls ?? []).map(
          (c) => c.id,
        ),
      );
      commit((current) => addWallControlAt(current, installation.id, target!));
      const saved = useProjectStore.getState();
      if (saved.error) {
        setNotice(saved.error);
        return;
      }
      const added = (saved.project?.wallControls ?? []).find(
        (c) => !before.has(c.id),
      );
      if (added) {
        setSelectedId(added.id);
        if (mainPlan) saved.select({ kind: "device", id: added.id });
      }
      setCursor(null);
      setNotice("Comando a parete inserito.");
      return;
    }
    if (mode === "duct") {
      const id = deviceId ?? draftId;
      const endpoint = id ? ductEndpoint(id) : null;
      if (!endpoint) {
        setNotice(
          "Clicca il plenum della bocchetta, il suo simbolo o la macchina.",
        );
        return;
      }
      if (!ductAnchor) {
        if (endpoint.kind === "terminal") {
          const terminal = terminals.find((item) => item.id === endpoint.id);
          if (!terminal || !terminalPlenum(project, terminal)) {
            setNotice(
              "La bocchetta non ha un plenum collegato: crealo con lo strumento Plenum (nasce già collegato) e poi disegna il canale.",
            );
            return;
          }
          setDuctAnchor(endpoint);
          setNotice(
            "Plenum selezionato: il primo punto è già sullo stacco. Clicca la macchina o il suo plenum.",
          );
        } else {
          setDuctAnchor(endpoint);
          setNotice("Macchina selezionata: clicca il plenum della bocchetta.");
        }
        return;
      }
      if (endpoint.kind === ductAnchor.kind) {
        setNotice(
          ductAnchor.kind === "terminal"
            ? "Hai scelto un’altra bocchetta: clicca la macchina o il suo plenum."
            : "Hai scelto la stessa macchina: clicca il plenum della bocchetta.",
        );
        return;
      }
      const terminalId =
        endpoint.kind === "terminal" ? endpoint.id : ductAnchor.id;
      const systemId =
        endpoint.kind === "machine" ? endpoint.id : ductAnchor.id;
      commit(
        (current) =>
          createDuctFromEndpoints(current, ductAnchor.rawId, endpoint.rawId)
            .project,
      );
      if (useProjectStore.getState().error) return;
      const savedState = useProjectStore.getState();
      const saved = savedState.project!;
      const { ductIds, problems } = ductProblems(
        saved,
        terminalId,
        systemId,
        savedState.project === saved ? savedState.revision : undefined,
      );
      const machine = saved.hvacSystems.find((item) => item.id === systemId)
        ?.indoorUnits[0];
      setActiveSystemId(systemId);
      setSelectedId(machine?.id ?? terminalId);
      if (mainPlan && machine)
        useProjectStore.getState().select({ kind: "device", id: machine.id });
      setDuctAnchor(null);
      setCursor(null);
      setNotice(
        `Canale creato (${ductIds.length} ${ductIds.length === 1 ? "ramo" : "rami"}): percorso predefinito, modificalo in 3D o in «Flessibili».` +
          (problems.length
            ? ` Attenzione, ${problems.length === 1 ? "1 problema" : `${problems.length} problemi`}: ${problems[0].message}${problems.length > 1 ? " Gli altri sono nel pannello Canali." : ""}`
            : " Controllo percorso: nessuna collisione né curve troppo strette."),
      );
      return;
    }
    if (mode === "copyProperties") {
      const id = deviceId ?? draftId;
      const category = copyCategory(project, id);
      const draft = id
        ? drafts.find((item) => item.id === id && item.kind === "terminal")
        : undefined;
      const equipmentDraft = id
        ? project.equipmentDrafts?.find(
            (item) =>
              item.id === id &&
              (item.type === "radiator" ||
                item.type === "fanCoil" ||
                item.type === "split" ||
                item.type === "vrv"),
          )
        : undefined;
      const machineDraft = id
        ? drafts.find((item) => item.id === id && item.kind === "machine")
        : undefined;
      if (!id || (!category && !draft && !equipmentDraft && !machineDraft)) {
        setNotice(
          "Clicca una bocchetta, un radiatore, un ventilconvettore, una macchina canalizzata o un’unità interna split/VRV.",
        );
        return;
      }
      if (!copySourceId) {
        const terminal = project.airTerminals.find((item) => item.id === id);
        if (!category || (terminal && needsTerminalReconfiguration(terminal))) {
          setNotice(
            "Scegli come modello un apparecchio già configurato: clicca quello da copiare.",
          );
          return;
        }
        setCopySourceId(id);
        setSelectedId(id);
        if (mainPlan) useProjectStore.getState().select({ kind: "device", id });
        setNotice(
          `Modello scelto: clicca ${copyCategoryLabels[category]} da rendere uguali (modello, taglia, finitura e opzioni).`,
        );
        return;
      }
      if (id === copySourceId) {
        setCopySourceId(null);
        setNotice("Modello deselezionato: scegli un altro modello.");
        return;
      }
      commit((current) => copyDeviceProperties(current, copySourceId, id));
      if (!useProjectStore.getState().error)
        setNotice(
          "Configurazione copiata. Continua con un altro apparecchio o Escape per finire.",
        );
      return;
    }
    if (mode === "connect") {
      const pair = connectionSelection(
        project,
        selectedId ?? undefined,
        draftId ?? deviceId ?? "",
      );
      if (pair) {
        if (pair.wallControlId && pair.wallControlSystemId) {
          commit((current) =>
            connectWallControlToSystem(
              current,
              pair.wallControlId!,
              pair.wallControlSystemId!,
            ),
          );
          if (!useProjectStore.getState().error) {
            setSelectedId(pair.wallControlId);
            setNotice(
              "Macchina collegata al comando a parete. Collega altre macchine o premi Escape per finire.",
            );
          }
          return;
        }
        commit((current) =>
          pair.plenumId
            ? connectPlenum(current, pair.plenumId, pair.machineId)
            : pair.fanCoilId
              ? connectFanCoilAirOnPlan(
                  current,
                  pair.terminalId,
                  pair.fanCoilId,
                )
              : pair.hydronic
                ? connectHydronicOnPlan(
                    current,
                    pair.terminalId,
                    pair.machineId,
                  )
                : current.ductedDrafts?.some(
                      (t) => t.id === pair.terminalId || t.id === pair.systemId,
                    )
                  ? connectDraftOnPlan(current, pair.terminalId, pair.systemId)
                  : connectTerminalOnPlan(
                      current,
                      pair.terminalId,
                      pair.systemId,
                    ),
        );
        if (!useProjectStore.getState().error) {
          setSelectedId(pair.machineId);
          if (pair.plenumId) {
            setCursor(null);
          }
          setNotice(
            "Collegamento salvato. Collega altri terminali, poi configura la macchina. Escape termina.",
          );
        }
        return;
      }
      if (deviceId || draftId) {
        setSelectedId(draftId ?? deviceId!);
        setNotice("");
      } else
        setNotice(
          "Seleziona una macchina e un terminale (o un comando a parete e una macchina).",
        );
      return;
    }
    if (mode === "move") {
      if (deviceId || draftId) {
        setSelectedId(draftId ?? deviceId!);
        if (mainPlan)
          useProjectStore
            .getState()
            .select({ kind: "device", id: draftId ?? deviceId! });
      }
      return;
    }
    if (mode === "heatPump" && !selecting) {
      commit((current) => placeHeatPumpDraft(current, room.floorId, point));
      if (!useProjectStore.getState().error) {
        const draft = useProjectStore
          .getState()
          .project!.heatPumpDrafts!.at(-1)!;
        setSelectedId(draft.id);
        if (mainPlan)
          useProjectStore.getState().select({ kind: "device", id: draft.id });
        setCursor(null);
        setNotice("Elemento salvato. Doppio clic per configurarlo.");
      }
      return;
    }
    if (selecting) {
      const equipmentDraft = project.equipmentDrafts?.find(
        (item) => item.id === draftId,
      );
      const radiator = project.radiators.find((item) => item.id === deviceId);
      const fanCoil = project.fanCoils?.find((item) => item.id === deviceId);
      const splitSystem = project.hvacSystems.find(
        (item) =>
          (item.type === "split" || item.type === "vrv") &&
          item.indoorUnits.some((unit) => unit.id === deviceId),
      );
      const device =
        radiator ??
        fanCoil ??
        splitSystem?.indoorUnits.find((item) => item.id === deviceId);
      if (equipmentDraft || device) {
        const type =
          equipmentDraft?.type ??
          (radiator
            ? "radiator"
            : fanCoil
              ? "fanCoil"
              : splitSystem?.type === "vrv"
                ? "vrv"
                : "split");
        const roomId = equipmentDraft?.roomId ?? device!.roomId;
        const existingInstallationId =
          radiator?.installationId ??
          fanCoil?.installationId ??
          splitSystem?.installationId;
        const existingInstallation = project.installations.find(
          (item) => item.id === existingInstallationId,
        );
        const installation =
          existingInstallation ??
          createInstallation(project, type, roomId).installations.at(-1)!;
        setSelectedId(draftId ?? deviceId!);
        if (mainPlan)
          useProjectStore
            .getState()
            .select({ kind: "device", id: draftId ?? deviceId! });
        if (!activate) return;
        setEquipmentTarget({
          point: equipmentDraft?.position ?? device!.position,
          installation,
          roomId,
          deviceId,
          draftId,
        });
        return;
      }
      if (
        project.heatPumpDrafts?.some((item) => item.id === draftId) ||
        project.hydronicSystems?.some(
          (item) => item.outdoorUnit.id === deviceId,
        )
      ) {
        setSelectedId(draftId ?? deviceId!);
        if (mainPlan)
          useProjectStore
            .getState()
            .select({ kind: "device", id: draftId ?? deviceId! });
        if (!activate) return;
        const blocked = configurationBlock(project, draftId ?? deviceId!);
        if (blocked) {
          setNotice("");
          useProjectStore.getState().setError(blocked);
          return;
        }
        setHydronicOpen(true);
        return;
      }
      if (mainPlan && !clickedSystem && !clickedTerminal && !clickedDraft) {
        setSelectedId(deviceId ?? null);
        if (deviceId)
          useProjectStore.getState().select({ kind: "device", id: deviceId });
        return;
      }
      setSelectedId(draftId ?? deviceId ?? null);
      if (clickedSystem || clickedDraft?.kind === "machine") {
        if (mainPlan)
          useProjectStore
            .getState()
            .select({ kind: "device", id: deviceId ?? clickedDraft!.id });
        if (clickedSystem) {
          setActiveSystemId(clickedSystem.id);
          if (mainPlan && clickedSystem.installationId)
            useProjectStore.setState({
              ductedInstallationId: clickedSystem.installationId,
            });
        }
        if (activate) {
          const blocked = configurationBlock(
            project,
            clickedDraft?.id ?? deviceId!,
          );
          if (blocked) {
            setNotice("");
            useProjectStore.getState().setError(blocked);
            return;
          }
          setMachineOpen(true);
        }
      } else if (clickedTerminal || clickedDraft?.kind === "terminal") {
        if (mainPlan)
          useProjectStore
            .getState()
            .select({ kind: "device", id: deviceId ?? clickedDraft!.id });
        const owner = systems.find(
          (item) =>
            item.id ===
            (clickedTerminal?.systemId ?? clickedTerminal?.pendingSystemId),
        );
        if (owner) setActiveSystemId(owner.id);
        const ownerInstallationId =
          clickedTerminal?.installationId ?? owner?.installationId;
        if (mainPlan && ownerInstallationId)
          useProjectStore.setState({
            ductedInstallationId: ownerInstallationId,
          });
        if (activate) {
          const blocked = configurationBlock(
            project,
            clickedDraft?.id ?? deviceId!,
          );
          if (blocked) {
            setNotice("");
            useProjectStore.getState().setError(blocked);
            return;
          }
          setTerminalOpen(true);
        }
      } else if (mainPlan && deviceId)
        useProjectStore.getState().select({ kind: "device", id: deviceId });
      return;
    }
    const targetRoom = project.rooms.find(
      (item) =>
        item.floorId === room.floorId &&
        (mainPlan || installation.roomIds.includes(item.id)) &&
        !item.conditioningExclusion &&
        pointInPolygon(point, item.polygon),
    );
    if (!targetRoom) {
      setNotice("Scegli un punto dentro un ambiente di questo impianto.");
      return;
    }
    if (
      mode === "radiator" ||
      mode === "fanCoil" ||
      mode === "split" ||
      mode === "vrv"
    ) {
      if (
        targetRoom.geometryStatus !== "closed" ||
        !project.floors.find((item) => item.id === targetRoom.floorId)
          ?.scaleVerified
      ) {
        setNotice(
          "Chiudi l’ambiente e verifica la scala prima di inserire apparecchi.",
        );
        return;
      }
      commit((current) =>
        placeEquipmentDraft(current, targetRoom.id, point, mode),
      );
      if (!useProjectStore.getState().error) {
        const draft = useProjectStore
          .getState()
          .project!.equipmentDrafts!.at(-1)!;
        setSelectedId(draft.id);
        if (mainPlan)
          useProjectStore.getState().select({ kind: "device", id: draft.id });
        setCursor(null);
        setNotice("Elemento salvato. Doppio clic per configurarlo.");
      }
      return;
    }
    let placedId = selectedId;
    if (mode === "machine") {
      const unplaced = systems.find(
        (item) =>
          !item.indoorUnits.length &&
          item.roomIds.includes(targetRoom.id) &&
          item.installationId === installation.id,
      );
      if (unplaced) {
        commit((current) =>
          confirmOutsideRoom((force) =>
            placeMachineOnPlan(
              current,
              unplaced.id,
              targetRoom.id,
              point,
              force,
            ),
          ),
        );
        if (!useProjectStore.getState().error) {
          placedId = useProjectStore
            .getState()
            .project!.hvacSystems.find((item) => item.id === unplaced.id)!
            .indoorUnits[0].id;
          setSelectedId(placedId);
        }
      } else {
        commit((current) => {
          const next = createInstallation(current, "ducted", targetRoom.id);
          const prepared = { project: next, id: next.installations.at(-1)!.id };
          return placeDuctedDraft(
            prepared.project,
            prepared.id,
            targetRoom.id,
            point,
            "machine",
          );
        });
        if (!useProjectStore.getState().error) {
          placedId = useProjectStore
            .getState()
            .project!.ductedDrafts!.at(-1)!.id;
          setSelectedId(placedId);
        }
      }
    } else {
      commit((current) => {
        const prepared = prepareInstallation(current, targetRoom.id);
        return placeDuctedDraft(
          prepared.project,
          prepared.id,
          targetRoom.id,
          point,
          "terminal",
        );
      });
      if (!useProjectStore.getState().error) {
        placedId = useProjectStore.getState().project!.ductedDrafts!.at(-1)!.id;
        setSelectedId(placedId);
      }
    }
    if (!useProjectStore.getState().error) {
      if (mainPlan && placedId)
        useProjectStore.getState().select({ kind: "device", id: placedId });
      setCursor(null);
      setNotice("Elemento salvato. Doppio clic per configurarlo.");
      if (
        mainPlan &&
        (useProjectStore.getState().project!.ductedDrafts?.length ?? 0) >
          (project.ductedDrafts?.length ?? 0)
      ) {
        const draft = useProjectStore.getState().project!.ductedDrafts?.at(-1);
        if (draft)
          useProjectStore.setState({
            ductedInstallationId: draft.installationId,
          });
      }
    }
  }
  function deleteSelected() {
    if (
      !window.confirm("Eliminare l’elemento selezionato e i suoi collegamenti?")
    )
      return;
    commit((current) => {
      if (selectedEquipmentDraft)
        return {
          ...current,
          equipmentDrafts: current.equipmentDrafts?.filter(
            (item) => item.id !== selectedId,
          ),
        };
      if (selectedHeatPumpDraft)
        return {
          ...current,
          heatPumpDrafts: current.heatPumpDrafts?.filter(
            (item) => item.id !== selectedId,
          ),
        };
      if (selectedHydronic)
        return removeHydronicSystem(current, selectedHydronic.id);
      if (selectedEquipment)
        return removeSelection(current, [
          { kind: "device", id: selectedEquipment.id },
        ]);
      if (selectedDraft)
        return {
          ...current,
          ductedDrafts: current.ductedDrafts
            ?.filter((item) => item.id !== selectedId)
            .map((item) =>
              item.machineId === selectedId
                ? { ...item, machineId: undefined }
                : item,
            ),
        };
      let next = current;
      if (selectedMachineSystem) {
        for (const terminal of pointTerminals.filter(
          (item) => item.systemId === selectedMachineSystem.id,
        ))
          next = connectTerminalOnPlan(next, terminal.id, null);
        return {
          ...next,
          hvacSystems: next.hvacSystems.filter(
            (item) => item.id !== selectedMachineSystem.id,
          ),
          airTerminals: next.airTerminals.map((item) =>
            item.pendingSystemId === selectedMachineSystem.id
              ? { ...item, pendingSystemId: undefined }
              : item,
          ),
          plenums: next.plenums.filter(
            (item) => item.systemId !== selectedMachineSystem.id,
          ),
          ducts: next.ducts?.filter(
            (item) => item.systemId !== selectedMachineSystem.id,
          ),
        };
      }
      return removeSelection(
        next,
        members.map((item) => ({ kind: "device", id: item.id })),
      );
    });
    if (!useProjectStore.getState().error) {
      setSelectedId(null);
      setTerminalOpen(false);
    }
    if (mainPlan && !useProjectStore.getState().error)
      useProjectStore.getState().select(null);
  }
  const previewDevice =
    selectedTerminal ??
    selectedMachine ??
    selectedEquipment ??
    selectedDraft ??
    selectedHeatPumpDraft ??
    selectedHydronic?.outdoorUnit;
  const previewOrigin =
    mode === "connect" && previewDevice && cursor
      ? connectionFootprintEdge(previewDevice, cursor)
      : null;
  // Primo punto del canale già sullo stacco del plenum scelto.
  const ductAnchorPoint =
    mode === "duct" && ductAnchor
      ? ductAnchor.kind === "terminal"
        ? (() => {
            const terminal = terminals.find(
              (item) => item.id === ductAnchor.id,
            );
            const body = terminal ? terminalPlenum(project, terminal) : null;
            const port = body ? attachedPlenumPorts(project, body)[0] : null;
            return port ? { x: port.x, y: port.y } : null;
          })()
        : (systems.find((item) => item.id === ductAnchor.id)?.indoorUnits.at(0)
            ?.position ?? null)
      : null;
  const ductPreview =
    mode === "duct" && ductAnchorPoint && cursor
      ? indoorRoute(project, room.floorId, ductAnchorPoint, cursor)
      : [];
  // Anteprima: sopra la macchina (o il plenum) che chiuderebbe il canale, l’esito prima del clic.
  const hoverEndpoint = (() => {
    if (mode !== "duct" || !ductAnchor || !cursor) return null;
    const pool =
      ductAnchor.kind === "terminal"
        ? systems.flatMap((system) =>
            system.indoorUnits.slice(0, 1).map((unit) => ({
              id: unit.id,
              position: unit.position,
              radius: Math.max(unit.widthMm, unit.depthMm ?? 0) / 2000 + 0.1,
            })),
          )
        : terminals.flatMap((terminal) => {
            const body = terminalPlenum(project, terminal);
            return body
              ? [
                  {
                    id: terminal.id,
                    position: body.position,
                    radius: Math.max(body.widthMm, body.depthMm) / 2000 + 0.1,
                  },
                ]
              : [];
          });
    const hit = pool.find(
      (item) =>
        Math.hypot(item.position.x - cursor.x, item.position.y - cursor.y) <=
        item.radius,
    );
    return hit ? ductEndpoint(hit.id) : null;
  })();
  const hoverKey = hoverEndpoint
    ? `${hoverEndpoint.kind}:${hoverEndpoint.id}:${hoverEndpoint.rawId}`
    : "";
  const ductVerdict = useMemo(() => {
    if (!ductAnchor || !hoverEndpoint || hoverEndpoint.kind === ductAnchor.kind)
      return null;
    try {
      const trial = createDuctFromEndpoints(
        project,
        ductAnchor.rawId,
        hoverEndpoint.rawId,
      ).project;
      const terminalId =
        hoverEndpoint.kind === "terminal" ? hoverEndpoint.id : ductAnchor.id;
      const systemId =
        hoverEndpoint.kind === "machine" ? hoverEndpoint.id : ductAnchor.id;
      const { problems } = ductProblems(trial, terminalId, systemId);
      return problems.length
        ? { ok: false, message: problems[0].message }
        : {
            ok: true,
            message: "Percorso libero: nessuna collisione né curve strette.",
          };
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error ? error.message : "Canale non possibile.",
      };
    }
    // L’esito cambia solo con progetto, primo punto e punto sotto il cursore.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, ductAnchor, hoverKey]);
  const initialConfiguration = useRef(() => {
    if (!configurationOnly || !initialId) return;
    const draft = [
      ...(project.ductedDrafts ?? []),
      ...(project.equipmentDrafts ?? []),
      ...(project.heatPumpDrafts ?? []),
    ].find((item) => item.id === initialId);
    const device = [
      ...project.radiators,
      ...(project.fanCoils ?? []),
      ...project.airTerminals,
      ...project.hvacSystems.flatMap((system) => system.indoorUnits),
      ...(project.hydronicSystems ?? []).map((system) => system.outdoorUnit),
    ].find((item) => item.id === initialId);
    if (draft || device)
      pick((draft ?? device)!.position, device?.id, draft?.id, true);
  });
  useEffect(() => initialConfiguration.current(), []);
  const previewRoute =
    previewOrigin && cursor
      ? indoorRoute(project, room.floorId, previewOrigin, cursor)
      : [];
  return (
    <section
      className={`${styles.operating} ${mainPlan ? styles.mainPlan : ""}`}
      style={configurationOnly ? { display: "contents" } : undefined}
      aria-label="Configurazione grafica canalizzato"
    >
      {!configurationOnly && (
        <>
          <div
            className={styles.toolbar}
            role="toolbar"
            aria-label="Strumenti della planimetria"
          >
            <button
              className={`bottone ${styles.iconButton}`}
              aria-label="Seleziona"
              title="Seleziona e configura (Spazio)"
              aria-keyshortcuts="Space"
              aria-pressed={mode === "select" && drawingTool === "select"}
              onClick={() => start("select")}
            >
              <Cursor size={20} aria-hidden="true" />
            </button>
            <button
              className={`bottone chiara ${styles.iconButton}`}
              aria-label="Muovi (M)"
              title="Muovi (M)"
              aria-keyshortcuts="M"
              aria-pressed={mode === "move"}
              onClick={() => start("move")}
            >
              <ArrowsOutCardinal size={20} aria-hidden="true" />
            </button>
            {mode === "move" && (
              <button
                className="bottone chiara"
                aria-label="Muovi anche le stanze"
                title="Muovi anche le stanze: senza, trascini apparecchi e muri, non le stanze intere"
                aria-pressed={moveRooms}
                onClick={() => setMoveRooms((value) => !value)}
              >
                Stanze
              </button>
            )}
            {drawingTools}
            <span className={styles.toolSeparator} aria-hidden="true" />
            <button
              className={`bottone chiara ${styles.iconButton}`}
              aria-label="Macchina"
              title="Inserisci macchina canalizzata (unità interna)"
              aria-pressed={mode === "machine"}
              onClick={() => start("machine")}
            >
              <EquipmentIcon type="machine" />
            </button>
            {mainPlan &&
              (
                [
                  ["radiator", "Radiatore"],
                  ["fanCoil", "Ventilconvettore"],
                  ["split", "Split"],
                ] as const
              ).map(([type, label]) => (
                <button
                  key={type}
                  className={`bottone chiara ${styles.iconButton}`}
                  aria-label={label}
                  title={`Inserisci ${label.toLowerCase()}${type === "radiator" ? "" : type === "fanCoil" ? " (V)" : " (S)"}`}
                  aria-keyshortcuts={
                    type === "radiator"
                      ? undefined
                      : type === "fanCoil"
                        ? "V"
                        : "S"
                  }
                  aria-pressed={mode === type}
                  onClick={() => start(type)}
                >
                  <EquipmentIcon type={type} />
                </button>
              ))}
            {mainPlan && (
              <button
                className={`bottone chiara ${styles.iconButton}`}
                aria-label="VRV/VRF"
                title="Inserisci VRV/VRF (N)"
                aria-keyshortcuts="N"
                aria-pressed={mode === "vrv"}
                onClick={() => start("vrv")}
              >
                <EquipmentIcon type="vrv" />
              </button>
            )}
            {mainPlan && (
              <button
                className={`bottone chiara ${styles.iconButton}`}
                aria-label="Pompa di calore"
                title="Inserisci pompa di calore (P)"
                aria-keyshortcuts="P"
                aria-pressed={mode === "heatPump"}
                onClick={() => start("heatPump")}
              >
                <EquipmentIcon type="heatPump" />
              </button>
            )}
            <button
              className={`bottone chiara ${styles.iconButton}`}
              aria-label="Plenum"
              title="Inserisci plenum"
              aria-pressed={mode === "plenum"}
              onClick={() => start("plenum")}
            >
              <EquipmentIcon type="plenum" />
            </button>
            <span className={styles.toolSeparator} aria-hidden="true" />
            <button
              className={`bottone chiara ${styles.iconButton}`}
              aria-label="Bocchetta"
              title="Inserisci bocchetta (B)"
              aria-keyshortcuts="B"
              aria-pressed={mode === "point"}
              onClick={() => start("point")}
            >
              <EquipmentIcon type="terminal" />
            </button>
            <button
              className={`bottone chiara ${styles.iconButton}`}
              aria-label="Comando a parete"
              title="Inserisci comando a parete: clicca una parete di una stanza servita dall'impianto"
              aria-pressed={mode === "wallControl"}
              onClick={() => start("wallControl")}
            >
              <EquipmentIcon type="wallControl" />
            </button>
            <span className={styles.toolSeparator} aria-hidden="true" />
            <button
              className={`bottone chiara ${styles.iconButton}`}
              aria-label="Collega"
              title="Collega macchina e bocchetta (C)"
              aria-keyshortcuts="C"
              aria-pressed={mode === "connect"}
              onClick={() => start("connect")}
            >
              <LinkSimple size={20} aria-hidden="true" />
            </button>
            <button
              className={`bottone chiara ${styles.iconButton}`}
              aria-label="Canale"
              title="Disegna il canale della bocchetta (K)"
              aria-keyshortcuts="K"
              aria-pressed={mode === "duct"}
              onClick={() => start("duct")}
            >
              <PathIcon size={20} aria-hidden="true" />
            </button>
            <span className={styles.toolSeparator} aria-hidden="true" />
            <button
              className={`bottone chiara ${styles.iconButton}`}
              aria-label="Copia proprietà"
              title="Copia proprietà: rendi uguali gli apparecchi della stessa categoria"
              aria-pressed={mode === "copyProperties"}
              onClick={() => start("copyProperties")}
            >
              <Copy size={20} aria-hidden="true" />
            </button>
            {selectedId && (
              <button
                className={`bottone ${styles.iconButton}`}
                aria-label="Ruota 90°"
                title="Ruota elemento di 90°"
                onClick={() => commitRoutes((p) => rotateDevice90(p, selectedId))}
              >
                <ArrowClockwise size={22} aria-hidden="true" />
              </button>
            )}
            {(selectedEquipmentDraft ||
              selectedEquipment ||
              selectedDraft ||
              selectedMachine ||
              selectedTerminal ||
              selectedHeatPumpDraft ||
              selectedHydronic) && (
              <details className={styles.moreActions}>
                <summary
                  className={styles.iconSummary}
                  aria-label={
                    selectedEquipmentDraft || selectedEquipment
                      ? "Azioni apparecchio"
                      : selectedHeatPumpDraft || selectedHydronic
                        ? "Azioni pompa di calore"
                        : selectedTerminal
                          ? "Azioni bocchetta"
                          : selectedMachine
                            ? "Azioni macchina"
                            : "Azioni elemento"
                  }
                  title={
                    selectedEquipmentDraft || selectedEquipment
                      ? "Azioni apparecchio"
                      : selectedHeatPumpDraft || selectedHydronic
                        ? "Azioni pompa di calore"
                        : selectedTerminal
                          ? "Azioni bocchetta"
                          : selectedMachine
                            ? "Azioni macchina"
                            : "Azioni elemento"
                  }
                >
                  <DotsThree size={22} aria-hidden="true" />
                </summary>
                <div className={styles.actionMenu}>
                  {selectedId && (selectedEquipment || selectedMachine || selectedTerminal || selectedHydronic) && (
                    <DeviceQuickPanel project={project} id={selectedId} />
                  )}
                  {copyCategory(project, selectedId) &&
                    !(
                      selectedTerminal &&
                      needsTerminalReconfiguration(selectedTerminal)
                    ) && (
                      <button
                        className="bottone"
                        onClick={() => {
                          if (!selectedId) return;
                          const category = copyCategory(project, selectedId)!;
                          start("copyProperties");
                          setCopySourceId(selectedId);
                          if (mainPlan)
                            useProjectStore
                              .getState()
                              .select({ kind: "device", id: selectedId });
                          setNotice(
                            `Modello scelto: clicca ${copyCategoryLabels[category]} da rendere uguali (modello, taglia, finitura e opzioni).`,
                          );
                        }}
                      >
                        <Copy aria-hidden="true" />
                        Copia proprietà
                      </button>
                    )}
                  {selectedTerminal?.systemId && (
                    <button
                      className="bottone"
                      onClick={() =>
                        commit((current) =>
                          connectTerminalOnPlan(
                            current,
                            selectedTerminal.id,
                            null,
                          ),
                        )
                      }
                    >
                      <LinkBreak aria-hidden="true" />
                      Scollega
                    </button>
                  )}
                  <button className="bottone pericolo" onClick={deleteSelected}>
                    <Trash aria-hidden="true" />
                    Elimina
                  </button>
                  <button
                    className="bottone"
                    disabled={!past.length}
                    onClick={undo}
                  >
                    <ArrowCounterClockwise aria-hidden="true" />
                    Annulla ultima modifica
                  </button>
                </div>
              </details>
            )}
            {!selectedDraft &&
              !selectedEquipmentDraft &&
              !selectedEquipment &&
              !selectedMachine &&
              !selectedTerminal &&
              !selectedHeatPumpDraft &&
              !selectedHydronic && (
                <details className={styles.moreActions}>
                  <summary
                    className={styles.iconSummary}
                    aria-label="Altre azioni"
                    title="Altre azioni"
                  >
                    <DotsThree size={22} aria-hidden="true" />
                  </summary>
                  <div className={styles.actionMenu}>
                    <button
                      className="bottone"
                      disabled={!past.length}
                      onClick={undo}
                    >
                      <ArrowCounterClockwise aria-hidden="true" />
                      Annulla ultima modifica
                    </button>
                  </div>
                </details>
              )}
          </div>
          {system && balance && returnBalance && (
            <div className={styles.balance} role="status">
              <div className={styles.balanceIdentity}>
                {systems.length === 1 ? (
                  <>
                    <span className={styles.balanceCode}>
                      {machineCodes.get(system.id) ?? "Macchina"}
                    </span>
                    <strong>
                      {system.genericMachine?.model ??
                        system.name ??
                        system.manufacturer}
                    </strong>
                  </>
                ) : (
                  <label className={styles.balanceSelect}>
                    <span>Bilancio</span>
                    <select
                      aria-label="Bilancio della macchina"
                      value={system.id}
                      onChange={(event) => setActiveSystemId(event.target.value)}
                    >
                      {systems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {machineCodes.get(item.id) ?? item.name} ·{" "}
                          {item.genericMachine?.model ?? item.productId} ·{" "}
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <ul className={styles.balanceMeters}>
                {[
                  { label: "Mandata", meter: balance },
                  { label: "Ripresa", meter: returnBalance },
                ].map(({ label, meter }) => {
                  const short = meter.remaining > 0;
                  const share =
                    meter.required > 0
                      ? Math.min(100, (meter.installed / meter.required) * 100)
                      : 100;
                  return (
                    <li
                      key={label}
                      className={short ? styles.meterShort : styles.meterOk}
                    >
                      <div className={styles.meterText}>
                        <span className={styles.meterLabel}>{label}</span>
                        <span className={styles.meterValue}>
                          {formatNumber(meter.installed, 0)} /{" "}
                          {formatNumber(meter.required, 0)} m³/h
                        </span>
                      </div>
                      <span className={styles.meterTrack} aria-hidden="true">
                        <span style={{ width: `${share}%` }} />
                      </span>
                      <span className={styles.meterNote}>
                        {short ? (
                          <>
                            Mancano{" "}
                            <strong>{formatNumber(meter.remaining, 0)} m³/h</strong>
                          </>
                        ) : (
                          "Portata coperta"
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {missingMachinePlenums(project, system.id).map((use) => (
                <p className={styles.balanceAlert} key={use} role="alert">
                  <WarningCircle aria-hidden="true" />
                  Manca il plenum di{" "}
                  {use === "supply" ? "mandata" : "ripresa"} davanti alla
                  macchina: i flessibili restano agganciati in aria.
                </p>
              ))}
            </div>
          )}
          <p
            className={styles.status}
            hidden={mainPlan && drawingTool !== "select"}
          >
            {instruction}
          </p>
          {ductVerdict && (
            <p
              role="status"
              className={`anteprima-canale ${ductVerdict.ok ? "libero" : "bloccato"}`}
            >
              {ductVerdict.ok ? "✓" : "⚠"} {ductVerdict.message}
            </p>
          )}
          {notice && !error && (
            <NotificationToast message={notice} tone="info" />
          )}
          {drafts.length > 0 && (
            <p className="nota">
              {drafts.length} elementi da configurare, salvati nel progetto.
              Esclusi da calcoli e computi.
            </p>
          )}
          <div className={styles.canvas}>
            <Editor2D
              editFlexible={editFlexible}
              onCloseFlexible={onCloseFlexible}
              configuration={{
                project: visibleProject,
                floorId: room.floorId,
                allowDrawing: mainPlan,
                captureAll: mode !== "select",
                dragDevices: mode === "move",
                dragRooms: mode === "move" && moveRooms,
                onMoveDevice: moveDevice,
                deviceIds: [
                  ...project.plenums.map((item) => item.id),
                  ...project.radiators.map((item) => item.id),
                  ...(project.fanCoils ?? []).map((item) => item.id),
                  ...project.hvacSystems
                    .filter(
                      (item) => item.type === "split" || item.type === "vrv",
                    )
                    .flatMap((item) => item.indoorUnits.map((unit) => unit.id)),
                  ...(project.hydronicSystems ?? []).map(
                    (item) => item.outdoorUnit.id,
                  ),
                  ...terminals.map((item) => item.id),
                  ...(project.wallControls ?? []).map((item) => item.id),
                  ...systems.flatMap((item) =>
                    item.indoorUnits.map((unit) => unit.id),
                  ),
                ],
                instruction:
                  mainPlan && drawingTool !== "select" ? undefined : "",
                selectedDeviceIds: selectedTerminal
                  ? members.map((item) => item.id)
                  : selectedId
                    ? [selectedId]
                    : [],
                onPick: pick,
                onHover: (point) => {
                  if (mode !== "select") setCursor(point);
                },
                backgroundOverlay: (
                  <>
                    {planDucts
                      .filter(
                        ({ duct }) => !editFlexible || duct.kind !== "flexible",
                      )
                      .map(({ duct, points, widthM }) => (
                        <g
                          key={duct.id}
                          data-testid="duct-2d"
                          data-collision={
                            ductCollisions.has(duct.id) ? "true" : undefined
                          }
                          pointerEvents="none"
                          aria-hidden="true"
                        >
                          {duct.kind === "flexible" ? (
                            <>
                              <polyline
                                points={points
                                  .map((p) => `${p.x},${p.y}`)
                                  .join(" ")}
                                fill="none"
                                stroke="#243238"
                                strokeWidth={widthM + 0.025}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                              <polyline
                                points={points
                                  .map((p) => `${p.x},${p.y}`)
                                  .join(" ")}
                                className="percorso-pianta"
                                fill="none"
                                stroke={
                                  ductCollisions.has(duct.id)
                                    ? "#dc2626"
                                    : "#eef3f6"
                                }
                                strokeWidth={widthM}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </>
                          ) : (
                            points.slice(1).map((end, index) => {
                              const polygon = ductSegmentPolygon(
                                points[index],
                                end,
                                widthM,
                              );
                              return polygon ? (
                                <polygon
                                  key={index}
                                  points={polygon}
                                  className="percorso-pianta"
                                  fill="#eef3f6"
                                  stroke="#243238"
                                  strokeWidth={0.02}
                                  strokeLinejoin="round"
                                />
                              ) : null;
                            })
                          )}
                          {duct.kind !== "flexible" &&
                            points
                              .slice(1)
                              .map((end, index) => (
                                <circle
                                  key={`joint-${index}`}
                                  cx={end.x}
                                  cy={end.y}
                                  r={widthM / 2}
                                  fill="#eef3f6"
                                  stroke="#243238"
                                  strokeWidth={0.02}
                                />
                              ))}
                          {duct.diameterMm ? (
                            <circle
                              cx={points.at(-1)!.x}
                              cy={points.at(-1)!.y}
                              r={duct.diameterMm / 2000}
                              fill="#ffffff"
                              stroke="#243238"
                              strokeWidth={0.02}
                            />
                          ) : null}
                        </g>
                      ))}
                    {pointTerminals
                      .filter((item) => item.systemId)
                      .filter(
                        (item) =>
                          !mainPlan ||
                          (renderingProject.airTerminals.some(
                            (terminal) => terminal.id === item.id,
                          ) &&
                            renderingProject.hvacSystems.some(
                              (system) => system.id === item.systemId,
                            )),
                      )
                      .map((terminal) => {
                        const machine = systems.find(
                          (item) => item.id === terminal.systemId,
                        )?.indoorUnits[0];
                        if (!machine) return null;
                        const route = indoorRoute(
                          project,
                          room.floorId,
                          nearestFootprintEdge(machine, terminal.position),
                          connectionFootprintEdge(terminal, machine.position),
                        );
                        return (
                          <g
                            key={terminal.id}
                            data-testid="air-connection"
                            pointerEvents="none"
                          >
                            <polyline
                              points={route
                                .map((p) => `${p.x},${p.y}`)
                                .join(" ")}
                              fill="none"
                              stroke="var(--tinta)"
                              strokeWidth={0.025}
                              strokeDasharray="0.09 0.05"
                            />
                          </g>
                        );
                      })}
                  </>
                ),
                overlay: (
                  <>
                    {cursor &&
                      [
                        "machine",
                        "point",
                        "radiator",
                        "fanCoil",
                        "split",
                        "vrv",
                        "heatPump",
                      ].includes(mode) && (
                        <g
                          data-testid="insertion-preview"
                          pointerEvents="none"
                          opacity={0.7}
                        >
                          <rect
                            x={cursor.x - (mode !== "point" ? 0.4 : 0.25)}
                            y={cursor.y - 0.12}
                            width={mode !== "point" ? 0.8 : 0.5}
                            height={0.24}
                            fill="var(--ambra-tenue)"
                            stroke="var(--ambra)"
                            strokeWidth={0.03}
                            strokeDasharray="0.06 0.04"
                          />
                          <text
                            x={cursor.x}
                            y={cursor.y - 0.2}
                            fontSize={0.14}
                            textAnchor="middle"
                            fill="var(--ambra)"
                          >
                            Da configurare
                          </text>
                        </g>
                      )}
                    {cursor && previewOrigin && (
                      <polyline
                        data-testid="connection-preview"
                        points={(previewRoute.length
                          ? previewRoute
                          : [previewOrigin, cursor]
                        )
                          .map((p) => `${p.x},${p.y}`)
                          .join(" ")}
                        fill="none"
                        stroke={
                          previewRoute.length ? "var(--tinta)" : "var(--rosso)"
                        }
                        strokeWidth={0.04}
                        strokeDasharray="0.08 0.06"
                        pointerEvents="none"
                      />
                    )}
                    {ductAnchorPoint && (
                      <g data-testid="duct-anchor" pointerEvents="none">
                        <circle
                          cx={ductAnchorPoint.x}
                          cy={ductAnchorPoint.y}
                          r={0.16}
                          fill="none"
                          stroke="var(--tinta)"
                          strokeWidth={0.02}
                        />
                        <circle
                          cx={ductAnchorPoint.x}
                          cy={ductAnchorPoint.y}
                          r={0.07}
                          fill="var(--tinta)"
                        />
                      </g>
                    )}
                    {ductPreview.length > 1 && (
                      <polyline
                        data-testid="duct-preview"
                        points={ductPreview
                          .map((p) => `${p.x},${p.y}`)
                          .join(" ")}
                        fill="none"
                        stroke="var(--tinta)"
                        strokeWidth={0.04}
                        strokeDasharray="0.08 0.06"
                        pointerEvents="none"
                      />
                    )}
                  </>
                ),
              }}
            />
          </div>
        </>
      )}
      <FullscreenDialog
        open={hydronicOpen}
        title="Scegli pompa di calore"
        closeLabel="Annulla"
        onClose={() => setHydronicOpen(false)}
        footer={
          <>
            <button className="bottone" onClick={() => setHydronicOpen(false)}>
              Annulla
            </button>
            <button
              className="bottone pieno"
              type="submit"
              form="plan-heat-pump"
              disabled={selectedHydronic?.outdoorUnit.locked}
            >
              Salva
            </button>
          </>
        }
      >
        {hydronicOpen && (selectedHeatPumpDraft || selectedHydronic) && (
          <HydronicPanel
            project={project}
            connectedRooms={hydronicRoomIds(project, selectedId!)}
            connectedCoils={hydronicTargets(project, selectedId!)
              .filter((t) => project.fanCoils?.some((c) => c.id === t.id))
              .map((t) => t.id)}
            floorId={room.floorId}
            systemId={selectedHydronic?.id}
            formId="plan-heat-pump"
            position={
              selectedHeatPumpDraft?.position ??
              selectedHydronic?.outdoorUnit.position
            }
            onPlace={(change) => {
              commit((current) => {
                const next = change(current);
                const placed = movePlacedDevice(
                  next,
                  selectedHydronic?.outdoorUnit.id ??
                    next.hydronicSystems!.at(-1)!.outdoorUnit.id,
                  selectedHeatPumpDraft?.position ??
                    selectedHydronic!.outdoorUnit.position,
                );
                return {
                  ...placed,
                  hydronicSystems: placed.hydronicSystems?.map((system) =>
                    system.id ===
                    (selectedHydronic?.id ?? placed.hydronicSystems!.at(-1)!.id)
                      ? {
                          ...system,
                          terminalIds: hydronicTargets(
                            current,
                            selectedId!,
                          ).map((t) => t.id),
                        }
                      : system,
                  ),
                  heatPumpDrafts: placed.heatPumpDrafts?.filter(
                    (item) => item.id !== selectedHeatPumpDraft?.id,
                  ),
                };
              });
              if (!useProjectStore.getState().error) {
                const system =
                  useProjectStore
                    .getState()
                    .project!.hydronicSystems!.find(
                      (item) => item.id === selectedHydronic?.id,
                    ) ??
                  useProjectStore.getState().project!.hydronicSystems!.at(-1)!;
                setSelectedId(system.outdoorUnit.id);
                if (mainPlan)
                  useProjectStore
                    .getState()
                    .select({ kind: "device", id: system.outdoorUnit.id });
                setHydronicOpen(false);
                setNotice("Macchina configurata e salvata.");
              }
            }}
          />
        )}
      </FullscreenDialog>
      <FullscreenDialog
        open={!!equipmentTarget}
        title="Configura apparecchio"
        closeLabel="Annulla"
        onClose={() => setEquipmentTarget(null)}
        footer={
          <>
            <button
              className="bottone"
              onClick={() => setEquipmentTarget(null)}
            >
              Annulla
            </button>
            <button
              className="bottone pieno"
              disabled={selectedEquipment?.locked}
              onClick={() => {
                const button = saveEquipmentButton.current;
                if (button && !button.disabled) button.click();
                else
                  useProjectStore
                    .getState()
                    .setError(
                      button?.dataset.blockedReason ??
                        "Scegli un modello e una taglia prima di salvare: senza il modello non c’è niente da posare.",
                    );
              }}
            >
              Salva
            </button>
          </>
        }
      >
        {equipmentTarget &&
          equipmentRoom &&
          (() => {
            // Il pavimento radiante non ha un pannello posizionale: si
            // configura solo dall'inspector di stanza (Properties), mai qui.
            if (equipmentTarget.installation.type === "floorHeating")
              return null;
            const Panel =
              equipmentTarget.installation.type === "radiator"
                ? RadiatorPanel
                : equipmentTarget.installation.type === "fanCoil"
                  ? FanCoilPanel
                  : equipmentTarget.installation.type === "vrv"
                    ? VrvPanel
                    : SplitPanel;
            return (
              <Panel
                key={equipmentTarget.deviceId ?? equipmentTarget.draftId}
                project={equipmentProject}
                room={equipmentRoom}
                installationId={equipmentTarget.installation.id}
                saveButtonRef={saveEquipmentButton}
                existingDeviceId={equipmentTarget.deviceId}
                existingDraftId={equipmentTarget.draftId}
                onPlace={(change) => {
                  let placedId: string | undefined;
                  commit((current) => {
                    const oldRadiator = current.radiators.find(
                      (item) => item.id === equipmentTarget.deviceId,
                    );
                    const oldFanCoil = current.fanCoils?.find(
                      (item) => item.id === equipmentTarget.deviceId,
                    );
                    if (oldRadiator?.locked || oldFanCoil?.locked)
                      throw new Error(
                        "Sbloccare l’apparecchio prima di modificarlo.",
                      );
                    let next = change({
                      ...current,
                      radiators: current.radiators.filter(
                        (item) => item.id !== oldRadiator?.id,
                      ),
                      fanCoils: current.fanCoils?.filter(
                        (item) => item.id !== oldFanCoil?.id,
                      ),
                      installations: current.installations.some(
                        (item) => item.id === equipmentTarget.installation.id,
                      )
                        ? current.installations
                        : [
                            ...current.installations,
                            equipmentTarget.installation,
                          ],
                    });
                    const placed =
                      equipmentTarget.installation.type === "radiator"
                        ? next.radiators.find(
                            (device) =>
                              device.installationId ===
                                equipmentTarget.installation.id &&
                              !current.radiators.some(
                                (old) => old.id === device.id,
                              ),
                          )
                        : equipmentTarget.installation.type === "fanCoil"
                          ? next.fanCoils?.find(
                              (device) =>
                                device.installationId ===
                                  equipmentTarget.installation.id &&
                                !current.fanCoils?.some(
                                  (old) => old.id === device.id,
                                ),
                            )
                          : next.hvacSystems
                              .find(
                                (system) =>
                                  system.installationId ===
                                  equipmentTarget.installation.id,
                              )
                              ?.indoorUnits.find(
                                (device) => device.roomId === equipmentRoom.id,
                              );
                    if (!placed)
                      throw new Error("Nessun apparecchio da posizionare.");
                    if (oldRadiator)
                      next = {
                        ...next,
                        radiators: next.radiators.map((item) => {
                          if (item.id === placed.id)
                            return { ...oldRadiator, ...item, id: oldRadiator.id };
                          // Gli altri radiatori mantengono i campi correnti,
                          // ma non il ΔT/resa annullati dal ricalcolo di apply.
                          const other = current.radiators.find(
                            (old) => old.id === item.id,
                          );
                          return other
                            ? {
                                ...other,
                                deltaTK: item.deltaTK,
                                outputW: item.outputW,
                              }
                            : item;
                        }),
                      };
                    if (oldFanCoil)
                      next = {
                        ...next,
                        fanCoils: next.fanCoils?.map((item) =>
                          item.id === placed.id
                            ? {
                                ...oldFanCoil,
                                ...item,
                                id: oldFanCoil.id,
                              }
                            : item,
                        ),
                      };
                    placedId = oldRadiator?.id ?? oldFanCoil?.id ?? placed.id;
                    // Il ventilconvettore sostituito ha già la posa ancorata al vecchio.
                    const moved = oldFanCoil
                      ? next
                      : movePlacedDevice(next, placedId, equipmentTarget.point);
                    return {
                      ...moved,
                      equipmentDrafts: moved.equipmentDrafts?.filter(
                        (item) => item.id !== equipmentTarget.draftId,
                      ),
                      heatPumpDrafts: moved.heatPumpDrafts?.map((pump) => ({
                        ...pump,
                        terminalIds: pump.terminalIds?.map((id) =>
                          id === equipmentTarget.draftId ? placedId! : id,
                        ),
                      })),
                      hydronicSystems: moved.hydronicSystems?.map((pump) => ({
                        ...pump,
                        terminalIds: pump.terminalIds?.map((id) =>
                          id === equipmentTarget.draftId ? placedId! : id,
                        ),
                        fanCoilIds:
                          equipmentTarget.installation.type === "fanCoil" &&
                          pump.terminalIds?.includes(
                            equipmentTarget.draftId ?? "",
                          )
                            ? [...new Set([...pump.fanCoilIds, placedId!])]
                            : pump.fanCoilIds,
                      })),
                    };
                  });
                  if (!useProjectStore.getState().error) {
                    setEquipmentTarget(null);
                    setSelectedId(placedId ?? null);
                    if (mainPlan && placedId)
                      useProjectStore
                        .getState()
                        .select({ kind: "device", id: placedId });
                    setNotice(
                      equipmentTarget.deviceId
                        ? "Configurazione salvata."
                        : "Apparecchio inserito. Il suo impianto è indipendente.",
                    );
                  }
                }}
              />
            );
          })()}
      </FullscreenDialog>
      <FullscreenDialog
        open={terminalOpen && !!selectedRoom && !!position}
        title={
          selectedTerminal
            ? "Configura bocchetta"
            : "Scegli bocchetta sul punto"
        }
        closeLabel="Annulla"
        onClose={() => setTerminalOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="bottone pericolo"
              disabled={members.some((item) => item.locked)}
              onClick={deleteSelected}
            >
              Elimina bocchetta
            </button>
            <button className="bottone" onClick={() => setTerminalOpen(false)}>
              Annulla
            </button>
            <button
              className="bottone pieno"
              onClick={() => {
                if (
                  saveTerminalButton.current &&
                  !saveTerminalButton.current.disabled
                )
                  saveTerminalButton.current.click();
                else
                  useProjectStore
                    .getState()
                    .setError(
                      "Scegli un modello e completa le dimensioni prima di salvare.",
                    );
              }}
            >
              Salva
            </button>
          </>
        }
      >
        {terminalOpen && selectedRoom && position && (
          <RoomAirTerminals
            key={selectedId}
            project={project}
            room={selectedRoom}
            installationId={
              (selectedDraft?.installationId ??
                selectedTerminal?.installationId ??
                project.hvacSystems.find(
                  (item) =>
                    item.id ===
                    (selectedTerminal?.systemId ??
                      selectedTerminal?.pendingSystemId),
                )?.installationId ??
                installation.id) ||
              undefined
            }
            systemId={
              selectedDraft?.machineId ??
              selectedTerminal?.systemId ??
              selectedTerminal?.pendingSystemId ??
              null
            }
            point={position}
            existingTerminalId={selectedTerminal?.id}
            draftId={selectedDraft?.id}
            initialUse={selectedDraft?.use}
            saveButtonRef={saveTerminalButton}
            onPlaced={() => {
              const saved = useProjectStore.getState().project!.airTerminals;
              const added =
                saved.find((item) => item.id === selectedTerminal?.id) ??
                saved.find((item) => item.id === members[0]?.id) ??
                saved.at(-1)!;
              setSelectedId(added.id);
              if (mainPlan)
                useProjectStore
                  .getState()
                  .select({ kind: "device", id: added.id });
              setTerminalOpen(false);
              setNotice(
                added.systemId
                  ? "Bocchetta aggiornata."
                  : "Bocchetta salvata. Usa Collega per associarla a una macchina.",
              );
            }}
          />
        )}
      </FullscreenDialog>
      {machineOpen && selectedRoom && (
        <DuctedMachinePicker
          key={selectedId}
          project={project}
          connectedRooms={connectedRoomIds(
            project,
            selectedMachineSystem?.id ?? selectedDraft!.id,
          )}
          hydronic={[
            ...(project.heatPumpDrafts ?? []),
            ...(project.hydronicSystems ?? []).map((s) => ({
              ...s.outdoorUnit,
              terminalIds: s.terminalIds,
            })),
          ].some((pump) =>
            hydronicTargets(project, pump.id).some((t) => t.id === selectedId),
          )}
          room={selectedRoom}
          installationId={
            selectedMachineSystem?.installationId ??
            selectedDraft?.installationId ??
            installation.id
          }
          systemId={selectedMachineSystem?.id ?? null}
          draftId={
            selectedDraft?.kind === "machine" ? selectedDraft.id : undefined
          }
          initialOpen
          onClosed={() => setMachineOpen(false)}
          onPlace={(change) => {
            commit((current) => {
              const next = change(current);
              const configured = next.hvacSystems.at(-1)!;
              if (!position || !selectedRoom)
                throw new Error(
                  "Inserisci prima la macchina sulla planimetria.",
                );
              return confirmOutsideRoom((force) =>
                configureMachineOnPlan(
                  next,
                  configured.id,
                  selectedRoom.id,
                  position,
                  selectedDraft?.id,
                  force,
                ),
              );
            });
            if (!useProjectStore.getState().error) {
              const configured = useProjectStore
                .getState()
                .project!.hvacSystems.at(-1)!;
              setActiveSystemId(configured.id);
              setSelectedId(configured.indoorUnits[0].id);
              if (mainPlan)
                useProjectStore
                  .getState()
                  .select({ kind: "device", id: configured.indoorUnits[0].id });
              setNotice("Macchina configurata e salvata.");
            }
          }}
        />
      )}
      {!configurationOnly && selectedMachineSystem && !machineOpen && (
        <details className="riquadro-apribile">
          <summary>Canali della macchina selezionata</summary>
          <DuctPanel project={project} systemId={selectedMachineSystem.id} />
        </details>
      )}
    </section>
  );
}
