import type { Room } from "@/schemas/project";

export type WallLevel = "high" | "low";

/** Bordo inferiore della griglia a parete quando è «in basso»: a terra, 10 cm dal pavimento (battiscopa). */
export const LOW_WALL_BOTTOM_M = 0.1;

/** La ripresa sta a terra per default, la mandata in alto. */
export function defaultWallLevel(use: "supply" | "return"): WallLevel {
  return use === "return" ? "low" : "high";
}

/** Quota del centro di una bocchetta a parete: in alto sotto il soffitto (max 2,2 m) o in basso vicino al pavimento. */
export function wallTerminalElevationM(
  room: Pick<Room, "heightM" | "ceilingHeightM">,
  heightMm: number,
  level: WallLevel,
) {
  if (level === "low") return LOW_WALL_BOTTOM_M + heightMm / 2000;
  // Sotto il cartongesso: con controsoffitto la quota finita sostituisce la struttura.
  return Math.min(
    2.2,
    (room.ceilingHeightM ?? room.heightM) - heightMm / 2000 - 0.05,
  );
}

/** Sotto 1 m dal pavimento (bordo inferiore) la griglia conta come «in basso». */
export function wallLevelOf(elevationM: number | null, heightMm: number): WallLevel {
  return elevationM !== null && elevationM - heightMm / 2000 < 1 ? "low" : "high";
}

/** Estensione verticale della griglia: in verticale è la lunghezza, non l'altezza del profilo. */
export function wallTerminalExtentMm(t: {
  widthMm: number;
  heightMm: number;
  wallVertical?: boolean;
}) {
  return t.wallVertical ? t.widthMm : t.heightMm;
}
