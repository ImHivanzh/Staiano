import type { Project } from "@/schemas/project";
import { copyTerminalConfiguration } from "@/domain/air-terminals/copy-configuration";
import { footprintInsideRoom } from "@/domain/geometry/footprint";
import {
  fanCoilCoverTypeValid,
  fanCoilDefaultPanelType,
  fanCoilPanelTypeValid,
  fanCoilProductAtVersion,
  isDuctedFanCoil,
} from "@/domain/catalogs/fan-coils";
import { radiatorProductAtVersion } from "@/domain/catalogs/radiators";
import {
  fanCoilPlacementValid,
  initialFanCoilPose,
} from "@/domain/fan-coils/placement";
import { associateController } from "@/domain/fan-coils/apply";
import { installedFanCoilCapacity } from "@/domain/fan-coils/size";
import { connectedRoomIds } from "@/domain/ducted/plan-connections";
import {
  radiatorHeightUpperBoundMm,
  sizeRadiators,
} from "@/domain/radiators/size";
import { radiatorPointCount } from "@/domain/radiators/point-count";
import { inheritableScenarioId, scenarioProject } from "@/domain/scenarios";
import { movePlacedDevice } from "@/domain/geometry/move-device";
import {
  copyDuctedMachineProperties,
  copySplitIndoorProperties,
} from "@/domain/ducted/copy-machine";

export type CopyCategory =
  | "airTerminal"
  | "radiator"
  | "fanCoil"
  | "ductedMachine"
  | "splitIndoor";

export const copyCategoryLabels: Record<CopyCategory, string> = {
  airTerminal: "bocchette",
  radiator: "radiatori",
  fanCoil: "ventilconvettori",
  ductedMachine: "macchine canalizzate",
  splitIndoor: "unità interne split/VRV",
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
  const hvac = project.hvacSystems.find((system) =>
    system.indoorUnits.some((unit) => unit.id === id),
  );
  if (hvac)
    return hvac.type === "ducted" ? "ductedMachine" : "splitIndoor";
  return null;
}

/**
 * Copia lo stile del modello (prodotto/variante, finiture, ΔT sorgente,
 * controller/pannello impliciti nel prodotto) sulla destinazione, ma
 * ricalcola la taglia sul fabbisogno della stanza di destinazione:
 * elementi/larghezza/resa per i radiatori, punto di funzionamento per i
 * ventilconvettori, punto/lunghezza per le bocchette. Se la variante del modello non copre la quota nemmeno
 * al massimo commerciale lancia un errore prima di qualsiasi scrittura:
 * destinazione intatta (lo store annulla atomicamente il commit).
 * Restano della destinazione identità e collocazione (salvo il draft, che
 * diventa un apparecchio salvato nella sua posizione). Solo stessa categoria.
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
  const draftTarget = project.equipmentDrafts?.find(
    (draft) =>
      draft.id === targetId &&
      (draft.type === "radiator" ||
        draft.type === "fanCoil" ||
        draft.type === "split" ||
        draft.type === "vrv"),
  );
  const targetCategory =
    copyCategory(project, targetId) ??
    (project.ductedDrafts?.some(
      (draft) => draft.id === targetId && draft.kind === "terminal",
    )
      ? "airTerminal"
      : project.ductedDrafts?.some(
          (draft) => draft.id === targetId && draft.kind === "machine",
        )
        ? "ductedMachine"
        : draftTarget
          ? draftTarget.type === "radiator"
            ? "radiator"
            : draftTarget.type === "fanCoil"
              ? "fanCoil"
              : "splitIndoor"
          : null);
  if (!category)
    throw new Error(
      "Il modello deve essere una bocchetta, un radiatore, un ventilconvettore, una macchina canalizzata o un’unità interna split/VRV già configurata.",
    );
  if (category !== targetCategory)
    throw new Error(
      `Copia solo fra apparecchi della stessa categoria: scegli ${copyCategoryLabels[category]}.`,
    );
  if (category === "airTerminal") return copyTerminal(project, sourceId, targetId);
  if (category === "radiator") return copyRadiator(project, sourceId, targetId);
  if (category === "ductedMachine")
    return copyDuctedMachineProperties(project, sourceId, targetId);
  if (category === "splitIndoor")
    return copySplitIndoorProperties(project, sourceId, targetId);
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

/**
 * Scenario della destinazione per il conteggio dei punti radiatore:
 * quello dell'impianto/del draft destinazione se risolvibile (null
 * esplicito = sempre visibile, scenarioProject non filtra), altrimenti
 * lo scenario attivo del progetto.
 */
