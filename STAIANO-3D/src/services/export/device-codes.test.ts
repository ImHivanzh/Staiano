import { describe, expect, it } from "vitest";
import { addPillar } from "@/domain/geometry/pillars";
import { addBeamChain } from "@/domain/geometry/beam-chain";
import { addRectangle, createProject } from "@/domain/project";
import { deviceCodes } from "./device-codes";
import type { Project } from "@/schemas/project";

function projectWithChain() {
  let project = createProject();
  const floorId = project.floors[0].id;
  project = addRectangle(project, floorId, {
    width: 5,
    length: 4,
    height: 3,
    name: "Soggiorno",
  });
  const [south, east, north] = project.walls;
  project = addBeamChain(project, floorId, [south.id, east.id, north.id]);
  return { project, floorId };
}

describe("deviceCodes", () => {
  it("usa un solo TRV per tutti i segmenti della stessa falsa trave", () => {
    const { project, floorId } = projectWithChain();
    const codes = deviceCodes(project);
    const chain = (project.pillars ?? []).filter((p) => p.chainId);
    expect(chain).toHaveLength(3);
    expect(new Set(chain.map((p) => codes.get(p.id)))).toEqual(new Set(["TRV1"]));
    // La numerazione non brucia TRV: la trave successiva è TRV2.
    const next = addPillar(project, floorId, {
      kind: "beam",
      position: { x: 1, y: 1 },
      rotation: 0,
      widthMm: 1000,
      depthMm: 300,
      heightMm: 300,
    });
    const nextCodes = deviceCodes(next);
    expect(nextCodes.get(next.pillars!.at(-1)!.id)).toBe("TRV2");
    expect(nextCodes.get(chain[0].id)).toBe("TRV1");
  });

  it("assegna CW progressivi ai comandi a parete senza cambiare gli altri codici", () => {
    const { project } = projectWithChain();
    const before = deviceCodes(project);
    const control = (
      id: string,
    ): Project["wallControls"][number] => ({
      id,
      installationId: "impianto",
      systemId: null,
      roomId: project.rooms[0].id,
      floorId: project.floors[0].id,
      wallId: null,
      position: { x: 0, y: 0 },
      rotation: 0,
      widthMm: 120,
      depthMm: 15,
      heightMm: 80,
      elevationM: 1.4,
      on: true,
      mode: "auto" as const,
      setpointC: 21,
      name: "",
      locked: false,
    });
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    const next: Project = {
      ...project,
      wallControls: [control(first), control(second)],
    };
    const codes = deviceCodes(next);
    expect(codes.get(first)).toBe("CW1");
    expect(codes.get(second)).toBe("CW2");
    expect(new Set([codes.get(first), codes.get(second)]).size).toBe(2);
    // Prima/dopo: nessun codice esistente cambia.
    for (const [id, code] of before) expect(codes.get(id)).toBe(code);
    expect(codes.size).toBe(before.size + 2);
  });

  it("continua la numerazione dei pilastri a parte", () => {
    const { project, floorId } = projectWithChain();
    const next = addPillar(project, floorId, {
      position: { x: 1, y: 1 },
      rotation: 0,
      widthMm: 300,
      depthMm: 300,
      heightMm: 300,
    });
    expect(deviceCodes(next).get(next.pillars!.at(-1)!.id)).toBe("PIL1");
  });
});
