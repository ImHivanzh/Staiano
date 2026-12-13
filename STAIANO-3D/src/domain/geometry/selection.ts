import type { Pillar, Point, Project, Selection } from "@/schemas/project";
import { newId, recomputeProject } from "@/domain/project";
import { add, bounds, samePoint, pointInPolygon } from "./primitives";
import { followWallTransforms } from "./follow-walls";
import { movePlacedDevice } from "./move-device";
import { overlappingPolygons } from "./rooms";
import { removeEmptiedInstallations } from "../installations";
import { normalizeCommentAnchors } from "../comments";
import { drywallSides, withDrywallSides } from "./drywall-sides";

function selectedGeometry(project: Project, selection: Selection[]) {
  const roomIds = new Set(
    selection.filter((item) => item.kind === "room").map((item) => item.id),
  );
  const wallIds = new Set(
    selection.filter((item) => item.kind === "wall").map((item) => item.id),
  );
  for (const room of project.rooms.filter((room) => roomIds.has(room.id)))
    for (const id of room.wallIds) wallIds.add(id);
  const deviceIds = new Set(
    selection.filter((item) => item.kind === "device").map((item) => item.id),
  );
  return { roomIds, wallIds, deviceIds };
}
function validDelta(delta: Point) {
  if (
    ![delta.x, delta.y].every(
      (value) => Number.isFinite(value) && Math.abs(value) <= 10000,
    )
  )
    throw new Error("Spostamento non valido.");
}

/** Segmenti della stessa falsa trave continua (`chainId`): si scelgono insieme. */
export function pillarChainSelection(
  project: Project,
  pillar: Pillar,
): Selection[] {
  const group = pillar.chainId
    ? (project.pillars ?? []).filter((p) => p.chainId === pillar.chainId)
    : [pillar];
  return group.map((p) => ({ kind: "device", id: p.id }));
}

/**
 * Clic su un segmento della falsa trave: senza Shift il gruppo sostituisce la
 * selezione, con Shift si aggiunge (i segmenti già scelti restano).
 */
export function expandPillarSelection(
  project: Project,
  pillar: Pillar,
  multiple: boolean,
  prior: Selection[],
): Selection[] {
  const group = pillarChainSelection(project, pillar);
  if (!multiple) return group;
  const selected = new Set(prior.map((item) => item.id));
  return [...prior, ...group.filter((item) => !selected.has(item.id))];
}

/**
 * Move shared junctions once; wall-attached devices follow wall frames.
 * `baseProject` è il project visualizzato prima del commit (default:
 * `project` stesso): le posizioni di partenza del gesto si leggono da lì,
 * così una baseline già normalizzata (snap/heal nel commit) non sposta il
 * punto di partenza percepito dall'operatore.
 */
