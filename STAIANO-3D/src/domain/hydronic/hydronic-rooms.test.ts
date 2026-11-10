import { expect, it } from "vitest";
import { addRectangle, addWall, createProject, mergeRooms } from "@/domain/project";
import { projectSchema } from "@/schemas/project";
import { applyFanCoil } from "@/domain/fan-coils/apply";
import { applyHydronicSystem } from "./apply";

it("dividere o unire la stanza servita non cancella l'impianto idronico", () => {
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, { width: 8, length: 6, height: 2.7, name: "Salone" });
  p = applyFanCoil(p, p.rooms[0].id, "innova-airleaf-sl-400-2t");
  p = applyHydronicSystem(p, {
    productId: "gree-versati-v-8-monofase",
    roomIds: [p.rooms[0].id],
    fanCoilIds: p.fanCoils!.map((u) => u.id),
    operatingPointIndex: 1,
  });
  const before = p.hydronicSystems![0];
  const room = p.rooms[0];
  const xs = room.polygon.map((q) => q.x), ys = room.polygon.map((q) => q.y);
  const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const split = addWall(p, p.floors[0].id, { x: midX, y: Math.min(...ys) - 0.5 }, { x: midX, y: Math.max(...ys) + 0.5 });
  expect(split.rooms.filter((r) => r.geometryStatus === "closed")).toHaveLength(2);
  const system = split.hydronicSystems?.[0];
  expect(system?.id).toBe(before.id);
  expect(system!.fanCoilIds).toEqual(before.fanCoilIds);
  expect(system!.roomIds).toHaveLength(2);
  expect(projectSchema.safeParse(split).success).toBe(true);
  const [a, b] = split.rooms;
  const merged = mergeRooms(split, a.id, b.id);
  expect(merged.hydronicSystems?.[0]?.fanCoilIds).toEqual(before.fanCoilIds);
  expect(merged.hydronicSystems![0].roomIds).toHaveLength(1);
});
