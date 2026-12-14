import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  addGuidedTerminal,
} from "../../../tests/guided-fixture";
import {
  addPlenumOnMachine,
  attachDirectTerminal,
  detachDirectTerminal,
  directCeilingElevationM,
  syncAttachedPlenums,
} from "./attached-plenums";
import { syncCeilingTerminals } from "../geometry/ceilings";
import { deviceEnvelope } from "../geometry/device-envelope";
import { terminalMachineCollision } from "./graphic-installation";
import { placeMachineOnPlan } from "./graphic-installation";
import { ductedMachineElevationM } from "./machine";
import { footprintCorners } from "../geometry/footprint";
import {
  airTerminalFaceWidthMm,
  airTerminalRenderDepthMm,
} from "../air-terminals/geometry";
import { pointInPolygon } from "../geometry/primitives";
import type { Point, Project } from "@/schemas/project";

/** Quanto un punto sta dentro un poligono (0 se è fuori). */
function insideDepth(point: Point, polygon: Point[]) {
  if (!pointInPolygon(point, polygon)) return 0;
  let nearest = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x,
      dy = b.y - a.y,
      length2 = dx * dx + dy * dy;
    const t = length2
      ? Math.max(
          0,
          Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2),
        )
      : 0;
    nearest = Math.min(
      nearest,
      Math.hypot(a.x + dx * t - point.x, a.y + dy * t - point.y),
    );
  }
  return nearest;
}

function machineFootprint(project: Project) {
  const unit = project.hvacSystems[0].indoorUnits[0];
  return footprintCorners(
    unit.position,
    unit.widthMm / 1000,
    unit.depthMm / 1000,
    unit.rotation,
  );
}

function terminalFootprint(project: Project) {
  const terminal = project.airTerminals[0];
  // Diretta sempre faccia sotto: in pianta si vede il fronte intero
  // (larghezza × altezza di faccia), come una bocchetta a soffitto.
  return footprintCorners(
    terminal.position,
    airTerminalFaceWidthMm(terminal) / 1000,
    terminal.heightMm / 1000,
    terminal.rotation,
  );
}

function machineElevation(project: Project) {
  return ductedMachineElevationM(
    project,
    project.hvacSystems[0],
    project.hvacSystems[0].indoorUnits[0],
  );
}

function directFixture(
  mounting: "ceiling" | "wall",
  rotation: number,
  family: string,
) {
  let project = guidedProjectFixture();
  project = placeMachineOnPlan(
    project,
    project.hvacSystems[0].id,
    project.rooms[0].id,
    { x: 3, y: 3 },
  );
  project = addGuidedTerminal(
    project,
    family === "EDSC-C" ? 500 : 1000,
    family,
    mounting,
  );
  project.hvacSystems[0].indoorUnits[0].rotation = rotation;
  project = addPlenumOnMachine(
    project,
    project.hvacSystems[0].indoorUnits[0].id,
  );
  return attachDirectTerminal(
    project,
    project.plenums.at(-1)!.id,
    project.airTerminals[0].id,
  );
}

/**
 * La bocchetta applicata direttamente chiude la bocca del plenum senza entrare
 * né nel corpo del plenum né nella macchina: un cassettone a soffitto rientrava
 * di decine di centimetri nel corpo macchina.
 */
it.each(
  ["ceiling", "wall"].flatMap((mounting) =>
    [0, Math.PI / 2, Math.PI].flatMap((rotation) =>
      // EDSC-C a parete escluso: il catalogo rifiuta il montaggio wall per
      // questa famiglia ("Famiglia o montaggio non compatibili" in apply),
      // quindi nel guided fixture esiste solo il montaggio ceiling.
      (mounting === "ceiling"
        ? ["EDLS", "EDLH", "EDSC-C"]
        : ["EDLS", "EDLH"]
      ).map((family) => ({ mounting, rotation, family })),
    ),
  ),
)(
  "la bocchetta diretta non compenetra la macchina: $mounting $family, rotazione $rotation",
  ({ mounting, rotation, family }) => {
    const project = directFixture(
      mounting as "ceiling" | "wall",
      rotation,
      family,
    );
    const terminal = project.airTerminals[0];
    const plenum = project.plenums.at(-1)!;
    const machine = machineFootprint(project);
    const corners = terminalFootprint(project);
    // Nessun angolo del corpo della bocchetta entra nella macchina.
    expect(corners.map((corner) => insideDepth(corner, machine))).toEqual(
      corners.map(() => 0),
    );
    // Faccia sotto per ogni montaggio: stessa posizione in pianta del
    // plenum, corpo sotto la sua faccia di fondo. Solo il collo della
    // bocchetta incassata (EDSC-C) entra di 20 mm nel plenum; le altre
    // di 1 mm. Nessun angolo sta dentro il plenum oltre quell'ingaggio:
    // in pianta il fronte è contenuto dal corpo del plenum.
    expect(terminal.position).toEqual(plenum.position);
    const plenumFace = footprintCorners(
      plenum.position,
      plenum.widthMm / 1000,
      plenum.depthMm / 1000,
      plenum.rotation,
    );
    expect(corners.every((corner) => pointInPolygon(corner, plenumFace))).toBe(
      true,
    );
    const bottom = (plenum.elevationM ?? 2) - plenum.heightMm / 2000;
    // Sommità del corpo reso meno faccia di fondo del plenum = ingaggio.
    const engagement =
      terminal.elevationM! + airTerminalRenderDepthMm(terminal) / 1000 - bottom;
    expect(engagement).toBeLessThanOrEqual(0.021);
    expect(engagement).toBeGreaterThanOrEqual(-0.001);
    expect(terminal.elevationM!).toBeLessThan(machineElevation(project));
  },
);

