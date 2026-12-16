import { wallLevelOf } from "@/domain/air-terminals/wall-level";
import type { Point, Project } from "@/schemas/project";
import { machinePlenums, placeDuctedMachine } from "./placement";
import { movePlacedDevice } from "../geometry/move-device";
import { footprintCorners, footprintInsideRoom } from "../geometry/footprint";
import {
  deviceEnvelope,
  deviceEnvelopesOverlap,
  type DeviceEnvelope,
} from "../geometry/device-envelope";
import { ductedMachineElevationM } from "./machine";
import {
  addOperatorTerminal,
  type OperatorTerminalInput,
} from "../air-terminals/operator";
import { linearRunMembers, layoutLinearRun } from "../air-terminals/linear-run";
import { pointInPolygon } from "../geometry/primitives";
import { isCasing, pillarFootprint } from "../geometry/pillars";
import { needsTerminalReconfiguration } from "../air-terminals/legacy";
import { ductedRoomAllocation } from "./apply";
import { refreshDuctedBindings } from "./refresh";
import { assignInstallationRooms } from "../installations";
import {
  airTerminalCatalog,
  airTerminalFamilyAtVersion,
} from "../catalogs/air-terminals";
import { acousticUpperBound } from "../air-terminals/size";
import {
  isTerminalFinishAvailable,
  terminalFinishChoices,
} from "../air-terminals/finishes";

export type TerminalMachineCollision = "machine" | "plenum";

/**
 * Collisione fisica terminale↔corpo macchina/plenum macchina sullo stesso
 * piano (stessa semantica Z di `deviceEnvelopesOverlap`). Esente il plenum
 * proprio del terminale (`plenumId`) e il plenum di cui è il diretto: lì
 * l'ingaggio collare è voluto e la posa sta sotto la sua faccia di fondo.
 * `onlySystemId` limita il controllo a un sistema (collegamento).
 */
export function terminalMachineCollision(
  project: Project,
  terminal: Project["airTerminals"][number],
  onlySystemId?: string | null,
): TerminalMachineCollision | null {
  const envelope = deviceEnvelope(project, terminal.id);
  if (!envelope) return null;
  const systems = project.hvacSystems.filter(
    (system) =>
      system.type === "ducted" &&
      (!onlySystemId || system.id === onlySystemId),
  );
  for (const system of systems) {
    const unit = system.indoorUnits[0];
    if (!unit || unit.floorId !== terminal.floorId) continue;
    if (!project.rooms.some((room) => room.id === unit.roomId)) continue;
    const centerZ = ductedMachineElevationM(project, system, unit);
    const machine: DeviceEnvelope = {
      deviceId: unit.id,
      floorId: unit.floorId,
      roomId: unit.roomId,
      cornersXY: footprintCorners(
        unit.position,
        unit.widthMm / 1000,
        unit.depthMm / 1000,
        unit.rotation,
      ),
      minZ: centerZ - unit.heightMm / 2000,
      maxZ: centerZ + unit.heightMm / 2000,
    };
    if (deviceEnvelopesOverlap(envelope, machine)) return "machine";
  }
  for (const system of systems)
    for (const plenum of machinePlenums(project, system.id)) {
      if (plenum.floorId !== terminal.floorId) continue;
      if (plenum.elevationM == null) continue;
      if (
        plenum.id === terminal.plenumId ||
        plenum.directTerminalId === terminal.id
      )
        continue;
      const body: DeviceEnvelope = {
        deviceId: plenum.id,
        floorId: plenum.floorId,
        roomId: plenum.roomId ?? "",
        cornersXY: footprintCorners(
          plenum.position,
          plenum.widthMm / 1000,
          plenum.depthMm / 1000,
          plenum.rotation,
        ),
        minZ: plenum.elevationM - plenum.heightMm / 2000,
        maxZ: plenum.elevationM + plenum.heightMm / 2000,
      };
      if (deviceEnvelopesOverlap(envelope, body)) return "plenum";
    }
  return null;
}

function assertTerminalClearOfMachine(
  project: Project,
  terminal: Project["airTerminals"][number],
  onlySystemId?: string | null,
) {
  const hit = terminalMachineCollision(project, terminal, onlySystemId);
  if (hit === "machine")
    throw new Error(
      "La bocchetta si sovrappone alla macchina canalizzata: spostala fuori dal suo ingombro.",
    );
  if (hit === "plenum")
    throw new Error(
      "La bocchetta si sovrappone al plenum della macchina: spostala fuori dal suo ingombro.",
    );
}