export function translateSelection(
  project: Project,
  selection: Selection[],
  delta: Point,
  baseProject?: Project,
): Project {
  validDelta(delta);
  const base = baseProject ?? project;
  const basePositions = new Map(
    [
      ...base.radiators,
      ...(base.fanCoils ?? []),
      ...(base.wallControls ?? []),
      ...base.airTerminals,
      ...(base.plenums ?? []),
      ...(base.pillars ?? []),
      ...(base.hydronicSystems ?? []).map((s) => s.outdoorUnit),
      ...base.hvacSystems.flatMap((system) => system.indoorUnits),
      ...(base.hvacSystems.flatMap((s) => (s.outdoorUnit ? [s.outdoorUnit] : []))),
      ...(base.ductedDrafts ?? []),
      ...(base.heatPumpDrafts ?? []),
      ...(base.equipmentDrafts ?? []),
    ].map((device) => [device.id, device.position] as const),
  );
  const fromBase = (device: { id: string; position: Point }): Point =>
    basePositions.get(device.id) ?? device.position;
  const { roomIds, wallIds, deviceIds } = selectedGeometry(project, selection);
  const selectedWalls = base.walls.filter((wall) => wallIds.has(wall.id));
  const vertices = selectedWalls.flatMap((wall) => [
    { floorId: wall.floorId, point: wall.start },
    { floorId: wall.floorId, point: wall.end },
  ]);
  const transform = (point: Point, floorId: string) =>
    vertices.some(
      (vertex) => vertex.floorId === floorId && samePoint(vertex.point, point),
    )
      ? add(point, delta)
      : point;
  // Pose da parete calcolate dal project visualizzato (walls+posizioni/
  // rotazioni base), poi applicate al project del commit: con base diversa
  // la baseline non deve dettare il punto di partenza.
  const followed = followWallTransforms(
    base,
    base.walls.map((wall) => ({
      ...wall,
      start: transform(wall.start, wall.floorId),
      end: transform(wall.end, wall.floorId),
    })),
  );
  let next: Project = {
    ...project,
    walls: followed.walls,
    radiators: followed.radiators,
    fanCoils: followed.fanCoils,
    wallControls: followed.wallControls,
    airTerminals: followed.airTerminals,
    hvacSystems: project.hvacSystems.map((system) => ({
      ...system,
      indoorUnits:
        followed.hvacSystems.find((other) => other.id === system.id)
          ?.indoorUnits ?? system.indoorUnits,
    })),
  };
  const movedWallIds = new Set(
    next.walls
      .filter((wall) => {
        const before = base.walls.find((other) => other.id === wall.id)!;
        return (
          !samePoint(before.start, wall.start) ||
          !samePoint(before.end, wall.end)
        );
      })
      .map((wall) => wall.id),
  );
  const movedDevices = new Set<string>();
  const moveRoomDevice = <
    T extends {
      id: string;
      roomId: string;
      wallId: string | null;
      position: Point;
    },
  >(
    device: T,
  ): T => {
    if (device.wallId && movedWallIds.has(device.wallId)) {
      movedDevices.add(device.id);
      return device;
    }
    if (roomIds.has(device.roomId)) {
      movedDevices.add(device.id);
      return { ...device, position: add(fromBase(device), delta) };
    }
    return device;
  };
  next = {
    ...next,
    rooms: next.rooms.map((room) => {
      if (!roomIds.has(room.id)) return room;
      const beforeRoom = base.rooms.find((other) => other.id === room.id) ?? room;
      return {
        ...room,
        polygon: beforeRoom.polygon.map((point) => add(point, delta)),
        centroid: add(beforeRoom.centroid, delta),
      };
    }),
    radiators: next.radiators.map(moveRoomDevice),
    fanCoils: next.fanCoils?.map(moveRoomDevice),
    wallControls: next.wallControls?.map(moveRoomDevice),
    airTerminals: next.airTerminals.map(moveRoomDevice),
    ductedDrafts: next.ductedDrafts?.map((draft) =>
      roomIds.has(draft.roomId) || deviceIds.has(draft.id)
        ? { ...draft, position: add(fromBase(draft), delta) }
        : draft,
    ),
    heatPumpDrafts: next.heatPumpDrafts?.map((draft) =>
      deviceIds.has(draft.id)
        ? { ...draft, position: add(fromBase(draft), delta) }
        : draft,
    ),
    equipmentDrafts: next.equipmentDrafts?.map((draft) =>
      roomIds.has(draft.roomId) || deviceIds.has(draft.id)
        ? { ...draft, position: add(fromBase(draft), delta) }
        : draft,
    ),
    plenums: next.plenums.map((pl) => {
      if (!(pl.roomId && roomIds.has(pl.roomId))) return pl;
      movedDevices.add(pl.id);
      return { ...pl, position: add(fromBase(pl), delta) };
    }),
    hvacSystems: next.hvacSystems.map((system) => ({
      ...system,
      indoorUnits: system.indoorUnits.map(moveRoomDevice),
    })),
  };
  next = recomputeProject(next);
  // Terminale diretto derivato dal suo plenum (qualunque ramo l'abbia
  // mosso): offset base ruotato del delta rotazione del plenum.
  const deriveDirectTerminal = (p: Project, plenumId: string): Project => {
    const plenumFinal = p.plenums.find((pl) => pl.id === plenumId);
    const directId = plenumFinal?.directTerminalId;
    if (!plenumFinal || !directId) return p;
    const basePlenum = base.plenums.find((pl) => pl.id === plenumId);
    const baseDirect = base.airTerminals.find((t) => t.id === directId);
    if (!basePlenum || !baseDirect) return p;
    if (!p.airTerminals.some((t) => t.id === directId)) return p;
    const angle = plenumFinal.rotation - basePlenum.rotation;
    const off = {
      x: baseDirect.position.x - basePlenum.position.x,
      y: baseDirect.position.y - basePlenum.position.y,
    };
    const rotated = {
      x: off.x * Math.cos(angle) - off.y * Math.sin(angle),
      y: off.x * Math.sin(angle) + off.y * Math.cos(angle),
    };
    movedDevices.add(directId);
    return {
      ...p,
      airTerminals: p.airTerminals.map((t) =>
        t.id === directId
          ? {
              ...t,
              position: {
                x: plenumFinal.position.x + rotated.x,
                y: plenumFinal.position.y + rotated.y,
              },
              rotation: baseDirect.rotation + angle,
            }
          : t,
      ),
    };
  };
  // Plenum già mossi dal ramo-room: derivazione immediata del diretto.
  for (const pl of next.plenums)
    if (movedDevices.has(pl.id)) next = deriveDirectTerminal(next, pl.id);
  for (const id of deviceIds) {
    if (movedDevices.has(id)) continue;
    const before = [
      ...base.radiators,
      ...(base.fanCoils ?? []),
      ...(base.wallControls ?? []),
      ...base.airTerminals,
      ...base.plenums,
      ...(base.pillars ?? []),
      ...(base.hydronicSystems ?? []).map((s) => s.outdoorUnit),
      ...base.hvacSystems.flatMap((system) =>
        system.outdoorUnit ? [system.outdoorUnit] : [],
      ),
      ...base.hvacSystems.flatMap((system) => system.indoorUnits),
    ].find((device) => device.id === id);
    if (!before) continue;
    const plenum = next.plenums.find((pl) => pl.id === id);
    // Terminale diretto di un plenum in selezione: niente move generico
    // (clamp/validazioni proprie) SOLO se la derivazione avverrà davvero:
    // plenum presente nella base (altrimenti nessuno dei rami lo deriva).
    const directPlenum = next.plenums.find((pl) => pl.directTerminalId === id);
    if (
      directPlenum &&
      deviceIds.has(directPlenum.id) &&
      base.plenums.some((pl) => pl.id === directPlenum.id)
    )
      continue;
    if (plenum?.attachmentId) {
      // Cascata del plenum agganciato (stesso lookup di movePlacedDevice):
      // l'offset si calcola tra posa corrente del plenum e posa corrente
      // del titolare in `next`, entrambe da riallineare alla base
      // visualizzata — tranne il titolare già mosso in questa operazione,
      // che non si tocca e non si ri-trascina.
      const ownerId = plenum.attachmentId;
      const baseOwnerTerminal = base.airTerminals.find((t) => t.id === ownerId);
      const baseOwnerUnit = base.hvacSystems
        .flatMap((s) => s.indoorUnits)
        .find((u) => u.id === ownerId);
      const baseOwner = baseOwnerTerminal ?? baseOwnerUnit;
      const setPlenumPose = (
        p: Project,
        position: Point,
        rotation?: number,
      ): Project => ({
        ...p,
        plenums: p.plenums.map((pl) =>
          pl.id === id
            ? { ...pl, position, ...(rotation !== undefined ? { rotation } : {}) }
            : pl,
        ),
      });
      if (movedDevices.has(ownerId)) {
        // Titolare già alla posa finale (clamp/rotazione inclusi): il
        // plenum eredita il suo offset base ruotato, non base+delta secco.
        const ownerFinal =
          next.airTerminals.find((t) => t.id === ownerId) ??
          next.hvacSystems.flatMap((s) => s.indoorUnits).find((u) => u.id === ownerId);
        if (ownerFinal && baseOwner) {
          const angle = ownerFinal.rotation - baseOwner.rotation;
          const off = {
            x: before.position.x - baseOwner.position.x,
            y: before.position.y - baseOwner.position.y,
          };
          next = setPlenumPose(
            next,
            {
              x:
                ownerFinal.position.x +
                (off.x * Math.cos(angle) - off.y * Math.sin(angle)),
              y:
                ownerFinal.position.y +
                (off.x * Math.sin(angle) + off.y * Math.cos(angle)),
            },
            before.rotation + angle,
          );
        } else next = setPlenumPose(next, add(before.position, delta));
        next = deriveDirectTerminal(next, id);
        movedDevices.add(id);
        continue;
      }
      const baseTerminal = base.airTerminals.find((t) => t.id === ownerId);
      if (baseTerminal)
        next = {
          ...next,
          airTerminals: next.airTerminals.map((t) =>
            t.id === ownerId
              ? {
                  ...t,
                  position: baseTerminal.position,
                  rotation: baseTerminal.rotation,
                  elevationM: baseTerminal.elevationM,
                  wallId: baseTerminal.wallId,
                  roomId: baseTerminal.roomId,
                }
              : t,
          ),
        };
      else {
        const baseUnit = base.hvacSystems
          .flatMap((s) => s.indoorUnits)
          .find((u) => u.id === ownerId);
        if (baseUnit)
          next = {
            ...next,
            hvacSystems: next.hvacSystems.map((system) => ({
              ...system,
              indoorUnits: system.indoorUnits.map((u) =>
                u.id === ownerId
                  ? {
                      ...u,
                      position: baseUnit.position,
                      rotation: baseUnit.rotation,
                      roomId: baseUnit.roomId,
                      ...("wallId" in baseUnit ? { wallId: baseUnit.wallId } : {}),
                    }
                  : u,
              ),
            })),
          };
      }
      next = setPlenumPose(next, before.position, before.rotation);
      next = movePlacedDevice(next, id, add(before.position, delta));
      movedDevices.add(ownerId);
      const ownerFinalAfter =
        next.airTerminals.find((t) => t.id === ownerId) ??
        next.hvacSystems.flatMap((s) => s.indoorUnits).find((u) => u.id === ownerId);
      const rotationDelta =
        ownerFinalAfter && baseOwner
          ? ownerFinalAfter.rotation - baseOwner.rotation
          : 0;
      // Stessa formula del ramo titolare-già-mosso: il plenum segue il
      // titolare clampato/ruotato dalla cascata, non resta a base+delta.
      if (ownerFinalAfter && baseOwner) {
        const off = {
          x: before.position.x - baseOwner.position.x,
          y: before.position.y - baseOwner.position.y,
        };
        next = setPlenumPose(
          next,
          {
            x:
              ownerFinalAfter.position.x +
              (off.x * Math.cos(rotationDelta) -
                off.y * Math.sin(rotationDelta)),
            y:
              ownerFinalAfter.position.y +
              (off.x * Math.sin(rotationDelta) +
                off.y * Math.cos(rotationDelta)),
          },
          before.rotation + rotationDelta,
        );
      } else
        next = setPlenumPose(
          next,
          add(before.position, delta),
          before.rotation + rotationDelta,
        );
      next = deriveDirectTerminal(next, id);
      movedDevices.add(id);
      continue;
    }
    next = movePlacedDevice(next, id, add(before.position, delta));
    movedDevices.add(id);
    // Plenum senza attachmentId mosso dal generico: il diretto si deriva
    // comunque dalla sua posa finale (stesso helper della cascata).
    if (next.plenums.some((pl) => pl.id === id))
      next = deriveDirectTerminal(next, id);
  }
  return recomputeProject(next);
}

