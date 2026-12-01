import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { addBeamChain } from "@/domain/geometry/beam-chain";
import { duplicateSelection, expandPillarSelection } from "./selection";

function chainProject() {
  let project = createProject();
  const floorId = project.floors[0].id;
  project = addRectangle(project, floorId, {
    width: 5,
    length: 4,
    height: 3,
    name: "Soggiorno",
  });
  const [south, east, north] = project.walls;
  return addBeamChain(project, floorId, [south.id, east.id, north.id]);
}

describe("expandPillarSelection", () => {
  it("seleziona tutti i segmenti della falsa trave", () => {
    const project = chainProject();
    const first = project.pillars![0];
    expect(
      expandPillarSelection(project, first, false, [
        { kind: "wall", id: project.walls[0].id },
      ]),
    ).toEqual(
      project.pillars!.map((pillar) => ({ kind: "device", id: pillar.id })),
    );
  });

  it("con Shift aggiunge il gruppo senza duplicare chi è già scelto", () => {
    const project = chainProject();
    const [first, second] = project.pillars!;
    const prior = [{ kind: "device" as const, id: first.id }];
    const next = expandPillarSelection(project, second, true, prior);
    expect(next).toHaveLength(project.pillars!.length);
    expect(next.filter((item) => item.id === first.id)).toHaveLength(1);
    expect(next).toEqual([
      prior[0],
      ...project.pillars!.slice(1).map((pillar) => ({
        kind: "device",
        id: pillar.id,
      })),
    ]);
  });

  it("senza catena sceglie il solo segmento", () => {
    const project = chainProject();
    const single = { ...project.pillars![0], chainId: undefined };
    expect(expandPillarSelection({ ...project, pillars: [single] }, single, false, []))
      .toEqual([{ kind: "device", id: single.id }]);
  });
});

describe("duplicateSelection con la falsa trave", () => {
  it("copia la catena con un chainId nuovo, mai quello degli originali", () => {
    const project = chainProject();
    const room = project.rooms[0];
    const next = duplicateSelection(project, [{ kind: "room", id: room.id }]);
    const originals = project.pillars!;
    const copies = (next.pillars ?? []).filter(
      (p) => !originals.some((o) => o.id === p.id),
    );
    expect(copies).toHaveLength(3);
    expect(new Set(copies.map((p) => p.chainId)).size).toBe(1);
    expect(copies[0].chainId).toBeTruthy();
    expect(copies[0].chainId).not.toBe(originals[0].chainId);
  });

  it("copiare un solo segmento non lascia la catena a metà", () => {
    const project = chainProject();
    const single = project.pillars![0];
    const next = duplicateSelection(project, [
      { kind: "device", id: single.id },
    ]);
    const copy = (next.pillars ?? []).find(
      (p) => !project.pillars!.some((original) => original.id === p.id),
    );
    expect(copy?.chainId).toBeUndefined();
  });
});
