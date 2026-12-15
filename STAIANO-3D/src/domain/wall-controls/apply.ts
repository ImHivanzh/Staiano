import type {
  Point,
  Project,
  Room,
  Wall,
  WallControl,
} from "@/schemas/project";
import {
  positionAlongRoomWall,
  roomWallSpan,
} from "@/domain/geometry/placement";
import { footprintInsideRoom } from "@/domain/geometry/footprint";
import {
  distance,
  onSegment,
  pointInPolygon,
  projection,
} from "@/domain/geometry/primitives";
import { inheritableScenarioId } from "@/domain/scenarios";

/** Franco di click in pianta oltre la mezzeria del muro (spessore/2) per la posa da click. */
const WALL_CLICK_FRANCO_M = 0.25;

/** Ingombro del comando a parete generico: salvato nei dati, letto da render/move. */
export const WALL_CONTROL_SIZE = {
  widthMm: 120,
  depthMm: 15,
  heightMm: 80,
  elevationM: 1.4,
} as const;

function systemOf(project: Project, systemId: string | null) {
  if (!systemId) return null;
  return (
    project.hvacSystems.find((s) => s.id === systemId) ??
    project.hydronicSystems?.find((s) => s.id === systemId) ??
    null
  );
}

/** Il comando comanda un impianto canalizzato o idronico, mai split/VRV. */
const WALL_CONTROL_INSTALLATION_TYPES = [
  "ducted",
  "fanCoil",
  "radiator",
] as const;

function assertInstallationType(project: Project, installationId: string) {
  const installation = project.installations.find(
    (item) => item.id === installationId,
  );
  if (!installation) throw new Error("Impianto inesistente.");
  if (
    !(WALL_CONTROL_INSTALLATION_TYPES as readonly string[]).includes(
      installation.type,
    )
  )
    throw new Error(
      "Il comando a parete richiede un impianto canalizzato o idronico.",
    );
  return installation;
}

function assertSystemsBelong(
  project: Project,
  systemIds: readonly string[],
  installationId: string,
) {
  for (const systemId of systemIds) {
    const system = systemOf(project, systemId);
    if (
      !system ||
      (system.installationId !== undefined &&
        system.installationId !== installationId)
    )
      throw new Error(
        "Il sistema specifico non appartiene all’impianto collegato.",
      );
  }
}

type ServableRoom = Pick<Room, "id" | "floorId">;

/** Stanze servite, chiuse e con scala verificata sul piano, come nella posa automatica. */
function servableRooms(
  project: Project,
  servedRoomIds: readonly string[],
  floorId?: string,
) {
  return project.rooms.filter(
    (room) =>
      servedRoomIds.includes(room.id) &&
      room.geometryStatus === "closed" &&
      (!floorId || room.floorId === floorId) &&
      project.floors.find((floor) => floor.id === room.floorId)?.scaleVerified,
  );
}

/**
 * Cerca la posa sul muro partendo dall'offset preferito (centro per l'auto,
 * proiezione del click per la posa manuale), a passi di 0,1 m evitando
 * finestre e porte: null se span insufficiente o nessuna posizione libera.
 */
function findWallControlPlacement(
  project: Project,
  room: Room,
  wall: Wall,
  preferredOffsetM: number | null,
) {
  const widthM = WALL_CONTROL_SIZE.widthMm / 1000;
  const span = roomWallSpan(room, wall);
  if (!span || span.lengthM < widthM + 0.2) return null;
  const rotation = Math.atan2(
    span.end.y - span.start.y,
    span.end.x - span.start.x,
  );
  // Finestre e porte su questo muro: il comando non deve montare sul vano.
  const openingsOnWall = project.openings.filter(
    (opening) =>
      opening.wallId === wall.id &&
      (opening.type === "window" || opening.type === "door"),
  );
  const hitsOpening = (position: { x: number; y: number }) => {
    // Stessa coordinata delle aperture: distanza dall'origine del muro.
    const along = distance(
      wall.start,
      projection(position, wall.start, wall.end),
    );
    return openingsOnWall.some(
      (opening) =>
        along + widthM / 2 > opening.offsetM &&
        along - widthM / 2 < opening.offsetM + opening.widthM,
    );
  };
  const lo = widthM / 2;
  const hi = span.lengthM - widthM / 2;
  // Dal punto preferito (clamp ai bordi utili), a distanza crescente: deterministico.
  const preferred = Math.max(
    lo,
    Math.min(hi, preferredOffsetM ?? span.lengthM / 2),
  );
  for (let step = 0; ; step++) {
    const offsets =
      step === 0
        ? [preferred]
        : [preferred + step * 0.1, preferred - step * 0.1];
    let exhausted = true;
    for (const offset of offsets) {
      if (offset < lo - 1e-9 || offset > hi + 1e-9) continue;
      exhausted = false;
      const position = positionAlongRoomWall(
        room,
        wall,
        offset,
        WALL_CONTROL_SIZE.depthMm / 1000,
      );
      if (hitsOpening(position)) continue;
      if (
        footprintInsideRoom(
          room,
          position,
          widthM,
          WALL_CONTROL_SIZE.depthMm / 1000,
          rotation,
        )
      )
        return { wall, span, position, rotation };
    }
    if (exhausted) return null;
  }
}

