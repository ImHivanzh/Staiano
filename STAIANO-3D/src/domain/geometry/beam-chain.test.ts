import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import type { Project, Wall } from "@/schemas/project";
import { addBeamChain, canBeamChain } from "./beam-chain";
import {
  addPillar,
  beamCasingPanels,
  isHollowBeam,
  pillarSpanM,
} from "./pillars";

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

  it("giunto a L: i pannelli finiscono sulle mezzerie del pari, senza alette", () => {
    const { project, floorId, walls } = roomProject();
    const next = addBeamChain(project, floorId, [walls[0].id, walls[1].id]);
    const beams = (next.pillars ?? []).filter((p) => p.floorId === floorId);
    expect(beams).toHaveLength(2);
    const panelsOf = (beam: (typeof beams)[number], peers = beams) => {
      const [low, high] = pillarSpanM(next, beam);
      return beamCasingPanels(beam, low, high, peers);
    };
    const south = beams.find((p) => Math.abs(p.rotation) < 1e-9)!;
    const east = beams.find((p) => Math.abs(p.rotation - Math.PI / 2) < 1e-9)!;
    const southPanels = panelsOf(south);
    expect(southPanels).toHaveLength(2);
    // Sud: pannello esterno (y<0) al giunto con l'esterno est: 5500−256,25;
    // pannello interno (y>0) a mezzeria dell'interno est: 5500−543,75.
    const southOuter = southPanels.find((p) => p.y < 0)!;
    const southInner = southPanels.find((p) => p.y > 0)!;
    expect(southOuter.widthM).toBeCloseTo(5.24375, 6);
    expect(southOuter.x).toBeCloseTo(-0.128125, 6);
    expect(southInner.widthM).toBeCloseTo(4.95625, 6);
    expect(southInner.x).toBeCloseTo(-0.271875, 6);
    // Estremità mondo del pannello interno sud: x = 2,75 − 0,271875 + 4,95625/2.
    expect(south.position.x + southInner.x + southInner.widthM / 2).toBeCloseTo(
      4.95625,
      6,
    );
    // Est: pannello interno (locale y>0, lato ovest) accorciato di 543,75 dal
    // capo sud, esterno (y<0) di 256,25; il centro si sposta verso nord.
    const eastPanels = panelsOf(east);
    expect(eastPanels).toHaveLength(2);
    const eastInner = eastPanels.find((p) => p.y > 0)!;
    const eastOuter = eastPanels.find((p) => p.y < 0)!;
    expect(eastInner.widthM).toBeCloseTo(3.95625, 6);
    expect(eastInner.x).toBeCloseTo(0.271875, 6);
    expect(eastOuter.widthM).toBeCloseTo(4.24375, 6);
    expect(eastOuter.x).toBeCloseTo(0.128125, 6);
    // Senza pari, i pannelli restano a tutta larghezza (comportamento storico).
    for (const panel of panelsOf(south, []))
      expect(panel.widthM).toBeCloseTo(5.5, 9);
  });

  it("catena tirata dritta a tratti: nessun raccordo, pannelli interi", () => {
    let project = createProject();
    const floorId = project.floors[0].id;
    project = addRectangle(project, floorId, {
      width: 8,
      length: 6,
      height: 3,
      name: "Sala",
    });
    const segment = (x: number) => ({
      kind: "beam" as const,
      hollow: true,
      chainId: "tratti",
      position: { x, y: 3 },
      rotation: 0,
      widthMm: 3000,
      depthMm: 300,
      heightMm: 300,
    });
    project = addPillar(project, floorId, segment(1.5));
    project = addPillar(project, floorId, segment(4.5));
    const beams = (project.pillars ?? []).filter((p) => p.chainId === "tratti");
    expect(beams).toHaveLength(2);
    for (const beam of beams) {
      const [low, high] = pillarSpanM(project, beam);
      const panels = beamCasingPanels(beam, low, high, beams);
      expect(panels).toHaveLength(2);
      for (const panel of panels) {
        expect(panel.widthM).toBeCloseTo(3, 9);
        expect(panel.x).toBeCloseTo(0, 9);
      }
    }
  });

  it("anello chiuso: raccordi a tutti e quattro i gomiti, pannelli simmetrici", () => {
    let project = createProject();
    const floorId = project.floors[0].id;
    project = addRectangle(project, floorId, {
      width: 5,
      length: 4,
      height: 3,
      name: "Soggiorno",
    });
    // Stesse pose della catena in `addBeamChain` sulla stanza 5×4, chiuse ad anello.
    const ring = [
      { position: { x: 2.75, y: 0.4 }, rotation: 0, widthMm: 5500 },
      { position: { x: 5.1, y: 2.25 }, rotation: Math.PI / 2, widthMm: 4500 },
      { position: { x: 2.75, y: 4.1 }, rotation: Math.PI, widthMm: 5500 },
      { position: { x: 0.4, y: 2.25 }, rotation: -Math.PI / 2, widthMm: 4500 },
    ];
    for (const seg of ring)
      project = addPillar(project, floorId, {
        kind: "beam",
        hollow: true,
        chainId: "anello",
        depthMm: 300,
        heightMm: 300,
        ...seg,
      });
    const beams = (project.pillars ?? []).filter((p) => p.chainId === "anello");
    expect(beams).toHaveLength(4);
    for (const beam of beams) {
      const [low, high] = pillarSpanM(project, beam);
      const panels = beamCasingPanels(beam, low, high, beams);
      expect(panels).toHaveLength(2);
      const outer = panels.find((p) => p.y < 0)!;
      const inner = panels.find((p) => p.y > 0)!;
      const full = beam.widthMm / 1000;
      // Entrambi i capi raccordati: esterno −2×256,25, interno −2×543,75.
      expect(outer.widthM).toBeCloseTo(full - 0.5125, 6);
      expect(inner.widthM).toBeCloseTo(full - 1.0875, 6);
      expect(Math.abs(outer.x)).toBeLessThan(1e-9);
      expect(Math.abs(inner.x)).toBeLessThan(1e-9);
    }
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