export function placeDuctedDraft(
  project: Project,
  installationId: string,
  roomId: string,
  point: Point,
  kind: "machine" | "terminal",
  use: "supply" | "return" = "supply",
) {
  const room = project.rooms.find((item) => item.id === roomId);
  const installation = project.installations.find(
    (item) => item.id === installationId,
  );
  const generic =
    "Scegli un punto in un ambiente valido dell’impianto con scala verificata.";
  if (!room || installation?.type !== "ducted") throw new Error(generic);
  // Dice quale condizione manca: il messaggio unico non permetteva di capirlo.
  if (room.geometryStatus !== "closed")
    throw new Error(
      `${room.name || "L’ambiente"} non è chiuso: richiudi i muri del perimetro prima di posizionare gli apparecchi.`,
    );
  if (!project.floors.find((item) => item.id === room.floorId)?.scaleVerified)
    throw new Error(
      "Verifica la scala della planimetria prima di posizionare gli apparecchi.",
    );
  if (
    kind === "terminal" &&
    (!installation.roomIds.includes(roomId) || room.conditioningExclusion)
  )
    throw new Error(
      `${room.name || "L’ambiente"} non è servito da questo impianto: aggiungilo alle stanze servite o escludilo dalla climatizzazione.`,
    );
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    !pointInPolygon(point, room.polygon)
  )
    throw new Error(generic);
  return {
    ...project,
    ductedDrafts: [
      ...(project.ductedDrafts ?? []),
      {
        id: crypto.randomUUID(),
        installationId,
        roomId,
        floorId: room.floorId,
        position: point,
        kind,
        use,
        ...(installation.scenarioId
          ? { scenarioId: installation.scenarioId }
          : {}),
        ...(installation.scenarioExclusions
          ? { scenarioExclusions: [...installation.scenarioExclusions] }
          : {}),
      },
    ],
  };
}

/**
 * Move an incomplete machine/terminal to any verified room of its floor,
 * registering that room in the installation. Replaces the draft in place so a
 * cancelled or repeated drag can never leave a second copy.
 */
export function moveDuctedDraft(
  project: Project,
  draftId: string,
  point: Point,
): Project {
  const draft = project.ductedDrafts?.find((item) => item.id === draftId);
  if (!draft) throw new Error("Bozza non trovata.");
  const room = project.rooms.find(
    (item) =>
      item.floorId === draft.floorId &&
      (draft.kind === "machine" || !item.conditioningExclusion) &&
      item.geometryStatus === "closed" &&
      pointInPolygon(point, item.polygon) &&
      project.floors.find((floor) => floor.id === item.floorId)?.scaleVerified,
  );
  if (!room)
    throw new Error(
      "Scegli un punto in un ambiente valido dell’impianto con scala verificata.",
    );
  // Solo le bocchette portano la stanza nell'impianto: la macchina no, la sua
  // stanza può essere diversa da quelle climatizzate.
  const assigned =
    draft.kind === "terminal" &&
    project.installations.some(
      (item) => item.id === draft.installationId && item.type === "ducted",
    )
      ? assignInstallationRooms(project, draft.installationId, "ducted", [
          room.id,
        ])
      : project;
  return {
    ...assigned,
    ductedDrafts: assigned.ductedDrafts?.map((item) =>
      item.id === draftId
        ? { ...item, roomId: room.id, floorId: room.floorId, position: point }
        : item,
    ),
  };
}

export const MACHINE_OUTSIDE_ROOM =
  "La macchina deve rientrare nella stanza scelta.";

export function placeMachineOnPlan(
  project: Project,
  systemId: string,
  roomId: string,
  point: Point,
  /** Scelta esplicita dell'operatore: l'ingombro può uscire dalla stanza. */
  allowOutside = false,
) {
  const next = placeDuctedMachine(project, systemId, roomId);
  const unit = next.hvacSystems.find((system) => system.id === systemId)!
    .indoorUnits[0];
  const room = project.rooms.find((room) => room.id === roomId)!;
  if (
    !allowOutside &&
    !footprintInsideRoom(
      room,
      point,
      unit.widthMm / 1000,
      unit.depthMm / 1000,
      unit.rotation,
    )
  )
    throw new Error(MACHINE_OUTSIDE_ROOM);
  return movePlacedDevice(next, unit.id, point);
}

