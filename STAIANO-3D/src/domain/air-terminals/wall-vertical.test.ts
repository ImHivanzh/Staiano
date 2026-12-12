import { expect, it } from "vitest";
import { addGuidedTerminal, guidedProjectFixture } from "../../../tests/guided-fixture";
import { syncCeilingTerminals } from "../geometry/ceilings";
import { editOperatorTerminal } from "./operator";
import {
  wallLevelOf,
  wallTerminalElevationM,
  wallTerminalExtentMm,
} from "./wall-level";

it("EDLS a parete in verticale usa la lunghezza come ingombro", () => {
  let p = guidedProjectFixture();
  p = addGuidedTerminal(p, 2000, "EDLS", "wall");
  const terminal = p.airTerminals[0];
  const room = p.rooms.find((r) => r.id === terminal.roomId)!;
  p = editOperatorTerminal(p, terminal.id, {
    wallVertical: true,
    elevationM: wallTerminalElevationM(room, terminal.widthMm, "high"),
  });
  const vertical = p.airTerminals[0];
  expect(wallTerminalExtentMm(vertical)).toBe(vertical.widthMm);
  expect(vertical.wallVertical).toBe(true);
  const synced = syncCeilingTerminals(p).airTerminals[0];
  expect(
    synced.elevationM! + wallTerminalExtentMm(synced) / 2000,
  ).toBeLessThanOrEqual((room.ceilingHeightM ?? room.heightM) + 1e-9);
  // Centro rimasto basso dopo il cambio orientamento: il bordo inferiore
  // viene sollevato al minimo dal pavimento (200 mm, LOW_WALL_BOTTOM_M).
  const lowCentre = syncCeilingTerminals({
    ...p,
    airTerminals: p.airTerminals.map((t) =>
      t.id === terminal.id ? { ...t, elevationM: 0.25 } : t,
    ),
  }).airTerminals[0];
  expect(
    lowCentre.elevationM! - wallTerminalExtentMm(lowCentre) / 2000,
  ).toBeCloseTo(0.2, 6);
  expect(wallTerminalElevationM(room, vertical.widthMm, "low")).toBeCloseTo(
    0.2 + vertical.widthMm / 2000,
  );
  expect(wallLevelOf(1.05, vertical.widthMm)).toBe("low");
});
