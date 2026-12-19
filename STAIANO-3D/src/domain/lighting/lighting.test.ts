import { describe, expect, it } from "vitest";
import {
  addRectangle,
  createProject,
  recomputeProject,
} from "@/domain/project";
import { pointInPolygon } from "@/domain/geometry/primitives";
import { parseProject } from "@/services/project/parse";
import {
  proposeRoomLighting,
  removeRoomLighting,
  roomLightingSummary,
  setRoomLightingSettings,
} from "./apply";
import { gridLayout } from "./layout";
import { planLumens, roomIndex, utilizationFactor } from "./lumen-method";

const square = (w: number, h: number) => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];

describe("metodo del flusso totale", () => {
  it("soggiorno 5×4 m, h 2,7 m, 150 lx: ~5120 lm (esempio di docs/ILLUMINOTECNICA.md)", () => {
    const plan = planLumens({
      areaM2: 20,
      perimeterM: 18,
      ceilingM: 2.7,
      targetLux: 150,
      fixtureLumens: 600,
    });
    expect(roomIndex(20, 18, 1.85)).toBeCloseTo(1.2, 1);
    expect(plan.utilization).toBeCloseTo(0.73, 2);
    expect(plan.requiredLumens).toBeGreaterThan(5000);
    expect(plan.requiredLumens).toBeLessThan(5250);
    // 5123 lm / 600 = 8,5: arrotondato per eccesso.
    expect(plan.count).toBe(9);
  });

  it("UF resta nei limiti della tabella agli estremi", () => {
    expect(utilizationFactor(0.1)).toBe(0.55);
    expect(utilizationFactor(50)).toBe(0.92);
  });

  it("rifiuta input non positivi", () => {
    expect(() =>
      planLumens({
        areaM2: 0,
        perimeterM: 10,
        ceilingM: 2.7,
        targetLux: 100,
        fixtureLumens: 600,
      }),
    ).toThrow();
  });
});

describe("griglia", () => {
  it("10 apparecchi in 5×4 m: tutti dentro, interasse ≤ massimo", () => {
    const polygon = square(5, 4);
    const points = gridLayout(polygon, 10, 2.3);
    expect(points.length).toBeGreaterThanOrEqual(10);
    expect(points.every((point) => pointInPolygon(point, polygon))).toBe(true);
    const xs = [...new Set(points.map((point) => point.x))].sort(
      (a, b) => a - b,
    );
    expect(xs[1] - xs[0]).toBeLessThanOrEqual(2.3);
  });

  it("locale a L: nessun punto nella rientranza", () => {
    const polygon = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 6 },
      { x: 0, y: 6 },
    ];
    const points = gridLayout(polygon, 8, 2.3);
    expect(points.every((point) => pointInPolygon(point, polygon))).toBe(true);
  });
});

describe("apparecchi nel progetto", () => {
  function fixture() {
    const project = createProject();
    return addRectangle(project, project.floors[0].id, {
      width: 5,
      length: 4,
      height: 2.7,
      name: "Soggiorno",
      origin: { x: 0, y: 0 },
    });
  }

  it("propone, raggiunge il target, sopravvive a salvataggio e rimozione", () => {
    let project = fixture();
    const room = project.rooms[0];
    project = proposeRoomLighting(project, room.id);
    const summary = roomLightingSummary(project, project.rooms[0]);
    expect(summary.settings.targetLux).toBe(150);
    expect(summary.count).toBeGreaterThanOrEqual(summary.plan.count);
    expect(summary.meetsTarget).toBe(true);
    const reloaded = parseProject(JSON.parse(JSON.stringify(project)));
    expect(reloaded.lightingFixtures).toHaveLength(summary.count);
    expect(removeRoomLighting(project, room.id).lightingFixtures).toHaveLength(
      0,
    );
  });

  it("fascio stretto e flusso alto: il punto per punto raggiunge il target con meno apparecchi del metodo del flusso", () => {
    let project = fixture();
    const roomId = project.rooms[0].id;
    project = setRoomLightingSettings(project, roomId, {
      fixtureLumens: 1425,
      fixtureWatts: 10,
      fixtureBeamDeg: 45,
    });
    project = proposeRoomLighting(project, roomId);
    const summary = roomLightingSummary(project, project.rooms[0]);
    expect(summary.meetsTarget).toBe(true);
    expect(summary.field!.meanLux).toBeGreaterThanOrEqual(150);
    expect(summary.field!.uniformity).toBeGreaterThan(0.4);
    expect(summary.count).toBeLessThanOrEqual(6);
  });

  it("rigenerare sostituisce, non accumula", () => {
    let project = fixture();
    const roomId = project.rooms[0].id;
    project = proposeRoomLighting(project, roomId);
    const first = project.lightingFixtures!.length;
    project = setRoomLightingSettings(project, roomId, { targetLux: 300 });
    project = proposeRoomLighting(project, roomId);
    expect(project.lightingFixtures!.length).toBeGreaterThan(first);
    expect(
      new Set(project.lightingFixtures!.map((item) => item.roomId)).size,
    ).toBe(1);
  });

  it("recompute scarta gli apparecchi di stanze sparite", () => {
    const base = fixture();
    let project = proposeRoomLighting(base, base.rooms[0].id);
    project = {
      ...project,
      lightingFixtures: project.lightingFixtures!.map((item) => ({
        ...item,
        roomId: "inesistente",
      })),
    };
    expect(recomputeProject(project).lightingFixtures).toHaveLength(0);
  });
});
