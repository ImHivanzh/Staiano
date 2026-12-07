import { describe, expect, it } from "vitest";
import { addRectangle, createProject, recomputeProject } from "@/domain/project";
import { insertPlenum } from "@/domain/ducted/attached-plenums";
import { bodies } from "@/domain/ducted/duct-bodies";
import { casingCeilingHint } from "@/domain/ducted/collisions";
import { validateProject } from "@/domain/validation";
import { addPillar, addPillarFromSegment, BEAM_SECTION_STEP_MM, beamCasingPanels, beamCasingTooThin, beamRecessedIds, beamSectionChanges, clipToConvex, growBeamSection, pillarFootprint, pillarSpanM, selectedBeams } from "./pillars";
import { ceilingBandPolygon } from "./ceilings";
import { area, pointInPolygon } from "./primitives";
import { deviceCodes } from "@/services/export/device-codes";

function base() {
  let p = createProject("Travi");
  p = addRectangle(p, p.floors[0].id, { width: 10, length: 8, height: 3, name: "Sala" });
  p.rooms[0].ceilingHeightM = 2.4;
  return p;
}
const beamInput = {
  kind: "beam" as const,
  position: { x: 5, y: 4 },
  rotation: 0,
  widthMm: 400,
  depthMm: 6000,
  heightMm: 500,
};

