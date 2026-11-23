import { expect, it } from "vitest";
import { addWall, createProject, offsetClosedChainOutward } from "./project";

function square(clockwise: boolean) {
  let p = createProject();
  const floorId = p.floors[0].id;
  const pts = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ];
  if (clockwise) pts.reverse();
  for (let i = 0; i < 4; i++) p = addWall(p, floorId, pts[i], pts[(i + 1) % 4]);
  return p;
}

it.each([true, false])(
  "chiude la catena con la linea tracciata come faccia interna (orario %s)",
  (clockwise) => {
    const p = square(clockwise),
      ids = p.walls.map((w) => w.id);
    const t = p.walls[0].thickness;
    const next = offsetClosedChainOutward(p, ids);
    const xs = next.walls.flatMap((w) => [w.start.x, w.end.x]);
    const ys = next.walls.flatMap((w) => [w.start.y, w.end.y]);
    expect(Math.min(...xs)).toBeCloseTo(-t / 2, 6);
    expect(Math.max(...xs)).toBeCloseTo(4 + t / 2, 6);
    expect(Math.min(...ys)).toBeCloseTo(-t / 2, 6);
    expect(Math.max(...ys)).toBeCloseTo(3 + t / 2, 6);
  },
);

it("lascia stare una catena aperta", () => {
  const p = square(false),
    open = p.walls.slice(0, 3).map((w) => w.id);
  expect(offsetClosedChainOutward(p, open)).toBe(p);
});
