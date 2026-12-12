import type { Project } from "@/schemas/project";
import { hvacCatalog, hvacProductAtVersion } from "@/domain/catalogs/hvac";
import type { HvacProduct } from "@/domain/catalogs/hvac-schema";
import { maximumAirflowOption } from "@/domain/catalogs/hvac-airflow";
import { selectDuctedMachine } from "./calculate";
import { applyDuctedSystem } from "./apply";
import { machineLoadDivisor, machinesServingSameRooms } from "./machine";
import { connectedRoomIds } from "./plan-connections";
import { configureMachineOnPlan } from "./graphic-installation";
import { footprintInsideRoom } from "@/domain/geometry/footprint";
import { movePlacedDevice } from "@/domain/geometry/move-device";
import {
  splitCatalog,
  splitIndoorAtVersion,
} from "@/domain/catalogs/splits";
import {
  applySplitSystem,
  splitSystemFromSolution,
} from "@/domain/air-conditioning/apply";
import { sizeSplitSystems } from "@/domain/air-conditioning/size";
import { vrvCatalog, vrvIndoorAtVersion } from "@/domain/catalogs/vrv";
import {
  applyVrvSystem,
  vrvSystemFromSolution,
} from "@/domain/air-conditioning/vrv-apply";
import { sizeVrvSystems } from "@/domain/air-conditioning/vrv-size";
import { inheritableScenarioId } from "@/domain/scenarios";

type HvacSystem = Project["hvacSystems"][number];
type IndoorUnit = HvacSystem["indoorUnits"][number];

function ductedUnitSystem(project: Project, unitId: string) {
  const system = project.hvacSystems.find(
    (s) =>
      s.type === "ducted" && s.indoorUnits.some((u) => u.id === unitId),
  );
  const unit = system?.indoorUnits.find((u) => u.id === unitId);
  return system && unit ? { system, unit } : null;
}

/** Prodotto di catalogo della macchina modello; manuali e ventilconvettori non hanno una famiglia da cui ridimensionare. */
function catalogDuctedSource(system: HvacSystem): HvacProduct {
  if (system.fanCoilId || system.genericMachine || system.dataOrigin === "manual")
    throw new Error(
      "Modello canalizzato manuale o da ventilconvettore: nessuna famiglia di catalogo da cui ridimensionare la copia.",
    );
  const product = hvacProductAtVersion(system.productId, system.catalogVersion);
  if (!product || product.kind !== "ducted")
    throw new Error("Modello canalizzato non verificabile nel catalogo originale.");
  return product;
}

function assertCatalogDuctedDestination(system: HvacSystem) {
  if (system.fanCoilId || system.genericMachine || system.dataOrigin === "manual")
    throw new Error(
      "La destinazione non è una macchina canalizzata di catalogo: configura prima la macchina.",
    );
}

/** Quota per macchina del sistema: stessa formula di apply/refresh (carico stanze servite diviso per le macchine previste). */
function requiredWForSystem(project: Project, system: HvacSystem): number {
  const load = project.rooms
    .filter((r) => system.roomIds.includes(r.id) && !r.conditioningExclusion)
    .reduce((sum, r) => sum + r.designLoadW, 0);
  if (!Number.isFinite(load) || load <= 0)
    throw new Error(
      "La stanza di destinazione non ha un fabbisogno calcolato: impossibile ridimensionare la copia.",
    );
  return (
    load /
    machineLoadDivisor(project, system.roomIds, system.plannedMachines, system.id)
  );
}

/** Variante minima coprente della stessa famiglia del modello (pairing verificato dal filtro di selectDuctedMachine). */
function ductedFamilyChoice(requiredW: number, source: HvacProduct): HvacProduct {
  const chosen = selectDuctedMachine(
    requiredW,
    source.manufacturer,
    hvacCatalog.products,
  ).filter((p) => p.family === source.family)[0];
  if (!chosen)
    throw new Error(
      `Il modello ${source.indoorModel} non copre il fabbisogno per macchina della destinazione (quota ${Math.round(requiredW)} W): nemmeno alla massima taglia della famiglia ${source.family}.`,
    );
  return chosen;
}