export function configureMachineOnPlan(
  project: Project,
  systemId: string,
  roomId: string,
  point: Point,
  draftId?: string,
  allowOutside = false,
): Project {
  const prepared = {
    ...project,
    airTerminals: project.airTerminals.map((terminal) =>
      draftId && terminal.pendingMachineId === draftId
        ? { ...terminal, systemId, pendingMachineId: undefined }
        : terminal,
    ),
    ductedDrafts: project.ductedDrafts?.map((draft) =>
      draftId && draft.machineId === draftId
        ? { ...draft, machineId: systemId }
        : draft,
    ),
  };
  let placed = placeMachineOnPlan(
    prepared,
    systemId,
    roomId,
    point,
    allowOutside,
  );
  for (const terminal of project.airTerminals.filter(
    (t) =>
      draftId &&
      t.pendingMachineId === draftId &&
      linearRunMembers(project, t)[0]?.id === t.id,
  ))
    placed = connectTerminalOnPlan(placed, terminal.id, systemId);
  const unitId = placed.hvacSystems.find((s) => s.id === systemId)!
    .indoorUnits[0].id;
  const remap = (ids?: string[]) =>
    ids?.map((id) => (id === draftId ? unitId : id));
  return {
    ...placed,
    ductedDrafts: placed.ductedDrafts?.filter((draft) => draft.id !== draftId),
    heatPumpDrafts: placed.heatPumpDrafts?.map((pump) => ({
      ...pump,
      terminalIds: remap(pump.terminalIds),
    })),
    hydronicSystems: placed.hydronicSystems?.map((pump) => ({
      ...pump,
      terminalIds: remap(pump.terminalIds),
    })),
  };
}

