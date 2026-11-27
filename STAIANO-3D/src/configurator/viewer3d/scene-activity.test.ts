import { describe, expect, it } from "vitest";
import { isSceneGesture } from "./scene-activity";

describe("isSceneGesture", () => {
  it("ignora il passaggio del puntatore senza tasto premuto", () => {
    expect(isSceneGesture({ type: "pointermove", buttons: 0 })).toBe(false);
    expect(isSceneGesture({ type: "pointermove" })).toBe(false);
  });

  it("riconosce trascinamento, rotella e tastiera", () => {
    expect(isSceneGesture({ type: "pointermove", buttons: 1 })).toBe(true);
    expect(isSceneGesture({ type: "pointerdown", buttons: 1 })).toBe(true);
    expect(isSceneGesture({ type: "wheel" })).toBe(true);
    expect(isSceneGesture({ type: "keydown" })).toBe(true);
  });
});