it("fondo plenum sopra il controsoffitto: la diretta scende al piano del soffitto", () => {
  // Salone reale: macchina nel vuoto, fondo plenum ~100 mm sopra il
  // controsoffitto misurato. Senza clamp la griglia resta incassata nel foro
  // del cartongesso in F4 (a filo del fondo, troppo in alto).
  let project = guidedProjectFixture();
  project = {
    ...project,
    rooms: project.rooms.map((room) =>
      room.id === project.rooms[0].id
        ? { ...room, ceilingHeightM: 2.2 }
        : room,
    ),
  };
  project = placeMachineOnPlan(project, project.hvacSystems[0].id, project.rooms[0].id, { x: 3, y: 3 });
  project = addGuidedTerminal(project, 1000, "EDLS", "wall");
  project = addPlenumOnMachine(project, project.hvacSystems[0].indoorUnits[0].id);
  project = attachDirectTerminal(
    project,
    project.plenums.at(-1)!.id,
    project.airTerminals[0].id,
  );
  const terminal = project.airTerminals[0];
  const plenum = project.plenums.at(-1)!;
  const plenumBottom = plenum.elevationM! - plenum.heightMm / 2000;
  expect(plenumBottom).toBeGreaterThan(2.2); // precondizione: vuoto sopra il pannello
  expect(terminal.elevationM!).toBeCloseTo(2.2, 6);
  // Stabile al re-sync (apertura del progetto salvato).
  const again = syncAttachedPlenums(project);
  expect(again.airTerminals[0].elevationM!).toBeCloseTo(2.2, 6);
});

it("soffitto: senza controsoffitto misurato la quota di riferimento è il solaio", () => {
  let project = guidedProjectFixture();
  project = placeMachineOnPlan(project, project.hvacSystems[0].id, project.rooms[0].id, { x: 3, y: 3 });
  project = addGuidedTerminal(project, 1000, "EDLS", "ceiling");
  // ceilingHeightM null nel fixture: il piano è il solaio a heightM (2,7).
  expect(directCeilingElevationM(project, project.airTerminals[0])).toBeCloseTo(2.7, 6);
});

it("EDSC-C diretta con fondo sopra il controsoffitto: clamp al piano soffitto", () => {
  let project = guidedProjectFixture();
  project = {
    ...project,
    rooms: project.rooms.map((room) =>
      room.id === project.rooms[0].id ? { ...room, ceilingHeightM: 2.2 } : room,
    ),
  };
  project = placeMachineOnPlan(project, project.hvacSystems[0].id, project.rooms[0].id, { x: 3, y: 3 });
  project = addGuidedTerminal(project, 500, "EDSC-C", "ceiling");
  project = addPlenumOnMachine(project, project.hvacSystems[0].indoorUnits[0].id);
  project = attachDirectTerminal(project, project.plenums.at(-1)!.id, project.airTerminals[0].id);
  const plenum = project.plenums.at(-1)!;
  const plenumBottom = plenum.elevationM! - plenum.heightMm / 2000;
  expect(plenumBottom).toBeGreaterThan(2.2);
  expect(project.airTerminals[0].elevationM!).toBeCloseTo(2.2, 6);
});

it("detach dopo clamp: la quota wall torna dal fondo plenum, non dal soffitto", () => {
  let project = guidedProjectFixture();
  project = {
    ...project,
    rooms: project.rooms.map((room) =>
      room.id === project.rooms[0].id ? { ...room, ceilingHeightM: 2.2 } : room,
    ),
  };
  project = placeMachineOnPlan(project, project.hvacSystems[0].id, project.rooms[0].id, { x: 3, y: 3 });
  project = addGuidedTerminal(project, 1000, "EDLS", "wall");
  project = addPlenumOnMachine(project, project.hvacSystems[0].indoorUnits[0].id);
  const plenumId = project.plenums.at(-1)!.id;
  project = attachDirectTerminal(project, plenumId, project.airTerminals[0].id);
  expect(project.airTerminals[0].elevationM!).toBeCloseTo(2.2, 6);
  const detached = detachDirectTerminal(project, plenumId);
  const terminal = detached.airTerminals[0];
  const plenum = detached.plenums.find((p) => p.id === plenumId)!;
  const plenumBottom = plenum.elevationM! - plenum.heightMm / 2000;
  expect(terminal.elevationM!).toBeCloseTo(plenumBottom - terminal.heightMm / 2000, 6);
});