function destinationScenarioId(
  project: Project,
  raw: string | null | undefined,
): string | null {
  if (raw === null) return null;
  if (raw && project.scenarios.some((s) => s.id === raw)) return raw;
  const active = project.activeScenarioId;
  return active && project.scenarios.some((s) => s.id === active)
    ? active
    : null;
}

/**
 * Nuova installazione manuale senza ensureInstallations (createInstallation
 * la eseguirebbe su tutto il progetto): gli altri impianti e apparecchi
 * restano intatti, nessuno riceve un installationId che non aveva.
 */
function manualInstallation(
  project: Project,
  type: "radiator" | "fanCoil",
  roomId: string,
): Project["installations"][number] {
  const scenarioId = inheritableScenarioId(project);
  // Suffisso libero dai nomi esistenti (length+1 duplica con nomi
  // non contigui, es. dopo eliminazioni).
  const maxImpiantoSuffix = project.installations.reduce((max, item) => {
    const match = /^Impianto (\d+)$/.exec(item.name.trim());
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return {
    id: crypto.randomUUID(),
    ...(scenarioId ? { scenarioId } : {}),
    name: `Impianto ${
      maxImpiantoSuffix > 0
        ? maxImpiantoSuffix + 1
        : project.installations.length + 1
    }`,
    type,
    roomIds: [roomId],
  };
}

/**
 * Taglia radiatore della destinazione: stessa variante e stesso ΔT del
 * modello, elementi minimi commerciali che coprono la quota della stanza
 * destinazione (fabbisogno diviso per i punti nello scenario destinazione).
 * L'incantesimo è sincrono e su una sola variante: sizeRadiators restituisce
 * solo soluzioni che coprono, ordinate per potenza crescente.
 */
function resizedRadiator(
  project: Project,
  source: Project["radiators"][number],
  destRoom: Project["rooms"][number],
  scenarioId: string | null,
  existingDeviceId?: string,
  existingDraftId?: string,
) {
  if (!Number.isFinite(destRoom.designLoadW) || destRoom.designLoadW <= 0)
    throw new Error(
      "La stanza di destinazione non ha un fabbisogno calcolato: impossibile ridimensionare la copia.",
    );
  const variant = radiatorProductAtVersion(
    source.productId,
    source.catalogVersion,
  );
  if (!variant)
    throw new Error(
      "Modello radiatore non verificabile nel catalogo originale.",
    );
  const pointCount = radiatorPointCount(
    scenarioProject(project, scenarioId),
    destRoom.id,
    existingDeviceId,
    existingDraftId,
  );
  const quotaW = destRoom.designLoadW / pointCount;
  const maxHeightMm = Math.min(
    variant.heightMm,
    radiatorHeightUpperBoundMm(destRoom),
  );
  const solutions =
    maxHeightMm > 0
      ? sizeRadiators(quotaW, [variant], source.deltaTK, {
          manufacturer: variant.manufacturer,
          family: variant.family,
          numberOfRadiators: 1,
          maxHeightMm,
        })
      : [];
  const solution = solutions
    .filter((item) => item.totalPowerW >= quotaW)
    .sort((a, b) => a.totalPowerW - b.totalPowerW)[0];
  if (!solution)
    throw new Error(
      `Il modello ${variant.model} non copre il fabbisogno della stanza di destinazione (quota ${Math.round(quotaW)} W): nemmeno al massimo commerciale.`,
    );
  return {
    variant,
    elements: solution.elements[0],
    widthMm: solution.widthsMm[0],
    outputW: solution.totalPowerW,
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
    const destRoom = project.rooms.find((room) => room.id === draft.roomId);
    if (!destRoom) throw new Error("Stanza inesistente.");
    // Ridimensionamento prima di creare impianto/radiatore: se la variante
    // non copre la quota il draft resta intatto.
    const resized = resizedRadiator(
      project,
      source,
      destRoom,
      destinationScenarioId(project, draft.scenarioId),
      undefined,
      draft.id,
    );
    const installation = manualInstallation(project, "radiator", draft.roomId);
    const withInstallation: Project = {
      ...project,
      installations: [...project.installations, installation],
    };
    const radiatorId = crypto.randomUUID();
    const radiator: Project["radiators"][number] = {
      id: radiatorId,
      installationId: installation.id,
      roomId: draft.roomId,
      floorId: draft.floorId,
      wallId: null,
      position: draft.position,
      rotation: 0,
      locked: false,
      productId: source.productId,
      catalogVersion: source.catalogVersion,
      widthMm: resized.widthMm,
      heightMm: resized.variant.heightMm,
      depthMm: resized.variant.depthMm,
      elements: resized.elements,
      outputW: resized.outputW,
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
  if (!room) throw new Error("Stanza inesistente.");
  const installation = project.installations.find(
    (item) => item.id === target.installationId,
  );
  const resized = resizedRadiator(
    project,
    source,
    room,
    destinationScenarioId(project, installation?.scenarioId),
    target.id,
  );
  if (
    !footprintInsideRoom(
      room,
      target.position,
      resized.widthMm / 1000,
      resized.variant.depthMm / 1000,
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
            widthMm: resized.widthMm,
            heightMm: resized.variant.heightMm,
            depthMm: resized.variant.depthMm,
            elements: resized.elements,
            outputW: resized.outputW,
            deltaTK: source.deltaTK,
            family: source.family,
            manufacturer: source.manufacturer,
            finishes: source.finishes && { ...source.finishes },
          }
        : r,
    ),
  };
}

/**
 * Quota riscaldamento della destinazione, stessa logica del pannello
 * (FanCoilPanel.suggest → sizeFanCoils): per i canalizzati il fabbisogno è
 * la somma delle stanze servite dal sistema destinazione; la quota è
 * max(fabbisogno/condivisi, fabbisogno − installato dagli altri), dove i
 * condivisi includono la destinazione (sul draft: salvati in stanza + 1).
 */
function fanCoilQuotaW(
  project: Project,
  destRoom: Project["rooms"][number],
  ducted: boolean,
  targetId: string | undefined,
): number {
  let demandW = destRoom.designLoadW;
  if (ducted && targetId) {
    const servedRoomIds = connectedRoomIds(project, targetId);
    if (servedRoomIds.length)
      demandW = project.rooms
        .filter((room) => servedRoomIds.includes(room.id))
        .reduce((total, room) => total + room.designLoadW, 0);
  }
  if (!Number.isFinite(demandW) || demandW <= 0)
    throw new Error(
      "La stanza di destinazione non ha un fabbisogno calcolato: impossibile ridimensionare la copia.",
    );
  const unitsInRoom = (project.fanCoils ?? []).filter(
    (unit) => unit.roomId === destRoom.id,
  ).length;
  const shareUnits = Math.max(
    1,
    targetId ? unitsInRoom : unitsInRoom + 1,
  );
  const sizingProject = targetId
    ? {
        ...project,
        fanCoils: project.fanCoils?.filter((item) => item.id !== targetId),
      }
    : project;
  const installedW = installedFanCoilCapacity(
    sizingProject,
    destRoom.id,
  ).heatingW;
  return Math.max(
    0,
    shareUnits > 1
      ? Math.max(demandW / shareUnits, demandW - installedW)
      : demandW - installedW,
  );
}

/** Punto di minima velocità la cui potenza in riscaldamento copre la quota. */
function fanCoilCoveringPointIndex(
  product: NonNullable<ReturnType<typeof fanCoilProductAtVersion>>,
  quotaW: number,
): number {
  const covering = product.operatingPoints
    .map((point, index) => ({ point, index }))
    .filter(({ point }) => point.heatingW >= quotaW)
    .sort(
      (a, b) => a.point.heatingW - b.point.heatingW || a.index - b.index,
    );
  const chosen = covering[0];
  if (!chosen)
    throw new Error(
      `Il modello ${product.model} non copre il fabbisogno della stanza di destinazione (quota ${Math.round(quotaW)} W): nemmeno alla massima velocità.`,
    );
  return chosen.index;
}

function copyFanCoil(project: Project, sourceId: string, targetId: string) {
  const source = project.fanCoils!.find((u) => u.id === sourceId)!;
  const draft = project.equipmentDrafts?.find(
    (item) => item.id === targetId && item.type === "fanCoil",
  );
  if (source.sizePending)
    throw new Error(
      "Il modello ventilconvettore è senza taglia definita (taglia in sospeso): impossibile ridimensionare la copia.",
    );
  const product = fanCoilProductAtVersion(source.productId, source.catalogVersion);
  if (!product)
    throw new Error(
      "Modello ventilconvettore non verificabile nel catalogo originale.",
    );
  if (draft) return copyFanCoilToDraft(project, source, product, draft);

  const target = project.fanCoils!.find((u) => u.id === targetId)!;
  if (target.locked)
    throw new Error("Sbloccare il ventilconvettore prima di modificarlo.");
  if (target.floorId !== source.floorId)
    throw new Error("Copia solo fra ventilconvettori dello stesso piano.");
  if (!product.mountings.includes(target.mounting))
    throw new Error(
      "Il modello non esiste con il montaggio della destinazione (parete o soffitto).",
    );
  const destRoom = project.rooms.find((room) => room.id === target.roomId);
  if (!destRoom) throw new Error("Stanza inesistente.");
  const operatingPointIndex = fanCoilCoveringPointIndex(
    product,
    fanCoilQuotaW(project, destRoom, isDuctedFanCoil(product), target.id),
  );
  const sameMounting = source.mounting === target.mounting;
  let next: NonNullable<Project["fanCoils"]>[number] = {
    ...target,
    productId: source.productId,
    catalogVersion: source.catalogVersion,
    widthMm: source.widthMm,
    heightMm: source.heightMm,
    depthMm: source.depthMm,
    operatingPointIndex,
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
  // Il controller dipende solo da prodotto e comando scelto, non dal punto:
  // si riassocia per ricalcolare la scheda corretta per questa variante.
  next = associateController(next, source.controllerId);
  if (!fanCoilPlacementValid(project, next))
    throw new Error(
      "Il modello non entra nella posizione scelta: sovrapposto o fuori dall’ambiente.",
    );
  return {
    ...project,
    fanCoils: project.fanCoils!.map((u) => (u.id === targetId ? next : u)),
  };
}

function copyFanCoilToDraft(
  project: Project,
  source: NonNullable<Project["fanCoils"]>[number],
  product: NonNullable<ReturnType<typeof fanCoilProductAtVersion>>,
  draft: NonNullable<Project["equipmentDrafts"]>[number],
) {
  if (draft.floorId !== source.floorId)
    throw new Error("Copia solo fra ventilconvettori dello stesso piano.");
  // Un canalizzato da bozza non ha stanze servite da cui calcolare la quota
  // (il pannello da draft resta bloccato in taglia provvisoria finché non
  // collega le bocchette): la copia rinvia alla configurazione del punto.
  if (isDuctedFanCoil(product))
    throw new Error(
      "Copia su bozza canalizzata non supportata: configura prima il punto.",
    );
  const destRoom = project.rooms.find((room) => room.id === draft.roomId);
  if (!destRoom) throw new Error("Stanza inesistente.");
  const mounting = source.mounting;
  if (!product.mountings.includes(mounting))
    throw new Error(
      "Il modello non esiste con il montaggio della destinazione (parete o soffitto).",
    );
  const operatingPointIndex = fanCoilCoveringPointIndex(
    product,
    fanCoilQuotaW(project, destRoom, false, undefined),
  );
  const panelType = fanCoilPanelTypeValid(product, mounting, source.panelType)
    ? source.panelType
    : fanCoilDefaultPanelType(product, mounting);
  const coverType = fanCoilCoverTypeValid(product, source.coverType)
    ? source.coverType
    : null;
  // Posa iniziale come da pannello/apply (initialFanCoilPose), poi lo snap
  // della destinazione sul punto del draft, come per i radiatori.
  const pose = initialFanCoilPose(project, destRoom, product, mounting, panelType);
  if (!pose)
    throw new Error(
      "Il modello non entra nella stanza scelta: nessuna posizione libera contiene l’ingombro del ventilconvettore.",
    );
  const installation = manualInstallation(project, "fanCoil", draft.roomId);
  const unitId = crypto.randomUUID();
  const unit = associateController(
    {
      id: unitId,
      installationId: installation.id,
      roomId: draft.roomId,
      floorId: draft.floorId,
      wallId: pose.wallId,
      position: pose.position,
      rotation: pose.rotation,
      locked: false,
      productId: source.productId,
      catalogVersion: source.catalogVersion,
      widthMm: source.widthMm,
      heightMm: source.heightMm,
      depthMm: source.depthMm,
      mounting,
      elevationM: pose.elevationM,
      operatingPointIndex,
      controllerId: source.controllerId,
      controllerBoard: source.controllerBoard,
      panelType,
      coverType,
    },
    source.controllerId,
  );
  let next: Project = {
    ...project,
    installations: [...project.installations, installation],
    fanCoils: [...(project.fanCoils ?? []), unit],
    equipmentDrafts: project.equipmentDrafts?.filter(
      (item) => item.id !== draft.id,
    ),
  };
  next = movePlacedDevice(next, unitId, draft.position);
  const moved = next.fanCoils?.find((u) => u.id === unitId)!;
  if (moved.roomId !== draft.roomId)
    throw new Error("Il ventilconvettore del modello non entra nella stanza scelta.");
  return next;
}