function buildWallControl(
  project: Project,
  installation: ReturnType<typeof assertInstallationType>,
  room: ServableRoom,
  placement: NonNullable<ReturnType<typeof findWallControlPlacement>>,
): WallControl {
  return {
    id: crypto.randomUUID(),
    // Eredita prima lo scenario dell'impianto comandato.
    scenarioId: installation.scenarioId ?? inheritableScenarioId(project),
    installationId: installation.id,
    systemIds: [],
    roomId: room.id,
    floorId: room.floorId,
    wallId: placement.wall.id,
    position: placement.position,
    rotation: placement.rotation,
    widthMm: WALL_CONTROL_SIZE.widthMm,
    depthMm: WALL_CONTROL_SIZE.depthMm,
    heightMm: WALL_CONTROL_SIZE.heightMm,
    elevationM: WALL_CONTROL_SIZE.elevationM,
    on: true,
    mode: "auto",
    setpointC: 21,
    name: "",
    locked: false,
  };
}

/**
 * Aggiunge un comando a parete all'impianto dato: stanza servita più carica
 * (chiusa, scala verificata) che possa ospitarlo, muro utile più lungo,
 * centro a 1,4 m dal pavimento.
 */
export function addWallControl(
  project: Project,
  installationId: string,
): Project {
  const installation = assertInstallationType(project, installationId);
  const rooms = servableRooms(project, installation.roomIds).sort(
    (a, b) => b.designLoadW - a.designLoadW,
  );
  if (!rooms.length)
    throw new Error(
      "Nessuna stanza valida per il comando a parete: chiudere i contorni e verificare la scala dell’impianto.",
    );
  for (const room of rooms) {
    // Dal centro, a distanza crescente: senza finestre vince subito il centro.
    const candidates = project.walls
      .filter((wall) => room.wallIds.includes(wall.id))
      .flatMap((wall) => {
        const placement = findWallControlPlacement(project, room, wall, null);
        return placement ? [placement] : [];
      })
      .sort((a, b) => b.span.lengthM - a.span.lengthM);
    const chosen = candidates[0];
    if (!chosen) continue;
    const control: WallControl = buildWallControl(
      project,
      installation,
      room,
      chosen,
    );
    return {
      ...project,
      wallControls: [...(project.wallControls ?? []), control],
    };
  }
  throw new Error(
    "Nessuna parete utile nelle stanze dell’impianto per il comando a parete.",
  );
}

/** Destinazione di una posa da click: stanza, muro e punto mondo cliccato. */
export type WallControlTarget = {
  roomId: string;
  wallId: string;
  point: Point;
};

/**
 * Risolve il click sulla planimetria: vale solo entro la tolleranza dallo
 * span interno di una stanza servita (mezzeria spessore/2 + franco di click)
 * e mai se il punto sta dentro una stanza non servita, bordo incluso (lato
 * sbagliato del muro condiviso), salvo contenimento — bordo incluso — in una
 * stanza servita. Dentro una stanza servita (bordo incluso) vince quella
 * stanza; sulla mezzeria di un muro condiviso da due stanze servite decide
 * l'ordine stanze del progetto (fallback deterministico).
 * Contorni/scala li valida poi addWallControlAt.
 */
