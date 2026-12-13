import { describe, expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import {
  addTerminalPlenum,
  plenumConnectionSide,
  syncAttachedPlenums,
} from "@/domain/ducted/attached-plenums";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { ductRoute } from "@/domain/ducted/routes";
import { flexibleDuctCurve } from "@/domain/ducted/flexible-curve";
import { addRectangle } from "@/domain/project";
import { validateProject } from "@/domain/validation";
import type { Project } from "@/schemas/project";
import { addTerminalCasing } from "./terminal-casing";
import {
  beamCasingPanels,
  casingPanels,
  pillarFootprint,
  pillarSpanM,
} from "./pillars";
import { bounds, pointInPolygon } from "./primitives";
import { movePlacedDevice } from "./move-device";

/** EGA6 1000×300 a parete sud, alta, macchina canalizzata in pianta. */
function ega6WallFixture(withPlenum = false) {
  let p = guidedProjectFixture();
  p = {
    ...p,
    rooms: p.rooms.map((room) => ({
      ...room,
      heightM: 3.5,
      ceilingHeightM: 2.5,
    })),
  };
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
    x: 2,
    y: 2,
  });
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EGA6")!
    .variants.find((v) => v.widthMm === 1000 && v.heightMm === 300)!;
  p = addOperatorTerminal(p, {
    familyCode: "EGA6",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "return"),
    ),
    roomId: p.rooms[0].id,
    systemId: p.hvacSystems[0].id,
    use: "return",
    mounting: "wall",
    wallLevel: "high",
    lengthMm: 1000,
  });
  const terminalId = p.airTerminals.at(-1)!.id;
  // Centro della parete sud (span x 0,15–8,15): la cassa non è clampata.
  p = movePlacedDevice(
    p,
    terminalId,
    { x: 4, y: 0.2 },
    {
      enabled: true,
      grid: false,
      stepM: 0.1,
      toleranceM: 0.12,
      orthogonal: false,
      angle45: false,
      parallel: false,
    },
  );
  if (withPlenum) p = addTerminalPlenum(p, terminalId);
  return { project: p, terminalId };
}

const plenumOf = (p: Project, terminalId: string) =>
  p.plenums.find((pl) => pl.attachmentId === terminalId)!;
const terminalOf = (p: Project, terminalId: string) =>
  p.airTerminals.find((t) => t.id === terminalId)!;

