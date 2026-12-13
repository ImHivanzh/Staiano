import type { Project, WallControl } from "@/schemas/project";
import {
  positionAlongRoomWall,
  roomWallSpan,
} from "@/domain/geometry/placement";
import { footprintInsideRoom } from "@/domain/geometry/footprint";
import { distance, projection } from "@/domain/geometry/primitives";
import { inheritableScenarioId } from "@/domain/scenarios";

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
const WALL_CONTROL_INSTALLATION_TYPES = ["ducted", "fanCoil", "radiator"] as const;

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

function assertSystemBelongs(
  project: Project,
  systemId: string | null,
  installationId: string,
) {
  if (!systemId) return;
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
  const rooms = project.rooms
    .filter(
      (room) =>
        installation.roomIds.includes(room.id) &&
        room.geometryStatus === "closed" &&
        project.floors.find((floor) => floor.id === room.floorId)
          ?.scaleVerified,
    )
    .sort((a, b) => b.designLoadW - a.designLoadW);
  if (!rooms.length)
    throw new Error(
      "Nessuna stanza valida per il comando a parete: chiudere i contorni e verificare la scala dell’impianto.",
    );
  for (const room of rooms) {
    const widthM = WALL_CONTROL_SIZE.widthMm / 1000;
    const candidates = project.walls
      .filter((wall) => room.wallIds.includes(wall.id))
      .flatMap((wall) => {
        const span = roomWallSpan(room, wall);
        if (!span || span.lengthM < widthM + 0.2) return [];
        const rotation = Math.atan2(
          span.end.y - span.start.y,
          span.end.x - span.start.x,
        );
        // Finestre su questo muro: il comando non deve montare sul montante.
        const windows = project.openings.filter(
          (opening) => opening.wallId === wall.id && opening.type === "window",
        );
        const hitsWindow = (position: { x: number; y: number }) => {
          // Stessa coordinata delle aperture: distanza dall'origine del muro.
          const along = distance(
            wall.start,
            projection(position, wall.start, wall.end),
          );
          return windows.some(
            (opening) =>
              along + widthM / 2 > opening.offsetM &&
              along - widthM / 2 < opening.offsetM + opening.widthM,
          );
        };
        // Dal centro, a distanza crescente (passi di 0,1 m): deterministico.
        // Senza finestre vince subito il centro, comportamento invariato.
        const center = span.lengthM / 2;
        const lo = widthM / 2;
        const hi = span.lengthM - widthM / 2;
        for (let step = 0; ; step++) {
          const offsets =
            step === 0 ? [center] : [center + step * 0.1, center - step * 0.1];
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
            if (hitsWindow(position)) continue;
            if (
              footprintInsideRoom(
                room,
                position,
                widthM,
                WALL_CONTROL_SIZE.depthMm / 1000,
                rotation,
              )
            )
              return [{ wall, span, position, rotation }];
          }
          if (exhausted) return [];
        }
      })
      .sort((a, b) => b.span.lengthM - a.span.lengthM);
    const chosen = candidates[0];
    if (!chosen) continue;
    const control: WallControl = {
      id: crypto.randomUUID(),
      // Eredita prima lo scenario dell'impianto comandato.
      scenarioId: installation.scenarioId ?? inheritableScenarioId(project),
      installationId,
      systemId: null,
      roomId: room.id,
      floorId: room.floorId,
      wallId: chosen.wall.id,
      position: chosen.position,
      rotation: chosen.rotation,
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
    return { ...project, wallControls: [...(project.wallControls ?? []), control] };
  }
  throw new Error(
    "Nessuna parete utile nelle stanze dell’impianto per il comando a parete.",
  );
}

export type WallControlPatch = Partial<
  Pick<
    WallControl,
    "on" | "mode" | "setpointC" | "name" | "systemId" | "installationId" | "elevationM"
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
  // Cambiando impianto, il sistema specifico precedente non è più valido.
  const systemId =
    patch.systemId !== undefined
      ? patch.systemId
      : patch.installationId !== undefined &&
          patch.installationId !== current.installationId
        ? null
        : current.systemId;
  assertSystemBelongs(project, systemId, installationId);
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
    systemId,
    name: patch.name !== undefined ? patch.name.trim() : current.name,
  };
  return {
    ...project,
    wallControls: (project.wallControls ?? []).map((c) =>
      c.id === controlId ? next : c,
    ),
  };
}

/** Toggle salvato per il click in preview F4. */
export function toggleWallControl(project: Project, controlId: string): Project {
  const current = (project.wallControls ?? []).find((c) => c.id === controlId);
  if (!current) throw new Error("Comando a parete inesistente.");
  return updateWallControl(project, controlId, { on: !current.on });
}

export function removeWallControl(project: Project, controlId: string): Project {
  return {
    ...project,
    wallControls: (project.wallControls ?? []).filter((c) => c.id !== controlId),
  };
}
