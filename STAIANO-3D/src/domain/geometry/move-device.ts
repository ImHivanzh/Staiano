import { indoorUnitFitsBelowCeiling } from "../air-conditioning/elevation";
import type { Point, Project } from "@/schemas/project";
import { placeEquipmentDraft } from "./equipment-draft";
import { distance, projection, pointInPolygon } from "./primitives";
import { footprintInsideRoom, footprintCorners } from "./footprint";
import {
  positionAlongRoomWall,
  positionRecessedAlongRoomWall,
  roomWallSpan,
} from "./placement";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import { MissingTerminalRoomError, snapTerminalPose } from "./terminal-snap";
import { isCasing, pillarFootprint } from "./pillars";
import {
  ceilingFrontPose,
  ceilingHeightAt,
  minimumCeilingHeightM,
} from "./ceilings";
import type { SnapOptions } from "./primitives";
import { drywallSideForRoom } from "./drywall-sides";
import { moveSystemObject } from "@/domain/ducted/placement";
import {
  moveHydronicOutdoorUnit,
  placeHeatPumpDraft,
} from "@/domain/hydronic/apply";
import { moveHvacOutdoorUnit } from "@/domain/air-conditioning/outdoor";
import {
  fanCoilDefaultPanelType,
  fanCoilPanelDimensions,
  fanCoilProductAtVersion,
  isRecessedFanCoil,
} from "@/domain/catalogs/fan-coils";
import {
  fanCoilCeilingRange,
  fanCoilPlacementValid,
  fanCoilWallRecess,
} from "@/domain/fan-coils/placement";
import {
  layoutLinearRun,
  linearRunMembers,
} from "@/domain/air-terminals/linear-run";
import { moveTerminalWithCasing, terminalCasing } from "./casing-follow";

/**
 * Posizione richiesta; se l'ingombro non entra, il centro della stessa stanza.
 * null se non entra nemmeno al centro.
 */
function fittingPosition(
  room: Project["rooms"][number],
  target: Point,
  widthM: number,
  depthM: number,
  rotation: number,
): Point | null {
  if (footprintInsideRoom(room, target, widthM, depthM, rotation))
    return target;
  return footprintInsideRoom(room, room.centroid, widthM, depthM, rotation)
    ? room.centroid
    : null;
}

