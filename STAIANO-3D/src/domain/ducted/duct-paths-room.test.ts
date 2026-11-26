import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { ductPathsForRoom, type DuctScenePath } from "./collisions";

const path = (id: string, terminalId: string | null, plenumId?: string) =>
  ({
    id,
    terminalId,
    duct: plenumId ? { plenumId } : undefined,
  }) as DuctScenePath;

it("tiene nel dettaglio ambiente solo i canali che servono quella stanza", () => {
  const project = {
    airTerminals: [
      { id: "t1", roomId: "r1" },
      { id: "t2", roomId: "r2" },
    ],
    plenums: [{ id: "p1", roomId: "r1" }],
  } as unknown as Project;
  const paths = [
    path("a", "t1"),
    path("b", "t2"),
    path("c", null, "p1"),
    path("d", null, "p2"),
  ];
  expect(ductPathsForRoom(paths, project, "r1").map((p) => p.id)).toEqual([
    "a",
    "c",
  ]);
  expect(ductPathsForRoom(paths, project).map((p) => p.id)).toEqual([
    "a",
    "b",
    "c",
    "d",
  ]);
});