/** Explicit room deletion authorizes deleting its devices; deleting walls does not. */
export function removeSelection(
  project: Project,
  selection: Selection[],
): Project {
  const roomIds = new Set(
    selection.filter((item) => item.kind === "room").map((item) => item.id),
  );
  const wallIds = new Set(
    selection.filter((item) => item.kind === "wall").map((item) => item.id),
  );
  const deviceIds = new Set(
    selection.filter((item) => item.kind === "device").map((item) => item.id),
  );
  for (const room of project.rooms.filter((room) => roomIds.has(room.id)))
    for (const id of room.wallIds)
      if (
        !project.rooms.some(
          (other) => !roomIds.has(other.id) && other.wallIds.includes(id),
        )
      )
        wallIds.add(id);
  const keepDevice = <T extends { id: string; roomId: string }>(device: T) =>
    !roomIds.has(device.roomId) && !deviceIds.has(device.id);
  const systems = project.hvacSystems
    .map((system) => ({
      ...system,
      roomIds: system.roomIds.filter((id) => !roomIds.has(id)),
      indoorUnits: system.indoorUnits.filter(keepDevice),
      outdoorUnit:
        system.outdoorUnit && deviceIds.has(system.outdoorUnit.id)
          ? null
          : system.outdoorUnit,
    }))
    .filter(
      (system) =>
        (system.roomIds.length > 0 ||
          (system.type === "ducted" && system.indoorUnits.length > 0)) &&
        (system.type !== "split" || system.indoorUnits.length > 0),
    )
    // Eliminata la macchina canalizzata, l'impianto non deve restare in distinta.
    .filter(
      (system) =>
        !(
          system.type === "ducted" &&
          !system.indoorUnits.length &&
          project.hvacSystems
            .find((before) => before.id === system.id)
            ?.indoorUnits.some((unit) => deviceIds.has(unit.id))
        ),
    );
  const systemIds = new Set(systems.map((system) => system.id));
  return normalizeCommentAnchors(
    recomputeProject(
      removeEmptiedInstallations(
      {
        ...project,
        walls: project.walls.filter((wall) => !wallIds.has(wall.id)),
        rooms: project.rooms.filter((room) => !roomIds.has(room.id)),
        radiators: project.radiators.filter(keepDevice),
        ductedDrafts: project.ductedDrafts?.filter(keepDevice).map((draft) => ({
          ...draft,
          machineId:
            draft.machineId &&
            !deviceIds.has(draft.machineId) &&
            (systemIds.has(draft.machineId) ||
              project.ductedDrafts?.some(
                (m) => m.id === draft.machineId && keepDevice(m),
              ))
              ? draft.machineId
              : undefined,
        })),
        heatPumpDrafts: project.heatPumpDrafts?.filter(
          (draft) => !deviceIds.has(draft.id),
        ),
        equipmentDrafts: project.equipmentDrafts?.filter(keepDevice),
        fanCoils: project.fanCoils?.filter(keepDevice),
        wallControls: project.wallControls?.filter(keepDevice).map((device) => ({
          ...device,
          // Sistema specifico eliminato: il comando resta, tutto l'impianto.
          systemId:
            device.systemId &&
            systemIds.has(device.systemId)
              ? device.systemId
              : device.systemId &&
                  project.hydronicSystems?.some(
                    (s) =>
                      s.id === device.systemId &&
                      !deviceIds.has(s.outdoorUnit.id),
                  )
                ? device.systemId
                : null,
        })),
        airTerminals: project.airTerminals.filter(keepDevice).map((device) => ({
          ...device,
          systemId:
            device.systemId && systemIds.has(device.systemId)
              ? device.systemId
              : null,
          pendingSystemId:
            device.pendingSystemId && systemIds.has(device.pendingSystemId)
              ? device.pendingSystemId
              : undefined,
        })),
        plenums: project.plenums.filter(
          (pl) =>
            !deviceIds.has(pl.id) &&
            !roomIds.has(pl.roomId ?? "") &&
            (!pl.systemId || systemIds.has(pl.systemId)),
        ),
        pillars: project.pillars?.filter((c) => !deviceIds.has(c.id)),
        ducts: project.ducts?.filter(
          (d) => !deviceIds.has(d.id) && (!d.systemId || systemIds.has(d.systemId)),
        ),
        hvacSystems: systems,
        hydronicSystems: project.hydronicSystems?.filter(
          (s) => !deviceIds.has(s.outdoorUnit.id),
        ),
      },
        project,
      ),
    ),
  );
}