function copyDuctedToDraft(
  project: Project,
  source: HvacProduct,
  draft: NonNullable<Project["ductedDrafts"]>[number],
): Project {
  // Stanze servite come nel picker: quelle collegate alla bozza, altrimenti la sua sola stanza.
  const connected = connectedRoomIds(project, draft.id);
  const servedIds = connected.length ? connected : [draft.roomId];
  const load = project.rooms
    .filter((r) => servedIds.includes(r.id))
    .reduce((sum, r) => sum + r.designLoadW, 0);
  if (!Number.isFinite(load) || load <= 0)
    throw new Error(
      "La stanza di destinazione non ha un fabbisogno calcolato: impossibile ridimensionare la copia.",
    );
  // Macchine previste come all'apertura del picker su una bozza nuova: quelle
  // sugli stessi ambienti più le altre bozze macchina nelle stanze servite.
  const machines = Math.max(
    1,
    Math.round(
      machinesServingSameRooms(project, servedIds, undefined) +
        (project.ductedDrafts ?? []).filter(
          (item) =>
            item.kind === "machine" &&
            item.id !== draft.id &&
            servedIds.includes(item.roomId),
        ).length,
    ),
  );
  // Taglia prima di creare il sistema: se la famiglia non copre, la bozza resta intatta.
  const chosen = ductedFamilyChoice(load / machines, source);
  const next = applyDuctedSystem(
    project,
    servedIds,
    source.manufacturer,
    null,
    chosen.id,
    draft.installationId,
    machines,
  );
  const configured = next.hvacSystems.at(-1)!;
  return configureMachineOnPlan(
    next,
    configured.id,
    draft.roomId,
    draft.position,
    draft.id,
  );
}

export function copyDuctedMachineProperties(
  project: Project,
  sourceId: string,
  targetId: string,
): Project {
  const source = ductedUnitSystem(project, sourceId);
  if (!source) throw new Error("Macchina canalizzata modello inesistente.");
  const sourceProduct = catalogDuctedSource(source.system);
  const draft = project.ductedDrafts?.find(
    (item) => item.id === targetId && item.kind === "machine",
  );
  if (draft) return copyDuctedToDraft(project, sourceProduct, draft);
  const target = ductedUnitSystem(project, targetId);
  if (!target) throw new Error("Macchina canalizzata destinazione inesistente.");
  if (target.system.id === source.system.id)
    throw new Error(
      "Scegli una macchina canalizzata di un altro impianto come destinazione.",
    );
  if (target.unit.locked)
    throw new Error("Sbloccare la macchina prima di modificarla.");
  assertCatalogDuctedDestination(target.system);
  const chosen = ductedFamilyChoice(
    requiredWForSystem(project, target.system),
    sourceProduct,
  );
  const room = project.rooms.find((r) => r.id === target.unit.roomId);
  if (!room) throw new Error("Stanza inesistente.");
  const widthMm = chosen.widthMm ?? target.unit.widthMm,
    heightMm = chosen.heightMm ?? target.unit.heightMm,
    depthMm = chosen.depthMm ?? target.unit.depthMm;
  if (
    !footprintInsideRoom(
      room,
      target.unit.position,
      widthMm / 1000,
      depthMm / 1000,
      target.unit.rotation,
    )
  )
    throw new Error("La macchina del modello non entra nella posizione scelta.");
  // Solo i campi taglia del sistema/unità destinazione: stanze servite,
  // unità esterna piazzata, plenum e rotte restano quelli esistenti (il
  // pairing è garantito da selectDuctedMachine, solo prodotti verificati).
  const updated: HvacSystem = {
    ...target.system,
    manufacturer: chosen.manufacturer,
    productId: chosen.id,
    capacityW: chosen.coolingCapacityW,
    airflowM3h: maximumAirflowOption(chosen)!.airflowM3h,
    catalogVersion: hvacCatalog.version,
    decisionOrigin: "confirmed",
    compatibilityStatus: "verified",
    indoorUnits: target.system.indoorUnits.map((u) =>
      u.id === targetId
        ? {
            ...u,
            productId: chosen.id,
            catalogVersion: hvacCatalog.version,
            widthMm,
            heightMm,
            depthMm,
          }
        : u,
    ),
  };
  return {
    ...project,
    hvacSystems: project.hvacSystems.map((s) =>
      s.id === target.system.id ? updated : s,
    ),
    catalogVersions: { ...project.catalogVersions, HVAC: hvacCatalog.version },
  };
}

function splitUnitSystem(project: Project, unitId: string) {
  const system = project.hvacSystems.find(
    (s) =>
      (s.type === "split" || s.type === "vrv") &&
      s.indoorUnits.some((u) => u.id === unitId),
  );
  const unit = system?.indoorUnits.find((u) => u.id === unitId);
  return system && unit ? { system, unit } : null;
}

const sameTypeMessage =
  "Copia solo fra unità interne dello stesso tipo: split con split, VRV con VRV.";

