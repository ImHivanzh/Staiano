import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseProject } from "@/services/project/format";
import { ductLength, ductRoute } from "./routes";

const project = parseProject(
  JSON.parse(readFileSync("tests/fixtures/low-collars.hvacproj", "utf8")),
);
const duct = project.ducts![0];

it("keeps a flexible duct between low collars flat and near the floor", () => {
  const route = ductRoute(project, duct);
  const elevations = route.map((point) => point.elevationM);
  expect(route[0].elevationM).toBeCloseTo(0.7, 2);
  expect(route.at(-1)!.elevationM).toBeCloseTo(0.8, 2);
  expect(Math.max(...elevations)).toBeLessThan(1);
  expect(Math.max(...elevations) - Math.min(...elevations)).toBeLessThan(0.15);
  const straight = Math.hypot(
    route.at(-1)!.x - route[0].x,
    route.at(-1)!.y - route[0].y,
  );
  expect((ductLength(route, duct.diameterMm ?? 160) ?? 0) / straight).toBeLessThan(1.5);
});
