import { expect, it } from "vitest";
import type { Wall } from "@/schemas/project";
import { detectRoomFaces } from "./rooms";

const wall = ([x1, y1, x2, y2, thickness]: number[], index: number): Wall => ({
  id: `w${index}`,
  floorId: "f",
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  thickness,
  type: "INTERNO",
  height: null,
  locked: false,
});

it("chiude la stanza anche se un lato cambia spessore a metà", () => {
  const faces = detectRoomFaces(
    [
      [0, 0, 2, 0, 0.3],
      [2, 0, 4, 0, 0.1],
      [4, 0, 4, 3, 0.1],
      [4, 3, 0, 3, 0.1],
      [0, 3, 0, 0, 0.1],
    ].map(wall),
  );
  expect(faces).toHaveLength(1);
});

it("tiene unito un angolo con capi a cavallo dell'arrotondamento", () => {
  const edge = 4.000005,
    low = edge - 1e-12,
    high = edge + 1e-12;
  const faces = detectRoomFaces(
    [
      [0, 0, low, 0, 0.1],
      [high, 0, 4.000005, 3, 0.1],
      [4.000005, 3, 0, 3, 0.1],
      [0, 3, 0, 0, 0.1],
    ].map(wall),
    true,
  );
  expect(faces).toHaveLength(1);
});