describe("travi", () => {
  it("pendono dalla faccia del controsoffitto, il pilastro parte dal pavimento", () => {
    const start = base();
    let p = addPillar(start, start.floors[0].id, beamInput);
    p = addPillar(p, p.floors[0].id, { ...beamInput, kind: undefined, heightMm: 2700 });
    const [beam, pillar] = p.pillars!;
    expect(pillarSpanM(p, beam)).toEqual([1.9, 2.4]);
    expect(pillarSpanM(p, pillar)).toEqual([0, 2.7]);
  });

  it("non tolgono superficie al pavimento", () => {
    const p = base();
    const area = p.rooms[0].netAreaM2;
    const next = addPillar(p, p.floors[0].id, beamInput);
    expect(next.rooms[0].netAreaM2).toBe(area);
  });

  it("incassano i plenum al loro interno, non quelli fuori", () => {
    const start = base();
    let p = addPillar(start, start.floors[0].id, beamInput);
    p = insertPlenum(p, p.rooms[0].id, { x: 5, y: 4 });
    p = insertPlenum(p, p.rooms[0].id, { x: 8, y: 1 });
    const [inside, outside] = p.plenums;
    const beam = p.pillars![0];
    // quota del plenum dentro lo spessore della trave (1,9–2,4 m)
    p.plenums[0].elevationM = 2.2;
    p.plenums[1].elevationM = 2.2;
    const ids = beamRecessedIds(p, beam);
    expect(ids).toContain(inside.id);
    expect(ids).not.toContain(outside.id);
    const body = bodies(p, new Set([p.floors[0].id]), new Map()).find((b) => b.deviceId === beam.id);
    expect(body?.recessedIds).toContain(inside.id);
  });

  it("il finto pilastro è un cavedio: i pannelli lasciano passare il tubo", () => {
    const start = base();
    let p = addPillar(start, start.floors[0].id, {
      ...beamInput,
      kind: "drywall",
      widthMm: 1000,
      depthMm: 500,
      heightMm: 2700,
    });
    p = insertPlenum(p, p.rooms[0].id, { x: 5, y: 4 });
    const plenum = p.plenums[0];
    plenum.elevationM = 1;
    const casing = p.pillars![0];
    const panels = bodies(p, new Set([p.floors[0].id]), new Map()).filter(
      (body) => body.deviceId === casing.id,
    );
    expect(panels.length).toBeGreaterThan(0);
    for (const panel of panels)
      expect(panel.recessedIds).toContain(plenum.id);
  });

  it("spiega come uscire dal cavedio: alzare il pilastro o allargarlo", () => {
    const input = {
      ...beamInput,
      kind: "drywall" as const,
      widthMm: 1000,
      depthMm: 500,
    };
    const start = base();
    const low = addPillar(start, start.floors[0].id, {
      ...input,
      heightMm: 2300,
    });
    const lowHint = casingCeilingHint(
      low,
      low.pillars![0],
      low.rooms[0],
      0.149,
      { x: 4.6, y: 4 },
      "PIL1",
    );
    expect(lowHint).toContain("alto 2.30 m");
    expect(lowHint).toContain("almeno a 2.40 m");

    const tall = addPillar(start, start.floors[0].id, {
      ...input,
      heightMm: 2700,
    });
    const edgeHint = casingCeilingHint(
      tall,
      tall.pillars![0],
      tall.rooms[0],
      0.149,
      { x: 4.6, y: 4 },
      "PIL1",
    );
    expect(edgeHint).toContain("circa 69 mm verso ovest");
  });

  it("senza controsoffitto la trave resta attaccata al solaio", () => {
    const start = base();
    start.rooms[0].ceilingHeightM = null;
    const p = addPillar(start, start.floors[0].id, beamInput);
    expect(pillarSpanM(p, p.pillars![0])).toEqual([2.5, 3]);
  });

  it("parte dalla fascia più bassa del controsoffitto", () => {
    const p = base();
    p.rooms[0].ceilingBands = [
      {
        id: "band",
        name: "Fascia",
        wallId: p.rooms[0].wallIds[0],
        offsetM: 0,
        lengthM: 10,
        depthM: 8,
        elevationM: 2.2,
      },
    ];
    const next = addPillar(p, p.floors[0].id, beamInput);
    const [low, high] = pillarSpanM(next, next.pillars![0]);
    expect(low).toBeCloseTo(1.7);
    expect(high).toBeCloseTo(2.2);
  });

  it("trova la stanza anche se il centro cade sul bordo", () => {
    const p = base();
    const next = addPillar(p, p.floors[0].id, {
      ...beamInput,
      position: { x: 0.15, y: 4 },
    });
    expect(pillarSpanM(next, next.pillars![0])).toEqual([1.9, 2.4]);
  });

  it("considera una fascia che copre solo un'estremità della trave", () => {
    const p = base();
    const room = p.rooms[0];
    const footprint = pillarFootprint({
      ...beamInput,
      id: "beam",
      floorId: p.floors[0].id,
      locked: false,
    });
    const wallId = room.wallIds.find((id) => {
      const polygon = ceilingBandPolygon(p, room, {
        id: "band",
        name: "Fascia",
        wallId: id,
        offsetM: 0,
        lengthM: 10,
        depthM: 2,
        elevationM: 2.2,
      });
      return (
        polygon.length === 4 &&
        area(clipToConvex(footprint, polygon)) > 1e-6 &&
        !pointInPolygon(beamInput.position, polygon)
      );
    });
    expect(wallId).toBeDefined();
    p.rooms[0].ceilingBands = [
      {
        id: "band",
        name: "Fascia",
        wallId: wallId!,
        offsetM: 0,
        lengthM: 10,
        depthM: 2,
        elevationM: 2.2,
      },
    ];
    const next = addPillar(p, p.floors[0].id, beamInput);
    const [low, high] = pillarSpanM(next, next.pillars![0]);
    expect(low).toBeCloseTo(1.7);
    expect(high).toBeCloseTo(2.2);
  });
});