export function resolveWallControlTarget(
  project: Project,
  installationId: string,
  point: Point,
  floorId?: string,
): WallControlTarget | null {
  const installation = project.installations.find(
    (item) => item.id === installationId,
  );
  if (
    !installation ||
    !(WALL_CONTROL_INSTALLATION_TYPES as readonly string[]).includes(
      installation.type,
    )
  )
    return null;
  const inFloor = (room: Room) => !floorId || room.floorId === floorId;
  const onBorder = (room: Room) =>
    room.polygon.some((corner, i) =>
      onSegment(point, corner, room.polygon[(i + 1) % room.polygon.length]),
    );
  const insideOrOnBorder = (room: Room) =>
    pointInPolygon(point, room.polygon) || onBorder(room);
  // Lato sbagliato del muro condiviso: dentro (o sul bordo di) una stanza non
  // servita, mai — salvo che il punto stia anche, bordo incluso, in una
  // stanza servita: sul muro condiviso resta posabile il lato servito.
  if (
    !project.rooms.some(
      (room) =>
        inFloor(room) &&
        installation.roomIds.includes(room.id) &&
        insideOrOnBorder(room),
    ) &&
    project.rooms.some(
      (room) =>
        inFloor(room) &&
        !installation.roomIds.includes(room.id) &&
        insideOrOnBorder(room),
    )
  )
    return null;
  const candidates = project.rooms
    .filter(
      (room) => installation.roomIds.includes(room.id) && inFloor(room),
    )
    .flatMap((room) =>
      project.walls
        .filter((wall) => room.wallIds.includes(wall.id))
        .flatMap((wall) => {
          const span = roomWallSpan(room, wall);
          if (!span) return [];
          const nearest = projection(point, span.start, span.end);
          return [
            {
              room,
              wall,
              nearest,
              gap: distance(point, nearest),
              limit: wall.thickness / 2 + WALL_CLICK_FRANCO_M,
            },
          ];
        }),
    );
  const eligible = candidates.filter((c) => c.gap <= c.limit + 1e-9);
  if (!eligible.length) return null;
  const containing = project.rooms.find(
    (room) =>
      installation.roomIds.includes(room.id) &&
      inFloor(room) &&
      (pointInPolygon(point, room.polygon) || onBorder(room)),
  );
  const byGap = [...eligible].sort((a, b) => a.gap - b.gap);
  const chosen = containing
    ? byGap.find((c) => c.room.id === containing.id)
    : byGap[0];
  if (!chosen) return null;
  return {
    roomId: chosen.room.id,
    wallId: chosen.wall.id,
    point: chosen.nearest,
  };
}

/**
 * Aggiunge il comando sul muro indicato, partendo dal punto cliccato
 * (proiettato sullo span, con clamp ai bordi) e aggirando finestre e porte a
 * passi di 0,1 m come la posa automatica.
 */
export function addWallControlAt(
  project: Project,
  installationId: string,
  target: WallControlTarget,
): Project {
  const installation = assertInstallationType(project, installationId);
  const room = project.rooms.find((item) => item.id === target.roomId);
  if (!room) throw new Error("Stanza inesistente per il comando a parete.");
  if (!installation.roomIds.includes(room.id))
    throw new Error("La stanza non è servita dall’impianto collegato.");
  if (!servableRooms(project, [room.id]).length)
    throw new Error(
      "Nessuna stanza valida per il comando a parete: chiudere i contorni e verificare la scala dell’impianto.",
    );
  const wall = project.walls.find((item) => item.id === target.wallId);
  if (!wall || !room.wallIds.includes(wall.id))
    throw new Error("La parete non appartiene alla stanza scelta.");
  if (wall.floorId !== room.floorId)
    throw new Error("La parete non è sul piano della stanza.");
  const span = roomWallSpan(room, wall);
  const widthM = WALL_CONTROL_SIZE.widthMm / 1000;
  if (span && span.lengthM < widthM + 0.2)
    throw new Error("Parete troppo corta per il comando a parete.");
  if (!span)
    throw new Error("Parete non associata al contorno interno della stanza.");
  const preferredOffsetM = distance(
    projection(target.point, span.start, span.end),
    span.start,
  );
  const placement = findWallControlPlacement(
    project,
    room,
    wall,
    preferredOffsetM,
  );
  if (!placement)
    throw new Error(
      "Nessuna posizione libera su questa parete per il comando a parete.",
    );
  return {
    ...project,
    wallControls: [
      ...(project.wallControls ?? []),
      buildWallControl(project, installation, room, placement),
    ],
  };
}

export type WallControlPatch = Partial<
  Pick<
    WallControl,
    "on" | "mode" | "setpointC" | "name" | "systemIds" | "installationId" | "elevationM"
  >
>;