export function movePlacedDevice(
  project: Project,
  deviceId: string,
  target: Point,
  snap?: SnapOptions,
  /** Aggancia la bocchetta a una sola struttura (la cassa su cui è stata posata). */
  onlyPillarId?: string,
): Project {
  if (!Number.isFinite(target.x) || !Number.isFinite(target.y))
    throw new Error("Posizione non valida.");
  const equipmentDraft = project.equipmentDrafts?.find(
    (draft) => draft.id === deviceId,
  );
  if (equipmentDraft) {
    const room = project.rooms.find(
      (item) =>
        item.floorId === equipmentDraft.floorId &&
        !item.conditioningExclusion &&
        pointInPolygon(target, item.polygon),
    );
    return placeEquipmentDraft(
      project,
      room?.id ?? "",
      target,
      equipmentDraft.type,
      deviceId,
    );
  }
  const heatPumpDraft = project.heatPumpDrafts?.find(
    (draft) => draft.id === deviceId,
  );
  if (heatPumpDraft)
    return placeHeatPumpDraft(project, heatPumpDraft.floorId, target, deviceId);
  if (project.hydronicSystems?.some((s) => s.outdoorUnit.id === deviceId))
    return moveHydronicOutdoorUnit(project, deviceId, { position: target });
  if (project.hvacSystems.some((s) => s.outdoorUnit?.id === deviceId))
    return moveHvacOutdoorUnit(project, deviceId, { position: target });
  const pillar = project.pillars?.find((c) => c.id === deviceId);
  if (pillar) {
    if (pillar.locked)
      throw new Error("Sbloccare il pilastro prima di spostarlo.");
    return {
      ...project,
      pillars: project.pillars!.map((c) =>
        c.id === deviceId ? { ...c, position: target } : c,
      ),
    };
  }
  // Un plenum agganciato non si sposta da solo: trascina il titolare e
  // il resto lo segue (sincronizzazione dei plenum agganciati).
  const attached = project.plenums.find(
    (pl) => pl.id === deviceId && pl.attachmentId,
  );
  if (attached) {
    const unit = project.hvacSystems
      .flatMap((s) => s.indoorUnits.map((u) => ({ u, s })))
      .find(({ u }) => u.id === attached.attachmentId);
    const owner =
      unit?.u ??
      project.airTerminals.find((t) => t.id === attached.attachmentId);
    if (owner) {
      if (attached.locked)
        throw new Error("Sbloccare l’elemento prima di spostarlo.");
      return movePlacedDevice(
        project,
        unit?.s.fanCoilId ?? owner.id,
        {
          x: target.x - (attached.position.x - owner.position.x),
          y: target.y - (attached.position.y - owner.position.y),
        },
        snap,
      );
    }
  }
  if (
    project.plenums.some((pl) => pl.id === deviceId) ||
    project.hvacSystems.some(
      (s) =>
        s.type === "ducted" && s.indoorUnits.some((u) => u.id === deviceId),
    )
  )
    return moveSystemObject(project, deviceId, target);
  const all = [
    ...project.radiators,
    ...(project.fanCoils ?? []),
    ...(project.wallControls ?? []),
    ...project.airTerminals,
    ...project.hvacSystems.flatMap((s) => s.indoorUnits),
  ];
  const item = all.find((d) => d.id === deviceId);
  if (!item) return project;
  const terminal = project.airTerminals.find((t) => t.id === deviceId);
  // Lo snap interno alla cassa (onlyPillarId) non sposta la cassa.
  const casing =
    terminal && !onlyPillarId ? terminalCasing(project, terminal) : undefined;
  if (terminal && casing && !casing.locked && !terminal.locked) {
    const together = moveTerminalWithCasing(project, deviceId, casing, target);
    if (together) return together;
  }
  const members = terminal ? linearRunMembers(project, terminal) : [];
  if (terminal && members.length > 1) {
    if (members.some((member) => member.locked))
      throw new Error("Sbloccare tutti i moduli del punto prima di spostarlo.");
    const widthMm = members.reduce((sum, member) => sum + member.widthMm, 0);
    const offsetM = (widthMm - members[0].widthMm) / 2000;
    const center = {
      x: members[0].position.x + Math.cos(terminal.rotation) * offsetM,
      y: members[0].position.y + Math.sin(terminal.rotation) * offsetM,
    };
    const whole = {
      ...terminal,
      widthMm,
      position: center,
      heightMm: Math.max(...members.map((member) => member.heightMm)),
      commercialOptions: undefined,
    };
    const collapsed = {
      ...project,
      airTerminals: [
        ...project.airTerminals.filter(
          (t) => !members.some((member) => member.id === t.id),
        ),
        whole,
      ],
    };
    const moved = movePlacedDevice(
      collapsed,
      deviceId,
      {
        x: target.x + center.x - terminal.position.x,
        y: target.y + center.y - terminal.position.y,
      },
      snap,
    );
    const pose = moved.airTerminals.find((t) => t.id === deviceId)!;
    if (
      terminal.mounting === "ceiling" &&
      !footprintInsideRoom(
        project.rooms.find((room) => room.id === pose.roomId)!,
        pose.position,
        widthMm / 1000,
        whole.heightMm / 1000,
        pose.rotation,
      )
    )
      throw new Error(
        "Il punto composto non rientra nel contorno della stanza.",
      );
    const arranged = layoutLinearRun(members, pose);
    return {
      ...project,
      airTerminals: project.airTerminals.map(
        (t) => arranged.find((member) => member.id === t.id) ?? t,
      ),
    };
  }
  const fanCoil = project.fanCoils?.find((t) => t.id === deviceId);
  const fanCoilProduct = fanCoil
    ? fanCoilProductAtVersion(fanCoil.productId, fanCoil.catalogVersion)
    : null;
  const recessedFanCoil =
    !!fanCoil &&
    fanCoil.mounting === "wall" &&
    isRecessedFanCoil(fanCoilProduct);
  if (item.locked)
    throw new Error("Sbloccare l’apparecchio prima di spostarlo.");
  if (terminal && needsTerminalReconfiguration(terminal))
    throw new Error(
      "Terminale legacy: riconfigurare il montaggio nella stanza prima di spostarlo.",
    );
  if (terminal && (snap || terminal.ceilingBandId)) {
    const pose = terminal.ceilingBandId
      ? ceilingFrontPose(project, terminal, target)
      : snapTerminalPose(project, deviceId, target, snap!, onlyPillarId);
    return {
      ...project,
      airTerminals: project.airTerminals.map((t) =>
        t.id === deviceId
          ? {
              ...t,
              position: pose.position,
              roomId: pose.roomId,
              wallId: pose.wallId,
              rotation: pose.rotation,
              ceilingBandId: pose.ceilingBandId,
              ceilingEdge: pose.ceilingEdge,
              decisionOrigin: "manual",
              elevationM:
                "elevationM" in pose
                  ? pose.elevationM
                  : t.mounting === "ceiling"
                    ? ceilingHeightAt(
                        project,
                        project.rooms.find((r) => r.id === pose.roomId)!,
                        pose.position,
                      )
                    : t.elevationM,
            }
          : t,
      ),
    };
  }
  if (fanCoil?.mounting === "ceiling") {
    const room =
      project.rooms.find(
        (r) =>
          r.floorId === fanCoil.floorId && pointInPolygon(target, r.polygon),
      ) ??
      project.rooms.find(
        (r) => r.id === fanCoil.roomId && r.floorId === fanCoil.floorId,
      );
    const position = room
      ? fittingPosition(
          room,
          target,
          fanCoil.widthMm / 1000,
          fanCoil.heightMm / 1000,
          fanCoil.rotation,
        )
      : null;
    if (!room || !position)
      throw new Error("Il ventilconvettore non rientra nella stanza.");
    const product = fanCoilProductAtVersion(
      fanCoil.productId,
      fanCoil.catalogVersion,
    );
    if (!product)
      throw new Error(
        "Modello ventilconvettore non verificabile nel catalogo originale.",
      );
    const panel = fanCoilPanelDimensions(
      product,
      fanCoil.panelType ?? fanCoilDefaultPanelType(product, fanCoil.mounting),
    );
    const dimensions = {
      ...fanCoil,
      family: product.family,
      model: product.model,
      pipes: product.pipes,
      widthMm: panel?.widthMm ?? product.widthMm,
      heightMm: panel?.heightMm ?? product.heightMm,
      features: product.features,
      ceilingInstallation: product.ceilingInstallation,
    };
    const range = fanCoilCeilingRange(
      project,
      room,
      dimensions,
      position,
      fanCoil.rotation,
      fanCoil.mounting,
      fanCoil.panelType,
    );
    if (!range)
      throw new Error(
        "Quota o vuoto tecnico insufficienti per il ventilconvettore.",
      );
    const before = project.rooms.find((item) => item.id === fanCoil.roomId);
    const previous =
      before &&
      fanCoilCeilingRange(
        project,
        before,
        dimensions,
        fanCoil.position,
        fanCoil.rotation,
        fanCoil.mounting,
        fanCoil.panelType,
      );
    const beforeZone = previous?.ranges.find(
      (zone) =>
        fanCoil.elevationM >= zone.minM - 1e-7 &&
        fanCoil.elevationM <= zone.maxM + 1e-7,
    );
    const afterZone = range.ranges.find(
      (zone) => zone.reference === beforeZone?.reference,
    );
    const beforeDatum = beforeZone
      ? beforeZone.reference === "below"
        ? beforeZone.maxM
        : beforeZone.minM
      : previous?.defaultM;
    const afterDatum = afterZone
      ? afterZone.reference === "below"
        ? afterZone.maxM
        : afterZone.minM
      : range.defaultM;
    const moved = {
      ...fanCoil,
      roomId: room.id,
      position,
      wallId: null,
      elevationM:
        afterDatum +
        (beforeDatum !== undefined ? fanCoil.elevationM - beforeDatum : 0),
    };
    if (!fanCoilPlacementValid(project, moved, product))
      throw new Error(
        "Quota o posizione non valide: verifica soffitto, vuoto tecnico e altri apparecchi.",
      );
    return {
      ...project,
      fanCoils: project.fanCoils!.map((u) => (u.id === deviceId ? moved : u)),
    };
  }
  if (terminal?.mounting === "ceiling") {
    const room =
      project.rooms.find(
        (r) =>
          r.floorId === terminal.floorId && pointInPolygon(target, r.polygon),
      ) ??
      project.rooms.find(
        (r) => r.id === terminal.roomId && r.floorId === terminal.floorId,
      );
    const position = room
      ? fittingPosition(
          room,
          target,
          airTerminalFaceWidthMm(terminal) / 1000,
          terminal.heightMm / 1000,
          terminal.rotation,
        )
      : null;
    if (!room || !position)
      throw new Error("Il terminale non rientra nel contorno della stanza.");
    if (
      terminal.systemId &&
      !project.hvacSystems.some(
        (s) =>
          s.id === terminal.systemId &&
          (s.indoorUnits.some((unit) => unit.floorId === room.floorId) ||
            (!s.indoorUnits.length && s.roomIds.includes(room.id))),
      )
    )
      throw new Error(
        "La stanza non è servita dal sistema di questo terminale.",
      );
    return {
      ...project,
      airTerminals: project.airTerminals.map((t) =>
        t.id === deviceId
          ? {
              ...t,
              roomId: room.id,
              position,
              elevationM: ceilingHeightAt(project, room, position),
              wallId: null,
            }
          : t,
      ),
    };
  }
  const ceilingSplit = project.hvacSystems
    .filter((system) => system.type === "split")
    .flatMap((system) => system.indoorUnits.map((unit) => ({ system, unit })))
    .find(({ unit }) => unit.id === deviceId && unit.mounting === "ceiling");
  if (ceilingSplit) {
    const room =
      project.rooms.find(
        (r) =>
          r.floorId === ceilingSplit.unit.floorId &&
          pointInPolygon(target, r.polygon),
      ) ??
      project.rooms.find(
        (r) =>
          r.id === ceilingSplit.unit.roomId &&
          ceilingSplit.system.roomIds.includes(r.id),
      );
    const position = room
      ? fittingPosition(
          room,
          target,
          ceilingSplit.unit.widthMm / 1000,
          ceilingSplit.unit.depthMm / 1000,
          ceilingSplit.unit.rotation,
        )
      : null;
    if (
      !room ||
      !position ||
      !ceilingSplit.system.roomIds.includes(room.id) ||
      !indoorUnitFitsBelowCeiling(project, room, {
        ...ceilingSplit.unit,
        position,
      })
    )
      throw new Error(
        "La cassetta non rientra nel soffitto della stanza servita.",
      );
    return {
      ...project,
      hvacSystems: project.hvacSystems.map((system) => ({
        ...system,
        indoorUnits: system.indoorUnits.map((unit) =>
          unit.id === deviceId
            ? { ...unit, roomId: room.id, wallId: null, position }
            : unit,
        ),
      })),
    };
  }
  const faceWidthMm = terminal
    ? airTerminalFaceWidthMm(terminal)
    : item.widthMm;
  const candidates = project.rooms
    .filter((r) => r.floorId === item.floorId)
    .flatMap((room) =>
      project.walls
        .filter((w) => room.wallIds.includes(w.id))
        .map((wall) => ({ room, wall, span: roomWallSpan(room, wall) })),
    )
    .filter((c) => c.span && c.span.lengthM >= faceWidthMm / 1000 + 0.2)
    .filter(
      (c) =>
        !recessedFanCoil ||
        c.wall.thickness +
          (drywallSideForRoom(c.wall, c.room.id)?.offsetM ?? 0) +
          1e-6 >=
          (item.depthMm ?? 0) / 1000 - 0.002,
    )
    .map((c) => ({
      ...c,
      nearest: projection(target, c.span!.start, c.span!.end),
    }))
    .sort((a, b) => distance(target, a.nearest) - distance(target, b.nearest));
  // Il muro condiviso va alla stanza che contiene il cursore, non a quella accanto.
  const cursorRoom = project.rooms.find(
    (r) => r.floorId === item.floorId && pointInPolygon(target, r.polygon),
  );
  const chosen =
    candidates.find((c) => c.room.id === cursorRoom?.id) ?? candidates[0];
  if (!chosen)
    throw new Error(
      recessedFanCoil
        ? "Nessuna parete abbastanza spessa per l’incasso: serve spazio per tutto il corpo."
        : "Nessuna parete offre lo spazio necessario all'apparecchio.",
    );
  if (
    terminal?.systemId &&
    !project.hvacSystems.some(
      (system) =>
        system.id === terminal.systemId &&
        (system.indoorUnits.some(
          (unit) => unit.floorId === chosen.room.floorId,
        ) ||
          (!system.indoorUnits.length &&
            system.roomIds.includes(chosen.room.id))),
    )
  )
    throw new Error("La stanza non è servita dal sistema di questo terminale.");
  const span = chosen.span!,
    offset = Math.max(
      faceWidthMm / 2000 + 0.1,
      Math.min(
        span.lengthM - faceWidthMm / 2000 - 0.1,
        distance(chosen.nearest, span.start),
      ),
    );
  const moved = {
    roomId: chosen.room.id,
    wallId: chosen.wall.id,
    position:
      recessedFanCoil ||
      (!!fanCoilProduct &&
        fanCoilWallRecess(fanCoilProduct, chosen.wall, chosen.room.id))
        ? positionRecessedAlongRoomWall(
            chosen.room,
            chosen.wall,
            offset,
            (item.depthMm ?? 0) / 1000,
          )
        : positionAlongRoomWall(
            chosen.room,
            chosen.wall,
            offset,
            (item.depthMm ?? 0) / 1000,
          ),
    rotation: Math.atan2(span.end.y - span.start.y, span.end.x - span.start.x),
  };
  const radiator = project.radiators.find((unit) => unit.id === deviceId);
  if (
    radiator &&
    (!footprintInsideRoom(
      chosen.room,
      moved.position,
      radiator.widthMm / 1000,
      radiator.depthMm / 1000,
      moved.rotation,
    ) ||
      0.1 + radiator.heightMm / 1000 >
        minimumCeilingHeightM(
          project,
          chosen.room,
          footprintCorners(
            moved.position,
            radiator.widthMm / 1000,
            radiator.depthMm / 1000,
            moved.rotation,
          ),
        ) +
          1e-7)
  )
    throw new Error(
      "La posizione non contiene il radiatore sotto soffitto, fasce o falde.",
    );
  if (fanCoil && !fanCoilPlacementValid(project, { ...fanCoil, ...moved }))
    throw new Error(
      "Quota o posizione non valide: verifica soffitto, vuoto tecnico e altri apparecchi.",
    );
  const airUnit = project.hvacSystems
    .filter((system) => system.type === "split" || system.type === "vrv")
    .flatMap((system) => system.indoorUnits)
    .find((unit) => unit.id === deviceId);
  if (
    airUnit &&
    !indoorUnitFitsBelowCeiling(project, chosen.room, { ...airUnit, ...moved })
  )
    throw new Error(
      "Lo spazio sotto soffitto, fascia o falda non contiene l’apparecchio.",
    );
  return {
    ...project,
    radiators: project.radiators.map((d) =>
      d.id === deviceId ? { ...d, ...moved } : d,
    ),
    fanCoils: project.fanCoils?.map((d) =>
      d.id === deviceId ? { ...d, ...moved } : d,
    ),
    wallControls: project.wallControls?.map((d) =>
      d.id === deviceId ? { ...d, ...moved } : d,
    ),
    airTerminals: project.airTerminals.map((d) =>
      d.id === deviceId ? { ...d, ...moved } : d,
    ),
    hvacSystems: project.hvacSystems.map((s) => ({
      ...s,
      indoorUnits: s.indoorUnits.map((d) =>
        d.id === deviceId ? { ...d, ...moved } : d,
      ),
    })),
  };
}

