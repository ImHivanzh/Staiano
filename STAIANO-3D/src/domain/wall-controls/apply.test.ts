import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { createInstallation } from "@/domain/installations";
import { applyDuctedSystem } from "@/domain/ducted/apply";
import {
  addWallControl,
  removeWallControl,
  toggleWallControl,
  updateWallControl,
} from "./apply";
import {
  assignInstallationScenario,
  createScenario,
  deleteScenario,
  scenarioProject,
} from "@/domain/scenarios";
import { removeInstallation } from "@/domain/installations";
import { validateProject } from "@/domain/validation";
import { parseProject } from "@/services/project/parse";
import { movePlacedDevice } from "@/domain/geometry/move-device";
import { rotateDevice90 } from "@/domain/geometry/rotate-device";
import { distance, projection } from "@/domain/geometry/primitives";
import { projectSchema, CURRENT_SCHEMA_VERSION } from "@/schemas/project";
import type { Project } from "@/schemas/project";

function fixture(): Project {
  let project = createProject();
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    name: "Camera",
    origin: { x: 0, y: 0 },
  });
  project = addRectangle(project, project.floors[0].id, {
    width: 6,
    length: 5,
    height: 2.7,
    name: "Soggiorno",
    origin: { x: 8, y: 0 },
  });
  project = createInstallation(project, "ducted", project.rooms[0].id);
  const installationId = project.installations.at(-1)!.id;
  project = {
    ...project,
    installations: project.installations.map((item) =>
      item.id === installationId
        ? { ...item, roomIds: project.rooms.map((r) => r.id) }
        : item,
    ),
  };
  return project;
}

