import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { updateRoom } from "../project";
import { movePlacedDevice } from "./move-device";
import { addDrywallFromOutline } from "./drywall-outline";

/** Cassa 600 × 400 contro il primo muro, bocchetta appoggiata al suo fronte. */
function cased() {
  const p = guidedProjectFixture();
  p.rooms[0].heightM = 3.2;
  p.rooms[0].ceilingHeightM = 2.7;
  const withTerminal = addGuidedTerminal(p, 500);
  const wall = p.walls[0],
    room = p.rooms[0];
  const length = Math.hypot(
    wall.end.x - wall.start.x,
    wall.end.y - wall.start.y,
  );
  const t = {
    x: (wall.end.x - wall.start.x) / length,
    y: (wall.end.y - wall.start.y) / length,
  };
  const n =
    (room.centroid.x - wall.start.x) * -t.y +
      (room.centroid.y - wall.start.y) * t.x >
    0
      ? { x: -t.y, y: t.x }
      : { x: t.y, y: -t.x };
  const at = (along: number, out: number) => ({
    x: wall.start.x + t.x * along + n.x * out,
    y: wall.start.y + t.y * along + n.y * out,
  });
  const mid = length / 2,
    face = wall.thickness / 2;
  const built = addDrywallFromOutline(withTerminal, wall.floorId, [
    at(mid - 0.3, face),
    at(mid + 0.3, face),
    at(mid + 0.3, face + 0.4),
    at(mid - 0.3, face + 0.4),
  ]);
  const terminal = built.airTerminals[0];
  Object.assign(terminal, {
    mounting: "wall",
    wallId: null,
    elevationM: 2.2,
    position: at(mid, face + 0.4 + (terminal.depthMm ?? 0) / 2000 + 0.02),
  });
  return { project: built, along: t };
}

it("il finto pilastro si sposta con la bocchetta", () => {
  const { project: p, along } = cased();
  const terminal = p.airTerminals[0],
    casing = p.pillars!.at(-1)!;
  const target = {
    x: terminal.position.x + along.x * 0.5,
    y: terminal.position.y + along.y * 0.5,
  };
  const moved = movePlacedDevice(p, terminal.id, target);
  const after = moved.airTerminals[0],
    box = moved.pillars!.at(-1)!;
  const delta = {
    x: after.position.x - terminal.position.x,
    y: after.position.y - terminal.position.y,
  };
  expect(Math.hypot(delta.x, delta.y)).toBeGreaterThan(0.4);
  expect(box.position.x - casing.position.x).toBeCloseTo(delta.x, 6);
  expect(box.position.y - casing.position.y).toBeCloseTo(delta.y, 6);
});

it("il finto pilastro segue la quota del controsoffitto", () => {
  const { project: p } = cased();
  expect(p.pillars!.at(-1)!.heightMm).toBe(2700);
  const lowered = updateRoom(p, p.rooms[0].id, { ceilingHeightM: 2.5 });
  expect(lowered.pillars!.at(-1)!.heightMm).toBe(2500);
});
