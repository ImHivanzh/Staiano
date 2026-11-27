import type { Project } from "@/schemas/project";
import { splitCenterElevationM } from "@/domain/air-conditioning/elevation";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import {
  fanCoilProductAtVersion,
  isDuctedFanCoil,
} from "@/domain/catalogs/fan-coils";

export type ComfortMode = "cool" | "heat";
export type ComfortField = {
  deviceId: string;
  kind: "supply" | "return" | "convection";
  start: [number, number, number];
  control: [number, number, number];
  end: [number, number, number];
};

/** Directional illustration from the actual placements. No CFD, throw or speed claim. */
export function comfortFields(
  project: Project,
  floorId: string,
  mode: ComfortMode,
  roomId?: string,
  /** Nel video social anche le bocchette dei sistemi canalizzati mostrano l'aria che esce. */
  includeDucted = false,
): ComfortField[] {
  const fields: ComfortField[] = [];
  const visible = (item: { floorId: string; roomId: string }) =>
    item.floorId === floorId && (!roomId || item.roomId === roomId);
  const air = (
    item: {
      id: string;
      position: { x: number; y: number };
      rotation: number;
      widthMm: number;
      roomId: string;
    },
    elevation: number,
    ceiling: boolean,
    returned = false,
    /** Dove esce davvero l'aria: avanti rispetto al centro del corpo e quanto sale prima di scendere. */
    outlet: { frontM?: number; liftM?: number } = {},
  ) => {
    const room = project.rooms.find((r) => r.id === item.roomId);
    if (!room || room.geometryStatus !== "closed") return;
    const width = Math.min(item.widthMm / 1000, 1.7);
    const forward = { x: -Math.sin(item.rotation), y: Math.cos(item.rotation) };
    const rising = mode === "heat" && !returned;
    const startHeight = returned
      ? elevation
      : Math.min(elevation, room.heightM - 0.08);
    const endHeight = rising
      ? Math.min(room.heightM - 0.02, startHeight + 0.95)
      : Math.max(0.04, startHeight - (ceiling ? 1.1 : 0.55));
    for (let i = 0; i < 3; i++) {
      const across = (i - 1) * width * 0.28;
      const front = outlet.frontM ?? 0;
      const x =
        item.position.x + across * Math.cos(item.rotation) + forward.x * front;
      const z =
        item.position.y + across * Math.sin(item.rotation) + forward.y * front;
      const distance =
        ceiling && !rising
          ? 0.3
          : Math.min(1.8, Math.sqrt(room.netAreaM2) * 0.36);
      const spread = (i - 1) * width * 0.18;
      const start: ComfortField["start"] = [x, startHeight, z];
      const end: ComfortField["end"] = [
        x + forward.x * distance + spread * Math.cos(item.rotation),
        endHeight,
        z + forward.y * distance + spread * Math.sin(item.rotation),
      ];
      const control: ComfortField["control"] = [
        x + forward.x * distance * 0.6,
        Math.min(
          room.heightM - 0.02,
          startHeight + (endHeight - startHeight) * 0.25 + (outlet.liftM ?? 0),
        ),
        z + forward.y * distance * 0.6,
      ];
      fields.push({
        deviceId: item.id,
        kind: returned ? "return" : "supply",
        start: returned ? end : start,
        control,
        end: returned ? start : end,
      });
    }
  };
  const ductedSystemIds = new Set(
    project.hvacSystems
      .filter((system) => system.type === "ducted")
      .map((system) => system.id),
  );
  // Ventilconvettore canalizzato con distribuzione aria: l'aria esce dalle
  // sue bocchette, non dal corpo macchina.
  const fanCoilAirSystemIds = new Set<string>();
  const fanCoilsWithAir = new Set<string>();
  for (const system of project.hvacSystems)
    if (system.type === "ducted" && system.fanCoilId) {
      fanCoilAirSystemIds.add(system.id);
      fanCoilsWithAir.add(system.fanCoilId);
    }
  for (const terminal of project.airTerminals.filter(
    (item) =>
      visible(item) &&
      (includeDucted ||
        !ductedSystemIds.has(item.systemId ?? "") ||
        fanCoilAirSystemIds.has(item.systemId ?? "")),
  )) {
    if (!needsTerminalReconfiguration(terminal) && terminal.elevationM !== null)
      air(
        terminal,
        terminal.elevationM - 0.01,
        terminal.mounting === "ceiling",
        terminal.use === "return",
      );
  }
  for (const system of project.hvacSystems.filter(
    (s) => s.type === "split" || s.type === "vrv",
  ))
    for (const unit of system.indoorUnits.filter(visible)) {
      const room = project.rooms.find((r) => r.id === unit.roomId);
      if (room)
        air(
          unit,
          splitCenterElevationM(room, unit, project) - unit.heightMm / 3000,
          false,
          false,
          // Le feritoie sono sul fronte, non al centro del corpo.
          { frontM: unit.depthMm / 2000 },
        );
    }
  // Come la macchina canalizzata: il corpo non soffia mai in ambiente, anche
  // prima di collegare le bocchette.
  for (const unit of (project.fanCoils ?? []).filter(
    (item) =>
      visible(item) &&
      !fanCoilsWithAir.has(item.id) &&
      !isDuctedFanCoil(
        fanCoilProductAtVersion(item.productId, item.catalogVersion),
      ),
  ))
    unit.mounting === "ceiling"
      ? air(unit, unit.elevationM, true)
      : // A pavimento o a parete la mandata è sulla griglia superiore, verso il
        // bordo frontale: l'aria sale dal bordo e non dal centro del corpo.
        air(unit, unit.elevationM + unit.heightMm / 2000, false, false, {
          frontM: (unit.depthMm ?? 0) / 2000 / 2,
          liftM: 0.3,
        });
  if (mode === "heat")
    for (const radiator of project.radiators.filter(visible)) {
      const room = project.rooms.find((r) => r.id === radiator.roomId);
      if (!room || room.geometryStatus !== "closed") continue;
      // Il calore esce anche dal fronte, verso la stanza, salendo piano: non solo in verticale.
      const ahead = [-Math.sin(radiator.rotation), Math.cos(radiator.rotation)];
      const side = [Math.cos(radiator.rotation), Math.sin(radiator.rotation)];
      for (let i = 0; i < 3; i++) {
        const across = (((i - 1) * radiator.widthMm) / 1000) * 0.3;
        const elevation = 0.1 + (radiator.heightMm / 1000) * 0.55;
        const point = (
          distance: number,
          rise: number,
        ): [number, number, number] => [
          radiator.position.x + side[0] * across + ahead[0] * distance,
          Math.min(room.heightM - 0.05, elevation + rise),
          radiator.position.y + side[1] * across + ahead[1] * distance,
        ];
        fields.push({
          deviceId: radiator.id,
          kind: "convection",
          start: point(radiator.depthMm / 2000, 0),
          control: point(radiator.depthMm / 2000 + 0.7, 0.1),
          end: point(radiator.depthMm / 2000 + 1.5, 0.4),
        });
      }
      for (let i = 0; i < 3; i++) {
        const across = (((i - 1) * radiator.widthMm) / 1000) * 0.25;
        const x = radiator.position.x + across * Math.cos(radiator.rotation);
        const z = radiator.position.y + across * Math.sin(radiator.rotation);
        const elevation = 0.1 + radiator.heightMm / 1000;
        fields.push({
          deviceId: radiator.id,
          kind: "convection",
          start: [x, elevation, z],
          control: [
            x - Math.sin(radiator.rotation) * 0.15,
            Math.min(room.heightM - 0.05, elevation + 0.45),
            z + Math.cos(radiator.rotation) * 0.15,
          ],
          end: [
            x - Math.sin(radiator.rotation) * 0.3,
            Math.min(room.heightM - 0.03, elevation + 0.95),
            z + Math.cos(radiator.rotation) * 0.3,
          ],
        });
      }
    }
  return fields;
}