export function saveTerminalOnPlan(
  project: Project,
  input: OperatorTerminalInput,
  point: Point,
  existingId?: string,
  draftId?: string,
): Project {
  if (!input.color?.trim())
    throw new Error("Scegli il colore della bocchetta prima di salvare.");
  if (
    draftId &&
    !project.ductedDrafts?.some(
      (draft) =>
        draft.id === draftId &&
        draft.kind === "terminal" &&
        draft.installationId === input.installationId &&
        draft.roomId === input.roomId,
    )
  )
    throw new Error("Bocchetta da configurare non più disponibile.");
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === input.familyCode,
  );
  const old = project.airTerminals.find(
    (terminal) => terminal.id === existingId,
  );
  if (
    (input.color &&
      family &&
      terminalFinishChoices(family).length &&
      !isTerminalFinishAvailable(family, input.color) &&
      !(old?.family === input.familyCode && old.color === input.color)) ||
    (input.finish &&
      family &&
      !isTerminalFinishAvailable(family, input.finish) &&
      !(old?.family === input.familyCode && old.finish === input.finish))
  )
    throw new Error("Scegli colore e finitura disponibili nel catalogo.");
  const variant = family?.variants.find((item) => item.id === input.variantId);
  if (
    family?.isLinearPerMeter &&
    !(input.customLength && !input.moduleLengthsMm) &&
    (input.moduleLengthsMm ?? [input.lengthMm]).some(
      (length) =>
        !variant?.commercialLengthsMm.includes(length) &&
        !(
          old?.family === input.familyCode &&
          old.productId === input.variantId &&
          linearRunMembers(project, old).some(
            (member) => member.widthMm === length,
          )
        ),
    )
  )
    throw new Error("Scegli una lunghezza disponibile nel catalogo.");
  if (existingId && !old)
    throw new Error(
      "Il punto da modificare non esiste più. Seleziona nuovamente la bocchetta.",
    );
  const previous = old ? linearRunMembers(project, old) : [];
  if (previous.some((terminal) => terminal.locked))
    throw new Error("Sbloccare tutti i moduli prima di modificarli.");
  const previousIds = new Set(previous.map((terminal) => terminal.id));
  const next = addOperatorTerminal(
    {
      ...project,
      // A pending machine supplies sizing data, without serving the room until connected.
      hvacSystems: project.hvacSystems.map((system) =>
        system.id === input.systemId
          ? {
              ...system,
              roomIds: [...new Set([...system.roomIds, input.roomId])],
            }
          : system,
      ),
      airTerminals: project.airTerminals.filter(
        (terminal) => !previousIds.has(terminal.id),
      ),
      ducts: project.ducts?.filter(
        (duct) => !duct.terminalId || !previousIds.has(duct.terminalId),
      ),
    },
    input,
  );
  const count = input.moduleLengthsMm?.length ?? 1;
  const added = next.airTerminals.slice(-count);
  const identified = added.map((terminal, index) => {
    const before = previous[index];
    const sameModel =
      before?.productId === terminal.productId && before.use === terminal.use;
    return {
      ...terminal,
      id: before?.id ?? terminal.id,
      productCode: sameModel ? before.productCode : terminal.productCode,
      ceilingBandId:
        before?.mounting === terminal.mounting
          ? before.ceilingBandId
          : undefined,
      ceilingEdge:
        before?.mounting === terminal.mounting ? before.ceilingEdge : undefined,
      elevationM:
        before?.mounting === terminal.mounting &&
        !(
          input.wallLevel &&
          terminal.mounting === "wall" &&
          wallLevelOf(before.elevationM, before.heightMm) !== input.wallLevel
        )
          ? before.elevationM
          : terminal.elevationM,
      commercialOptions:
        sameModel && before.commercialOptions
          ? {
              ...terminal.commercialOptions,
              ...before.commercialOptions,
              ...(before.color !== terminal.color
                ? {
                    colorCode: terminal.commercialOptions?.colorCode,
                    ...(terminal.family === "EDLS"
                      ? { profileCode: terminal.commercialOptions?.profileCode }
                      : {}),
                  }
                : {}),
              linearRunId: terminal.commercialOptions?.linearRunId,
              linearRunOrder: terminal.commercialOptions?.linearRunOrder,
            }
          : terminal.commercialOptions,
    };
  });
  const arranged = layoutLinearRun(identified, {
    ...identified[0],
    position: point,
    rotation: old?.rotation ?? added[0].rotation,
  });
  let positioned = {
    ...next,
    airTerminals: [...next.airTerminals.slice(0, -count), ...arranged],
  };
  positioned = movePlacedDevice(
    positioned,
    arranged[0].id,
    arranged[0].position,
  );
  // Una bocchetta posata dentro un finto pilastro si aggancia alla sua faccia:
  // non deve restare sospesa nel vuoto della cassa.
  const casing =
    arranged[0].mounting === "wall"
      ? (project.pillars ?? []).find(
          (pillar) =>
            pillar.floorId === arranged[0].floorId &&
            isCasing(pillar) &&
            pointInPolygon(point, pillarFootprint(pillar)),
        )
      : undefined;
  if (casing)
    positioned = movePlacedDevice(
      positioned,
      arranged[0].id,
      point,
      {
        enabled: true,
        orthogonal: false,
        angle45: false,
        grid: false,
        parallel: false,
        stepM: 0.1,
        toleranceM: 0.5,
      },
      casing.id,
    );
  const systemId =
    old?.systemId ??
    project.ductedDrafts?.find((draft) => draft.id === draftId)?.machineId ??
    null;
  const plenumId = old?.plenumId ?? null;
  const addedIds = new Set(arranged.map((terminal) => terminal.id));
  const savedTerminals = positioned.airTerminals.map((terminal) =>
    addedIds.has(terminal.id)
      ? {
          ...terminal,
          systemId,
          plenumId,
          pendingSystemId: systemId
            ? undefined
            : (old?.pendingSystemId ?? input.systemId ?? undefined),
        }
      : terminal,
  );
  const beforeIndex = project.airTerminals.findIndex((terminal) =>
    previousIds.has(terminal.id),
  );
  const result: Project = {
    ...positioned,
    hvacSystems: project.hvacSystems,
    ducts: project.ducts?.filter(
      (duct) =>
        !duct.terminalId ||
        !previousIds.has(duct.terminalId) ||
        (addedIds.has(duct.terminalId) &&
          old?.use === input.use &&
          duct.plenumId === plenumId),
    ),
    ductedDrafts: positioned.ductedDrafts?.filter(
      (draft) => draft.id !== draftId,
    ),
    airTerminals:
      beforeIndex < 0
        ? savedTerminals
        : [
            ...project.airTerminals
              .slice(0, beforeIndex)
              .filter((terminal) => !previousIds.has(terminal.id)),
            ...savedTerminals.filter((terminal) => addedIds.has(terminal.id)),
            ...project.airTerminals
              .slice(beforeIndex)
              .filter((terminal) => !previousIds.has(terminal.id)),
          ],
  };
  // Solo il sistema target: la collisione con un'altra macchina non blocca
  // questo salvataggio (come in connect, dove il target è esplicito). Senza
  // sistema derivabile (terminale pending libero) nessun assert: non esiste
  // un plenum macchina di riferimento da cui tenere la bocchetta lontana.
  const targetSystemId =
    old?.systemId ??
    old?.pendingSystemId ??
    project.ductedDrafts?.find((draft) => draft.id === draftId)?.machineId ??
    input.systemId ??
    null;
  if (targetSystemId)
    for (const terminal of result.airTerminals)
      if (addedIds.has(terminal.id))
        assertTerminalClearOfMachine(result, terminal, targetSystemId);
  return result;
}

