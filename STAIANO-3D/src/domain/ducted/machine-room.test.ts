import { expect, it } from "vitest";
import { projectSchema } from "@/schemas/project";
import { addRectangle } from "@/domain/project";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import { addPlenumOnMachine } from "./attached-plenums";

function twoRooms() {
  const base = guidedProjectFixture();
  const p = addRectangle(base, base.floors[0].id, {
    width: 3,
    length: 3,
    height: 2.7,
    name: "Locale tecnico",
    origin: { x: 20, y: 0 },
  });
  return p;
}

it("la macchina può stare in una stanza non servita, anche esclusa dalla climatizzazione", () => {
  let p = twoRooms();
  const served = p.rooms[0];
  const technical = p.rooms[1];
  p = {
    ...p,
    floors: p.floors,
    rooms: p.rooms.map((room) =>
      room.id === technical.id ? { ...room, conditioningExclusion: { reason: "Locale tecnico" } } : room,
    ),
  };
  const system = p.hvacSystems[0];
  expect(system.roomIds).toEqual([served.id]);
  p = placeMachineOnPlan(p, system.id, technical.id, technical.centroid);
  const unit = p.hvacSystems[0].indoorUnits[0];
  expect(unit.roomId).toBe(technical.id);
  expect(p.hvacSystems[0].roomIds).toEqual([served.id]);
  expect(projectSchema.safeParse(p).success).toBe(true);
  // Plenum di mandata e di ripresa si posano anche senza bocchette collegate.
  const supply = addPlenumOnMachine(p, unit.id);
  const both = addPlenumOnMachine(supply, unit.id);
  expect(both.plenums.map((pl) => pl.use).sort()).toEqual(["return", "supply"]);
  expect(both.plenums.every((pl) => pl.roomId === technical.id)).toBe(true);
  expect(projectSchema.safeParse(both).success).toBe(true);
});

it("a cavallo del muro si inserisce solo forzando", () => {
  const p = twoRooms();
  const [served, technical] = p.rooms;
  const system = p.hvacSystems[0];
  const outside = { x: technical.polygon[0].x, y: technical.polygon[0].y };
  expect(() =>
    placeMachineOnPlan(p, system.id, technical.id, outside),
  ).toThrow("rientrare nella stanza");
  const forced = placeMachineOnPlan(p, system.id, technical.id, outside, true);
  expect(forced.hvacSystems[0].indoorUnits[0].position).toEqual(outside);
  expect(forced.hvacSystems[0].roomIds).toEqual([served.id]);
  expect(projectSchema.safeParse(forced).success).toBe(true);
});
