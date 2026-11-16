import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { wallMachineTops } from "./wall-equipment";

it("riporta la quota della macchina più alta appesa a ogni parete del piano", () => {
  const project = {
    rooms: [],
    hvacSystems: [],
    radiators: [
      { floorId: "f1", wallId: "w1", heightMm: 600 },
      { floorId: "f2", wallId: "w9", heightMm: 600 },
      { floorId: "f1", wallId: null, heightMm: 600 },
    ],
    fanCoils: [
      { floorId: "f1", wallId: "w1", elevationM: 1.8, heightMm: 300 },
      { floorId: "f1", wallId: "w2", elevationM: 0.2, heightMm: 500 },
    ],
  } as unknown as Project;
  const tops = wallMachineTops(project, "f1");
  expect(tops.get("w1")).toBeCloseTo(2.1);
  expect(tops.get("w2")).toBeCloseTo(0.7);
  expect(tops.has("w9")).toBe(false);
  expect(tops.size).toBe(2);
});
