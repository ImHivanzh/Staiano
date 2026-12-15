import type { Project, Room } from "@/schemas/project";
import { inheritableScenarioId } from "./scenarios";
import { normalizeCommentAnchors } from "./comments";
export type Installation = Project["installations"][number];
export const installationLabels: Record<Installation["type"], string> = {
  radiator: "Radiatori",
  ducted: "Canalizzato",
  split: "Split",
  vrv: "VRV/VRF",
  fanCoil: "Ventilconvettori",
  floorHeating: "Pavimento radiante",
};

export function installationRoom(
  project: Project,
  room: Room,
  installationId?: string,
): Room {
  const points = project.installations.find(
    (item) => item.id === installationId,
  )?.roomAirPoints?.[room.id];
  return points
    ? { ...room, supplyPoints: points.supply, returnPoints: points.return }
    : room;
}

export function ensureInstallations(project: Project): Project {
  const installations = (project.installations ?? [])
    .map((item) => ({
      ...item,
      roomIds: item.roomIds.filter((id) =>
        project.rooms.some((room) => room.id === id),
      ),
    }))
    .filter((item) => item.roomIds.length);
  const assign = (
    id: string | undefined,
    fallback: string,
    type: Installation["type"],
    roomIds: string[],
    name?: string,
  ) => {
    const installationId = id ?? fallback;
    let installation = installations.find((item) => item.id === installationId);
    if (!installation) {
      const scenarioId = inheritableScenarioId(project);
      installation = {
        id: installationId,
        ...(scenarioId ? { scenarioId } : {}),
        name: name || `Impianto ${installations.length + 1}`,
        type,
        roomIds: [],
      };
      installations.push(installation);
    }
    installation.roomIds = [...new Set([...installation.roomIds, ...roomIds])];
    return installationId;
  };
  return {
    ...project,
    installations,
    hvacSystems: project.hvacSystems.map((system) => ({
      ...system,
      installationId: assign(
        system.installationId,
        `installation-${system.id}`,
        system.type,
        system.roomIds,
        system.name,
      ),
    })),
    radiators: project.radiators.map((device) => ({
      ...device,
      installationId: assign(
        device.installationId,
        `radiators-${device.roomId}`,
        "radiator",
        [device.roomId],
      ),
    })),
    fanCoils: project.fanCoils?.map((device) => ({
      ...device,
      installationId: assign(
        device.installationId,
        `fan-coils-${device.roomId}`,
        "fanCoil",
        [device.roomId],
      ),
    })),
    floorHeatingSystems: (project.floorHeatingSystems ?? [])
      .filter((row) =>
        project.rooms.some((room) => room.id === row.roomId),
      )
      .map((row) => ({
        ...row,
        installationId: assign(
          row.installationId,
          `floor-heating-${row.roomId}`,
          "floorHeating",
          [row.roomId],
        ),
      })),
  };
}

export function createInstallation(
  project: Project,
  type: Installation["type"],
  roomId: string,
): Project {
  if (!project.rooms.some((room) => room.id === roomId))
    throw new Error("Stanza inesistente.");
  const current = ensureInstallations(project);
  const scenarioId = inheritableScenarioId(project);
  return {
    ...current,
    installations: [
      ...current.installations,
      {
        id: crypto.randomUUID(),
        ...(scenarioId ? { scenarioId } : {}),
        name: `Impianto ${current.installations.length + 1}`,
        type,
        roomIds: [roomId],
      },
    ],
  };
}

