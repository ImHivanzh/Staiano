import type { Project } from "@/schemas/project";
import { splitCenterElevationM } from "@/domain/air-conditioning/elevation";

/**
 * Altezza minima (m) delle pareti che reggono una macchina: quando la parete viene abbassata dal
 * taglio, la macchina appesa resterebbe a mezz'aria o tagliata.
 */
export function wallMachineTops(
  project: Project,
  floorId: string,
): Map<string, number> {
  const tops = new Map<string, number>();
  const add = (wallId: string | null, top: number) => {
    if (wallId) tops.set(wallId, Math.max(tops.get(wallId) ?? 0, top));
  };
  for (const unit of project.fanCoils ?? [])
    if (unit.floorId === floorId)
      add(unit.wallId, unit.elevationM + unit.heightMm / 1000);
  for (const radiator of project.radiators)
    if (radiator.floorId === floorId)
      add(radiator.wallId, 0.1 + radiator.heightMm / 1000);
  for (const system of project.hvacSystems) {
    if (system.fanCoilId) continue;
    for (const unit of system.indoorUnits) {
      if (unit.floorId !== floorId) continue;
      const room = project.rooms.find((r) => r.id === unit.roomId);
      if (room)
        add(
          unit.wallId,
          splitCenterElevationM(room, unit, project) + unit.heightMm / 2000,
        );
    }
  }
  return tops;
}
