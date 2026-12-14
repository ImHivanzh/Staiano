import type { Project, Room } from "@/schemas/project";
import { airTerminalFaceWidthMm, airTerminalVariant, isSlotOnlyCeilingTerminal, linearTerminalSlots } from "@/domain/air-terminals/geometry";
import { ceilingBandPolygon, ceilingHeightAt } from "./ceilings";
import { clipToConvex } from "./pillars";
import { area } from "./primitives";

/** A recessed slot requires one continuous ceiling surface under its whole footprint. */
export function isSlotOnlyAtCeiling(project: Project, room: Room, terminal: Project["airTerminals"][number]): boolean {
  const height = terminal.family === "EDLS" && project.walls && (!room.roof || room.ceilingHeightM != null)
    ? ceilingHeightAt(project, room, terminal.position)
    : undefined;
  if (!isSlotOnlyCeilingTerminal(room, terminal, height)) return false;
  if (terminal.family !== "EDLS" || !project.walls) return true;
  const variant = airTerminalVariant(terminal);
  if (!variant) return false;
  const c = Math.cos(terminal.rotation), s = Math.sin(terminal.rotation);
  return linearTerminalSlots(variant, airTerminalFaceWidthMm(terminal) / 1000, terminal.heightMm / 1000, 0).every((slot) => {
    const slotCenter = {
      x: terminal.position.x + c * slot.position[0] - s * slot.position[1],
      y: terminal.position.y + s * slot.position[0] + c * slot.position[1],
    };
    // Distinct slots may sit wholly on opposite sides of the band edge.
    if (Math.abs(ceilingHeightAt(project, room, slotCenter) - height!) >= 0.01) return false;
    const polygon = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => {
      const u = slot.position[0] + x * slot.scale[0] / 2;
      const v = slot.position[1] + y * slot.scale[1] / 2;
      return { x: terminal.position.x + c * u - s * v, y: terminal.position.y + s * u + c * v };
    });
    const slotArea = area(polygon);
    return (room.ceilingBands ?? []).every((band) => {
      const bandPolygon = ceilingBandPolygon(project, room, band);
      if (bandPolygon.length < 3) return true;
      const overlap = area(clipToConvex(polygon, bandPolygon));
      return overlap < 1e-8 || slotArea - overlap < 1e-8;
    });
  });
}
