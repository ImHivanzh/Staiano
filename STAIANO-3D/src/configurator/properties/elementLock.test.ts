import { describe, expect, it } from "vitest";
import { createProject } from "@/domain/project";
import type { Project } from "@/schemas/project";
import { withElementLocked } from "./elementLock";

describe("withElementLocked", () => {
  it("locks the element in whichever collection holds the id, immutably", () => {
    const project = createProject("Blocchi");
    const wall = { id: "w1", locked: false } as Project["walls"][number];
    const radiator = { id: "r1", locked: false } as Project["radiators"][number];
    const terminal = { id: "t1", locked: true } as Project["airTerminals"][number];
    const withItems: Project = {
      ...project,
      walls: [wall],
      radiators: [radiator],
      airTerminals: [terminal],
    };

    const lockedWall = withElementLocked(withItems, "w1", true);
    expect(lockedWall.walls[0].locked).toBe(true);
    expect(withItems.walls[0].locked).toBe(false);
    expect(lockedWall.radiators[0].locked).toBe(false);

    expect(withElementLocked(withItems, "r1", true).radiators[0].locked).toBe(true);
    expect(withElementLocked(withItems, "t1", false).airTerminals[0].locked).toBe(false);
    // Id sconosciuto: nessun elemento cambia.
    expect(withElementLocked(withItems, "nope", true)).toEqual(withItems);
  });
});
