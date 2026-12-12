import type { Point, Project, Room } from "@/schemas/project";
import { airTerminalFaceWidthMm, airTerminalVariant, isSlotOnlyCeilingTerminal, linearTerminalSlots } from "@/domain/air-terminals/geometry";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { pointInPolygon } from "@/domain/geometry/primitives";

/** Il telaio copre il bordo: il foro resta sotto la cornice e mostra il plenum. */
const FRAME_COVER_M = 0.01;

/**
 * Fori nel controsoffitto sopra le bocchette a soffitto, in coordinate di
 * pianta. Senza foro il piano del cartongesso taglia le alette della griglia
 * (righe di z-fighting) e, guardando nelle fessure, si vede il cartongesso
 * invece del plenum.
 */
export function ceilingOpenings(project: Project, room: Room): Point[][] {
  const openings: Point[][] = [];
  for (const terminal of project.airTerminals) {
    if (
      terminal.roomId !== room.id ||
      terminal.mounting !== "ceiling" ||
      terminal.elevationM === null ||
      needsTerminalReconfiguration(terminal)
    )
      continue;
    const faceWidth = airTerminalFaceWidthMm(terminal) / 1000;
    const faceHeight = terminal.heightMm / 1000;
    const center = { x: terminal.position.x, y: terminal.position.y };
    // Assi della faccia: larghezza lungo la parete, altezza verso la stanza.
    const along = {
      x: Math.cos(terminal.rotation),
      y: Math.sin(terminal.rotation),
    };
    const across = {
      x: -Math.sin(terminal.rotation),
      y: Math.cos(terminal.rotation),
    };
    // Lineare a filo controsoffitto: un foro per feritoia, senza il rettangolo
    // del telaio (che in vista resta nascosto dal cartongesso).
    if (isSlotOnlyCeilingTerminal(room, terminal)) {
      const variant = airTerminalVariant(terminal);
      if (!variant?.slotCount) continue;
      for (const slot of linearTerminalSlots(variant, faceWidth, faceHeight, 0)) {
        const [cx, cy] = slot.position;
        const [sx, sy] = slot.scale;
        const polygon: Point[] = (
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ] as const
        ).map(([u, v]) => ({
          x: center.x + along.x * (cx + (u * sx) / 2) + across.x * (cy + (v * sy) / 2),
          y: center.y + along.y * (cx + (u * sx) / 2) + across.y * (cy + (v * sy) / 2),
        }));
        if (polygon.every((point) => pointInPolygon(point, room.polygon)))
          openings.push(polygon);
      }
      continue;
    }
    const width = faceWidth - FRAME_COVER_M * 2;
    const height = faceHeight - FRAME_COVER_M * 2;
    if (!(width > 0.01) || !(height > 0.01)) continue;
    const polygon: Point[] = [];
    if (terminal.shape === "circle") {
      const radius = Math.min(width, height) / 2;
      for (let i = 0; i < 24; i++) {
        const angle = (i / 24) * Math.PI * 2;
        polygon.push({
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius,
        });
      }
    } else {
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const)
        polygon.push({
          x:
            center.x +
            (along.x * (u * width)) / 2 +
            (across.x * (v * height)) / 2,
          y:
            center.y +
            (along.y * (u * width)) / 2 +
            (across.y * (v * height)) / 2,
        });
    }
    // Un foro che esce dalla stanza romperebbe la triangolazione del piano.
    if (polygon.every((point) => pointInPolygon(point, room.polygon)))
      openings.push(polygon);
  }
  return openings;
}
