import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Project } from "@/schemas/project";

const capture = vi.hoisted(() => ({ hydronic: vi.fn(), refrigerant: vi.fn() }));
vi.mock("./HydronicMeshes", () => ({ HydronicMeshes: capture.hydronic }));
vi.mock("./AirOutdoorMeshes", () => ({ AirOutdoorMeshes: capture.refrigerant }));
vi.mock("./SystemMeshes", () => ({ SystemMeshes: () => null }));
vi.mock("./FanCoilMeshes", () => ({ FanCoilMeshes: () => null }));
vi.mock("./WallControlMeshes", () => ({ WallControlMeshes: () => null }));

import { DeviceMeshes } from "./DeviceMeshes";

const original = JSON.parse(readFileSync("tests/fixtures/ar-edls-drywall.hvacproj", "utf8")) as Project;
const project: Project = { ...original, radiators: [], hvacSystems: [], airTerminals: [], ductedDrafts: [], equipmentDrafts: [], heatPumpDrafts: [] };

describe("visibilità tubi acqua e linee frigorifere", () => {
  it("lascia visibili le linee frigorifere anche quando i tubi acqua sono nascosti", () => {
    capture.hydronic.mockReturnValue(null);
    capture.refrigerant.mockReturnValue(null);
    renderToStaticMarkup(createElement(DeviceMeshes, {
      project,
      activeFloorId: project.floors[0].id,
      selection: [],
      onSelect: () => {},
      showHydronicPipes: false,
      showRefrigerantPipes: true,
    }));
    expect(capture.hydronic.mock.calls.at(-1)?.[0].showPipes).toBe(false);
    expect(capture.refrigerant.mock.calls.at(-1)?.[0].showPipes).toBe(true);
  });
});
