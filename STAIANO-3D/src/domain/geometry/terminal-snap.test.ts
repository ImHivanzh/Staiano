import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { addRectangle } from "../project";
import { addPillar } from "./pillars";
import { MissingTerminalRoomError, snapTerminalPose } from "./terminal-snap";
import { attachTerminalsToStructures, movePlacedDevice } from "./move-device";
import {
  addTerminalPlenum,
  syncAttachedPlenums,
} from "../ducted/attached-plenums";

const snap = { enabled: true, grid: false, orthogonal: false, angle45: false, parallel: false, stepM: 0.1, toleranceM: 0.15 };

it("lo snap a parete non rigira la bocchetta a soffitto né gli stacchi del plenum", () => {
  let project = addGuidedTerminal(
    guidedProjectFixture(),
    1000,
    "EDLS",
    "ceiling",
  );
  project = addTerminalPlenum(project, project.airTerminals[0].id);
  // Rotazione scelta dall'operatore, diversa da quella della parete.
  const turned = {
    ...project,
    airTerminals: project.airTerminals.map((t) => ({ ...t, rotation: 0.35 })),
  };
  const pose = snapTerminalPose(turned, turned.airTerminals[0].id, {
    x: 8.25,
    y: 3.15,
  }, snap);
  expect(pose.rotation).toBeCloseTo(0.35, 9);
  // Corpo obliquo rispetto al muro: lo snap resta fuori dalla parete con
  // l'ingombro proiettato, senza rigirare la bocchetta.
  const crossed = {
    ...turned,
    airTerminals: turned.airTerminals.map((t) => ({ ...t, rotation: 0 })),
  };
  const posed = snapTerminalPose(
    crossed,
    crossed.airTerminals[0].id,
    { x: 8.25, y: 3.15 },
    snap,
  );
  expect(posed.rotation).toBeCloseTo(0, 9);
  // Metà della faccia lunga (1000 mm) dal filo interno 8,15, non metà spessore.
  expect(posed.position.x).toBeCloseTo(8.15 - 0.5 - 0.02, 2);
  const moved = syncAttachedPlenums(
    movePlacedDevice(turned, turned.airTerminals[0].id, { x: 8.25, y: 3.15 }, snap),
    turned,
  );
  expect(moved.airTerminals[0].rotation).toBeCloseTo(0.35, 9);
  expect(moved.plenums[0].rotation).toBeCloseTo(0.35, 9);
});

it("la bocchetta a parete resta nella stanza di partenza vicino al muro condiviso", () => {
  let project = addGuidedTerminal(guidedProjectFixture(), 500, "EDLS", "wall");
  project = addRectangle(project, project.floors[0].id, {
    width: 5,
    length: 6,
    height: 2.7,
    name: "Camera",
    origin: { x: 8.6, y: 0 },
  });
  const [living, bedroom] = project.rooms;
  const terminal = project.airTerminals.at(-1)!;
  expect(terminal.roomId).toBe(living.id);
  // Cursore fuori dalle stanze, più vicino alla faccia della Camera (x=8,75).
  for (const x of [8.5, 8.6, 8.7]) {
    const pose = snapTerminalPose(project, terminal.id, { x, y: 3 }, snap);
    expect(pose.roomId).toBe(living.id);
    expect(pose.roomId).not.toBe(bedroom.id);
    expect(pose.position.x).toBeLessThan(8.15);
  }
});

it("una bocchetta dentro il finto pilastro si aggancia alla faccia della cassa", () => {
  let project = addGuidedTerminal(guidedProjectFixture(), 500, "EDLS", "wall");
  const room = project.rooms[0];
  const center = { x: room.centroid.x, y: room.centroid.y };
  project = addPillar(project, project.floors[0].id, {
    kind: "drywall",
    position: center,
    rotation: 0,
    widthMm: 1000,
    depthMm: 500,
    heightMm: 2700,
  });
  const casing = project.pillars!.at(-1)!;
  const pose = snapTerminalPose(
    project,
    project.airTerminals.at(-1)!.id,
    center,
    snap,
    casing.id,
  );
  // Faccia più vicina (sud): il corpo resta fuori dal volume, agganciato.
  expect(pose.wallId).toBeNull();
  expect(pose.position.x).toBeCloseTo(center.x, 6);
  expect(pose.position.y).toBeCloseTo(center.y - 0.25 - 0.05, 6);
  expect(pose.rotation).toBeCloseTo(Math.PI, 6);

  const attached = attachTerminalsToStructures({
    ...project,
    airTerminals: project.airTerminals.map((terminal, index) =>
      index === project.airTerminals.length - 1
        ? { ...terminal, position: center }
        : terminal,
    ),
  });
  expect(attached.airTerminals.at(-1)!.position.y).toBeCloseTo(
    center.y - 0.25 - 0.05,
    6,
  );
  // Già sul filo esterno: il secondo giro non sposta nulla.
  expect(attachTerminalsToStructures(attached)).toBe(attached);
});

