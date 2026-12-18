import { expect, it } from "vitest";
import type { Room, Wall } from "@/schemas/project";
import { roomWallSpan } from "./placement";

// Dal progetto Flash: il muro della porta finisce prima dell'angolo del contorno
// stanza (angolo non ortogonale), ma il lato sta sul muro e deve restare valido.
const wall = {
  id: "w",
  start: { x: 8.2054, y: 16.8972 },
  end: { x: 4.7627, y: 16.8972 },
  thickness: 0.1,
} as unknown as Wall;
const room = {
  id: "r",
  polygon: [
    { x: 2.6496, y: 5.55 },
    { x: 8.1554, y: 5.55 },
    { x: 8.1554, y: 16.8472 },
    { x: 4.713, y: 16.8472 },
    { x: 4.7077, y: 17.7502 },
    { x: 2.5537, y: 16.8971 },
  ],
} as unknown as Room;

it("trova il lato stanza anche se l'angolo cade oltre la fine del muro", () => {
  const span = roomWallSpan(room, wall);
  expect(span?.lengthM).toBeCloseTo(3.4424, 3);
});

it("non prende un lato lontano dal muro", () => {
  const far = {
    ...wall,
    start: { x: 8.2054, y: 12 },
    end: { x: 4.7627, y: 12 },
  };
  expect(roomWallSpan(room, far as Wall)).toBeNull();
});
