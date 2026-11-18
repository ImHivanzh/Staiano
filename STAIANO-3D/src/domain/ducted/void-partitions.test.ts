import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { bodies } from "./duct-bodies";

it("il muro fra due stanze col controsoffitto si ferma alla sua quota solo quando il vuoto è unico", () => {
  const p = guidedProjectFixture();
  const left = p.rooms[0];
  left.ceilingHeightM = left.heightM - 0.3;
  left.polygon = [
    { x: 0.15, y: 0.15 }, { x: 4.1, y: 0.15 }, { x: 4.1, y: 6.15 }, { x: 0.15, y: 6.15 },
  ];
  p.rooms.push({
    ...left,
    id: "right",
    name: "Destra",
    polygon: [
      { x: 4.2, y: 0.15 }, { x: 8.15, y: 0.15 }, { x: 8.15, y: 6.15 }, { x: 4.2, y: 6.15 },
    ],
  });
  p.walls.push({
    ...p.walls[0],
    id: "partition",
    start: { x: 4.15, y: 0 },
    end: { x: 4.15, y: 6.3 },
    thickness: 0.1,
    height: null,
  });
  const top = (voidPartitions: boolean) =>
    Math.max(
      ...bodies(p, new Set([left.floorId]), new Map(), voidPartitions)
        .filter((body) => body.deviceId === "partition")
        .map((body) => body.maxZ),
    );
  expect(top(false)).toBeGreaterThan(left.ceilingHeightM! + 0.1);
  expect(top(true)).toBeCloseTo(left.ceilingHeightM, 2);
});
