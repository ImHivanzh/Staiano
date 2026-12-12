import type { Project } from "@/schemas/project";
import { copyTerminalConfiguration } from "@/domain/air-terminals/copy-configuration";
import { footprintInsideRoom } from "@/domain/geometry/footprint";
import {
  fanCoilCoverTypeValid,
  fanCoilDefaultPanelType,
  fanCoilPanelTypeValid,
  fanCoilProductAtVersion,
} from "@/domain/catalogs/fan-coils";
import { fanCoilPlacementValid } from "@/domain/fan-coils/placement";
import { inheritableScenarioId } from "@/domain/scenarios";
import { movePlacedDevice } from "@/domain/geometry/move-device";

export type CopyCategory = "airTerminal" | "radiator" | "fanCoil";

export const copyCategoryLabels: Record<CopyCategory, string> = {
  airTerminal: "bocchette",
  radiator: "radiatori",
  fanCoil: "ventilconvettori",
};

/** Categoria dell'apparecchio per lo strumento «Copia proprietà»; null se non copiabile. */
export function copyCategory(
  project: Project,
  id: string | undefined | null,
): CopyCategory | null {
  if (!id) return null;
  if (project.airTerminals.some((item) => item.id === id)) return "airTerminal";
  if (project.radiators.some((item) => item.id === id)) return "radiator";
  if (project.fanCoils?.some((item) => item.id === id)) return "fanCoil";
  return null;
}

/**
 * Rende l'apparecchio di destinazione uguale al modello: stesso prodotto, taglia,
 * finitura e opzioni. Restano della destinazione solo identità e collocazione
 * (stanza, piano, parete, posizione, orientamento, blocco). Solo fra apparecchi
 * della stessa categoria.
 */
export function copyDeviceProperties(
  project: Project,
  sourceId: string,
  targetId: string,
): Project {
  if (sourceId === targetId)
    throw new Error("Scegli un altro apparecchio come destinazione.");
  const category = copyCategory(project, sourceId);
  // Un punto ancora da configurare conta come il suo apparecchio salvato.
  const targetCategory =
    copyCategory(project, targetId) ??
    (project.ductedDrafts?.some(
      (draft) => draft.id === targetId && draft.kind === "terminal",
    )
      ? "airTerminal"
      : project.equipmentDrafts?.some(
            (draft) => draft.id === targetId && draft.type === "radiator",
          )
        ? "radiator"
        : null);
  if (!category)
    throw new Error("Il modello deve essere una bocchetta, un radiatore o un ventilconvettore.");
  if (category !== targetCategory)
    throw new Error(
      `Copia solo fra apparecchi della stessa categoria: scegli ${copyCategoryLabels[category]}.`,
    );
  if (category === "airTerminal") return copyTerminal(project, sourceId, targetId);
  if (category === "radiator") return copyRadiator(project, sourceId, targetId);
  return copyFanCoil(project, sourceId, targetId);
}

function copyTerminal(project: Project, sourceId: string, targetId: string) {
  const copied = copyTerminalConfiguration(project, sourceId, targetId);
  const source = project.airTerminals.find((t) => t.id === sourceId)!;
  return {
    ...copied,
    airTerminals: copied.airTerminals.map((t) =>
      t.id !== targetId
        ? t
        : {
            ...t,
            // Quota e opzioni commerciali (ponti, kit di continuità…) seguono il modello;
            // colore, profilo e appartenenza a una composizione restano quelli calcolati.
            ...(t.mounting === source.mounting && source.elevationM !== null
              ? { elevationM: source.elevationM }
              : {}),
            ...(source.commercialOptions
              ? {
                  commercialOptions: {
                    ...source.commercialOptions,
                    colorCode: t.commercialOptions?.colorCode,
                    profileCode: t.commercialOptions?.profileCode,
                    linearRunId: t.commercialOptions?.linearRunId,
                    linearRunOrder: t.commercialOptions?.linearRunOrder,
                  },
                }
              : {}),
          },
    ),
  };
}

