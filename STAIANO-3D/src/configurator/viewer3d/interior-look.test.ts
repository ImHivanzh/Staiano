import { expect, it } from "vitest";
import {
  INTERIOR_PITCH_LIMIT,
  interiorForward,
  interiorLookFromDrag,
} from "./interior-look";

it("ferma lo sguardo appena sotto zenit e nadir", () => {
  const up = interiorLookFromDrag({ yaw: 0, pitch: 0 }, 0, -10000);
  expect(up.pitch).toBe(INTERIOR_PITCH_LIMIT);
  expect(up.pitch).toBeGreaterThan(0);
  const down = interiorLookFromDrag({ yaw: 0, pitch: 0 }, 0, 10000);
  expect(down.pitch).toBe(-INTERIOR_PITCH_LIMIT);
  expect(down.pitch).toBeLessThan(0);
});

it("gira a destra trascinando verso destra", () => {
  expect(interiorLookFromDrag({ yaw: 0, pitch: 0 }, 100, 0).yaw).toBe(
    -100 * 0.0045,
  );
  expect(interiorLookFromDrag({ yaw: 0, pitch: 0 }, -100, 0).yaw).toBe(
    100 * 0.0045,
  );
});

it("ricava la direzione di sguardo da yaw e pitch", () => {
  const center = interiorForward({ yaw: 0, pitch: 0 });
  expect(center[0]).toBeCloseTo(0);
  expect(center[1]).toBeCloseTo(0);
  expect(center[2]).toBeCloseTo(-1);

  const flat = interiorForward({ yaw: Math.PI / 2, pitch: 0 });
  expect(flat[0]).toBeCloseTo(-1);
  expect(flat[1]).toBeCloseTo(0);
  expect(flat[2]).toBeCloseTo(0);

  const top = interiorForward({ yaw: 0, pitch: INTERIOR_PITCH_LIMIT });
  expect(top[1]).toBe(Math.sin(INTERIOR_PITCH_LIMIT));
});