/** Copy room metadata and its physical devices; use a free offset by default. */
export function duplicateSelection(
  project: Project,
  selection: Selection[],
  delta?: Point,
  // Project visualizzato prima del commit (default: `project` stesso):
  // la copia nasce dall'entità base per posizione/rotazione/wallId/roomId/
  // attachment, gli altri campi dal project corrente.
  baseProject?: Project,
): Project {
  const base = baseProject ?? project;
  const baseDevice = (id: string) =>
    [
      ...base.radiators,
      ...(base.fanCoils ?? []),
      ...base.airTerminals,
      ...base.hvacSystems.flatMap((system) => system.indoorUnits),
    ].find((device) => device.id === id);
  const { roomIds, wallIds, deviceIds } = selectedGeometry(project, selection);
  if (
    project.plenums.some((pl) => deviceIds.has(pl.id)) ||
    project.hvacSystems.some(
      (s) =>
        s.type === "ducted" && s.indoorUnits.some((u) => deviceIds.has(u.id)),
    )
  )
    throw new Error(
      "Macchina e plenum appartengono a un sistema dedicato. Duplicare la stanza/sistema per crearne un secondo indipendente.",
    );
  const rooms = base.rooms.filter((room) => roomIds.has(room.id));
  if (
    project.rooms
      .filter((room) => roomIds.has(room.id))
      .some((room) => room.geometryStatus === "unresolved")
  )
    throw new Error("Chiudere il contorno prima di copiare la stanza.");
  const selectedWalls = base.walls.filter((wall) => wallIds.has(wall.id));
  const targetFloors = new Set([
    ...rooms.map((room) => room.floorId),
    ...selectedWalls.map((wall) => wall.floorId),
  ]);
  if (!delta) {
    const sourceBounds = bounds(
      selectedWalls.flatMap((wall) => [wall.start, wall.end]),
    );
    const destinationBounds = bounds(
      project.walls
        .filter((wall) => targetFloors.has(wall.floorId))
        .flatMap((wall) => [wall.start, wall.end]),
    );
    delta = selectedWalls.length
      ? { x: destinationBounds.maxX - sourceBounds.minX + 1, y: 0 }
      : { x: 1, y: 0 };
  }
  validDelta(delta);
  const offset = delta;
  const roomMap = new Map(rooms.map((room) => [room.id, newId()]));
  const wallMap = new Map(selectedWalls.map((wall) => [wall.id, newId()]));
  const bandMap = new Map(
    rooms.flatMap((r) =>
      (r.ceilingBands ?? []).map((b) => [b.id, newId()] as const),
    ),
  );
  const copiedRooms = rooms.map((room) => ({
    ...room,
    id: roomMap.get(room.id)!,
    name: `${room.name} — copia`,
    polygon: room.polygon.map((point) => add(point, offset)),
    centroid: add(room.centroid, offset),
    wallIds: room.wallIds.map((id) => wallMap.get(id)!),
    ceilingBands: room.ceilingBands?.map((b) => ({
      ...b,
      id: bandMap.get(b.id)!,
      wallId: wallMap.get(b.wallId)!,
    })),
    roof: room.roof
      ? { ...room.roof, ridgeWallId: wallMap.get(room.roof.ridgeWallId)! }
      : undefined,
  }));
  if (
    copiedRooms.some((copy) =>
      project.rooms.some(
        (room) =>
          room.floorId === copy.floorId &&
          overlappingPolygons(copy.polygon, room.polygon),
      ),
    )
  )
    throw new Error(
      "La copia interseca una stanza esistente. Scegliere una posizione libera.",
    );
  const copiedWalls = selectedWalls.map((wall) => ({
    ...wall,
    id: wallMap.get(wall.id)!,
    start: add(wall.start, offset),
    end: add(wall.end, offset),
    drywall: withDrywallSides(
      wall,
      drywallSides(wall).flatMap((side) =>
        roomMap.has(side.roomId)
          ? [{ ...side, roomId: roomMap.get(side.roomId)! }]
          : [],
      ),
    ).drywall,
  }));
  const allDevices = [
    ...project.radiators,
    ...(project.fanCoils ?? []),
    ...project.airTerminals,
    ...project.hvacSystems.flatMap((system) => system.indoorUnits),
  ];
  const deviceMap = new Map(
    allDevices
      .filter(
        (device) => roomIds.has(device.roomId) || deviceIds.has(device.id),
      )
      .map((device) => [device.id, newId()]),
  );
  const copiedRoomDevice = <
    T extends {
      id: string;
      roomId: string;
      wallId: string | null;
      position: Point;
      rotation: number;
    },
  >(
    device: T,
  ): T => {
    const src = baseDevice(device.id) as T | undefined;
    const srcRoomId = src?.roomId ?? device.roomId;
    const srcWallId = src?.wallId ?? device.wallId;
    return {
      ...device,
      id: deviceMap.get(device.id)!,
      roomId: roomMap.get(srcRoomId) ?? srcRoomId,
      wallId: srcWallId ? (wallMap.get(srcWallId) ?? srcWallId) : null,
      position: add(src?.position ?? device.position, offset),
      rotation: src?.rotation ?? device.rotation,
    };
  };
  const selectedDevice = <T extends { id: string; roomId: string }>(
    device: T,
  ) => deviceMap.has(device.id);
  const systemMap = new Map(
    project.hvacSystems
      .filter((system) => system.roomIds.some((id) => roomIds.has(id)))
      .map((system) => [system.id, newId()]),
  );
  const systems = project.hvacSystems.map((system) => {
    const standaloneUnits = system.indoorUnits
      .filter((unit) => deviceIds.has(unit.id) && !roomIds.has(unit.roomId))
      .map(copiedRoomDevice);
    return standaloneUnits.length
      ? {
          ...system,
          indoorUnits: [...system.indoorUnits, ...standaloneUnits],
          compatibilityStatus: "unverifiable" as const,
        }
      : system;
  });
  const copiedSystems = project.hvacSystems
    .filter((system) => systemMap.has(system.id))
    .map((system) => ({
      ...system,
      id: systemMap.get(system.id)!,
      roomIds: system.roomIds
        .filter((id) => roomMap.has(id))
        .map((id) => roomMap.get(id)!),
      indoorUnits: system.indoorUnits
        .filter((unit) => roomIds.has(unit.roomId))
        .map(copiedRoomDevice),
      compatibilityStatus: "unverifiable" as const,
    }));
  const copiedTerminals = project.airTerminals
    .filter(selectedDevice)
    .map((device) => ({
      ...copiedRoomDevice(device),
      ceilingBandId: device.ceilingBandId
        ? (bandMap.get(device.ceilingBandId) ?? device.ceilingBandId)
        : undefined,
      pendingMachineId: undefined,
      systemId:
        device.systemId && roomIds.has(device.roomId)
          ? (systemMap.get(device.systemId) ?? null)
          : device.systemId,
      pendingSystemId:
        device.pendingSystemId && roomIds.has(device.roomId)
          ? systemMap.get(device.pendingSystemId)
          : device.pendingSystemId,
    }));
  const runCopies = new Map<string, string>();
  for (const terminal of copiedTerminals) {
    const runId = terminal.commercialOptions?.linearRunId;
    if (!runId) continue;
    const complete = project.airTerminals
      .filter((item) => item.commercialOptions?.linearRunId === runId)
      .every((item) => deviceMap.has(item.id));
    if (complete && !runCopies.has(runId)) runCopies.set(runId, newId());
    terminal.commercialOptions = {
      ...terminal.commercialOptions!,
      linearRunId: complete ? runCopies.get(runId) : undefined,
      linearRunOrder: complete
        ? terminal.commercialOptions?.linearRunOrder
        : undefined,
    };
  }
  const copiedPlenums = project.plenums
    .filter(
      (pl) => systemMap.has(pl.systemId ?? "") && roomMap.has(pl.roomId ?? ""),
    )
    .map((pl) => {
      const srcPlenum = base.plenums.find((other) => other.id === pl.id);
      const srcAttachmentId = srcPlenum?.attachmentId ?? pl.attachmentId;
      return {
        ...pl,
        id: newId(),
        systemId: systemMap.get(pl.systemId ?? "")!,
        attachmentId: srcAttachmentId
          ? deviceMap.get(srcAttachmentId)
          : srcAttachmentId,
        roomId: roomMap.get(pl.roomId!)!,
        position: add(srcPlenum?.position ?? pl.position, offset),
        locked: false,
      };
    });
  const plenumMap = new Map(
    project.plenums
      .filter(
        (pl) =>
          systemMap.has(pl.systemId ?? "") && roomMap.has(pl.roomId ?? ""),
      )
      .map((pl, i) => [pl.id, copiedPlenums[i].id]),
  );
  // Una catena copiata per intero resta una catena, con un id nuovo: mai lo
  // stesso degli originali, altrimenti selezione e codice TRV si confondono.
  // Catena copiata a metà: i segmenti copiati restano liberi.
  const chainCopies = new Map<string, string | undefined>();
  const copiedPillars = (project.pillars ?? [])
    .filter(
      (c) =>
        deviceIds.has(c.id) ||
        rooms.some(
          (r) => r.floorId === c.floorId && pointInPolygon(c.position, r.polygon),
        ),
    )
    .map((c) => {
      const { chainId: originalChain, ...rest } = c;
      let chainId: string | undefined;
      if (originalChain) {
        if (!chainCopies.has(originalChain)) {
          const complete = (project.pillars ?? [])
            .filter((p) => p.chainId === originalChain)
            .every(
              (p) =>
                deviceIds.has(p.id) ||
                rooms.some(
                  (r) =>
                    r.floorId === p.floorId &&
                    pointInPolygon(p.position, r.polygon),
                ),
            );
          chainCopies.set(originalChain, complete ? newId() : undefined);
        }
        chainId = chainCopies.get(originalChain);
      }
      return {
        ...rest,
        id: newId(),
        position: add(c.position, offset),
        locked: false,
        ...(chainId ? { chainId } : {}),
      };
    });
  for (const t of copiedTerminals)
    t.plenumId =
      t.plenumId &&
      roomIds.has(
        project.airTerminals.find((v) => deviceMap.get(v.id) === t.id)!.roomId,
      )
        ? (plenumMap.get(t.plenumId) ?? null)
        : t.plenumId;
  const copiedOpenings = project.openings
    .filter((opening) => wallMap.has(opening.wallId))
    .map((opening) => ({
      ...opening,
      id: newId(),
      wallId: wallMap.get(opening.wallId)!,
    }));
  let next = recomputeProject({
    ...project,
    walls: [...project.walls, ...copiedWalls],
    rooms: [...project.rooms, ...copiedRooms],
    radiators: [
      ...project.radiators,
      ...project.radiators.filter(selectedDevice).map(copiedRoomDevice),
    ],
    fanCoils: [
      ...(project.fanCoils ?? []),
      ...(project.fanCoils ?? [])
        .filter(selectedDevice)
        .map((u) => ({ ...copiedRoomDevice(u), locked: false })),
    ],
    airTerminals: [...project.airTerminals, ...copiedTerminals],
    equipmentDrafts: [
      ...(project.equipmentDrafts ?? []),
      ...(project.equipmentDrafts ?? [])
        .filter((draft) => roomMap.has(draft.roomId) || deviceIds.has(draft.id))
        .map((draft) => ({
          ...draft,
          id: newId(),
          roomId: roomMap.get(draft.roomId) ?? draft.roomId,
          position: add(draft.position, offset),
        })),
    ],
    heatPumpDrafts: [
      ...(project.heatPumpDrafts ?? []),
      ...(project.heatPumpDrafts ?? [])
        .filter((draft) => deviceIds.has(draft.id))
        .map((draft) => ({
          ...draft,
          id: newId(),
          position: add(draft.position, delta),
          terminalIds: undefined,
        })),
    ],
    ductedDrafts: [
      ...(project.ductedDrafts ?? []),
      ...(project.ductedDrafts ?? [])
        .filter((draft) => roomMap.has(draft.roomId) || deviceIds.has(draft.id))
        .map((draft) => ({
          ...draft,
          id: newId(),
          roomId: roomMap.get(draft.roomId) ?? draft.roomId,
          position: add(draft.position, offset),
          machineId: undefined,
        })),
    ],
    installations: project.installations.map((item) => ({
      ...item,
      roomIds: [
        ...new Set([
          ...item.roomIds,
          ...(project.ductedDrafts ?? [])
            .filter(
              (draft) =>
                draft.installationId === item.id && roomMap.has(draft.roomId),
            )
            .map((draft) => roomMap.get(draft.roomId)!),
        ]),
      ],
    })),
    hvacSystems: [...systems, ...copiedSystems],
    plenums: [...project.plenums, ...copiedPlenums],
    pillars: [...(project.pillars ?? []), ...copiedPillars],
    openings: [...project.openings, ...copiedOpenings],
  });
  for (const device of allDevices.filter(
    (device) => deviceIds.has(device.id) && !roomIds.has(device.roomId),
  ))
    next = movePlacedDevice(
      next,
      deviceMap.get(device.id)!,
      add(baseDevice(device.id)?.position ?? device.position, offset),
    );
  return recomputeProject(next);
}
