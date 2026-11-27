import type { Project } from "@/schemas/project";
import { ductLength, ductRoute } from "@/domain/ducted/routes";

export type RoomFlexibleDuctMeters = {
  roomId: string;
  name: string;
  supplyM: number;
  returnM: number;
};

export type FlexibleDuctMeterLine = {
  roomId: string;
  roomName: string;
  use: "supply" | "return";
  diameterMm: number;
  productId: string | null;
  meters: number;
};

const polylineLength = (points: { x: number; y: number; elevationM: number }[]) =>
  points
    .slice(1)
    .reduce(
      (sum, point, index) =>
        sum +
        Math.hypot(
          point.x - points[index].x,
          point.y - points[index].y,
          point.elevationM - points[index].elevationM,
        ),
      0,
    );

/** Metri del tratto: curva reale se valida, altrimenti la polilinea geometrica. */
function ductMeters(
  project: Project,
  duct: NonNullable<Project["ducts"]>[number],
) {
  const points = ductRoute(project, duct);
  if (points.length < 2) return null;
  return (
    ductLength(points, duct.diameterMm ?? 160, duct.flexibleProductId) ??
    polylineLength(points)
  );
}

/** Righe per Danea: ambiente + uso + diametro, pronte per la distinta. */
export function flexibleDuctMeterLines(
  project: Project,
): FlexibleDuctMeterLine[] {
  const lines = new Map<string, FlexibleDuctMeterLine>();
  for (const duct of project.ducts ?? []) {
    if (duct.kind !== "flexible" || !duct.terminalId) continue;
    const terminal = project.airTerminals.find(
      (item) => item.id === duct.terminalId,
    );
    if (!terminal) continue;
    const meters = ductMeters(project, duct);
    if (meters === null) continue;
    const room = project.rooms.find((item) => item.id === terminal.roomId);
    const diameterMm = duct.diameterMm ?? 160;
    const key = `${room?.id ?? "senza"}|${terminal.use}|${diameterMm}|${duct.flexibleProductId ?? ""}`;
    const entry = lines.get(key) ?? {
      roomId: room?.id ?? "senza-ambiente",
      roomName: room?.name ?? "Senza ambiente",
      use: terminal.use,
      diameterMm,
      productId: duct.flexibleProductId ?? null,
      meters: 0,
    };
    entry.meters += meters;
    lines.set(key, entry);
  }
  return [...lines.values()].sort(
    (a, b) =>
      a.roomName.localeCompare(b.roomName, "it") ||
      a.use.localeCompare(b.use) ||
      a.diameterMm - b.diameterMm,
  );
}

/**
 * Metri stimati di flessibile per ambiente servito: ogni ramo è contato nella
 * stanza della sua bocchetta, separando mandata e ripresa.
 */
export function flexibleDuctMetersByRoom(
  project: Project,
): RoomFlexibleDuctMeters[] {
  const rooms = new Map<string, RoomFlexibleDuctMeters>();
  for (const duct of project.ducts ?? []) {
    if (duct.kind !== "flexible" || !duct.terminalId) continue;
    const terminal = project.airTerminals.find(
      (item) => item.id === duct.terminalId,
    );
    if (!terminal) continue;
    const length = ductMeters(project, duct);
    if (length === null) continue;
    const room = project.rooms.find((item) => item.id === terminal.roomId);
    const key = room?.id ?? "senza-ambiente";
    const entry = rooms.get(key) ?? {
      roomId: key,
      name: room?.name ?? "Senza ambiente",
      supplyM: 0,
      returnM: 0,
    };
    if (terminal.use === "return") entry.returnM += length;
    else entry.supplyM += length;
    rooms.set(key, entry);
  }
  return [...rooms.values()].sort((a, b) => a.name.localeCompare(b.name, "it"));
}