describe("finto pilastro da bocchetta", () => {
  it("EGA6 1000×300: cassa 1150×460 alta 2500, bocchetta sulla faccia, plenum upper allungato dal fit", () => {
    const { project: p, terminalId } = ega6WallFixture();
    const before = structuredClone(p);
    const terminalBefore = terminalOf(p, terminalId);
    expect(p.plenums).toHaveLength(0);

    const result = addTerminalCasing(p, terminalId);
    // Numeri della formula: spec UPPER EGA6 1000×300 = corpo 1000×300×200,
    // stacchi Ø248 (raggio esterno isolato 124+25=149 mm). Fit richiesto =
    // 2×((20+12,5)+149+20) = 403 mm > 200 di scheda. Sporgenza =
    // ceil10(403+20+12,5+15) = 460 mm. Larghezza = max(1000,1000)+2×75 = 1150.
    expect(result).toMatchObject({
      variant: "casing",
      widthMm: 1150,
      protrusionMm: 460,
      heightMm: 2500,
      fitDepthMm: 403,
    });
    expect(result.notice).toContain("1150 × 460");
    expect(result.notice).toContain("non più di catalogo");
    // Input intatto (funzione pura).
    expect(p).toEqual(before);

    const next = result.project;
    const casing = next.pillars!.find((c) => c.id === result.casingId)!;
    expect(casing.kind).toBe("drywall");
    expect(casing.heightMm).toBe(2500);
    expect(casing.profile).toHaveLength(4);
    const box = bounds(pillarFootprint(casing));
    expect(box.maxX - box.minX).toBeCloseTo(1.15, 6);
    expect(box.maxY - box.minY).toBeCloseTo(0.46, 6);
    // Lato sul filo interno del muro sud (y=0,15), fronte a y=0,61.
    expect(box.minY).toBeCloseTo(0.15, 6);
    expect(box.maxY).toBeCloseTo(0.61, 6);
    // Schiena sul muro: nessun pannello su quel lato.
    expect(casingPanels(casing, next.walls)).toHaveLength(3);

    const terminal = terminalOf(next, terminalId);
    expect(terminal.wallId).toBeNull();
    expect(terminal.rotation).toBe(terminalBefore.rotation);
    expect(terminal.elevationM).toBe(terminalBefore.elevationM);
    // Centro sulla faccia frontale: filo interno 0,15 + sporgenza 0,46 +
    // profondità bocchetta 0 + gap snap 0,02 lungo la normale.
    expect(terminal.position.x).toBeCloseTo(4, 6);
    expect(terminal.position.y).toBeCloseTo(0.63, 6);
    expect(pointInPolygon(terminal.position, pillarFootprint(casing))).toBe(
      false,
    );

    const plenum = plenumOf(next, terminalId);
    expect(plenum.connectionPosition).toBe("upper");
    expect(plenum.portDiameterMm).toBe(248);
    expect(plenum.catalogueBody).toBe(false);
    // Fit: 403 arrotondato giù a passi di 5 dal fit esistente = 400.
    expect(plenum.depthMm).toBe(400);
    expect(pointInPolygon(plenum.position, pillarFootprint(casing))).toBe(true);
    expect(plenumConnectionSide(next, plenum)).toBe("top");

    // Un secondo click sulla stessa bocchetta non crea una seconda cassa.
    expect(() => addTerminalCasing(next, terminalId)).toThrow(/parete/);
  });

  it("con plenum esistente: impone upper, sync stabile, nessuna issue plenumDimensions", () => {
    const { project: p, terminalId } = ega6WallFixture(true);
    const result = addTerminalCasing(p, terminalId);
    const synced = syncAttachedPlenums(result.project);
    const plenum = plenumOf(synced, terminalId);
    expect(plenum.connectionPosition).toBe("upper");
    expect(plenum.depthMm).toBeGreaterThanOrEqual(400);
    expect(plenum.depthMm).toBe(400);
    expect(
      validateProject(synced).filter(
        (check) =>
          check.code === "plenumDimensions" && check.entityId === plenum.id,
      ),
    ).toEqual([]);
    // Idempotente: un altro sync non rimette il corpo a scheda.
    expect(plenumOf(syncAttachedPlenums(synced), terminalId).depthMm).toBe(400);
  });

  it("rotte: senza cassa i flessibili upper sono vuoti, col tool scendono nel cavedio", () => {
    const { project: p, terminalId } = ega6WallFixture(true);
    // Senza tool il plenum laterale sta dentro il muro pieno (y<0,15): la
    // rotta verso la macchina è vuota, discriminante del tool.
    const before = structuredClone(p);
    const beforeDucts = (p.ducts ?? []).filter(
      (d) => d.terminalId === terminalId,
    );
    expect(beforeDucts.length).toBeGreaterThan(0);
    for (const duct of beforeDucts) expect(ductRoute(p, duct)).toHaveLength(0);

    const result = addTerminalCasing(p, terminalId);
    const next = result.project;
    expect(p).toEqual(before);
    const afterDucts = (next.ducts ?? []).filter(
      (d) => d.terminalId === terminalId,
    );
    expect(afterDucts).toHaveLength(beforeDucts.length);
    for (const duct of afterDucts) {
      const route = ductRoute(next, duct);
      expect(route.length).toBeGreaterThan(0);
      expect(flexibleDuctCurve(route, duct.diameterMm!)).not.toBeNull();
    }
    expect(
      validateProject(next).filter(
        (check) =>
          check.code === "ductConnection" &&
          afterDucts.some((d) => d.id === check.entityId),
      ),
    ).toEqual([]);
  });

  it("variante beam EGA6: falsa trave cava 1150×460 alta 460, faccia coperta, plenum allungato dal fit", () => {
    const { project: p, terminalId } = ega6WallFixture();
    const terminalBefore = terminalOf(p, terminalId);

    const result = addTerminalCasing(p, terminalId, "beam");
    // Altezza: soffitto 2500 − (bordo inferiore 2050 − 10 mm) = 460 mm.
    expect(result).toMatchObject({
      variant: "beam",
      widthMm: 1150,
      protrusionMm: 460,
      heightMm: 460,
      fitDepthMm: 403,
    });
    expect(result.notice).toContain("Falsa trave creata: 1150 × 460");

    const next = result.project;
    const beam = next.pillars!.find((c) => c.id === result.casingId)!;
    expect(beam.kind).toBe("beam");
    expect(beam.hollow).toBe(true);
    expect(beam.heightMm).toBe(460);
    expect(beam.profile).toBeUndefined();
    const box = bounds(pillarFootprint(beam));
    expect(box.maxX - box.minX).toBeCloseTo(1.15, 6);
    expect(box.maxY - box.minY).toBeCloseTo(0.46, 6);
    expect(box.minY).toBeCloseTo(0.15, 6);
    expect(box.maxY).toBeCloseTo(0.61, 6);
    expect(beam.position.x).toBeCloseTo(4, 6);
    expect(beam.position.y).toBeCloseTo(0.38, 6);
    // La fascia copre la faccia: bordo inferiore della trave sotto la bocchetta.
    const [low, high] = pillarSpanM(next, beam);
    expect(high).toBeCloseTo(2.5, 6);
    expect(low).toBeLessThanOrEqual(2.05);
    expect(beamCasingPanels(beam, low, high)).toHaveLength(2);

    const terminal = terminalOf(next, terminalId);
    expect(terminal.wallId).toBeNull();
    expect(terminal.elevationM).toBe(terminalBefore.elevationM);
    expect(terminal.position.x).toBeCloseTo(4, 6);
    expect(terminal.position.y).toBeCloseTo(0.63, 6);
    expect(pointInPolygon(terminal.position, pillarFootprint(beam))).toBe(
      false,
    );

    const plenum = plenumOf(next, terminalId);
    expect(plenum.connectionPosition).toBe("upper");
    expect(plenum.catalogueBody).toBe(false);
    expect(plenum.depthMm).toBe(400);
    expect(pointInPolygon(plenum.position, pillarFootprint(beam))).toBe(true);
    // Un secondo click sulla stessa bocchetta non crea una seconda trave.
    expect(() => addTerminalCasing(next, terminalId, "beam")).toThrow(
      /parete/,
    );
  });

  it("variante beam: rotte ok come nel finto pilastro", () => {
    const { project: p, terminalId } = ega6WallFixture(true);
    const beforeDucts = (p.ducts ?? []).filter(
      (d) => d.terminalId === terminalId,
    );
    expect(beforeDucts.length).toBeGreaterThan(0);
    for (const duct of beforeDucts) expect(ductRoute(p, duct)).toHaveLength(0);

    const next = addTerminalCasing(p, terminalId, "beam").project;
    const afterDucts = (next.ducts ?? []).filter(
      (d) => d.terminalId === terminalId,
    );
    expect(afterDucts).toHaveLength(beforeDucts.length);
    for (const duct of afterDucts) {
      const route = ductRoute(next, duct);
      expect(route.length).toBeGreaterThan(0);
      expect(flexibleDuctCurve(route, duct.diameterMm!)).not.toBeNull();
    }
    expect(
      validateProject(next).filter(
        (check) =>
          check.code === "ductConnection" &&
          afterDucts.some((d) => d.id === check.entityId),
      ),
    ).toEqual([]);
  });

  it("beam rifiuta la bocchetta bassa (soglia wallLevelOf: bordo sotto 1 m)", () => {
    const { project: base, terminalId } = ega6WallFixture();
    const p = {
      ...base,
      airTerminals: base.airTerminals.map((t) =>
        t.id === terminalId ? { ...t, elevationM: 0.35 } : t,
      ),
    };
    expect(() => addTerminalCasing(p, terminalId, "beam")).toThrow(/in basso/);
    // La stessa bocchetta col finto pilastro si crea.
    expect(addTerminalCasing(p, terminalId).variant).toBe("casing");
  });

  it("rifiuti espliciti e progetto immutato: soffitto, bozza, bloccati, verticale, span corto", () => {
    const cases: {
      name: string;
      mutate: (p: Project, terminalId: string) => Project;
      error: RegExp;
    }[] = [
      {
        name: "soffitto",
        mutate: (p, terminalId) => ({
          ...p,
          airTerminals: p.airTerminals.map((t) =>
            t.id === terminalId ? { ...t, mounting: "ceiling" as const } : t,
          ),
        }),
        error: /soffitto/,
      },
      {
        name: "bloccata",
        mutate: (p, terminalId) => ({
          ...p,
          airTerminals: p.airTerminals.map((t) =>
            t.id === terminalId ? { ...t, locked: true } : t,
          ),
        }),
        error: /bloccata/,
      },
      {
        name: "verticale",
        mutate: (p, terminalId) => ({
          ...p,
          airTerminals: p.airTerminals.map((t) =>
            t.id === terminalId ? { ...t, wallVertical: true } : t,
          ),
        }),
        error: /verticale/,
      },
      {
        name: "plenum bloccato",
        mutate: (p, terminalId) => {
          const withPlenum = addTerminalPlenum(p, terminalId);
          return {
            ...withPlenum,
            plenums: withPlenum.plenums.map((pl) =>
              pl.attachmentId === terminalId ? { ...pl, locked: true } : pl,
            ),
          };
        },
        error: /Plenum bloccato/,
      },
      {
        name: "span troppo corto",
        mutate: (p, terminalId) => {
          const small = addRectangle(p, p.floors[0].id, {
            width: 1.1,
            length: 3,
            height: 3,
            name: "Stanzino",
            origin: { x: 10, y: 0 },
          });
          const smallRoom = small.rooms.at(-1)!;
          const southWall = small.walls.find(
            (w) => w.id === smallRoom.wallIds[0],
          )!;
          return {
            ...small,
            airTerminals: small.airTerminals.map((t) =>
              t.id === terminalId
                ? {
                    ...t,
                    roomId: smallRoom.id,
                    wallId: southWall.id,
                    position: { x: 10.55, y: 0.17 },
                    rotation: 0,
                  }
                : t,
            ),
          };
        },
        error: /troppo corta/,
      },
    ];
    for (const c of cases) {
      const { project: base, terminalId } = ega6WallFixture();
      const p = c.mutate(base, terminalId);
      const snapshot = structuredClone(p);
      expect(() => addTerminalCasing(p, terminalId), c.name).toThrow(c.error);
      // Gli stessi rifiuti valgono invariati per la variante trave.
      expect(
        () => addTerminalCasing(p, terminalId, "beam"),
        `${c.name} (beam)`,
      ).toThrow(c.error);
      expect(p, c.name).toEqual(snapshot);
    }
    // Bozza / id inesistente: nessun terminale in pianta con quell'id.
    const { project: p } = ega6WallFixture();
    const snapshot = structuredClone(p);
    expect(() => addTerminalCasing(p, "bozza-inesistente")).toThrow(
      /non configurata/,
    );
    expect(p).toEqual(snapshot);
  });
});
