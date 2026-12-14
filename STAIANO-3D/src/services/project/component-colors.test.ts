import { describe, expect, it } from "vitest";
import { createProject } from "@/domain/project";
import { projectSchema } from "@/schemas/project";
import { decodeProject, encodeProject } from "./format";

describe("component colors", () => {
  it("round-trips RGB overrides without changing catalog finish data", () => {
    const project = createProject("Colori");
    project.componentColors = { "unit-1": "#a1B2c3", "duct-1": "#001122" };
    expect(decodeProject(encodeProject(project)).componentColors).toEqual(project.componentColors);
  });

  it("accepts legacy projects and rejects malformed colors", () => {
    const project = createProject("Legacy");
    expect(projectSchema.safeParse(project).success).toBe(true);
    expect(projectSchema.safeParse({ ...project, componentColors: { unit: "red" } }).success).toBe(false);
    expect(projectSchema.safeParse({ ...project, componentColors: { unit: "#12345678" } }).success).toBe(false);
  });
});
