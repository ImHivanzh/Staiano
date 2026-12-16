import type { Project } from "@/schemas/project";
import { ductedRoomAllocation } from "../ducted/apply";
import { ductedMaximumAirflow } from "../ducted/machine";
import { installationRoom } from "../installations";

export function terminalAirflowBalance(
  project: Project,
  systemId: string,
  use: "supply" | "return",
  roomId?: string,
) {
  const system = project.hvacSystems.find((item) => item.id === systemId);
  const required = system
    ? use === "supply" && roomId
      ? (ductedRoomAllocation(project, roomId, system.installationId, systemId)
          ?.airflowM3h ?? 0)
      : (ductedMaximumAirflow(system) ?? 0)
    : 0;
  const installed = project.airTerminals
    .filter(
      (item) =>
        item.systemId === systemId &&
        item.use === use &&
        (use === "return" || !roomId || item.roomId === roomId),
    )
    .reduce((sum, item) => sum + item.availableAirflowM3h, 0);
  return {
    required,
    installed,
    remaining: Math.max(0, required - installed),
    excess: Math.max(0, installed - required),
  };
}

type Terminal = Project["airTerminals"][number];

/** Punto fisico: i moduli di una run valgono 1, come i pezzi sullo stesso pointIndex. */
function physicalPointKey(terminal: Terminal): string {
  const runId = terminal.commercialOptions?.linearRunId;
  if (runId) return `run:${runId}`;
  if (terminal.pointIndex != null)
    return `point:${terminal.use}:${terminal.roomId}:${terminal.pointIndex}`;
  return terminal.id;
}

export function terminalSizingFlow(input: {
  project: Project;
  systemId: string;
  use: "supply" | "return";
  roomId: string;
  totalAirflowM3h: number;
  currentTerminalId?: string;
}) {
  const { project, systemId, use, roomId, totalAirflowM3h } = input;
  const system = project.hvacSystems.find((item) => item.id === systemId);
  const rawScopeIds =
    use === "supply" || !system
      ? [roomId]
      : [...new Set([...system.roomIds, roomId])];
  // Come distributeAirflow: le stanze escluse non generano punti di ripresa
  // fantasma. La stanza corrente resta sempre in scope (caso limite).
  const scopeIds =
    use === "return"
      ? rawScopeIds.filter(
          (id) =>
            id === roomId ||
            !project.rooms.find((room) => room.id === id)
              ?.conditioningExclusion,
        )
      : rawScopeIds;
  const scopeRooms = scopeIds.flatMap((id) => {
    const raw = project.rooms.find((room) => room.id === id);
    return raw
      ? [installationRoom(project, raw, system?.installationId)]
      : [];
  });
  const plannedPoints = scopeRooms.reduce(
    (sum, room) =>
      sum + (use === "supply" ? room.supplyPoints : room.returnPoints),
    0,
  );
  const current = input.currentTerminalId
    ? project.airTerminals.find((item) => item.id === input.currentTerminalId)
    : undefined;
  const currentKey =
    current && current.use === use ? physicalPointKey(current) : null;
  const inScope = project.airTerminals.filter(
    (item) =>
      item.systemId === systemId &&
      item.use === use &&
      scopeIds.includes(item.roomId) &&
      (currentKey === null || physicalPointKey(item) !== currentKey),
  );
  const placedPoints = new Set(inScope.map(physicalPointKey)).size;
  const installedExcl = inScope.reduce(
    (sum, item) => sum + item.availableAirflowM3h,
    0,
  );
  const remainingAirflowM3h = Math.max(0, totalAirflowM3h - installedExcl);
  // Punti già messi in pianta ma non configurati: dividono la portata anche se
  // la stanza ne dichiara meno. In modifica il punto corrente è uno in più.
  const drafts = (project.ductedDrafts ?? []).filter(
    (draft) =>
      draft.kind === "terminal" &&
      draft.use === use &&
      draft.installationId === system?.installationId &&
      scopeIds.includes(draft.roomId),
  ).length;
  const sizingPoints = Math.max(
    1,
    plannedPoints - placedPoints,
    drafts + (currentKey === null ? 0 : 1),
  );
  return {
    totalAirflowM3h,
    remainingAirflowM3h,
    plannedPoints,
    placedPoints,
    sizingPoints,
    totalPoints: placedPoints + sizingPoints,
  };
}
