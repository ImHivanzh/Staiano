import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { projectSchema } from "@/schemas/project";
import { vrvCatalog } from "@/domain/catalogs/vrv";
import { applyVrvSystem } from "./vrv-apply";
import { sizeVrvSystems } from "./vrv-size";
import { validateVrvSystem } from "./vrv-validate";
import { refreshVrvBindings } from "./vrv-refresh";
import { encodeProject, decodeProject } from "@/services/project/format";
import { refrigerantRoute } from "./outdoor";
import { moveHvacOutdoorUnit } from "./outdoor";
import { outdoorUnitValid } from "@/domain/hydronic/placement";

function fixture() {
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, {
    width: 4.2,
    length: 3.8,
    height: 2.7,
    name: "Camera1",
  });
  p = addRectangle(p, p.floors[0].id, {
    width: 4,
    length: 3.5,
    height: 2.7,
    name: "Camera2",
  });
  return p;
}

describe("VRV/VRF con dati ufficiali Daikin", () => {
  it("segnala l'unità esterna non posizionata se il piano non è tutto chiuso", () => {
    let p = fixture();
    p = {
      ...p,
      rooms: p.rooms.map((room, i) =>
        i === 1 ? { ...room, geometryStatus: "unresolved" as const } : room,
      ),
    };
    p = applyVrvSystem(p, [p.rooms[0].id], null);
    const system = p.hvacSystems[0];
    expect(system.outdoorUnit).toBeNull();
    expect(validateVrvSystem(p, system)).toContainEqual(
      expect.objectContaining({ code: "vrv-outdoor-unit", status: "warning" }),
    );
  });
  it("aggiorna l’ingombro al cambio modello conservando identità, posa e distanza dal terreno", () => {
    let p = fixture();
    const ids = p.rooms.map((room) => room.id);
    const solutions = sizeVrvSystems(p, ids, vrvCatalog);
    const first = solutions[0],
      next = solutions.find(
        (s) => s.outdoor.widthMm !== first.outdoor.widthMm,
      )!;
    p = applyVrvSystem(p, ids, null, first.outdoor.id);
    const system = p.hvacSystems[0],
      saved = structuredClone(system.outdoorUnit!);
    p = moveHvacOutdoorUnit(p, saved.id, {
      elevationM: saved.elevationM + 0.5,
    });
    p = applyVrvSystem(p, ids, system.id, next.outdoor.id);
    expect(p.hvacSystems[0].outdoorUnit).toMatchObject({
      id: saved.id,
      position: saved.position,
      rotation: saved.rotation,
      widthMm: next.outdoor.widthMm,
      heightMm: next.outdoor.heightMm,
      depthMm: next.outdoor.depthMm,
      elevationM: 0.5 + next.outdoor.heightMm / 2000,
    });
    expect(projectSchema.safeParse(p).success).toBe(true);
  });
  it("sposta nel posto libero più vicino l'unità esterna che col nuovo modello non entra più", () => {
    let p = fixture();
    const ids = p.rooms.map((room) => room.id),
      solutions = sizeVrvSystems(p, ids, vrvCatalog);
    const small = solutions.find((s) => s.outdoor.model === "RXYSCQ4TV1")!;
    const large = solutions.find((s) => s.outdoor.model === "RXYSQ4TV9")!;
    p = applyVrvSystem(p, ids, null, small.outdoor.id);
    const system = p.hvacSystems[0],
      unit = system.outdoorUnit!;
    // Il pilastro cade fuori dall'ingombro della piccola e dentro quello della
    // grande: le due profondità pubblicate sono l'unica differenza utile.
    const blockOffsetM =
      (large.outdoor.depthMm - small.outdoor.depthMm) / 2000 + 0.05;
    p.pillars = [
      {
        id: crypto.randomUUID(),
        floorId: unit.floorId,
        position: { x: unit.position.x, y: unit.position.y + blockOffsetM },
        rotation: 0,
        widthMm: 100,
        depthMm: 100,
        heightMm: 3000,
        locked: false,
      },
    ];
    const moved = applyVrvSystem(p, ids, system.id, large.outdoor.id)
      .hvacSystems[0].outdoorUnit!;
    expect(moved).toMatchObject({
      id: unit.id,
      rotation: unit.rotation,
      widthMm: large.outdoor.widthMm,
    });
    expect(moved.position).not.toEqual(unit.position);
    // Vicino, non rimandato alla posa automatica.
    expect(
      Math.hypot(
        moved.position.x - unit.position.x,
        moved.position.y - unit.position.y,
      ),
    ).toBeLessThanOrEqual(3);
    expect(outdoorUnitValid(p, moved, unit.id)).toBe(true);
    // Bloccata resta dov'è: il cambio viene rifiutato senza toccare il progetto.
    p.hvacSystems[0].outdoorUnit!.locked = true;
    const saved = structuredClone(p);
    expect(() => applyVrvSystem(p, ids, system.id, large.outdoor.id)).toThrow(
      /bloccata/,
    );
    expect(p).toEqual(saved);
  });
  it("salva l'unità esterna del sistema e i tubi verso le interne", () => {
    let p = fixture();
    p = applyVrvSystem(
      p,
      p.rooms.map((room) => room.id),
      null,
    );
    const system = p.hvacSystems[0],
      outdoor = system.outdoorUnit;
    expect(outdoor).not.toBeNull();
    expect(outdoor!.widthMm).toBeGreaterThan(0);
    for (const indoor of system.indoorUnits)
      expect(
        refrigerantRoute(p, system, indoor.id).length,
      ).toBeGreaterThanOrEqual(2);
  });
  it("seleziona una unità interna pubblicata per ambiente e un'esterna entro il rapporto di connessione", () => {
    const p = fixture(),
      roomIds = p.rooms.map((room) => room.id),
      solutions = sizeVrvSystems(p, roomIds, vrvCatalog);
    expect(solutions.length).toBeGreaterThan(0);
    const solution = solutions[0];
    expect(solution.assignments).toHaveLength(2);
    expect(
      solution.assignments.every(
        (assignment) =>
          assignment.indoor.nominalCoolingW >=
            p.rooms.find((room) => room.id === assignment.roomId)!
              .designLoadW &&
          assignment.indoor.nominalHeatingW >=
            p.rooms.find((room) => room.id === assignment.roomId)!.designLoadW,
      ),
    ).toBe(true);
    expect(solution.connectionRatio).toBeGreaterThanOrEqual(
      solution.outdoor.minConnectionRatio,
    );
    expect(solution.connectionRatio).toBeLessThanOrEqual(
      solution.outdoor.maxConnectionRatio,
    );
    expect(solution.outdoor.coolingW).toBeGreaterThanOrEqual(
      solution.requiredW,
    );
  });
  it("salva e ricarica un sistema VRV con ID e posa invariati", () => {
    let p = fixture();
    p = applyVrvSystem(
      p,
      p.rooms.map((room) => room.id),
      null,
    );
    expect(p.hvacSystems[0].type).toBe("vrv");
    expect(p.hvacSystems[0].indoorUnits).toHaveLength(2);
    expect(p.rooms.every((room) => room.systemType === "vrv")).toBe(true);
    expect(projectSchema.safeParse(p).success).toBe(true);
    expect(
      validateVrvSystem(p, p.hvacSystems[0]).filter(
        (check) => check.status === "invalid",
      ),
    ).toEqual([]);
    const restored = decodeProject(encodeProject(p));
    expect(restored.hvacSystems[0].indoorUnits.map((unit) => unit.id)).toEqual(
      p.hvacSystems[0].indoorUnits.map((unit) => unit.id),
    );
    expect(restored.hvacSystems[0].catalogVersion).toBe(
      p.hvacSystems[0].catalogVersion,
    );
    expect(
      validateVrvSystem(restored, restored.hvacSystems[0]).filter(
        (check) => check.status === "invalid",
      ),
    ).toEqual([]);
  });
  it("invalida la verifica quando la scala non è più verificata, senza perdere le unità", () => {
    let p = fixture();
    p = applyVrvSystem(
      p,
      p.rooms.map((room) => room.id),
      null,
    );
    const saved = structuredClone(p.hvacSystems[0]);
    p.floors[0].scaleVerified = false;
    const refreshed = refreshVrvBindings(p);
    expect(refreshed.hvacSystems[0].compatibilityStatus).toBe("invalid");
    expect(refreshed.hvacSystems[0].indoorUnits).toEqual(saved.indoorUnits);
  });
  it("non inventa soluzioni quando nessuna unità interna copre il carico", () => {
    const p = fixture();
    p.rooms[0].designLoadW = 20000;
    expect(
      sizeVrvSystems(
        p,
        p.rooms.map((room) => room.id),
        vrvCatalog,
      ),
    ).toEqual([]);
    expect(() =>
      applyVrvSystem(
        p,
        p.rooms.map((room) => room.id),
        null,
      ),
    ).toThrow();
  });
});
