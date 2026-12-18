import { describe, expect, it } from "vitest";
import { addWall, createProject } from "@/domain/project";
import { stretchPoint, stretchWall } from "./wall-stretch";

/** Stanza 4×3 con il lato destro che si ferma 80 cm prima dell'angolo. */
function open() {
  let p = createProject("t");
  const floor = p.floors[0].id;
  for (const [a, b] of [
    [
      [0, 0],
      [4, 0],
    ],
    [
      [4, 0],
      [4, 2.2],
    ],
    [
      [4, 3],
      [0, 3],
    ],
    [
      [0, 3],
      [0, 0],
    ],
  ])
    p = addWall(p, floor, { x: a[0], y: a[1] }, { x: b[0], y: b[1] });
  return p;
}

describe("allungamento del muro", () => {
  it("si aggancia al muro di fronte e chiude la stanza", () => {
    const p = open();
    expect(p.rooms).toHaveLength(0);
    const side = p.walls[1];
    const point = stretchPoint(p, side.id, "end", { x: 4.3, y: 2.9 });
    expect(point.x).toBeCloseTo(4);
    expect(point.y).toBeCloseTo(3);
    expect(stretchWall(p, side.id, "end", point).rooms).toHaveLength(1);
  });
});
