import { expect, it } from "vitest";
import { compareProjects } from "./project-diff";
import { guidedProjectFixture } from "../../tests/guided-fixture";

it("elenca elementi aggiunti, tolti e modificati per elenco", () => {
  const before = guidedProjectFixture();
  const wall = before.walls[0];
  const after = {
    ...before,
    walls: [
      { ...wall, thickness: wall.thickness + 0.05 },
      ...before.walls.slice(2),
      { ...wall, id: "muro-nuovo" },
    ],
  };
  expect(compareProjects(before, after)).toEqual([
    {
      key: "walls",
      label: "Muri",
      added: 1,
      removed: before.walls.length > 1 ? 1 : 0,
      changed: 1,
    },
  ]);
});

it("confronta anche scenari e commenti con etichette in italiano", () => {
  const before = guidedProjectFixture();
  const after = {
    ...before,
    scenarios: [{ id: "scen-a", label: "Scenario A" }],
    comments: [
      {
        id: "c-1",
        author: "Anna",
        text: "Nota",
        createdAt: "2026-12-09T10:00:00.000Z",
        resolved: false,
        anchorKind: "project" as const,
        anchorId: null,
      },
    ],
  };
  const changes = compareProjects(before, after);
  expect(changes).toContainEqual({
    key: "scenarios",
    label: "Scenari",
    added: 1,
    removed: 0,
    changed: 0,
  });
  expect(changes).toContainEqual({
    key: "comments",
    label: "Commenti",
    added: 1,
    removed: 0,
    changed: 0,
  });
});

it("non segnala nulla se i progetti sono uguali", () => {
  const project = guidedProjectFixture();
  expect(compareProjects(project, structuredClone(project))).toEqual([]);
});