describe("finto pilastro in cartongesso", () => {
  it("è cavo: quattro pannelli sottili, nessun volume pieno", () => {
    let p = base();
    p = addPillar(p, p.floors[0].id, {
      kind: "drywall",
      position: { x: 5, y: 4 },
      rotation: Math.PI / 2,
      widthMm: 400,
      depthMm: 400,
      heightMm: 2400,
    });
    const casing = p.pillars![0];
    const panels = bodies(p, new Set([p.floors[0].id]), new Map()).filter(
      (body) => body.deviceId === casing.id,
    );
    expect(panels).toHaveLength(4);
    // Ogni pannello è largo 12,5 mm: metà spessore sotto il centimetro.
    expect(Math.min(...panels.map((body) => Math.min(...body.half)))).toBeLessThan(
      0.01,
    );
    // L'interno resta vuoto: nessun corpo ha il centro sul centro del pilastro.
    expect(
      panels.some(
        (body) => Math.hypot(body.center.x - 5, body.center.z - 4) < 0.05,
      ),
    ).toBe(false);
    // Rotazione a 90°: il pannello frontale finisce sul lato -X, il fianco su +Y.
    const offset = 0.2 - 0.0125 / 2;
    expect(
      panels.some(
        (body) =>
          Math.abs(body.center.x - (5 - offset)) < 1e-6 &&
          Math.abs(body.center.z - 4) < 1e-6,
      ),
    ).toBe(true);
    expect(
      panels.some(
        (body) =>
          Math.abs(body.center.x - 5) < 1e-6 &&
          Math.abs(body.center.z - (4 + offset)) < 1e-6,
      ),
    ).toBe(true);
  });

  it("rifiuta un finto pilastro più sottile dei due pannelli", () => {
    const p = base();
    expect(() =>
      addPillar(p, p.floors[0].id, {
        kind: "drywall",
        position: { x: 5, y: 4 },
        rotation: 0,
        widthMm: 400,
        depthMm: 20,
        heightMm: 2400,
      }),
    ).toThrow(/25 mm/);
  });

  it("conta una volta sola il pilastro strutturale contenuto", () => {
    let p = base();
    const area = p.rooms[0].netAreaM2;
    p = addPillar(p, p.floors[0].id, {
      kind: "drywall",
      position: { x: 5, y: 4 },
      rotation: 0,
      widthMm: 400,
      depthMm: 400,
      heightMm: 2400,
    });
    p = addPillar(p, p.floors[0].id, {
      position: { x: 5, y: 4 },
      rotation: 0,
      widthMm: 300,
      depthMm: 300,
      heightMm: 3000,
    });
    p = recomputeProject(p);
    // Rivestimento 400×400 = 0,16 m²; il pilastro 300×300 contenuto non si somma.
    expect(p.rooms[0].netAreaM2).toBeCloseTo(area - 0.16, 6);
    expect(
      validateProject(p).some((check) => check.code === "pillarOverlap"),
    ).toBe(false);
  });

  it("conta una volta sola il volume del pilastro contenuto", () => {
    const start = base();
    const casing = {
      kind: "drywall" as const,
      position: { x: 5, y: 4 },
      rotation: 0,
      widthMm: 400,
      depthMm: 400,
      heightMm: 2400,
    };
    const onlyCasing = recomputeProject(
      addPillar(start, start.floors[0].id, casing),
    );
    let both = addPillar(start, start.floors[0].id, casing);
    both = addPillar(both, both.floors[0].id, {
      position: { x: 5, y: 4 },
      rotation: 0,
      widthMm: 300,
      depthMm: 300,
      heightMm: 3000,
    });
    expect(recomputeProject(both).rooms[0].volumeM3).toBeCloseTo(
      onlyCasing.rooms[0].volumeM3,
      6,
    );
  });

  it("disegnato con lo strumento muro arriva alla quota del controsoffitto", () => {
    const start = base();
    const p = addPillarFromSegment(
      start,
      start.floors[0].id,
      "drywall",
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      200,
    );
    const casing = p.pillars![0];
    expect(casing.kind).toBe("drywall");
    expect(casing.heightMm).toBe(2400);
  });

  it("sotto una fascia si ferma alla quota della fascia", () => {
    const start = base();
    start.rooms[0].ceilingBands = [
      {
        id: "band",
        name: "Fascia",
        wallId: start.rooms[0].wallIds[0],
        offsetM: 0,
        lengthM: 10,
        depthM: 8,
        elevationM: 2.2,
      },
    ];
    const p = addPillarFromSegment(
      start,
      start.floors[0].id,
      "drywall",
      { x: 4, y: 4 },
      { x: 6, y: 4 },
      200,
    );
    expect(p.pillars![0].heightMm).toBe(2200);
  });
});