function assertDestinationSystemValid(system: HvacSystem) {
  if (
    new Set(system.indoorUnits.map((u) => u.roomId)).size !==
    system.indoorUnits.length
  )
    throw new Error(
      "Il sistema di destinazione non è valido: più unità interne nella stessa stanza.",
    );
}

function splitFamilySolution(
  project: Project,
  roomIds: string[],
  manufacturer: string,
  family: string,
  model: string,
  destRoomId: string,
) {
  const solution = sizeSplitSystems(project, roomIds, manufacturer, splitCatalog)
    .filter((s) =>
      s.assignments.some(
        (a) => a.roomId === destRoomId && a.indoor.family === family,
      ),
    )[0];
  if (!solution) {
    const destRoom = project.rooms.find((r) => r.id === destRoomId);
    throw new Error(
      `Il modello ${model} non copre il fabbisogno della stanza di destinazione (${destRoom?.name ?? ""} ${Math.round(destRoom?.designLoadW ?? 0)} W): nessuna combinazione della famiglia ${family} copre il carico nemmeno alla massima taglia.`,
    );
  }
  return solution;
}

function vrvFamilySolution(
  project: Project,
  roomIds: string[],
  manufacturer: string,
  family: string,
  model: string,
  destRoomId: string,
) {
  const solution = sizeVrvSystems(project, roomIds, vrvCatalog).filter(
    (s) =>
      s.outdoor.manufacturer === manufacturer &&
      s.assignments.some(
        (a) => a.roomId === destRoomId && a.indoor.family === family,
      ),
  )[0];
  if (!solution) {
    const destRoom = project.rooms.find((r) => r.id === destRoomId);
    throw new Error(
      `Il modello ${model} non copre il fabbisogno della stanza di destinazione (${destRoom?.name ?? ""} ${Math.round(destRoom?.designLoadW ?? 0)} W): nessuna combinazione della famiglia ${family} copre il carico nemmeno alla massima taglia.`,
    );
  }
  return solution;
}

