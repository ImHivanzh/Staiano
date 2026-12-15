import type { Project, Room } from "@/schemas/project";
import {
  createInstallation,
  removeInstallation,
} from "@/domain/installations";
import type { RadiantFloorOptions } from "@/domain/thermal/radiant-floor";

/** Opzioni salvabili di una riga a pavimento radiante: solo i campi opzionali dello schema. */
export type FloorHeatingOptions = RadiantFloorOptions;

type FloorHeatingRow = Project["floorHeatingSystems"][number];

/** Solo i campi options con valore (per la riga nuova: undefined esplicito = assente). */
function definedOptions(
  options: FloorHeatingOptions | undefined,
): FloorHeatingOptions {
  if (!options) return {};
  return Object.fromEntries(
    Object.entries(options).filter(([, value]) => value !== undefined),
  ) as FloorHeatingOptions;
}

function withFloorHeatingRoom(project: Project, roomId: string): Project {
  return {
    ...project,
    rooms: project.rooms.map((room) =>
      room.id === roomId ? { ...room, systemType: "floorHeating" as const } : room,
    ),
  };
}

/** Precedenza speculare a removeInstallation/recomputeProject per la stanza senza più riga radiante. */
function fallbackSystemType(project: Project, roomId: string): Room["systemType"] {
  return (
    project.hvacSystems.find((system) => system.roomIds.includes(roomId))
      ?.type ??
    (project.radiators.some((device) => device.roomId === roomId)
      ? "radiator"
      : (project.floorHeatingSystems ?? []).some(
          (row) => row.roomId === roomId,
        )
        ? "floorHeating"
        : (project.fanCoils ?? []).some((device) => device.roomId === roomId)
          ? "fanCoil"
          : (project.installations.find((item) =>
              item.roomIds.includes(roomId),
            )?.type ?? "none"))
  );
}

/**
 * Aggiorna la riga pavimento radiante della stanza creando, se manca,
 * l'installazione dedicata (mai dal flusso equipmentDraft/onPlace).
 * Restituisce un progetto nuovo, come gli altri apply di dominio.
 */
export function upsertFloorHeatingSystem(
  project: Project,
  input: { roomId: string; options?: FloorHeatingOptions },
): Project {
  const room = project.rooms.find((item) => item.id === input.roomId);
  if (!room) throw new Error("Stanza inesistente.");
  const options = definedOptions(input.options);
  const existing = (project.floorHeatingSystems ?? []).find(
    (row) => row.roomId === input.roomId,
  );
  if (existing) {
    // Aggiornamento parziale: chiave assente = valore invariato; chiave
    // presente con undefined = campo rimosso dalla riga (es. passo manuale
    // che torna automatico).
    const updated: FloorHeatingRow = { ...existing };
    for (const [key, value] of Object.entries(input.options ?? {})) {
      if (value === undefined)
        delete updated[key as keyof FloorHeatingOptions];
      else (updated as Record<string, unknown>)[key] = value;
    }
    return withFloorHeatingRoom(
      {
        ...project,
        floorHeatingSystems: (project.floorHeatingSystems ?? []).map((row) =>
          row.id === existing.id ? updated : row,
        ),
      },
      input.roomId,
    );
  }
  const withInstallation = createInstallation(
    project,
    "floorHeating",
    input.roomId,
  );
  // createInstallation accoda la nuova installazione: l'ultima, anche se
  // ensureInstallations ha prima materializzato backfill per altri apparecchi.
  const installation = withInstallation.installations.at(-1);
  if (!installation || installation.type !== "floorHeating")
    throw new Error("Impianto pavimento radiante non creato.");
  const row: FloorHeatingRow = {
    id: crypto.randomUUID(),
    installationId: installation.id,
    roomId: input.roomId,
    ...options,
  };
  return withFloorHeatingRoom(
    {
      ...withInstallation,
      floorHeatingSystems: [
        ...(withInstallation.floorHeatingSystems ?? []),
        row,
      ],
    },
    input.roomId,
  );
}

/**
 * Rimuove la riga pavimento radiante della stanza. Se l'installazione resta
 * senza stanze viene rimossa con removeInstallation sulla copia già senza
 * riga (la cascata resetta il systemType della stanza, ordine compreso).
 * Senza riga è un no-op: restituisce lo stesso progetto, come removeWallControl.
 */
export function removeFloorHeatingSystem(
  project: Project,
  roomId: string,
): Project {
  const row = (project.floorHeatingSystems ?? []).find(
    (item) => item.roomId === roomId,
  );
  if (!row) return project;
  const withoutRow: Project = {
    ...project,
    floorHeatingSystems: (project.floorHeatingSystems ?? []).filter(
      (item) => item.id !== row.id,
    ),
  };
  const installation = project.installations.find(
    (item) => item.id === row.installationId,
  );
  if (!installation) return withoutRow;
  const remainingRoomIds = installation.roomIds.filter((id) => id !== roomId);
  if (remainingRoomIds.length === 0)
    return removeInstallation(withoutRow, installation.id);
  const installations = project.installations.map((item) =>
    item.id === installation.id ? { ...item, roomIds: remainingRoomIds } : item,
  );
  const next: Project = { ...withoutRow, installations };
  return {
    ...next,
    rooms: next.rooms.map((room) =>
      room.id === roomId
        ? { ...room, systemType: fallbackSystemType(next, roomId) }
        : room,
    ),
  };
}
