import { airTerminalFamilyAtVersion } from "../catalogs/air-terminals";
import { terminalBodyDepthMm } from "../air-terminals/geometry";
import type { Project } from "@/schemas/project";
import { installationRoom } from "../installations";
import { hvacCatalogAtVersion } from "@/domain/catalogs/hvac";
import { maximumAirflowOption } from "@/domain/catalogs/hvac-airflow";
import { selectDuctedMachine, distributeAirflow } from "./calculate";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { ductedMaximumAirflow, machineLoadDivisor } from "./machine";
import { hvacProductAtVersion } from "@/domain/catalogs/hvac";
import { hvacOutdoorDimensions } from "@/domain/air-conditioning/outdoor";
import { hydronicRoomIds } from "./plan-connections";
import { ceilingHeightAt } from "@/domain/geometry/ceilings";
import { syncFanCoilAirSystems } from "@/domain/fan-coils/air";
/** Refresh automatic machine selection and demand; installed terminal style stays chosen. */
export function refreshDuctedBindings(project: Project): Project {
  project = syncFanCoilAirSystems(project);
  project = {
    ...project,
    hvacSystems: project.hvacSystems.map((system) =>
      system.type === "ducted" && system.indoorUnits.length
        ? {
            ...system,
            roomIds: [
              ...new Set([
                ...project.airTerminals
                  .filter((terminal) => terminal.systemId === system.id)
                  .map((terminal) => terminal.roomId),
                ...(project.ductedDrafts ?? [])
                  .filter(
                    (draft) =>
                      draft.kind === "terminal" &&
                      draft.machineId === system.id,
                  )
                  .map((draft) => draft.roomId),
              ]),
            ],
          }
        : system,
    ),
  };
  const systems = project.hvacSystems.map((system) => {
    if (system.type !== "ducted") return system;
    if (
      project.rooms.some(
        (r) =>
          system.roomIds.includes(r.id) && r.geometryStatus === "unresolved",
      )
    )
      return { ...system, compatibilityStatus: "invalid" as const };
    if (system.fanCoilId) return system;
    if (system.genericMachine)
      return {
        ...system,
        manufacturer: system.genericMachine.manufacturer,
        airflowM3h: system.genericMachine.maxAirflowM3h,
        capacityW: system.genericMachine.coolingCapacityW ?? null,
        dataOrigin: "manual" as const,
        compatibilityStatus: "unverifiable" as const,
      };
    const catalog = hvacCatalogAtVersion(system.catalogVersion);
    if (!catalog)
      return { ...system, compatibilityStatus: "unverifiable" as const };
    if (
      system.decisionOrigin === "confirmed" ||
      system.decisionOrigin === "manual" ||
      system.indoorUnits.some((u) => u.locked)
    ) {
      const chosen = hvacProductAtVersion(
        system.productId,
        system.catalogVersion,
      );
      const maximum = maximumAirflowOption(chosen);
      return chosen && maximum
        ? {
            ...system,
            capacityW: chosen.coolingCapacityW,
            airflowM3h: maximum.airflowM3h,
            compatibilityStatus: "verified" as const,
          }
        : { ...system, compatibilityStatus: "unverifiable" as const };
    }
    const load = project.rooms
        .filter(
          (r) => system.roomIds.includes(r.id) && !r.conditioningExclusion,
        )
        .reduce((sum, r) => sum + r.designLoadW, 0),
      // Macchine sugli stessi ambienti: il carico si divide, non si ripete.
      machineLoad =
        load /
        machineLoadDivisor(
          project,
          system.roomIds,
          system.plannedMachines,
          system.id,
        ),
      machine =
        machineLoad > 0
          ? selectDuctedMachine(
              machineLoad,
              system.manufacturer,
              catalog.products,
            )[0]
          : null;
    return machine
      ? {
          ...system,
          productId: machine.id,
          capacityW: machine.coolingCapacityW,
          airflowM3h: maximumAirflowOption(machine)!.airflowM3h,
          compatibilityStatus: "verified" as const,
        }
      : { ...system, compatibilityStatus: "invalid" as const };
  });
  // OPT-RT-3: allocazione e indici identici per sistema, calcolati una volta
  // (lazy: distributeAirflow lancia solo quando un terminale lo richiede davvero).
  const systemsById = new Map<string, (typeof systems)[number]>();
  for (const s of systems) if (!systemsById.has(s.id)) systemsById.set(s.id, s);
  const roomsById = new Map<string, Project["rooms"][number]>();
  for (const r of project.rooms) if (!roomsById.has(r.id)) roomsById.set(r.id, r);
  const roomByInstallation = new Map<string, Project["rooms"][number]>();
  const instRoom = (
    room: Project["rooms"][number],
    installationId?: string,
  ) => {
    const key = `${installationId ?? ""}\0${room.id}`;
    let hit = roomByInstallation.get(key);
    if (!hit) {
      hit = installationRoom(project, room, installationId);
      roomByInstallation.set(key, hit);
    }
    return hit;
  };
  const allocationBySystem = new Map<
    string,
    Map<string, ReturnType<typeof distributeAirflow>[number]> | null
  >();
  const allocationFor = (
    system: (typeof systems)[number],
  ): Map<string, ReturnType<typeof distributeAirflow>[number]> | null => {
    if (allocationBySystem.has(system.id))
      return allocationBySystem.get(system.id) ?? null;
    const rooms = project.rooms
      .filter(
        (r) => system.roomIds.includes(r.id) && !r.conditioningExclusion,
      )
      .map((r) => instRoom(r, system.installationId));
    const map = rooms.length
      ? new Map(
          distributeAirflow(rooms, system.airflowM3h!).map((a) => [
            a.roomId,
            a,
          ]),
        )
      : null;
    allocationBySystem.set(system.id, map);
    return map;
  };
  const pointMatesByKey = new Map<string, typeof project.airTerminals>();
  for (const t of project.airTerminals) {
    const key = `${t.systemId ?? ""}\0${t.roomId}\0${t.use}\0${t.pointIndex}`;
    const list = pointMatesByKey.get(key);
    if (list) list.push(t);
    else pointMatesByKey.set(key, [t]);
  }
  const airTerminals = project.airTerminals.map((terminal) => {
    if (needsTerminalReconfiguration(terminal)) return terminal;
    const originalRoom = roomsById.get(terminal.roomId);
    const room =
      originalRoom &&
      instRoom(
        originalRoom,
        systemsById.get(terminal.systemId ?? "")?.installationId ??
          systems.find((system) => system.id === terminal.systemId)
            ?.installationId,
      );
    if (
      !room ||
      room.geometryStatus === "unresolved" ||
      room.conditioningExclusion
    )
      return terminal;
    const system = systems.find(
        (s) =>
          s.id === terminal.systemId &&
          s.type === "ducted" &&
          ductedMaximumAirflow(s) !== null &&
          s.airflowM3h !== null,
      ),
      allocation =
        system?.roomIds && allocationFor(system)
          ? (allocationFor(system)!.get(room.id) ?? null)
          : null,
      points =
        terminal.use === "supply" ? room.supplyPoints : room.returnPoints;
    const pointMates =
      pointMatesByKey.get(
        `${terminal.systemId ?? ""}\0${room.id}\0${terminal.use}\0${terminal.pointIndex}`,
      ) ?? [];
    const siblings = pointMates.length;
    // Portata del punto ripartita in proporzione alla lunghezza dei moduli:
    // per unità uguali resta la vecchia divisione in parti uguali.
    const pointWidth = pointMates.reduce(
      (sum, item) => sum + item.widthMm,
      0,
    );
    const uniformWidths = pointMates.every(
      (item) => item.widthMm === pointMates[0]?.widthMm,
    );
    const family = airTerminalFamilyAtVersion(
      terminal.family,
      terminal.catalogVersion,
    );
    const variant = family?.variants.find((v) => v.id === terminal.productId);
    return {
      ...terminal,
      depthMm: terminal.depthMm ?? terminalBodyDepthMm(family, variant),
      elevationM:
        terminal.mounting === "ceiling"
          ? ceilingHeightAt(project, room, terminal.position)
          : terminal.elevationM,
      requiredAirflowM3h: allocation
        ? uniformWidths
          ? allocation.airflowM3h / points / Math.max(1, siblings)
          : (allocation.airflowM3h / points * terminal.widthMm) / pointWidth
        : terminal.requiredAirflowM3h,
    };
  });
  // The final physical unit carries only the floating-point residual. No design
  // flow is rounded, and missing/legacy points never absorb another point's flow.
  for (const system of systems) {
    if (
      system.type !== "ducted" ||
      ductedMaximumAirflow(system) === null ||
      system.airflowM3h === null
    )
      continue;
    const rooms = project.rooms
      .filter((r) => system.roomIds.includes(r.id) && !r.conditioningExclusion)
      .map((room) => installationRoom(project, room, system.installationId));
    if (!rooms.length) continue;
    for (const use of ["supply", "return"] as const) {
      const terminals = airTerminals.filter(
        (t) => t.systemId === system.id && t.use === use,
      );
      if (
        !terminals.length ||
        terminals.some((t) => {
          const room = rooms.find((r) => r.id === t.roomId);
          const points = room
            ? use === "supply"
              ? room.supplyPoints
              : room.returnPoints
            : 0;
          return (
            needsTerminalReconfiguration(t) ||
            t.pointIndex === null ||
            t.pointIndex < 0 ||
            t.pointIndex >= points
          );
        }) ||
        rooms.some((room) => {
          const points =
            use === "supply" ? room.supplyPoints : room.returnPoints;
          return Array.from({ length: points }, (_, index) => index).some(
            (index) =>
              !terminals.some(
                (t) => t.roomId === room.id && t.pointIndex === index,
              ),
          );
        })
      )
        continue;
      const last = terminals[terminals.length - 1];
      last.requiredAirflowM3h =
        system.airflowM3h -
        terminals
          .slice(0, -1)
          .reduce((sum, t) => sum + t.requiredAirflowM3h, 0);
    }
  }
  // Operator pieces have no mandatory one-point/one-vent mapping. Allocate room
  // demand by declared capacity (length for a homogeneous linear model).
  for (const system of systems.filter((s) => s.type === "ducted")) {
    const flow = ductedMaximumAirflow(system);
    const rooms = project.rooms.filter(
      (r) => system.roomIds.includes(r.id) && !r.conditioningExclusion,
    );
    if (
      !flow ||
      !rooms.length ||
      rooms.some((r) => r.geometryStatus !== "closed")
    )
      continue;
    const allocations = distributeAirflow(rooms, flow);
    for (const use of ["supply", "return"] as const)
      for (const allocation of use === "return"
        ? [{ roomId: null, airflowM3h: flow }]
        : allocations) {
        const pieces = airTerminals.filter(
          (t) =>
            t.systemId === system.id &&
            (use === "return" || t.roomId === allocation.roomId) &&
            t.use === use,
        );
        if (
          !pieces.some((t) => t.decisionOrigin !== "calculated" || t.proposalId)
        )
          continue;
        const capacity = pieces.reduce(
          (sum, t) => sum + t.availableAirflowM3h,
          0,
        );
        if (capacity <= 0) continue;
        let assigned = 0;
        pieces.forEach((t, i) => {
          t.requiredAirflowM3h =
            i === pieces.length - 1
              ? allocation.airflowM3h - assigned
              : (allocation.airflowM3h * t.availableAirflowM3h) / capacity;
          assigned += t.requiredAirflowM3h;
        });
      }
  }
  return {
    ...project,
    // Un'esterna rimasta senza un modello che la dichiari non giustifica più il
    // suo spazio in pianta.
    hvacSystems: systems.map((system) =>
      system.type === "ducted" &&
      system.outdoorUnit &&
      !hvacOutdoorDimensions(system)
        ? { ...system, outdoorUnit: null }
        : system,
    ),
    airTerminals,
    hydronicSystems: project.hydronicSystems?.map((pump) => {
      if (!pump.terminalIds) return pump;
      const roomIds = hydronicRoomIds(project, pump.outdoorUnit.id);
      return roomIds.length ? { ...pump, roomIds } : pump;
    }),
    rooms: project.rooms.map((room) => {
      const served = systems.filter(
        (system) =>
          system.type === "ducted" && system.roomIds.includes(room.id),
      );
      if (served.some((system) => !system.fanCoilId))
        return { ...room, systemType: "ducted" as const };
      // Solo distribuzioni aerauliche di ventilconvettori: l'emissione resta
      // del ventilconvettore, non del canalizzato a espansione diretta.
      if (served.length) return { ...room, systemType: "fanCoil" as const };
      return room.systemType === "ducted" || room.systemType === "fanCoil"
        ? {
            ...room,
            systemType: systems.some(
              (system) =>
                system.type === "split" && system.roomIds.includes(room.id),
            )
              ? ("split" as const)
              : project.radiators.some(
                    (radiator) => radiator.roomId === room.id,
                  )
                ? ("radiator" as const)
                : (project.floorHeatingSystems ?? []).some(
                      (row) => row.roomId === room.id,
                    )
                  ? ("floorHeating" as const)
                  : project.fanCoils?.some((unit) => unit.roomId === room.id)
                  ? ("fanCoil" as const)
                  : ("none" as const),
          }
        : room;
    }),
  };
}