export function connectTerminalOnPlan(
  project: Project,
  terminalId: string,
  systemId: string | null,
): Project {
  const terminal = project.airTerminals.find(
    (terminal) => terminal.id === terminalId,
  );
  if (!terminal) throw new Error("Bocchetta inesistente.");
  const members = linearRunMembers(project, terminal);
  if (members.some((terminal) => terminal.locked))
    throw new Error("Sbloccare tutti i moduli prima di collegarli.");
  const system = project.hvacSystems.find(
    (system) => system.id === systemId && system.type === "ducted",
  );
  if (systemId && members.some(needsTerminalReconfiguration))
    throw new Error("Configura la bocchetta prima di collegarla.");
  if (
    systemId &&
    members.some((member) => {
      const family = airTerminalFamilyAtVersion(
        member.family,
        member.catalogVersion,
      );
      const variant = family?.variants.find(
        (item) => item.id === member.productId,
      );
      const point =
        member.operatingPointIndex === null
          ? undefined
          : variant?.operatingPoints[member.operatingPointIndex];
      return (
        !family?.use.includes(member.use) ||
        !point ||
        point.quality !== "valid" ||
        (point.use && point.use !== member.use) ||
        (member.use === "supply" &&
          (acousticUpperBound(point) ?? Infinity) > 37)
      );
    })
  )
    throw new Error(
      "Modello e prestazioni della bocchetta non compatibili: riconfigura prima di collegare.",
    );
  if (
    systemId &&
    (!system?.indoorUnits.length ||
      members.some(
        (member) => system.indoorUnits[0].floorId !== member.floorId,
      ))
  )
    throw new Error("Collega a una macchina posizionata sullo stesso piano.");
  // Prima dell'assegnazione: il plenum libero che sta per ricevere la
  // bocchetta non è ancora il suo, quindi un'intersezione con lui (o con la
  // macchina del sistema) deve far fallire il collegamento, non legarsi.
  if (systemId)
    for (const member of members)
      assertTerminalClearOfMachine(project, member, systemId);
  const ids = new Set(members.map((member) => member.id));
  const plenum = project.plenums.find(
    (plenum) =>
      plenum.systemId === systemId &&
      plenum.floorId === terminal.floorId &&
      plenum.use === terminal.use &&
      plenum.attachmentId === undefined,
  );
  const connected = refreshDuctedBindings({
    ...project,
    airTerminals: project.airTerminals.map((member) =>
      ids.has(member.id)
        ? {
            ...member,
            installationId: system?.installationId ?? member.installationId,
            systemId,
            pendingMachineId: undefined,
            pendingSystemId: systemId
              ? undefined
              : (member.systemId ?? member.pendingSystemId),
            plenumId:
              project.plenums.find((p) => p.attachmentId === member.id)?.id ??
              (member.use === "supply" ? (plenum?.id ?? null) : null),
          }
        : member,
    ),
    ducts: project.ducts?.filter(
      (duct) => !duct.terminalId || !ids.has(duct.terminalId),
    ),
  });
  if (
    systemId &&
    members.some(
      (member) =>
        !ductedRoomAllocation(
          connected,
          member.roomId,
          system!.installationId,
          systemId,
        ),
    )
  )
    throw new Error(
      "Collegamento non valido: verifica geometria e dati macchina.",
    );
  return systemId
    ? assignInstallationRooms(
        connected,
        system!.installationId,
        "ducted",
        members.map((member) => member.roomId),
      )
    : connected;
}