describe("falsa trave cava in cartongesso", () => {
  const segment = [{ x: 2, y: 4 }, { x: 8, y: 4 }] as const;

  it("disegnata col muro è una trave cava con span e sezione del segmento", () => {
    const start = base();
    const solid = addPillarFromSegment(
      start,
      start.floors[0].id,
      "beam",
      segment[0],
      segment[1],
      200,
    );
    const hollow = addPillarFromSegment(
      start,
      start.floors[0].id,
      "beamCasing",
      segment[0],
      segment[1],
      200,
    );
    const fake = hollow.pillars![0];
    expect(fake.kind).toBe("beam");
    expect(fake.hollow).toBe(true);
    expect(fake.widthMm).toBe(6000);
    expect(fake.depthMm).toBe(200);
    expect(fake.heightMm).toBe(300);
    // Stesso segmento della trave solida: stessa quota, stesso ingombro.
    expect(pillarSpanM(hollow, fake)).toEqual(
      pillarSpanM(solid, solid.pillars![0]),
    );
  });

  it("ha due pannelli: fianchi a tutta altezza, fondo aperto, centro libero", () => {
    const start = base();
    const p = addPillar(start, start.floors[0].id, {
      kind: "beam",
      hollow: true,
      position: { x: 5, y: 4 },
      rotation: 0,
      widthMm: 4000,
      depthMm: 300,
      heightMm: 300,
    });
    const beam = p.pillars![0];
    const [low, high] = pillarSpanM(p, beam);
    const panels = beamCasingPanels(beam, low, high);
    expect(panels).toHaveLength(2);
    // Il centro del cavo, a mezza altezza, non è coperto da nessun pannello.
    const mid = (low + high) / 2;
    expect(
      panels.some(
        (panel) =>
          Math.abs(panel.x) < 1e-9 &&
          Math.abs(panel.y) < 1e-9 &&
          (panel.lowM ?? low) <= mid &&
          (panel.highM ?? high) >= mid,
      ),
    ).toBe(false);
    // Nessun pannello orizzontale: il fondo è aperto.
    expect(panels.some((panel) => panel.depthM > 0.02)).toBe(false);
  });

  it("rifiuta sezioni o altezze sotto i 25 mm, accetta una trave normale", () => {
    const p = base();
    const input = {
      kind: "beam" as const,
      hollow: true,
      position: { x: 5, y: 4 },
      rotation: 0,
      widthMm: 4000,
      depthMm: 300,
      heightMm: 300,
    };
    expect(() => addPillar(p, p.floors[0].id, { ...input, depthMm: 20 })).toThrow(
      /25 mm/,
    );
    expect(() => addPillar(p, p.floors[0].id, { ...input, heightMm: 10 })).toThrow(
      /25 mm/,
    );
    expect(() => addPillar(p, p.floors[0].id, input)).not.toThrow();
  });

  it("non toglie area né volume, come la trave solida", () => {
    const plain = recomputeProject(base());
    const solidBase = base();
    const solid = recomputeProject(
      addPillarFromSegment(
        solidBase,
        solidBase.floors[0].id,
        "beam",
        segment[0],
        segment[1],
        200,
      ),
    );
    const hollowBase = base();
    const hollow = recomputeProject(
      addPillarFromSegment(
        hollowBase,
        hollowBase.floors[0].id,
        "beamCasing",
        segment[0],
        segment[1],
        200,
      ),
    );
    expect(hollow.rooms[0].netAreaM2).toBeCloseTo(plain.rooms[0].netAreaM2, 9);
    expect(hollow.rooms[0].volumeM3).toBeCloseTo(solid.rooms[0].volumeM3, 9);
    // La falsa trave non è un volume pieno: non incassa apparecchi.
    expect(beamRecessedIds(hollow, hollow.pillars![0])).toEqual([]);
  });

  it("disegnare la falsa trave a tratti tiene una sola catena e un solo TRV", () => {
    const start = base();
    const first = addPillarFromSegment(
      start,
      start.floors[0].id,
      "beamCasing",
      { x: 1, y: 1 },
      { x: 4, y: 1 },
      300,
      "catena-1",
    );
    const next = addPillarFromSegment(
      first,
      first.floors[0].id,
      "beamCasing",
      { x: 4, y: 1 },
      { x: 4, y: 4 },
      300,
      "catena-1",
    );
    expect(next.pillars!.map((p) => p.chainId)).toEqual(["catena-1", "catena-1"]);
    const codes = deviceCodes(next);
    expect(codes.get(next.pillars![0].id)).toBe(codes.get(next.pillars![1].id));
    expect(codes.get(next.pillars![0].id)).toBe("TRV1");
  });
});