/** Impianto manuale per la bozza, stesso schema del percorso radiatori (niente ensureInstallations di contorno). */
function manualSplitInstallation(
  project: Project,
  type: "split" | "vrv",
  roomId: string,
): Project["installations"][number] {
  const scenarioId = inheritableScenarioId(project);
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

function finishSplitDraft(
  moved: Project,
  draftId: string,
  placedId: string,
  draftRoomId: string,
): Project {
  const placed = moved.hvacSystems
    .flatMap((s) => s.indoorUnits)
    .find((u) => u.id === placedId);
  if (placed?.roomId !== draftRoomId)
    throw new Error("L’unità interna del modello non entra nella stanza scelta.");
  const remap = (ids?: string[]) =>
    ids?.map((id) => (id === draftId ? placedId : id));
  return {
    ...moved,
    equipmentDrafts: moved.equipmentDrafts?.filter(
      (item) => item.id !== draftId,
    ),
    heatPumpDrafts: moved.heatPumpDrafts?.map((pump) => ({
      ...pump,
      terminalIds: remap(pump.terminalIds),
    })),
    hydronicSystems: moved.hydronicSystems?.map((pump) => ({
      ...pump,
      terminalIds: remap(pump.terminalIds),
    })),
  };
}

function copySplitToDraft(
  project: Project,
  source: NonNullable<ReturnType<typeof splitIndoorAtVersion>>,
  draft: NonNullable<Project["equipmentDrafts"]>[number],
): Project {
  // Soluzione prima di creare impianto/unità: se la famiglia non copre,
  // il throw lascia la bozza intatta (la funzione è pura).
  const solution = splitFamilySolution(
    project,
    [draft.roomId],
    source.manufacturer,
    source.family,
    source.model,
    draft.roomId,
  );
  const installation = manualSplitInstallation(project, "split", draft.roomId);
  const withInstallation: Project = {
    ...project,
    installations: [...project.installations, installation],
  };
  const next = applySplitSystem(
    withInstallation,
    [draft.roomId],
    source.manufacturer,
    null,
    solution.combination.id,
    installation.id,
  );
  const placed = next.hvacSystems
    .at(-1)!
    .indoorUnits.find((u) => u.roomId === draft.roomId);
  if (!placed) throw new Error("Nessun apparecchio da posizionare.");
  const moved = movePlacedDevice(next, placed.id, draft.position);
  return finishSplitDraft(moved, draft.id, placed.id, draft.roomId);
}

function copyVrvToDraft(
  project: Project,
  source: NonNullable<ReturnType<typeof vrvIndoorAtVersion>>,
  draft: NonNullable<Project["equipmentDrafts"]>[number],
): Project {
  const solution = vrvFamilySolution(
    project,
    [draft.roomId],
    source.manufacturer,
    source.family,
    source.model,
    draft.roomId,
  );
  const installation = manualSplitInstallation(project, "vrv", draft.roomId);
  const withInstallation: Project = {
    ...project,
    installations: [...project.installations, installation],
  };
  const next = applyVrvSystem(
    withInstallation,
    [draft.roomId],
    null,
    solution.outdoor.id,
    installation.id,
  );
  const placed = next.hvacSystems
    .at(-1)!
    .indoorUnits.find((u) => u.roomId === draft.roomId);
  if (!placed) throw new Error("Nessun apparecchio da posizionare.");
  const moved = movePlacedDevice(next, placed.id, draft.position);
  return finishSplitDraft(moved, draft.id, placed.id, draft.roomId);
}

export function copySplitIndoorProperties(
  project: Project,
  sourceId: string,
  targetId: string,
): Project {
  const source = splitUnitSystem(project, sourceId);
  if (!source) throw new Error("Unità interna modello inesistente.");
  const draft = project.equipmentDrafts?.find(
    (item) =>
      item.id === targetId && (item.type === "split" || item.type === "vrv"),
  );
  if (draft && draft.type !== source.system.type)
    throw new Error(sameTypeMessage);
  const target = draft ? null : splitUnitSystem(project, targetId);
  if (!draft) {
    if (!target) throw new Error("Unità interna destinazione inesistente.");
    if (target.system.type !== source.system.type)
      throw new Error(sameTypeMessage);
    if (target.system.id === source.system.id)
      throw new Error(
        "Scegli un’unità interna di un altro sistema come destinazione.",
      );
    if (target.unit.locked)
      throw new Error("Sbloccare l’unità interna prima di modificarla.");
    assertDestinationSystemValid(target.system);
  }
  if (source.system.type === "split") {
    const indoor =
      splitIndoorAtVersion(source.unit.productId, source.unit.catalogVersion) ??
      splitIndoorAtVersion(source.unit.productId, splitCatalog.version);
    if (!indoor)
      throw new Error("Modello split non verificabile nel catalogo originale.");
    if (draft) return copySplitToDraft(project, indoor, draft);
    // Il sistema split è la combinazione approvata: si ridimensiona il
    // sistema destinazione sulla sua famiglia, non la sola unità (una
    // variante fuori combinazione sarebbe un commit incoerente per
    // refresh/validazione). sizeSplitSystems applica già i controlli
    // esistenti su capacità outdoor e capacità collegata massima.
    const solution = splitFamilySolution(
      project,
      target!.system.roomIds,
      indoor.manufacturer,
      indoor.family,
      indoor.model,
      target!.unit.roomId,
    );
    const rebuilt = splitSystemFromSolution(
      project,
      solution,
      splitCatalog,
      target!.system.id,
    );
    const updated: HvacSystem = {
      ...rebuilt,
      installationId: target!.system.installationId,
      ...(target!.system.name !== undefined
        ? { name: target!.system.name }
        : {}),
    };
    return {
      ...project,
      hvacSystems: project.hvacSystems.map((s) =>
        s.id === target!.system.id ? updated : s,
      ),
      catalogVersions: { ...project.catalogVersions, SPLIT: splitCatalog.version },
    };
  }
  const indoor =
    vrvIndoorAtVersion(source.unit.productId, source.unit.catalogVersion) ??
    vrvIndoorAtVersion(source.unit.productId, vrvCatalog.version);
  if (!indoor)
    throw new Error("Modello VRV non verificabile nel catalogo originale.");
  if (draft) return copyVrvToDraft(project, indoor, draft);
  const solution = vrvFamilySolution(
    project,
    target!.system.roomIds,
    indoor.manufacturer,
    indoor.family,
    indoor.model,
    target!.unit.roomId,
  );
  const rebuilt = vrvSystemFromSolution(
    project,
    solution,
    vrvCatalog,
    target!.system.id,
  );
  const updated: HvacSystem = {
    ...rebuilt,
    installationId: target!.system.installationId,
    ...(target!.system.name !== undefined ? { name: target!.system.name } : {}),
  };
  return {
    ...project,
    hvacSystems: project.hvacSystems.map((s) =>
      s.id === target!.system.id ? updated : s,
    ),
    catalogVersions: { ...project.catalogVersions, VRV: vrvCatalog.version },
  };
}