describe("comando a parete", () => {
  it("addWallControl: stanza più carica, quota 1,4 m, muro impostato", () => {
    const project = fixture();
    const installationId = project.installations[0].id;
    const next = addWallControl(project, installationId);
    expect(next.wallControls).toHaveLength(1);
    const control = next.wallControls[0];
    const heaviest = [...project.rooms].sort(
      (a, b) => b.designLoadW - a.designLoadW,
    )[0];
    expect(control.roomId).toBe(heaviest.id);
    expect(control.elevationM).toBe(1.4);
    expect(control.wallId).not.toBeNull();
    expect(control.on).toBe(true);
    expect(control.mode).toBe("auto");
    expect(control.setpointC).toBe(21);
    expect(() => projectSchema.parse(next)).not.toThrow();
  });

  it("addWallControl evita la finestra al centro del muro più lungo", () => {
    const base = fixture();
    const heaviest = [...base.rooms].sort(
      (a, b) => b.designLoadW - a.designLoadW,
    )[0];
    // Finestra centrata su ogni muro della stanza più carica: qualunque
    // muro scelga, il centro span è occupato.
    const openings = heaviest.wallIds.map((wallId) => {
      const wall = base.walls.find((w) => w.id === wallId)!;
      const length = Math.hypot(
        wall.end.x - wall.start.x,
        wall.end.y - wall.start.y,
      );
      return {
        id: crypto.randomUUID(),
        wallId,
        floorId: wall.floorId,
        offsetM: length / 2 - 0.75,
        widthM: 1.5,
        heightM: 1.5,
        type: "window" as const,
        sillHeightM: 0.9,
      };
    });
    const project = { ...base, openings };
    const next = addWallControl(project, base.installations[0].id);
    const control = next.wallControls[0];
    expect(control.roomId).toBe(heaviest.id);
    expect(control.wallId).not.toBeNull();
    const wall = next.walls.find((w) => w.id === control.wallId)!;
    const along = distance(
      wall.start,
      projection(control.position, wall.start, wall.end),
    );
    for (const opening of next.openings.filter(
      (o) => o.wallId === wall.id && o.type === "window",
    ))
      expect(
        along + control.widthMm / 2000 <= opening.offsetM ||
          along - control.widthMm / 2000 >=
            opening.offsetM + opening.widthM,
      ).toBe(true);
    expect(() => projectSchema.parse(next)).not.toThrow();
  });

  it("addWallControl: nessuna stanza valida → errore chiaro", () => {
    let project = fixture();
    const installationId = project.installations[0].id;
    project = {
      ...project,
      rooms: project.rooms.map((r) => ({
        ...r,
        geometryStatus: "unresolved" as const,
      })),
    };
    expect(() => addWallControl(project, installationId)).toThrow(
      /Nessuna stanza valida/,
    );
    expect(() => addWallControl(project, "inesistente")).toThrow(
      /Impianto inesistente/,
    );
  });

  it("updateWallControl: modo/setpoint/sistema valido; sistema di altro impianto rifiutato", () => {
    let project = fixture();
    const installationId = project.installations[0].id;
    project = applyDuctedSystem(
      project,
      project.rooms.map((r) => r.id),
      "Daikin",
      null,
      null,
      installationId,
    );
    const ownSystemId = project.hvacSystems[0].id;
    project = createInstallation(project, "ducted", project.rooms[0].id);
    const otherInstallationId = project.installations.at(-1)!.id;
    project = applyDuctedSystem(
      project,
      [project.rooms[0].id],
      "Daikin",
      null,
      null,
      otherInstallationId,
    );
    const otherSystemId = project.hvacSystems.at(-1)!.id;

    project = addWallControl(project, installationId);
    const controlId = project.wallControls.at(-1)!.id;
    const updated = updateWallControl(project, controlId, {
      mode: "heat",
      setpointC: 22.5,
      systemId: ownSystemId,
      name: "Soggiorno",
    });
    expect(updated.wallControls[0]).toMatchObject({
      mode: "heat",
      setpointC: 22.5,
      systemId: ownSystemId,
      name: "Soggiorno",
    });
    expect(() =>
      updateWallControl(project, controlId, { systemId: otherSystemId }),
    ).toThrow(/non appartiene/);
    expect(() =>
      updateWallControl(project, controlId, { setpointC: 45 }),
    ).toThrow(/Setpoint fuori intervallo/);
  });

  it("updateWallControl: cambio impianto rifiutato se la stanza non è servita dal nuovo", () => {
    let project = fixture();
    const firstInstallation = project.installations[0].id;
    project = addWallControl(project, firstInstallation);
    const controlId = project.wallControls[0].id;
    const controlRoom = project.wallControls[0].roomId;
    // Nuovo impianto su un'altra stanza (non servita dal comando).
    const otherRoom = project.rooms.find((r) => r.id !== controlRoom)!;
    project = createInstallation(project, "ducted", otherRoom.id);
    const otherInstallation = project.installations.at(-1)!.id;
    expect(() =>
      updateWallControl(project, controlId, {
        installationId: otherInstallation,
      }),
    ).toThrow(/stanza non servita dal nuovo impianto/);
    // Stesso impianto: nessun problema.
    expect(() =>
      updateWallControl(project, controlId, { setpointC: 20 }),
    ).not.toThrow();
  });

  it("toggleWallControl inverte on; removeWallControl elimina", () => {
    const base = fixture();
    let project = addWallControl(base, base.installations[0].id);
    const id = project.wallControls[0].id;
    project = toggleWallControl(project, id);
    expect(project.wallControls[0].on).toBe(false);
    project = toggleWallControl(project, id);
    expect(project.wallControls[0].on).toBe(true);
    project = removeWallControl(project, id);
    expect(project.wallControls).toHaveLength(0);
  });

  it("movePlacedDevice sposta il comando su un'altra parete della stanza", () => {
    const base = fixture();
    let project = addWallControl(base, base.installations[0].id);
    const control = project.wallControls[0];
    const room = project.rooms.find((r) => r.id === control.roomId)!;
    const target = {
      x: room.centroid.x,
      y: Math.max(...room.polygon.map((p) => p.y)) - 0.3,
    };
    project = movePlacedDevice(project, control.id, target);
    const moved = project.wallControls[0];
    expect(moved.position).not.toEqual(control.position);
    expect(moved.roomId).toBe(room.id);
    expect(moved.wallId).not.toBeNull();
    expect(moved.elevationM).toBe(1.4);
  });

  it("rotateDevice90 riposa il comando sul muro (mai perpendicolare nel muro)", () => {
    const base = fixture();
    let project = addWallControl(base, base.installations[0].id);
    const before = project.wallControls[0];
    project = rotateDevice90(project, before.id);
    const after = project.wallControls[0];
    expect(after.wallId).not.toBeNull();
    expect(after.roomId).toBe(before.roomId);
    expect(after.elevationM).toBe(before.elevationM);
    const delta =
      Math.abs(after.rotation - before.rotation) % Math.PI;
    expect(Math.min(delta, Math.PI - delta)).toBeLessThan(1e-6);
  });

  it("filtro scenari: comando di un'altra alternativa sparisce", () => {
    let project = fixture();
    const installationId = project.installations[0].id;
    project = addWallControl(project, installationId);
    project = createScenario(project, "Alternativa 2");
    const [first, second] = project.scenarios;
    // Impianto condiviso (null esplicito): conta solo lo scenarioId del comando.
    project = {
      ...project,
      installations: project.installations.map((item) => ({
        ...item,
        scenarioId: null as null,
        scenarioExclusions: undefined,
      })),
      wallControls: project.wallControls.map((c) => ({
        ...c,
        scenarioId: first.id,
      })),
    };
    expect(scenarioProject(project, second.id).wallControls).toHaveLength(0);
    expect(scenarioProject(project, first.id).wallControls).toHaveLength(1);
  });

  it("validation: sistema specifico inesistente è un warning", () => {
    const base = fixture();
    let project = addWallControl(base, base.installations[0].id);
    const control = project.wallControls[0];
    project = {
      ...project,
      wallControls: [{ ...control, systemId: crypto.randomUUID() }],
    };
    const checks = validateProject(project).filter(
      (c) => c.code === "wallControl",
    );
    expect(checks).toHaveLength(1);
    expect(checks[0].status).toBe("warning");
    expect(checks[0].message).toContain("non esiste più");
  });

  it("migrazione v15→v16: wallControls [] e versione corrente", () => {
    const raw = JSON.parse(JSON.stringify(createProject())) as Record<
      string,
      unknown
    >;
    delete raw.wallControls;
    raw.schemaVersion = 15;
    const parsed = parseProject(raw);
    expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsed.wallControls).toEqual([]);
  });

  it("migrazione da ramo legacy (v14 → CURRENT): wallControls [] a v16", () => {
    const raw = JSON.parse(JSON.stringify(createProject())) as Record<
      string,
      unknown
    >;
    delete raw.wallControls;
    raw.schemaVersion = 14;
    const parsed = parseProject(raw);
    expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsed.wallControls).toEqual([]);
  });

  it("removeInstallation rimuove anche i comandi dell'impianto", () => {
    const base = fixture();
    const project = addWallControl(base, base.installations[0].id);
    const next = removeInstallation(project, base.installations[0].id);
    expect(next.wallControls).toHaveLength(0);
    expect(next.installations).toHaveLength(0);
  });

  it("impianto split rifiutato dal dominio", () => {
    let project = fixture();
    project = createInstallation(project, "split", project.rooms[0].id);
    const splitId = project.installations.at(-1)!.id;
    expect(() => addWallControl(project, splitId)).toThrow(
      /canalizzato o idronico/,
    );
  });

  it("deleteScenario sana scenarioId dei comandi; assignInstallationScenario li rimappa", () => {
    const base = fixture();
    let project = createScenario(
      addWallControl(base, base.installations[0].id),
      "Alternativa 2",
    );
    const [first, second] = project.scenarios;
    project = assignInstallationScenario(
      project,
      base.installations[0].id,
      second.id,
    );
    expect(project.wallControls[0].scenarioId).toBe(second.id);
    project = deleteScenario(project, second.id);
    expect(project.wallControls[0].scenarioId).toBeNull();
    expect(project.scenarios.some((s) => s.id === first.id)).toBe(true);
  });

  it("schema: stanza fuori dall'impianto o muro di altra stanza rifiutati", () => {
    const base = fixture();
    let project = addWallControl(base, base.installations[0].id);
    const otherRoom = base.rooms.find(
      (r) => r.id !== project.wallControls[0].roomId,
    )!;
    project = {
      ...project,
      installations: project.installations.map((item) => ({
        ...item,
        roomIds: item.roomIds.filter((id) => id !== otherRoom.id),
      })),
      wallControls: project.wallControls.map((c) => ({
        ...c,
        roomId: otherRoom.id,
        floorId: otherRoom.floorId,
      })),
    };
    expect(() => projectSchema.parse(project)).toThrow(/Comando a parete/);
  });

  it("schema: systemId inesistente non supera la coerenza", () => {
    const base = fixture();
    let project = addWallControl(base, base.installations[0].id);
    project = {
      ...project,
      wallControls: project.wallControls.map((c) => ({
        ...c,
        systemId: crypto.randomUUID(),
      })),
    };
    expect(() => projectSchema.parse(project)).toThrow(/Comando a parete/);
  });
});
