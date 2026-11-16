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
  // Un punto bocchetta ancora da configurare conta come bocchetta.
  const targetCategory =
    copyCategory(project, targetId) ??
    (project.ductedDrafts?.some(
      (draft) => draft.id === targetId && draft.kind === "terminal",
    )
      ? "airTerminal"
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