function copyRadiator(project: Project, sourceId: string, targetId: string) {
  const source = project.radiators.find((r) => r.id === sourceId)!;
  const draft = project.equipmentDrafts?.find(
    (item) => item.id === targetId && item.type === "radiator",
  );
  if (draft) {
    if (draft.floorId !== source.floorId)
      throw new Error("Copia solo fra radiatori dello stesso piano.");
    // Nuova installazione senza ensureInstallations (createInstallation la
    // eseguirebbe su tutto il progetto): gli altri impianti e radiatori
    // restano intatti, nessuno riceve un installationId che non aveva.
    if (!project.rooms.some((room) => room.id === draft.roomId))
      throw new Error("Stanza inesistente.");
    const scenarioId = inheritableScenarioId(project);
    const installationId = crypto.randomUUID();
    // Suffisso libero dai nomi esistenti (length+1 duplica con nomi
    // non contigui, es. dopo eliminazioni).
    const maxImpiantoSuffix = project.installations.reduce((max, item) => {
      const match = /^Impianto (\d+)$/.exec(item.name.trim());
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    const installation: Project["installations"][number] = {
      id: installationId,
      ...(scenarioId ? { scenarioId } : {}),
      name: `Impianto ${
        maxImpiantoSuffix > 0
          ? maxImpiantoSuffix + 1
          : project.installations.length + 1
      }`,
      type: "radiator",
      roomIds: [draft.roomId],
    };
    const withInstallation: Project = {
      ...project,
      installations: [...project.installations, installation],
    };
    const radiatorId = crypto.randomUUID();
    const radiator: Project["radiators"][number] = {
      id: radiatorId,
      installationId,
      roomId: draft.roomId,
      floorId: draft.floorId,
      wallId: null,
      position: draft.position,
      rotation: 0,
      locked: false,
      productId: source.productId,
      catalogVersion: source.catalogVersion,
      widthMm: source.widthMm,
      heightMm: source.heightMm,
      depthMm: source.depthMm,
      elements: source.elements,
      outputW: source.outputW,
      deltaTK: source.deltaTK,
      family: source.family,
      manufacturer: source.manufacturer,
      ...(source.finishes ? { finishes: { ...source.finishes } } : {}),
    };
    let next: Project = {
      ...withInstallation,
      radiators: [...withInstallation.radiators, radiator],
      equipmentDrafts: withInstallation.equipmentDrafts?.filter(
        (item) => item.id !== draft.id,
      ),
    };
    next = movePlacedDevice(next, radiatorId, draft.position);
    const moved = next.radiators.find((r) => r.id === radiatorId)!;
    // Lo snap può agganciare una parete di un'altra stanza dello stesso
    // piano: il nuovo impianto copre solo draft.roomId e lo schema lo
    // rifiuterebbe con un errore generico. Lancia prima: lo store
    // annulla atomicamente e il draft resta intatto.
    if (moved.roomId !== draft.roomId)
      throw new Error("Il radiatore del modello non entra nella stanza scelta.");
    const movedRoom = next.rooms.find((r) => r.id === moved.roomId);
    if (
      movedRoom &&
      !footprintInsideRoom(
        movedRoom,
        moved.position,
        moved.widthMm / 1000,
        moved.depthMm / 1000,
        moved.rotation,
      )
    )
      throw new Error("Il radiatore del modello non entra nella posizione scelta.");
    return next;
  }
  const target = project.radiators.find((r) => r.id === targetId)!;
  if (target.locked)
    throw new Error("Sbloccare il radiatore prima di modificarlo.");
  if (target.floorId !== source.floorId)
    throw new Error("Copia solo fra radiatori dello stesso piano.");
  const room = project.rooms.find((r) => r.id === target.roomId);
  if (
    room &&
    !footprintInsideRoom(
      room,
      target.position,
      source.widthMm / 1000,
      source.depthMm / 1000,
      target.rotation,
    )
  )
    throw new Error("Il radiatore del modello non entra nella posizione scelta.");
  return {
    ...project,
    radiators: project.radiators.map((r) =>
      r.id === targetId
        ? {
            ...r,
            productId: source.productId,
            catalogVersion: source.catalogVersion,
            widthMm: source.widthMm,
            heightMm: source.heightMm,
            depthMm: source.depthMm,
            elements: source.elements,
            outputW: source.outputW,
            deltaTK: source.deltaTK,
            family: source.family,
            manufacturer: source.manufacturer,
            finishes: source.finishes && { ...source.finishes },
          }
        : r,
    ),
  };
}

function copyFanCoil(project: Project, sourceId: string, targetId: string) {
  const source = project.fanCoils!.find((u) => u.id === sourceId)!;
  const target = project.fanCoils!.find((u) => u.id === targetId)!;
  if (target.locked)
    throw new Error("Sbloccare il ventilconvettore prima di modificarlo.");
  if (target.floorId !== source.floorId)
    throw new Error("Copia solo fra ventilconvettori dello stesso piano.");
  const product = fanCoilProductAtVersion(source.productId, source.catalogVersion);
  if (!product)
    throw new Error(
      "Modello ventilconvettore non verificabile nel catalogo originale.",
    );
  if (!product.mountings.includes(target.mounting))
    throw new Error(
      "Il modello non esiste con il montaggio della destinazione (parete o soffitto).",
    );
  const sameMounting = source.mounting === target.mounting;
  let next = {
    ...target,
    productId: source.productId,
    catalogVersion: source.catalogVersion,
    widthMm: source.widthMm,
    heightMm: source.heightMm,
    depthMm: source.depthMm,
    operatingPointIndex: source.operatingPointIndex,
    controllerId: source.controllerId,
    controllerBoard: source.controllerBoard,
    panelType: source.panelType,
    coverType: source.coverType,
    sizePending: source.sizePending,
    ...(sameMounting ? { elevationM: source.elevationM } : {}),
  };
  if (!fanCoilPanelTypeValid(product, next.mounting, next.panelType))
    next = {
      ...next,
      panelType: fanCoilDefaultPanelType(product, next.mounting),
    };
  if (!fanCoilCoverTypeValid(product, next.coverType))
    next = { ...next, coverType: null };
  if (!fanCoilPlacementValid(project, next))
    throw new Error(
      "Il modello non entra nella posizione scelta: sovrapposto o fuori dall’ambiente.",
    );
  return {
    ...project,
    fanCoils: project.fanCoils!.map((u) => (u.id === targetId ? next : u)),
  };
}
