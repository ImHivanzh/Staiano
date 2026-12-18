import { describe, expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { routeStamp, routesUpToDate } from "./route-stamp";

const project = {
  walls: [{ id: "w", thickness: 0.1 }],
  ducts: [],
} as unknown as Project;

describe("routeStamp", () => {
  it("regge il giro su file e cambia con la geometria", () => {
    const saved = JSON.parse(
      JSON.stringify({ ...project, routeStamp: routeStamp(project) }),
    ) as Project;
    saved.walls = [{ thickness: 0.1, id: "w" }] as Project["walls"];
    expect(routesUpToDate(saved)).toBe(true);
    saved.walls[0].thickness = 0.2;
    expect(routesUpToDate(saved)).toBe(false);
  });
});
