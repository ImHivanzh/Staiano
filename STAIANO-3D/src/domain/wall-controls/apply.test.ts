import { describe, expect, it } from "vitest";
import {
  addAdjacentRoom,
  addRectangle,
  createProject,
} from "@/domain/project";
import { createInstallation } from "@/domain/installations";
import { applyDuctedSystem } from "@/domain/ducted/apply";
import {
  addWallControl,
  addWallControlAt,
  applyWallControlAction,
  connectWallControlToSystem,
  disconnectWallControlFromSystem,
  removeWallControl,
  resolveWallControlTarget,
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
import {
  distance,
  onSegment,
  pointInPolygon,
  projection,
} from "@/domain/geometry/primitives";
import { roomWallSpan } from "@/domain/geometry/placement";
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

/** Punto sulla mezzeria del muro a una frazione dello span interno, come dai click in pianta. */
function clickedPointOnWall(
  project: Project,
  roomId: string,
  wallId: string,
  fraction: number,
) {
  const room = project.rooms.find((r) => r.id === roomId)!;
  const wall = project.walls.find((w) => w.id === wallId)!;
  const span = roomWallSpan(room, wall)!;
  const onSpan = {
    x: span.start.x + (span.end.x - span.start.x) * fraction,
    y: span.start.y + (span.end.y - span.start.y) * fraction,
  };
  return { room, wall, span, click: projection(onSpan, wall.start, wall.end) };
}

/** Due stanze adiacenti con un muro condiviso vero (stesso wallId). */
function sharedWallFixture(servedBoth: boolean) {
  let project = createProject();
  project = {
    ...project,
    projectSettings: {
      ...project.projectSettings,
      externalWallThicknessM: 0.2,
    },
  };
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    name: "A",
    origin: { x: 0, y: 0 },
  });
  const first = project.rooms[0];
  const sharedWall = first.wallIds
    .map((id) => project.walls.find((w) => w.id === id)!)
    .find((w) => w.start.x > first.centroid.x && w.end.x > first.centroid.x)!;
  project = addAdjacentRoom(project, sharedWall.id, 4, "B", 2.7);
  project = createInstallation(project, "ducted", first.id);
  const installationId = project.installations.at(-1)!.id;
  const roomA = project.rooms.find((r) => r.name === "A")!;
  const roomB = project.rooms.find((r) => r.name === "B")!;
  project = {
    ...project,
    installations: project.installations.map((item) =>
      item.id === installationId
        ? { ...item, roomIds: servedBoth ? [roomA.id, roomB.id] : [roomA.id] }
        : item,
    ),
  };
  return { project, installationId, roomA, roomB, sharedWall };
}

