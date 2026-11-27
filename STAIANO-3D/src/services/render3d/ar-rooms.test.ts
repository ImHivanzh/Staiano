import { expect, it } from "vitest";
import { houseRoomTargets } from "./ar-rooms";

it("porta i centri stanza nelle coordinate del modello esportato", () => {
  // box: x -2..4 (centro 1), z -1..3 (centro 1); k = 0.5
  const box = { min: { x: -2, z: -1 }, max: { x: 4, z: 3 } };
  const project = {
    rooms: [
      { id: "a", name: "Salotto", centroid: { x: 3, y: 2 } },
      { id: "b", name: "Cucina", centroid: { x: 1, y: -1 } },
    ],
  };
  expect(houseRoomTargets(project, box, 0.5)).toEqual([
    { id: "a", name: "Salotto", x: 1, z: 0.5 },
    { id: "b", name: "Cucina", x: 0, z: -1 },
  ]);
});

it("usa plan.y come z, non come seconda coordinata x", () => {
  const box = { min: { x: 0, z: 0 }, max: { x: 2, z: 4 } };
  const project = {
    rooms: [{ id: "a", name: "A", centroid: { x: 3, y: 1 } }],
  };
  // centro x = 1, centro z = 2; k = 0.5
  expect(houseRoomTargets(project, box, 0.5)).toEqual([
    { id: "a", name: "A", x: 1, z: -0.5 },
  ]);
});
