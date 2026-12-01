import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import type { Project, Wall } from "@/schemas/project";
import { addBeamChain, canBeamChain } from "./beam-chain";
import { isHollowBeam } from "./pillars";

/** Stanza 5 × 4 m con quattro muri esterni; il primo angolo è nell'origine. */
function roomProject(): { project: Project; floorId: string; walls: Wall[] } {
  let project = createProject();
  const floorId = project.floors[0].id;
  project = addRectangle(project, floorId, {
    width: 5,
    length: 4,
    height: 3,
    name: "Soggiorno",
  });
  return { project, floorId, walls: project.walls };
}

describe("addBeamChain", () => {
  it("crea un segmento cavo per muro, con lo stesso codice e la faccia interna", () => {
    const { project, floorId, walls } = roomProject();
    const [south, east, north] = walls;
    // Ordine di selezione sparso: la catena va riordinata lungo i muri.
    const next = addBeamChain(project, floorId, [east.id, south.id, north.id]);
    const beams = (next.pillars ?? []).filter((p) => p.floorId === floorId);
    expect(beams).toHaveLength(3);
    expect(beams.every((p) => isHollowBeam(p))).toBe(true);
    expect(new Set(beams.map((p) => p.chainId)).size).toBe(1);
    expect(beams[0].chainId).toBeTruthy();
    expect(beams.map((p) => p.widthMm).sort()).toEqual([4500, 5500, 5500]);
    expect(beams.every((p) => p.depthMm === 300 && p.heightMm === 300)).toBe(
      true,
    );
    const byWidth = (width: number, rotation: number) =>
      beams.find(
        (p) =>
          p.widthMm === width && Math.abs(p.rotation - rotation) < 1e-9,
      )!;
    // Muri di 0,5 m: centro a mezzo spessore + metà sezione dalla linea d'asse.
    expect(byWidth(5500, 0).position).toEqual({ x: 2.75, y: 0.4 });
    expect(byWidth(4500, Math.PI / 2).position).toEqual({ x: 5.1, y: 2.25 });
    expect(byWidth(5500, Math.PI).position).toEqual({ x: 2.75, y: 4.1 });
  });

  it("lascia intatto il progetto di partenza", () => {
    const { project, floorId, walls } = roomProject();
    const before = structuredClone(project);
    addBeamChain(project, floorId, [walls[0].id, walls[1].id]);
    expect(project).toEqual(before);
  });

  it("rifiuta meno di due muri", () => {
    const { project, floorId, walls } = roomProject();
    expect(() => addBeamChain(project, floorId, [walls[0].id])).toThrow(
      /almeno due muri/i,
    );
  });

  it("rifiuta muri che non si toccano", () => {
    const { project, floorId, walls } = roomProject();
    // Due lati opposti della stanza: nessun estremo in comune.
    expect(() =>
      addBeamChain(project, floorId, [walls[0].id, walls[2].id]),
    ).toThrow(/non sono contigui/i);
  });

  it("rifiuta muri di un altro piano", () => {
    const { project, floorId, walls } = roomProject();
    const altroPiano = {
      id: "altro-piano",
      name: "Piano 1",
      elevationM: 3,
      scaleVerified: true,
      background: null,
      importAnalysis: null,
    };
    const spostato = {
      ...project,
      floors: [...project.floors, altroPiano],
      walls: project.walls.map((wall) =>
        wall.id === walls[0].id ? { ...wall, floorId: altroPiano.id } : wall,
      ),
    };
    expect(() =>
      addBeamChain(spostato, floorId, [walls[0].id, walls[1].id]),
    ).toThrow(/piano attivo/i);
  });

  it("dice se i muri formano una fila continua, senza provare il commit", () => {
    const { project, floorId, walls } = roomProject();
    expect(canBeamChain(project, floorId, [walls[0].id])).toBe(false);
    expect(
      canBeamChain(project, floorId, [walls[0].id, walls[1].id, walls[2].id]),
    ).toBe(true);
    // Lati opposti della stanza: muri staccati.
    expect(canBeamChain(project, floorId, [walls[0].id, walls[2].id])).toBe(
      false,
    );
    expect(canBeamChain(project, "altro-piano", [walls[0].id, walls[1].id])).toBe(
      false,
    );
  });

  it("una diramazione non è una catena", () => {
    let project = createProject();
    const floorId = project.floors[0].id;
    project = addRectangle(project, floorId, {
      width: 4,
      length: 4,
      height: 3,
      name: "Soggiorno",
    });
    // Tre muri che si incontrano nello stesso angolo: catena a Y.
    const corner = project.walls[0].end;
    const extra = {
      ...project.walls[1],
      id: "diramazione",
      start: { ...corner },
      end: { x: corner.x + 2, y: corner.y + 2 },
    };
    project = { ...project, walls: [...project.walls, extra] };
    expect(
      canBeamChain(project, floorId, [
        project.walls[0].id,
        project.walls[1].id,
        "diramazione",
      ]),
    ).toBe(false);
  });
});