it("diretta bloccata: il sync non sposta né plenum né bocchetta", () => {
  let project = guidedProjectFixture();
  project = {
    ...project,
    rooms: project.rooms.map((room) =>
      room.id === project.rooms[0].id ? { ...room, ceilingHeightM: 2.2 } : room,
    ),
  };
  project = placeMachineOnPlan(project, project.hvacSystems[0].id, project.rooms[0].id, { x: 3, y: 3 });
  project = addGuidedTerminal(project, 1000, "EDLS", "wall");
  project = addPlenumOnMachine(project, project.hvacSystems[0].indoorUnits[0].id);
  const plenumId = project.plenums.at(-1)!.id;
  const terminalId = project.airTerminals[0].id;
  project = attachDirectTerminal(project, plenumId, terminalId);
  const locked = structuredClone(project);
  locked.plenums.find((p) => p.id === plenumId)!.locked = true;
  locked.airTerminals.find((t) => t.id === terminalId)!.locked = true;
  const unit = locked.hvacSystems[0].indoorUnits[0];
  unit.elevationOverrideM = (unit.elevationOverrideM ?? 2.45) + 0.3;
  const synced = syncAttachedPlenums(locked);
  expect(synced.airTerminals.find((t) => t.id === terminalId)!.elevationM).toBeCloseTo(2.2, 6);
  expect(synced.plenums.find((p) => p.id === plenumId)!.elevationM).toBeCloseTo(
    project.plenums.find((p) => p.id === plenumId)!.elevationM!,
    6,
  );
});

it("pipeline syncCeiling+syncAttached: la diretta clampata resta al soffitto, anche da bloccata", () => {
  let project = guidedProjectFixture();
  project = {
    ...project,
    rooms: project.rooms.map((room) =>
      room.id === project.rooms[0].id ? { ...room, ceilingHeightM: 2.2 } : room,
    ),
  };
  project = placeMachineOnPlan(project, project.hvacSystems[0].id, project.rooms[0].id, { x: 3, y: 3 });
  project = addGuidedTerminal(project, 1000, "EDLS", "wall");
  project = addPlenumOnMachine(project, project.hvacSystems[0].indoorUnits[0].id);
  const plenumId = project.plenums.at(-1)!.id;
  const terminalId = project.airTerminals[0].id;
  project = attachDirectTerminal(project, plenumId, terminalId);
  expect(project.airTerminals[0].elevationM!).toBeCloseTo(2.2, 6);
  // syncCeilingTerminals salta le dirette (le posa syncAttachedPlenums):
  // senza skip ricapperebbe la wall a 2,2 - extent/2 - 5 cm.
  const piped = syncAttachedPlenums(syncCeilingTerminals(project));
  expect(piped.airTerminals[0].elevationM!).toBeCloseTo(2.2, 6);
  // Da bloccata nessun dei due passaggi la sposta, anche con macchina mossa.
  const locked = structuredClone(piped);
  locked.plenums.find((p) => p.id === plenumId)!.locked = true;
  locked.airTerminals.find((t) => t.id === terminalId)!.locked = true;
  const unit = locked.hvacSystems[0].indoorUnits[0];
  unit.elevationOverrideM = (unit.elevationOverrideM ?? 2.45) + 0.3;
  const syncedLocked = syncAttachedPlenums(syncCeilingTerminals(locked));
  expect(syncedLocked.airTerminals[0].elevationM!).toBeCloseTo(2.2, 6);
});

it("detach: la bocchetta wall torna a quota centro e l'envelope non collide più col plenum", () => {
  const project = directFixture("wall", 0, "EDLS");
  const before = project.airTerminals[0];
  const plenumId = project.plenums.at(-1)!.id;
  const detached = detachDirectTerminal(project, plenumId);
  const terminal = detached.airTerminals.find((t) => t.id === before.id)!;
  const plenum = detached.plenums.find((p) => p.id === plenumId)!;
  expect(plenum.directTerminalId).toBeNull();
  expect(terminal.plenumId).toBeNull();
  // Centro wall: sommità (centro + altezza/2) a filo della faccia inferiore
  // del plenum — il solo +=profondità resa/2 lascerebbe ~1 cm di overlap
  // (faccia EDLS 80 mm contro profondità resa 60 mm).
  const plenumBottom = plenum.elevationM! - plenum.heightMm / 2000;
  expect(terminal.elevationM!).toBeCloseTo(
    plenumBottom - terminal.heightMm / 2000,
    6,
  );
  // Da libera, la stessa posa non è più una collisione col suo ex plenum.
  expect(terminalMachineCollision(detached, terminal)).toBeNull();
  expect(deviceEnvelope(detached, terminal.id)?.maxZ).toBeLessThanOrEqual(
    plenumBottom + 1e-7,
  );
});