it("F2: una bocchetta bloccata dentro la cassa non viene agganciata", () => {
  let project = addGuidedTerminal(guidedProjectFixture(), 500, "EDLS", "wall");
  const room = project.rooms[0];
  const center = { x: room.centroid.x, y: room.centroid.y };
  project = addPillar(project, project.floors[0].id, {
    kind: "drywall",
    position: center,
    rotation: 0,
    widthMm: 1000,
    depthMm: 500,
    heightMm: 2700,
  });
  const withLockedTerminal = {
    ...project,
    airTerminals: project.airTerminals.map((terminal, index) =>
      index === project.airTerminals.length - 1
        ? { ...terminal, position: center, locked: true }
        : terminal,
    ),
  };
  const attached = attachTerminalsToStructures(withLockedTerminal);
  expect(attached.airTerminals.at(-1)!.position).toEqual(center);
});

it("N2: un terminale stantio che lancia nello snap non blocca gli altri", () => {
  let project = addGuidedTerminal(guidedProjectFixture(), 500, "EDLS", "wall");
  project = addGuidedTerminal(project, 500, "EDLS", "wall");
  const room = project.rooms[0];
  const center = { ...room.centroid };
  project = addPillar(project, project.floors[0].id, {
    kind: "drywall",
    position: center,
    rotation: 0,
    widthMm: 1000,
    depthMm: 500,
    heightMm: 2700,
  });
  project = addPillar(project, project.floors[0].id, {
    kind: "drywall",
    position: { x: 20, y: 20 },
    rotation: 0,
    widthMm: 1000,
    depthMm: 500,
    heightMm: 2700,
  });
  const [first, second] = project.airTerminals.slice(-2);
  const prepared = {
    ...project,
    airTerminals: project.airTerminals.map((t) =>
      t.id === first.id
        ? { ...t, position: { x: 20, y: 20 }, roomId: "stale-room" }
        : t.id === second.id
          ? { ...t, position: center }
          : t,
    ),
  };
  const attached = attachTerminalsToStructures(prepared);
  // Quello stantio resta dov'era; l'altro è agganciato alla faccia sud.
  expect(
    attached.airTerminals.find((t) => t.id === first.id)!.position,
  ).toEqual({ x: 20, y: 20 });
  expect(
    attached.airTerminals.find((t) => t.id === second.id)!.position.y,
  ).toBeLessThan(center.y - 0.2);
  // Lo snap diretto solleva l'errore di dominio dedicato.
  expect(() =>
    snapTerminalPose(prepared, first.id, { x: 20, y: 20 }, snap),
  ).toThrow(MissingTerminalRoomError);
});

it("P6: lanciante dopo un successo, il primo snap resta e l'input non è mutato", () => {
  let project = addGuidedTerminal(guidedProjectFixture(), 500, "EDLS", "wall");
  project = addGuidedTerminal(project, 500, "EDLS", "wall");
  const room = project.rooms[0];
  const center = { ...room.centroid };
  project = addPillar(project, project.floors[0].id, {
    kind: "drywall",
    position: center,
    rotation: 0,
    widthMm: 1000,
    depthMm: 500,
    heightMm: 2700,
  });
  project = addPillar(project, project.floors[0].id, {
    kind: "drywall",
    position: { x: 20, y: 20 },
    rotation: 0,
    widthMm: 1000,
    depthMm: 500,
    heightMm: 2700,
  });
  const [first, second] = project.airTerminals.slice(-2);
  // Ordine invertito: il primo in lista aggancia, il secondo (stantio) lancia.
  const prepared = {
    ...project,
    airTerminals: project.airTerminals.map((t) =>
      t.id === second.id
        ? { ...t, position: { x: 20, y: 20 }, roomId: "stale-room" }
        : t.id === first.id
          ? { ...t, position: center }
          : t,
    ),
  };
  const before = JSON.stringify(prepared);
  const attached = attachTerminalsToStructures(prepared);
  expect(
    attached.airTerminals.find((t) => t.id === first.id)!.position.y,
  ).toBeLessThan(center.y - 0.2);
  expect(
    attached.airTerminals.find((t) => t.id === second.id)!.position,
  ).toEqual({ x: 20, y: 20 });
  expect(JSON.stringify(prepared)).toBe(before);
});