/** Aggancio di una bocchetta a parete alla faccia più vicina della cassa. */
const ATTACH_SNAP: SnapOptions = {
  enabled: true,
  orthogonal: false,
  angle45: false,
  grid: false,
  parallel: false,
  stepM: 0.1,
  toleranceM: 0.5,
};

/**
 * Una bocchetta a parete non resta sospesa nel vuoto di un finto pilastro: se
 * il suo punto cade dentro il vano si aggancia alla faccia più vicina.
 * Idempotente: una bocchetta già sul filo esterno non si muove. La falsa trave
 * resta esclusa: le sue bocchette sono incassate di proposito.
 */
export function attachTerminalsToStructures(project: Project): Project {
  let next = project;
  for (const terminal of project.airTerminals) {
    if (
      terminal.mounting !== "wall" ||
      terminal.ceilingBandId ||
      terminal.locked ||
      // Plenum agganciato bloccato: lo snap muoverebbe il terminale e il
      // follow trascinerebbe il corpo bloccato, facendo rifiutare l'intero
      // commit per una modifica mai fatta sul plenum.
      project.plenums.some(
        (plenum) => plenum.attachmentId === terminal.id && plenum.locked,
      )
    )
      continue;
    const casing = (project.pillars ?? []).find(
      (pillar) =>
        pillar.floorId === terminal.floorId &&
        isCasing(pillar) &&
        pointInPolygon(terminal.position, pillarFootprint(pillar)),
    );
    if (!casing) continue;
    try {
      next = movePlacedDevice(
        next,
        terminal.id,
        terminal.position,
        ATTACH_SNAP,
        casing.id,
      );
    } catch (error) {
      // Solo il dato stantio noto (stanza del terminale sparita) salta il
      // singolo terminale; ogni altro errore rilancia. movePlacedDevice è
      // immutabile per-item (costruisce il nuovo project solo al return),
      // quindi nessun mutamento parziale sullo stato accumulato.
      if (error instanceof MissingTerminalRoomError) continue;
      throw error;
    }
  }
  return next;
}
