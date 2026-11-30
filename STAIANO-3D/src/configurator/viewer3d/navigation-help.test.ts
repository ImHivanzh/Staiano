import { expect, it } from "vitest";
import {
  cameraHeading,
  navigationHint,
  navigationRows,
  viewerMode,
  viewerModeLabel,
} from "./navigation-help";

it("riconosce la modalità di vista dalla coppia di stati", () => {
  expect(viewerMode({ interior: false, top: false })).toBe("perspective");
  expect(viewerMode({ interior: true, top: false })).toBe("interior");
  expect(viewerMode({ interior: false, top: true })).toBe("top");
  expect(viewerModeLabel("top")).toBe("Vista dall'alto");
  expect(viewerModeLabel("interior")).toBe("Vista interna");
});

it("dà una guida diversa per ogni modalità e per il tocco", () => {
  expect(navigationHint("perspective", false)).toContain("orbita");
  expect(navigationHint("interior", false)).toContain("guarda intorno");
  expect(navigationHint("top", false)).toContain("sposta la pianta");
  expect(navigationHint("perspective", true)).toContain("Un dito");
  expect(navigationRows("interior", false).map((row) => row.keys)).toContain(
    "WASD",
  );
  expect(navigationRows("interior", false).at(-1)?.keys).toBe("F4");
});

it("misura la rotta della camera con nord a 0°", () => {
  expect(cameraHeading([0, 0, -1])).toBeCloseTo(0);
  expect(cameraHeading([1, 0, 0])).toBeCloseTo(90);
  expect(cameraHeading([0, 0, 1])).toBeCloseTo(180);
  expect(cameraHeading([-1, 0, 0])).toBeCloseTo(270);
  expect(cameraHeading([1, 0, -1])).toBeCloseTo(45);
  expect(cameraHeading([0, -1, 0])).toBeCloseTo(0);
});