describe("Numpad + / − sulla trave", () => {
  const add = (
    kind: "beam" | "beamCasing" | "pillar",
    sectionMm = 300,
  ) => {
    const start = base();
    return addPillarFromSegment(
      start,
      start.floors[0].id,
      kind,
      { x: 2, y: 4 },
      { x: 8, y: 4 },
      sectionMm,
    );
  };

  it("cresce e cala la sezione a passi, la lunghezza resta quella disegnata", () => {
    const start = add("beam");
    const id = start.pillars![0].id;
    const grown = growBeamSection(start, id, BEAM_SECTION_STEP_MM);
    expect(grown.pillars![0].depthMm).toBe(350);
    expect(grown.pillars![0].widthMm).toBe(6000);
    const shrunk = growBeamSection(
      growBeamSection(grown, id, -BEAM_SECTION_STEP_MM),
      id,
      -BEAM_SECTION_STEP_MM,
    );
    expect(shrunk.pillars![0].depthMm).toBe(250);
  });

  it("la falsa trave si ferma sopra i pannelli, non sotto i 25 mm", () => {
    let p = add("beamCasing");
    const id = p.pillars![0].id;
    for (let i = 0; i < 20; i++)
      p = growBeamSection(p, id, -BEAM_SECTION_STEP_MM);
    const beam = p.pillars![0];
    expect(beam.depthMm).toBe(30);
    expect(beamCasingTooThin(beam.depthMm, beam.heightMm)).toBe(false);
    // A 30 mm i due fianchi da 12,5 mm ci stanno ancora.
    const [low, high] = pillarSpanM(p, beam);
    expect(beamCasingPanels(beam, low, high)).toHaveLength(2);
    // Al minimo il tasto non cambia più nulla.
    expect(beamSectionChanges(beam, -BEAM_SECTION_STEP_MM)).toBe(false);
    expect(growBeamSection(p, id, -BEAM_SECTION_STEP_MM)).toBe(p);
  });

  it("cresce fino al limite dello schema e lì si ferma", () => {
    let p = add("beam");
    const id = p.pillars![0].id;
    for (let i = 0; i < 300; i++)
      p = growBeamSection(p, id, BEAM_SECTION_STEP_MM);
    expect(p.pillars![0].depthMm).toBe(10000);
    expect(beamSectionChanges(p.pillars![0], BEAM_SECTION_STEP_MM)).toBe(false);
    expect(growBeamSection(p, id, BEAM_SECTION_STEP_MM)).toBe(p);
  });

  it("sceglie solo le travi della selezione, non pilastri né stanze", () => {
    const beamProject = add("beam");
    const beam = beamProject.pillars![0];
    const withPillar = addPillar(beamProject, beamProject.floors[0].id, {
      position: { x: 2, y: 6 },
      rotation: 0,
      widthMm: 400,
      depthMm: 400,
      heightMm: 2700,
    });
    const pillar = withPillar.pillars![1];
    expect(selectedBeams(withPillar, [])).toEqual([]);
    expect(
      selectedBeams(withPillar, [
        { kind: "room", id: withPillar.rooms[0].id },
        { kind: "wall", id: withPillar.walls[0].id },
        { kind: "device", id: pillar.id },
      ]),
    ).toEqual([]);
    expect(
      selectedBeams(withPillar, [
        { kind: "device", id: beam.id },
        { kind: "device", id: pillar.id },
      ]),
    ).toEqual([beam]);
  });

  it("non tocca pilastri, elementi assenti o travi già al minimo", () => {
    const pillar = add("pillar");
    expect(growBeamSection(pillar, pillar.pillars![0].id, 50)).toBe(pillar);
    const beam = add("beam");
    expect(growBeamSection(beam, "assente", 50)).toBe(beam);
    const thin = growBeamSection(beam, beam.pillars![0].id, -10000);
    expect(growBeamSection(thin, thin.pillars![0].id, -50)).toBe(thin);
  });
});
