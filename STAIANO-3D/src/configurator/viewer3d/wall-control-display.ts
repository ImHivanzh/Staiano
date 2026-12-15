import type { WallControlAction } from "@/domain/wall-controls/apply";

export const WALL_CONTROL_DISPLAY = { width: 1024, height: 640 } as const;

/** Rettangolo in pixel canvas, origine in alto a sinistra. */
export type WallControlZoneRect = { x: number; y: number; w: number; h: number };

export const WALL_CONTROL_ZONE_RECTS: Record<WallControlAction, WallControlZoneRect> = {
  power: { x: 36, y: 32, w: 140, h: 108 },
  mode: { x: 700, y: 32, w: 288, h: 108 },
  cooler: { x: 36, y: 250, w: 124, h: 160 },
  warmer: { x: 864, y: 250, w: 124, h: 160 },
};

/**
 * UV Three del piano display (u 0..1 sinistra→destra, v 0..1 basso→alto;
 * canvas y = (1 - v) * height) → azione, o null fuori dalle zone.
 */
export function wallControlZoneAt(u: number, v: number): WallControlAction | null {
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return null;
  const x = u * WALL_CONTROL_DISPLAY.width;
  const y = (1 - v) * WALL_CONTROL_DISPLAY.height;
  for (const action of ["power", "mode", "cooler", "warmer"] as const) {
    const r = WALL_CONTROL_ZONE_RECTS[action];
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return action;
  }
  return null;
}
