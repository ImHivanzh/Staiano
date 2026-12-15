import { describe, expect, it } from "vitest";
import {
  WALL_CONTROL_DISPLAY,
  WALL_CONTROL_ZONE_RECTS,
  wallControlZoneAt,
} from "./wall-control-display";
import type { WallControlAction } from "@/domain/wall-controls/apply";

/** Centro canvas del rettangolo in UV Three (u 0..1, v 0..1 basso→alto). */
function centerUv(action: WallControlAction) {
  const r = WALL_CONTROL_ZONE_RECTS[action];
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  return {
    u: cx / WALL_CONTROL_DISPLAY.width,
    v: 1 - cy / WALL_CONTROL_DISPLAY.height,
  };
}

describe("wallControlZoneAt", () => {
  it("ritorna l'azione giusta al centro di ogni rect", () => {
    for (const action of ["power", "mode", "cooler", "warmer"] as const) {
      const { u, v } = centerUv(action);
      expect(wallControlZoneAt(u, v)).toBe(action);
    }
  });

  it("null al centro del display", () => {
    expect(wallControlZoneAt(0.5, 0.5)).toBeNull();
    // Sopra il setpoint, sotto i pulsanti in alto: fuori dalle zone.
    expect(wallControlZoneAt(0.5, 0.75)).toBeNull();
  });

  it("null fuori 0..1", () => {
    expect(wallControlZoneAt(-0.1, 0.5)).toBeNull();
    expect(wallControlZoneAt(1.1, 0.5)).toBeNull();
    expect(wallControlZoneAt(0.5, -0.1)).toBeNull();
    expect(wallControlZoneAt(0.5, 1.1)).toBeNull();
    expect(wallControlZoneAt(Number.NaN, 0.5)).toBeNull();
  });

  it("flip verticale: canvas in alto a destra (u≈0.85, v≈0.9) è mode, non warmer", () => {
    // Alto a destra in canvas = v alto in UV Three (v 0..1 basso→alto).
    expect(wallControlZoneAt(0.85, 0.9)).toBe("mode");
    // Basso a destra in canvas = v basso → warmer.
    expect(wallControlZoneAt(0.9, 0.1)).toBeNull();
    const warmer = centerUv("warmer");
    expect(wallControlZoneAt(warmer.u, warmer.v)).toBe("warmer");
    // Power è in alto a sinistra in canvas: con v invertita cade in basso → null.
    const power = centerUv("power");
    expect(wallControlZoneAt(power.u, 1 - power.v)).toBeNull();
  });
});