export function updateWallControl(
  project: Project,
  controlId: string,
  patch: WallControlPatch,
): Project {
  const current = (project.wallControls ?? []).find((c) => c.id === controlId);
  if (!current) throw new Error("Comando a parete inesistente.");
  const installationId = patch.installationId ?? current.installationId;
  const installation = assertInstallationType(project, installationId);
  if (
    patch.installationId !== undefined &&
    patch.installationId !== current.installationId &&
    !installation.roomIds.includes(current.roomId)
  )
    throw new Error(
      "Il comando è in una stanza non servita dal nuovo impianto: spostalo prima o scegli un altro impianto.",
    );
  // Cambiando impianto, i sistemi specifici precedenti non sono più validi.
  const systemIds = [
    ...new Set(
      patch.systemIds ??
        (patch.installationId !== undefined &&
        patch.installationId !== current.installationId
          ? []
          : (current.systemIds ?? [])),
    ),
  ];
  if (systemIds.length > 100)
    throw new Error("Troppe macchine collegate al comando a parete (massimo 100).");
  assertSystemsBelong(project, systemIds, installationId);
  if (
    patch.setpointC !== undefined &&
    (!Number.isFinite(patch.setpointC) ||
      patch.setpointC < 5 ||
      patch.setpointC > 40)
  )
    throw new Error("Setpoint fuori intervallo: da 5 a 40 °C.");
  if (
    patch.elevationM !== undefined &&
    (!Number.isFinite(patch.elevationM) ||
      patch.elevationM < 0 ||
      patch.elevationM > 30)
  )
    throw new Error("Quota del comando non valida.");
  if (patch.name !== undefined && patch.name.length > 60)
    throw new Error("Nome del comando troppo lungo (massimo 60 caratteri).");
  if (
    patch.mode !== undefined &&
    !["heat", "cool", "auto"].includes(patch.mode)
  )
    throw new Error("Modo del comando non valido.");
  const next: WallControl = {
    ...current,
    ...patch,
    installationId,
    systemIds,
    name: patch.name !== undefined ? patch.name.trim() : current.name,
  };
  return {
    ...project,
    wallControls: (project.wallControls ?? []).map((c) =>
      c.id === controlId ? next : c,
    ),
  };
}

/** Collega (additivo e idempotente) una macchina al comando. */
export function connectWallControlToSystem(
  project: Project,
  controlId: string,
  systemId: string,
): Project {
  const current = (project.wallControls ?? []).find((c) => c.id === controlId);
  if (!current) throw new Error("Comando a parete inesistente.");
  const systemIds = (current.systemIds ?? []).includes(systemId)
    ? [...(current.systemIds ?? [])]
    : [...(current.systemIds ?? []), systemId];
  return updateWallControl(project, controlId, { systemIds });
}

/** Scollega una macchina dal comando (le altre restano). */
export function disconnectWallControlFromSystem(
  project: Project,
  controlId: string,
  systemId: string,
): Project {
  const current = (project.wallControls ?? []).find((c) => c.id === controlId);
  if (!current) throw new Error("Comando a parete inesistente.");
  return updateWallControl(project, controlId, {
    systemIds: (current.systemIds ?? []).filter((id) => id !== systemId),
  });
}

/** Toggle salvato per il click in preview F4. */
export function toggleWallControl(project: Project, controlId: string): Project {
  const current = (project.wallControls ?? []).find((c) => c.id === controlId);
  if (!current) throw new Error("Comando a parete inesistente.");
  return updateWallControl(project, controlId, { on: !current.on });
}

export type WallControlAction = "power" | "mode" | "cooler" | "warmer";

/** Azione da click grafico sul display 3D/F4: aggiorna lo stato salvato. */
export function applyWallControlAction(
  project: Project,
  controlId: string,
  action: WallControlAction,
): Project {
  if (action === "power") return toggleWallControl(project, controlId);
  const current = (project.wallControls ?? []).find((c) => c.id === controlId);
  if (!current) throw new Error("Comando a parete inesistente.");
  if (action === "mode") {
    const nextMode =
      current.mode === "heat" ? "cool" : current.mode === "cool" ? "auto" : "heat";
    return updateWallControl(project, controlId, { mode: nextMode });
  }
  const delta = action === "warmer" ? 0.5 : -0.5;
  const setpointC = Math.min(
    40,
    Math.max(5, Math.round((current.setpointC + delta) * 2) / 2),
  );
  return updateWallControl(project, controlId, { setpointC });
}

export function removeWallControl(project: Project, controlId: string): Project {
  return {
    ...project,
    wallControls: (project.wallControls ?? []).filter((c) => c.id !== controlId),
  };
}