export function removeInstallation(
  project: Project,
  installationId: string,
): Project {
  const installation = project.installations.find(
    (item) => item.id === installationId,
  );
  if (!installation) return project;
  const systemIds = new Set(
    project.hvacSystems
      .filter(
        (system) =>
          (system.installationId ?? `installation-${system.id}`) ===
          installationId,
      )
      .map((system) => system.id),
  );
  const next = {
    ...project,
    installations: project.installations.filter(
      (item) => item.id !== installationId,
    ),
    hvacSystems: project.hvacSystems.filter(
      (system) => !systemIds.has(system.id),
    ),
    ductedDrafts: project.ductedDrafts?.filter(
      (draft) => draft.installationId !== installationId,
    ),
    radiators: project.radiators.filter(
      (device) => device.installationId !== installationId,
    ),
    fanCoils: project.fanCoils?.filter(
      (device) => device.installationId !== installationId,
    ),
    wallControls: project.wallControls?.filter(
      (device) => device.installationId !== installationId,
    ),
    floorHeatingSystems: (project.floorHeatingSystems ?? []).filter(
      (row) => row.installationId !== installationId,
    ),
    airTerminals: project.airTerminals.filter(
      (device) =>
        device.installationId !== installationId &&
        (!device.systemId ||
          !device.systemId ||
          !systemIds.has(device.systemId)) &&
        (!device.pendingSystemId || !systemIds.has(device.pendingSystemId)),
    ),
    plenums: project.plenums.filter(
      (device) => !device.systemId || !systemIds.has(device.systemId),
    ),
    ducts: project.ducts?.filter(
      (device) => !device.systemId || !systemIds.has(device.systemId),
    ),
  };
  // Apparecchi presenti prima ma non più dopo: sono gli agganci rimossi da
  // QUESTA operazione. Una PdC senza agganci tra questi (o senza agganci
  // preesistenti) non è toccata da una rimozione che non la riguarda.
  const deviceIdsOf = (value: Project) =>
    new Set([
      ...value.radiators.map((device) => device.id),
      ...(value.fanCoils ?? []).map((device) => device.id),
      ...value.hvacSystems.flatMap((system) =>
        system.indoorUnits.map((unit) => unit.id),
      ),
    ]);
  const presentAfter = deviceIdsOf(next);
  const removedDeviceIds = new Set(
    [...deviceIdsOf(project)].filter((id) => !presentAfter.has(id)),
  );
  return normalizeCommentAnchors({
    ...next,
    hydronicSystems: next.hydronicSystems?.flatMap((system) => {
      const fanCoilIds = system.fanCoilIds.filter((id) =>
        next.fanCoils?.some((device) => device.id === id),
      );
      const terminalIds = (system.terminalIds ?? []).filter(
        (id) =>
          next.radiators.some((device) => device.id === id) ||
          next.fanCoils?.some((device) => device.id === id) ||
          next.hvacSystems.some((candidate) =>
            candidate.indoorUnits.some((unit) => unit.id === id),
          ),
      );
      const hadRemovedHook =
        system.installationId === installationId ||
        system.fanCoilIds.some((id) => removedDeviceIds.has(id)) ||
        (system.terminalIds ?? []).some((id) => removedDeviceIds.has(id));
      const hasResidualHook =
        fanCoilIds.length > 0 ||
        terminalIds.length > 0 ||
        (system.installationId !== undefined &&
          system.installationId !== installationId &&
          next.installations.some(
            (item) => item.id === system.installationId,
          ));
      // Eliminata solo se aveva agganci rimossi ora e non ne resta nessuno:
      // se resta aggancio (anche solo l'installationId superstite) si potano
      // i riferimenti rimossi e la PdC si conserva.
      if (hadRemovedHook && !hasResidualHook) return [];
      const kept = {
        ...system,
        fanCoilIds,
        ...(system.terminalIds ? { terminalIds } : {}),
        pipeWaypoints: system.pipeWaypoints?.filter((route) =>
          next.fanCoils?.some((device) => device.id === route.fanCoilId),
        ),
      };
      if (system.installationId === installationId)
        delete kept.installationId;
      return [kept];
    }),
    rooms: next.rooms.map((room) =>
      installation.roomIds.includes(room.id)
        ? {
            ...room,
            systemType:
              next.hvacSystems.find((system) =>
                system.roomIds.includes(room.id),
              )?.type ??
              (next.radiators.some((device) => device.roomId === room.id)
                ? "radiator"
                : next.floorHeatingSystems.some(
                    (row) => row.roomId === room.id,
                  )
                  ? "floorHeating"
                  : next.fanCoils?.some((device) => device.roomId === room.id)
                    ? "fanCoil"
                    : (next.installations.find((item) =>
                        item.roomIds.includes(room.id),
                      )?.type ?? "none")),
          }
        : room,
    ),
  });
}

export function assignInstallationRooms(
  project: Project,
  installationId: string | undefined,
  type: Installation["type"],
  roomIds: string[],
): Project {
  if (!installationId) return project;
  const installation = project.installations.find(
    (item) => item.id === installationId,
  );
  if (!installation || installation.type !== type)
    throw new Error(
      "Ogni impianto può contenere un solo tipo di apparecchi. Crea un altro impianto.",
    );
  if (roomIds.some((id) => !project.rooms.some((room) => room.id === id)))
    throw new Error("Stanza inesistente.");
  return {
    ...project,
    installations: project.installations.map((item) =>
      item.id === installationId
        ? { ...item, roomIds: [...new Set([...item.roomIds, ...roomIds])] }
        : item,
    ),
  };
}

/** Remove only definitions that lost their last member, retaining unrelated empty installations. */
export function removeEmptiedInstallations(
  project: Project,
  previous: Project,
): Project {
  const used = (value: Project) =>
    new Set(
      [
        ...value.radiators,
        ...(value.fanCoils ?? []),
        ...(value.wallControls ?? []),
        ...(value.floorHeatingSystems ?? []),
        ...value.hvacSystems,
        ...value.airTerminals,
        ...(value.ductedDrafts ?? []),
      ].flatMap((member) =>
        member.installationId ? [member.installationId] : [],
      ),
    );
  const remaining = used(project);
  for (const id of used(previous))
    if (!remaining.has(id)) project = removeInstallation(project, id);
  return project;
}