/** Punto dentro la stanza, a pochi cm dalla faccia interna del muro dato. */
function insideNearWall(project: Project, roomId: string, wallId: string) {
  const room = project.rooms.find((r) => r.id === roomId)!;
  const wall = project.walls.find((w) => w.id === wallId)!;
  const span = roomWallSpan(room, wall)!;
  const mid = {
    x: (span.start.x + span.end.x) / 2,
    y: (span.start.y + span.end.y) / 2,
  };
  const dx = room.centroid.x - mid.x;
  const dy = room.centroid.y - mid.y;
  const len = Math.hypot(dx, dy);
  return { x: mid.x + (dx / len) * 0.05, y: mid.y + (dy / len) * 0.05 };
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
      systemIds: [ownSystemId, ownSystemId],
      name: "Soggiorno",
    });
    expect(updated.wallControls[0]).toMatchObject({
      mode: "heat",
      setpointC: 22.5,
      systemIds: [ownSystemId],
      name: "Soggiorno",
    });
    expect(() =>
      updateWallControl(project, controlId, { systemIds: [otherSystemId] }),
    ).toThrow(/non appartiene/);
    expect(() =>
      updateWallControl(project, controlId, {
        systemIds: [ownSystemId, otherSystemId],
      }),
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

  it("updateWallControl: cambio impianto valido azzera i systemIds collegati", () => {
    let project = fixture();
    const firstInstallation = project.installations[0].id;
    project = applyDuctedSystem(
      project,
      project.rooms.map((r) => r.id),
      "Daikin",
      null,
      null,
      firstInstallation,
    );
    const systemId = project.hvacSystems[0].id;
    project = addWallControl(project, firstInstallation);
    const controlId = project.wallControls[0].id;
    project = connectWallControlToSystem(project, controlId, systemId);
    expect(project.wallControls[0].systemIds).toEqual([systemId]);
    const controlRoom = project.wallControls[0].roomId;
    project = createInstallation(project, "ducted", controlRoom);
    const nextInstallation = project.installations.at(-1)!.id;
    const updated = updateWallControl(project, controlId, {
      installationId: nextInstallation,
    });
    expect(updated.wallControls[0].installationId).toBe(nextInstallation);
    expect(updated.wallControls[0].systemIds).toEqual([]);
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

  it("applyWallControlAction: power inverte on, mode cicla heat→cool→auto→heat", () => {
    const base = fixture();
    let project = addWallControl(base, base.installations[0].id);
    const id = project.wallControls[0].id;
    // Power.
    project = applyWallControlAction(project, id, "power");
    expect(project.wallControls[0].on).toBe(false);
    project = applyWallControlAction(project, id, "power");
    expect(project.wallControls[0].on).toBe(true);
    // Mode: parte da auto (default buildWallControl) → heat → cool → auto → heat.
    expect(project.wallControls[0].mode).toBe("auto");
    project = applyWallControlAction(project, id, "mode");
    expect(project.wallControls[0].mode).toBe("heat");
    project = applyWallControlAction(project, id, "mode");
    expect(project.wallControls[0].mode).toBe("cool");
    project = applyWallControlAction(project, id, "mode");
    expect(project.wallControls[0].mode).toBe("auto");
    project = applyWallControlAction(project, id, "mode");
    expect(project.wallControls[0].mode).toBe("heat");
  });

  it("applyWallControlAction: warmer/cooler ±0,5 con clamp 5..40", () => {
    const base = fixture();
    let project = addWallControl(base, base.installations[0].id);
    const id = project.wallControls[0].id;
    expect(project.wallControls[0].setpointC).toBe(21);
    project = applyWallControlAction(project, id, "warmer");
    expect(project.wallControls[0].setpointC).toBe(21.5);
    project = applyWallControlAction(project, id, "cooler");
    expect(project.wallControls[0].setpointC).toBe(21);
    project = applyWallControlAction(project, id, "cooler");
    expect(project.wallControls[0].setpointC).toBe(20.5);
    // Clamp alto: 40 resta 40.
    project = updateWallControl(project, id, { setpointC: 40 });
    project = applyWallControlAction(project, id, "warmer");
    expect(project.wallControls[0].setpointC).toBe(40);
    // Clamp basso: 5 resta 5.
    project = updateWallControl(project, id, { setpointC: 5 });
    project = applyWallControlAction(project, id, "cooler");
    expect(project.wallControls[0].setpointC).toBe(5);
    expect(() => applyWallControlAction(project, "inesistente", "power")).toThrow(
      /inesistente/,
    );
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
      wallControls: [{ ...control, systemIds: [crypto.randomUUID()] }],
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

  it("schema: systemIds inesistente non supera la coerenza", () => {
    const base = fixture();
    let project = addWallControl(base, base.installations[0].id);
    project = {
      ...project,
      wallControls: project.wallControls.map((c) => ({
        ...c,
        systemIds: [crypto.randomUUID()],
      })),
    };
    expect(() => projectSchema.parse(project)).toThrow(/Comando a parete/);
  });

  it("connect/disconnect: additivo, idempotente, altro impianto rifiutato", () => {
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
    const firstSystemId = project.hvacSystems[0].id;
    project = applyDuctedSystem(
      project,
      [project.rooms[0].id],
      "Daikin",
      null,
      null,
      installationId,
    );
    const secondSystemId = project.hvacSystems.at(-1)!.id;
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
    const controlId = project.wallControls[0].id;
    let next = connectWallControlToSystem(project, controlId, firstSystemId);
    next = connectWallControlToSystem(next, controlId, secondSystemId);
    expect(next.wallControls[0].systemIds).toEqual([
      firstSystemId,
      secondSystemId,
    ]);
    const again = connectWallControlToSystem(next, controlId, firstSystemId);
    expect(again.wallControls[0].systemIds).toEqual([
      firstSystemId,
      secondSystemId,
    ]);
    expect(() =>
      connectWallControlToSystem(next, controlId, otherSystemId),
    ).toThrow(/non appartiene/);
    const disconnected = disconnectWallControlFromSystem(
      next,
      controlId,
      firstSystemId,
    );
    expect(disconnected.wallControls[0].systemIds).toEqual([secondSystemId]);
    expect(() => projectSchema.parse(next)).not.toThrow();
  });

  it("migrazione v17: systemId → systemIds, null → []", () => {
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
    const systemId = project.hvacSystems[0].id;
    project = addWallControl(project, installationId);
    const raw = JSON.parse(JSON.stringify(project)) as Record<
      string,
      unknown
    >;
    raw.schemaVersion = 17;
    const controls = raw.wallControls as Record<string, unknown>[];
    controls[0].systemId = systemId;
    delete controls[0].systemIds;
    const parsed = parseProject(raw);
    expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsed.wallControls[0].systemIds).toEqual([systemId]);
    expect("systemId" in parsed.wallControls[0]).toBe(false);
    const rawNull = JSON.parse(JSON.stringify(project)) as Record<
      string,
      unknown
    >;
    rawNull.schemaVersion = 17;
    const nullControls = rawNull.wallControls as Record<string, unknown>[];
    nullControls[0].systemId = null;
    delete nullControls[0].systemIds;
    expect(parseProject(rawNull).wallControls[0].systemIds).toEqual([]);
  });

  it("addWallControlAt: click sulla mezzeria → muro e lato stanza giusti, defaults invariati", () => {
    const project = fixture();
    const installationId = project.installations[0].id;
    const room = project.rooms[0];
    const wallId = room.wallIds[1];
    const { wall, span, click } = clickedPointOnWall(
      project,
      room.id,
      wallId,
      0.25,
    );
    const resolved = resolveWallControlTarget(
      project,
      installationId,
      click,
      room.floorId,
    );
    expect(resolved).toMatchObject({ roomId: room.id, wallId: wall.id });
    const next = addWallControlAt(project, installationId, resolved!);
    const control = next.wallControls[0];
    expect(control.roomId).toBe(room.id);
    expect(control.wallId).toBe(wall.id);
    expect(control.floorId).toBe(room.floorId);
    expect(pointInPolygon(control.position, room.polygon)).toBe(true);
    const along = distance(
      projection(control.position, span.start, span.end),
      span.start,
    );
    expect(along).toBeCloseTo(span.lengthM * 0.25, 2);
    expect(control).toMatchObject({
      on: true,
      mode: "auto",
      setpointC: 21,
      elevationM: 1.4,
      systemIds: [],
    });
    expect(() => projectSchema.parse(next)).not.toThrow();
  });

  it("resolveWallControlTarget: il click decide la stanza servita anche sulla seconda stanza", () => {
    const project = fixture();
    const installationId = project.installations[0].id;
    const room = project.rooms[1];
    const { wall, click } = clickedPointOnWall(
      project,
      room.id,
      room.wallIds[0],
      0.75,
    );
    expect(
      resolveWallControlTarget(project, installationId, click, room.floorId),
    ).toMatchObject({ roomId: room.id, wallId: wall.id });
  });

  it("addWallControlAt: click oltre le estremità dello span viene clampato ai bordi utili", () => {
    const project = fixture();
    const installationId = project.installations[0].id;
    const room = project.rooms[0];
    const wallId = room.wallIds[0];
    const { wall, span } = clickedPointOnWall(project, room.id, wallId, 0.5);
    const ux = (span.end.x - span.start.x) / span.lengthM;
    const uy = (span.end.y - span.start.y) / span.lengthM;
    for (const [index, point] of [
      { x: span.start.x - ux * 2, y: span.start.y - uy * 2 },
      { x: span.end.x + ux * 2, y: span.end.y + uy * 2 },
    ].entries()) {
      const next = addWallControlAt(project, installationId, {
        roomId: room.id,
        wallId: wall.id,
        point,
      });
      const control = next.wallControls[0];
      expect(control.wallId).toBe(wall.id);
      const along = distance(
        projection(control.position, span.start, span.end),
        span.start,
      );
      const atStart = index === 0;
      expect(along).toBeCloseTo(
        atStart
          ? control.widthMm / 2000
          : span.lengthM - control.widthMm / 2000,
        2,
      );
    }
  });

  it("addWallControlAt: finestra sul punto cliccato viene aggirata sullo stesso muro", () => {
    const base = fixture();
    const installationId = base.installations[0].id;
    const room = base.rooms[0];
    const wallId = room.wallIds[0];
    const { wall, click } = clickedPointOnWall(base, room.id, wallId, 0.5);
    const alongClicked = distance(
      wall.start,
      projection(click, wall.start, wall.end),
    );
    const opening = {
      id: crypto.randomUUID(),
      wallId: wall.id,
      floorId: wall.floorId,
      offsetM: alongClicked - 0.75,
      widthM: 1.5,
      heightM: 1.5,
      type: "window" as const,
      sillHeightM: 0.9,
    };
    const project = { ...base, openings: [opening] };
    const next = addWallControlAt(project, installationId, {
      roomId: room.id,
      wallId: wall.id,
      point: click,
    });
    const control = next.wallControls[0];
    expect(control.wallId).toBe(wall.id);
    const along = distance(
      wall.start,
      projection(control.position, wall.start, wall.end),
    );
    expect(
      along + control.widthMm / 2000 <= opening.offsetM ||
        along - control.widthMm / 2000 >= opening.offsetM + opening.widthM,
    ).toBe(true);
    expect(Math.abs(along - alongClicked)).toBeGreaterThan(0.7);
    expect(() => projectSchema.parse(next)).not.toThrow();
  });

  it("addWallControlAt: errori chiari per impianto mancante, stanza non servita e muro di altra stanza", () => {
    const project = fixture();
    const installationId = project.installations[0].id;
    const room = project.rooms[0];
    const otherRoom = project.rooms[1];
    const { click } = clickedPointOnWall(
      project,
      room.id,
      room.wallIds[0],
      0.5,
    );
    const target = { roomId: room.id, wallId: room.wallIds[0], point: click };
    expect(() => addWallControlAt(project, "inesistente", target)).toThrow(
      /Impianto inesistente/,
    );
    expect(
      resolveWallControlTarget(project, "inesistente", click, room.floorId),
    ).toBeNull();
    const unserved: Project = {
      ...project,
      installations: project.installations.map((item) => ({
        ...item,
        roomIds: item.roomIds.filter((id) => id !== room.id),
      })),
    };
    expect(() => addWallControlAt(unserved, installationId, target)).toThrow(
      /non è servita/,
    );
    expect(() =>
      addWallControlAt(project, installationId, {
        ...target,
        wallId: otherRoom.wallIds[0],
      }),
    ).toThrow(/non appartiene alla stanza/);
    // Stanza servita ma contorno non chiuso: il resolver trova comunque il
    // muro cliccato, la posa rifiuta con errore chiaro.
    const unresolved: Project = {
      ...project,
      rooms: project.rooms.map((r) =>
        r.id === room.id ? { ...r, geometryStatus: "unresolved" as const } : r,
      ),
    };
    expect(
      resolveWallControlTarget(unresolved, installationId, click, room.floorId),
    ).toMatchObject({ roomId: room.id, wallId: room.wallIds[0] });
    expect(() => addWallControlAt(unresolved, installationId, target)).toThrow(
      /Nessuna stanza valida/,
    );
  });

  it("resolveWallControlTarget: click lontano in area vuota → null", () => {
    const project = fixture();
    const installationId = project.installations[0].id;
    expect(
      resolveWallControlTarget(
        project,
        installationId,
        { x: 6, y: 2 },
        project.floors[0].id,
      ),
    ).toBeNull();
  });

  it("resolveWallControlTarget: click al centro della stanza servita, oltre tolleranza da ogni muro → null", () => {
    const project = fixture();
    const installationId = project.installations[0].id;
    const room = project.rooms[0];
    expect(
      resolveWallControlTarget(
        project,
        installationId,
        room.centroid,
        room.floorId,
      ),
    ).toBeNull();
  });

  it("resolveWallControlTarget: click strettamente dentro la stanza non servita, a ridosso del muro condiviso → null (lato sbagliato)", () => {
    const { project, installationId, roomB, sharedWall } =
      sharedWallFixture(false);
    const point = insideNearWall(project, roomB.id, sharedWall.id);
    expect(
      resolveWallControlTarget(project, installationId, point, roomB.floorId),
    ).toBeNull();
  });

  it("resolveWallControlTarget: click sul bordo interno della stanza non servita adiacente → null; sulla faccia servita resta posabile", () => {
    const { project, installationId, roomA, roomB, sharedWall } =
      sharedWallFixture(false);
    // Punto esattamente sulla faccia interna (bordo del poligono) più vicino
    // al centro dello span del muro condiviso per la stanza data.
    const borderPointOf = (room: Project["rooms"][number]) => {
      const span = roomWallSpan(room, sharedWall)!;
      const mid = {
        x: (span.start.x + span.end.x) / 2,
        y: (span.start.y + span.end.y) / 2,
      };
      const edges = room.polygon.map((corner, i) => {
        const next = room.polygon[(i + 1) % room.polygon.length];
        const proj = projection(mid, corner, next);
        return { proj, gap: distance(mid, proj), corner, next };
      });
      const edge = edges.sort((a, b) => a.gap - b.gap)[0];
      expect(onSegment(edge.proj, edge.corner, edge.next)).toBe(true);
      return edge.proj;
    };
    // Bordo interno della stanza non servita: lato sbagliato, mai posabile.
    expect(
      resolveWallControlTarget(
        project,
        installationId,
        borderPointOf(roomB),
        roomB.floorId,
      ),
    ).toBeNull();
    // Vertice della stanza non servita lungo il muro condiviso, non presente
    // nel poligono della stanza servita: stesso veto sul bordo.
    const spanB = roomWallSpan(roomB, sharedWall)!;
    const vertexB = [...roomB.polygon].sort(
      (a, b) => distance(a, spanB.start) - distance(b, spanB.start),
    )[0];
    expect(
      roomA.polygon.some((c) => c.x === vertexB.x && c.y === vertexB.y),
    ).toBe(false);
    expect(
      resolveWallControlTarget(project, installationId, vertexB, roomB.floorId),
    ).toBeNull();
    // La faccia interna della stanza servita sullo stesso muro resta posabile.
    expect(
      resolveWallControlTarget(
        project,
        installationId,
        borderPointOf(roomA),
        roomA.floorId,
      ),
    ).toMatchObject({ roomId: roomA.id, wallId: sharedWall.id });
  });

  it("resolveWallControlTarget: muro condiviso con entrambe servite, il lato del click decide la stanza", () => {
    const { project, installationId, roomA, roomB, sharedWall } =
      sharedWallFixture(true);
    expect(
      resolveWallControlTarget(
        project,
        installationId,
        insideNearWall(project, roomA.id, sharedWall.id),
        roomA.floorId,
      ),
    ).toMatchObject({ roomId: roomA.id, wallId: sharedWall.id });
    expect(
      resolveWallControlTarget(
        project,
        installationId,
        insideNearWall(project, roomB.id, sharedWall.id),
        roomB.floorId,
      ),
    ).toMatchObject({ roomId: roomB.id, wallId: sharedWall.id });
  });

  it("resolveWallControlTarget: mezzeria del muro condiviso → fallback deterministico, prima stanza in ordine di progetto", () => {
    const { project, installationId, roomA, sharedWall } =
      sharedWallFixture(true);
    const { click } = clickedPointOnWall(
      project,
      roomA.id,
      sharedWall.id,
      0.5,
    );
    expect(
      resolveWallControlTarget(project, installationId, click, roomA.floorId),
    ).toMatchObject({ roomId: roomA.id, wallId: sharedWall.id });
  });

  it("addWallControlAt: porta sul punto cliccato viene aggirata sullo stesso muro come una finestra", () => {
    const base = fixture();
    const installationId = base.installations[0].id;
    const room = base.rooms[0];
    const wallId = room.wallIds[0];
    const { wall, click } = clickedPointOnWall(base, room.id, wallId, 0.5);
    const alongClicked = distance(
      wall.start,
      projection(click, wall.start, wall.end),
    );
    const opening = {
      id: crypto.randomUUID(),
      wallId: wall.id,
      floorId: wall.floorId,
      offsetM: alongClicked - 0.5,
      widthM: 1,
      heightM: 2.1,
      type: "door" as const,
      sillHeightM: null,
    };
    const project = { ...base, openings: [opening] };
    const next = addWallControlAt(project, installationId, {
      roomId: room.id,
      wallId: wall.id,
      point: click,
    });
    const control = next.wallControls[0];
    expect(control.wallId).toBe(wall.id);
    const along = distance(
      wall.start,
      projection(control.position, wall.start, wall.end),
    );
    expect(
      along + control.widthMm / 2000 <= opening.offsetM ||
        along - control.widthMm / 2000 >= opening.offsetM + opening.widthM,
    ).toBe(true);
    expect(Math.abs(along - alongClicked)).toBeGreaterThan(0.5);
    expect(() => projectSchema.parse(next)).not.toThrow();
  });
});
