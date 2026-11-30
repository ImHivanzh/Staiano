import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "./project";

describe("predefiniti del nuovo progetto", () => {
  it("parte da 3,2 m con controsoffitto a 2,7 m", () => {
    const project = createProject();
    expect(project.projectSettings.defaultHeightM).toBe(3.2);
    expect(project.projectSettings.defaultCeilingHeightM).toBe(2.7);
    const withRoom = addRectangle(project, project.floors[0].id, {
      width: 4,
      length: 3.8,
      height: 3.2,
      name: "Soggiorno",
    });
    expect(withRoom.rooms).toHaveLength(1);
    expect(withRoom.rooms[0].heightM).toBe(3.2);
    expect(withRoom.rooms[0].ceilingHeightM).toBe(2.7);
  });

  it("non lascia un controsoffitto sopra un ambiente più basso", () => {
    const base = createProject();
    const project = addRectangle(base, base.floors[0].id, {
      width: 4,
      length: 3.8,
      height: 2.6,
      name: "Bagno",
    });
    expect(project.rooms[0].heightM).toBe(2.6);
    expect(project.rooms[0].ceilingHeightM).toBeNull();
  });
});
