import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  guidedTerminalPoint,
} from "../../../tests/guided-fixture";
import {
  createInstallation,
  ensureInstallations,
  removeInstallation,
} from "../installations";
import { applyManualDuctedSystem } from "./apply";
import {
  connectTerminalOnPlan,
  placeMachineOnPlan,
  saveTerminalOnPlan,
  moveDuctedDraft,
  placeDuctedDraft,
} from "./graphic-installation";
import { terminalAirflowBalance } from "../air-terminals/airflow-balance";
import { decodeProject, encodeProject } from "@/services/project/format";
import { projectSchema, type Project } from "@/schemas/project";
import { footprintInsideRoom } from "../geometry/footprint";
import { addRectangle, addWall } from "../project";
import { linearRunMembers } from "../air-terminals/linear-run";
import { duplicateSelection } from "../geometry/selection";
import { validateProject } from "../validation";
import { calculateEcoclimaBom } from "../air-terminals/commercial-bom";
import { airConnectionRoutes, routeBelowTerminals } from "./routes";
import { translateSelection, removeSelection } from "../geometry/selection";
import { movePlacedDevice } from "../geometry/move-device";
import { refreshDuctedBindings } from "./refresh";
import {
  addPlenumOnMachine,
  addTerminalPlenum,
  attachDirectTerminal,
} from "./attached-plenums";
import { placeSupplyPlenum } from "./placement";

function fixture() {
  let project = ensureInstallations(guidedProjectFixture());
  const system = project.hvacSystems[0];
  project = applyManualDuctedSystem(
    project,
    system.roomIds,
    { ...system.genericMachine!, maxAirflowM3h: 900 },
    system.id,
    system.installationId,
  );
  return placeMachineOnPlan(project, system.id, project.rooms[0].id, {
    x: 2,
    y: 4,
  });
}
function input(project: Project, lengths = [1000]) {
  return {
    ...guidedTerminalPoint(),
    color: "RAL9016",
    roomId: project.rooms[0].id,
    systemId: project.hvacSystems[0].id,
    use: "supply" as const,
    mounting: "ceiling" as const,
    lengthMm: lengths.reduce((sum, length) => sum + length, 0),
    ...(lengths.length > 1 ? { moduleLengthsMm: lengths } : {}),
  };
}

it("derives rooms from connections, clears them after disconnect and preserves the unconnected machine on save and deletion", () => {
  let project = refreshDuctedBindings(fixture());
  const machineId = project.hvacSystems[0].indoorUnits[0].id;
  expect(project.hvacSystems[0].roomIds).toEqual([]);
  project = saveTerminalOnPlan(project, input(project), { x: 4, y: 2 });
  expect(project.hvacSystems[0].roomIds).toEqual([]);
  project = connectTerminalOnPlan(
    project,
    project.airTerminals[0].id,
    project.hvacSystems[0].id,
  );
  expect(project.hvacSystems[0].roomIds).toEqual([project.rooms[0].id]);
  expect(project.rooms[0].systemType).toBe("ducted");
  project = connectTerminalOnPlan(project, project.airTerminals[0].id, null);
  expect(project.hvacSystems[0].roomIds).toEqual([]);
  expect(project.rooms[0].systemType).toBe("none");
  project = decodeProject(encodeProject(project));
  expect(project.hvacSystems[0].indoorUnits[0].id).toBe(machineId);
  expect(project.airTerminals[0].pendingSystemId).toBe(
    project.hvacSystems[0].id,
  );
  project = removeSelection(project, [
    { kind: "device", id: project.airTerminals[0].id },
  ]);
  expect(project.hvacSystems[0].indoorUnits[0].id).toBe(machineId);
});

it("connects a terminal in a new room without selecting served rooms beforehand", () => {
  let project = fixture();
  project = addWall(
    project,
    project.floors[0].id,
    { x: 4, y: 0 },
    { x: 4, y: Math.max(...project.walls.map((wall) => wall.end.y)) },
  );
  const targetRoom = project.rooms.find((room) => room.centroid.x > 4)!;
  project = saveTerminalOnPlan(
    project,
    {
      ...input(project),
      roomId: targetRoom.id,
    },
    { x: 6, y: 2 },
  );
  const systemId = project.hvacSystems[0].id;
  const connected = connectTerminalOnPlan(
    project,
    project.airTerminals[0].id,
    systemId,
  );
  expect(connected.hvacSystems[0].roomIds).toEqual([targetRoom.id]);
  expect(connected.hvacSystems[0].indoorUnits[0].roomId).not.toBe(
    targetRoom.id,
  );
  expect(connected.installations[0].roomIds).toContain(targetRoom.id);
  expect(connected.airTerminals[0].requiredAirflowM3h).toBe(900);
  expect(() => decodeProject(encodeProject(connected))).not.toThrow();
});

it("connects configured devices across an undrawn gap while retaining floor checks and save compatibility", () => {
  let p = fixture();
  p = addRectangle(p, p.floors[0].id, {
    width: 6,
    length: 5,
    height: 2.7,
    name: "Stanza separata",
    origin: { x: 20, y: 0 },
  });
  const room = p.rooms.find((r) => r.centroid.x > 20)!;
  p = saveTerminalOnPlan(p, { ...input(p), roomId: room.id }, room.centroid);
  const terminalId = p.airTerminals.at(-1)!.id;
  let connected = connectTerminalOnPlan(p, terminalId, p.hvacSystems[0].id);
  expect(
    connected.airTerminals.find((t) => t.id === terminalId)?.systemId,
  ).toBe(p.hvacSystems[0].id);
  // Nessun plenum implicito: prima del corpo separato non esiste un tubo.
  expect(airConnectionRoutes(connected, p.floors[0].id)).toEqual([]);
  // Association and saving work across an undrawn gap; a physical hose must not cross outdoors.
  connected = addTerminalPlenum(connected, terminalId);
  expect(
    airConnectionRoutes({ ...connected, ducts: [] }, p.floors[0].id)[0].points,
  ).toEqual([]);
  expect(() => decodeProject(encodeProject(connected))).not.toThrow();
  p.airTerminals.at(-1)!.floorId = "another-floor";
  expect(() =>
    connectTerminalOnPlan(p, terminalId, p.hvacSystems[0].id),
  ).toThrow(/stesso piano/);
});

it("shows graphical connections in 3D along the same plan route without changing project data", () => {
  const base = fixture();
  const saved = saveTerminalOnPlan(base, input(base), { x: 4, y: 2 });
  const terminalId = saved.airTerminals[0].id;
  let connected = connectTerminalOnPlan(
    saved,
    terminalId,
    saved.hvacSystems[0].id,
  );
  connected = addTerminalPlenum(connected, terminalId);
  // Il corpo separato genera i flessibili salvati: qui si prova il percorso proposto.
  const proposal = { ...connected, ducts: [] };
  const before = JSON.stringify(proposal);
  const [connection] = airConnectionRoutes(proposal, proposal.floors[0].id);
  const machine = connected.hvacSystems[0].indoorUnits[0];
  const start = connection.points[0];
  expect(
    (start.y - machine.position.y) * Math.cos(machine.rotation) -
      (start.x - machine.position.x) * Math.sin(machine.rotation),
  ).toBeGreaterThan(machine.depthMm / 2000);
  // The hose ends at the plenum collar, not at the grille face centre.
  const collar = connected.plenums[0];
  expect(
    Math.abs(connection.points.at(-1)!.elevationM - collar.elevationM!),
  ).toBeLessThanOrEqual(collar.heightMm / 2000);
  expect(connection.diameterMm).toBeGreaterThan(70);
  expect(
    connection.points.every((point) => Number.isFinite(point.elevationM)),
  ).toBe(true);
  expect(airConnectionRoutes(proposal, "other-floor")).toEqual([]);
  expect(
    airConnectionRoutes(
      connectTerminalOnPlan(proposal, terminalId, null),
      proposal.floors[0].id,
    ),
  ).toEqual([]);
  expect(JSON.stringify(proposal)).toBe(before);
});

it.each([0, Math.PI / 4, Math.PI / 2])(
  "passes below a crossed terminal at rotation %s while preserving endpoint heights",
  (rotation) => {
    const base = fixture();
    const saved = saveTerminalOnPlan(base, input(base), { x: 4, y: 2 });
    const obstacle = {
      ...saved.airTerminals[0],
      rotation,
      position: { x: 4, y: 3 },
      elevationM: 2.6,
    };
    const project = { ...saved, airTerminals: [obstacle] };
    const points = [
      { x: 2, y: 3, elevationM: 2.7 },
      { x: 6, y: 3, elevationM: 2.7 },
    ];
    const before = JSON.stringify(project);
    const route = routeBelowTerminals(
      project,
      obstacle.floorId,
      points,
      [],
      0.035,
    );
    expect(route[0]).toEqual(points[0]);
    expect(route.at(-1)).toEqual(points.at(-1));
    expect(
      route
        .slice(1, -1)
        .every(
          (point) =>
            point.elevationM + 0.035 <= obstacle.elevationM - 0.02 + 1e-9,
        ),
    ).toBe(true);
    expect(route.slice(1, -1).map(({ x, y }) => ({ x, y }))).toEqual(
      points.map(({ x, y }) => ({ x, y })),
    );
    expect(
      routeBelowTerminals(
        project,
        obstacle.floorId,
        points,
        [obstacle.id],
        0.035,
      ),
    ).toBe(points);
    expect(routeBelowTerminals(project, "other-floor", points, [], 0.035)).toBe(
      points,
    );
    const below = points.map((point) => ({ ...point, elevationM: 2.4 }));
    expect(
      routeBelowTerminals(project, obstacle.floorId, below, [], 0.035),
    ).toBe(below);
    const distant = points.map((point) => ({ ...point, y: 5 }));
    expect(
      routeBelowTerminals(project, obstacle.floorId, distant, [], 0.035),
    ).toBe(distant);
    expect(JSON.stringify(project)).toBe(before);
  },
);

it("saves wall terminals without any plenum data through edits and export", () => {
  const base = fixture();
  const wallPoint = guidedTerminalPoint("EDLH");
  const saved = saveTerminalOnPlan(
    base,
    { ...input(base), ...wallPoint, mounting: "wall" },
    { x: 4, y: 0 },
  );
  const first = saved.airTerminals[0];
  expect(first.mounting).toBe("wall");
  expect(first.wallId).not.toBeNull();
  expect(first.elevationM).toBeLessThan(base.rooms[0].heightM);
  expect(first.plenumId).toBeNull();
  expect(saved.plenums).toEqual([]);
  const two = saveTerminalOnPlan(
    saved,
    { ...input(saved), ...wallPoint, mounting: "wall" },
    { x: 4, y: 2 },
  );
  const edited = saveTerminalOnPlan(
    two,
    { ...input(two, [2000]), ...wallPoint, mounting: "wall" },
    first.position,
    first.id,
  );
  const restored = decodeProject(encodeProject(edited));
  // La bocchetta non porta dati del plenum: i corpi restano separati.
  expect(restored.plenums).toEqual([]);
  expect(restored.airTerminals.every((item) => item.plenumId === null)).toBe(
    true,
  );
  expect(
    restored.airTerminals.some((item) =>
      Object.keys(item.commercialOptions ?? {}).some((key) =>
        /plenum|connection/i.test(key),
      ),
    ),
  ).toBe(false);
});

it("passa una bocchetta da parete a soffitto senza bloccarla sul contorno", () => {
  const base = fixture();
  const wallPoint = guidedTerminalPoint("EDLH");
  let project = saveTerminalOnPlan(
    base,
    { ...input(base), ...wallPoint, mounting: "wall" },
    { x: 4, y: 0 },
  );
  const first = project.airTerminals[0];
  expect(first.mounting).toBe("wall");
  project = saveTerminalOnPlan(
    project,
    {
      ...input(project),
      familyCode: first.family,
      variantId: first.productId,
      operatingPointIndex: first.operatingPointIndex ?? 0,
      color: first.color,
      style: first.style,
      finish: first.finish,
      mounting: "ceiling",
    },
    first.position,
    first.id,
  );
  const moved = project.airTerminals.find((item) => item.id === first.id)!;
  const room = project.rooms.find((item) => item.id === moved.roomId)!;
  expect(moved.mounting).toBe("ceiling");
  expect(moved.wallId).toBeNull();
  expect(
    footprintInsideRoom(
      room,
      moved.position,
      moved.widthMm / 1000,
      moved.heightMm / 1000,
      moved.rotation,
    ),
  ).toBe(true);
  expect(projectSchema.safeParse(refreshDuctedBindings(project)).success).toBe(
    true,
  );
});

it("moves legacy terminal plenum options to the separate body without changing its dimensions", () => {
  const base = fixture();
  let p = saveTerminalOnPlan(base, input(base), { x: 4, y: 2 });
  const terminalId = p.airTerminals[0].id;
  p = connectTerminalOnPlan(p, terminalId, p.hvacSystems[0].id);
  p = addTerminalPlenum(p, terminalId);
  const raw = JSON.parse(encodeProject(p));
  delete raw.plenums[0].connectionPosition;
  delete raw.plenums[0].shape;
  raw.airTerminals[0].commercialOptions = {
    ...raw.airTerminals[0].commercialOptions,
    insulatedPlenum: true,
    plenumMaterial: "galvanized",
    plenumShape: "trapezoidal",
    connectionPosition: "custom",
    connectionNote: "legacy",
  };
  const restored = decodeProject(JSON.stringify(raw));
  const options = restored.airTerminals[0].commercialOptions ?? {};
  expect(Object.keys(options)).not.toContain("insulatedPlenum");
  expect(Object.keys(options)).not.toContain("plenumMaterial");
  expect(Object.keys(options)).not.toContain("connectionPosition");
  expect(restored.plenums).toHaveLength(1);
  expect(restored.plenums[0].attachmentId).toBe(terminalId);
  expect(restored.plenums[0].material).toBe("insulated");
  expect(restored.plenums[0]).toMatchObject({
    widthMm: p.plenums[0].widthMm,
    heightMm: p.plenums[0].heightMm,
    depthMm: p.plenums[0].depthMm,
    connectionNote: "legacy",
    shape: "trapezoidal",
  });
  // EDLS ammette solo lo stacco laterale: la vecchia scelta "custom" non è
  // valida e ricade sul lato di catalogo.
  expect(restored.plenums[0].connectionPosition).toBeUndefined();
  expect(decodeProject(encodeProject(restored))).toEqual(restored);
});

it("requires an explicit terminal color before saving", () => {
  const base = fixture();
  for (const color of [undefined, "", "   "])
    expect(() =>
      saveTerminalOnPlan(base, { ...input(base), color }, { x: 4, y: 2 }),
    ).toThrow("Scegli il colore");
  const saved = saveTerminalOnPlan(base, input(base), { x: 4, y: 2 });
  expect(saved.airTerminals.at(-1)?.color).toBe("RAL9016");
});

it("saves explicitly requested custom lengths without assigning a catalogue price", () => {
  const base = fixture();
  const custom = { ...input(base, [1100]), customLength: true };
  expect(() =>
    saveTerminalOnPlan(
      base,
      { ...custom, customLength: false },
      { x: 4, y: 2 },
    ),
  ).toThrow("catalogo");
  const saved = saveTerminalOnPlan(base, custom, { x: 4, y: 2 });
  const restored = decodeProject(encodeProject(saved));
  expect(restored.airTerminals.at(-1)?.widthMm).toBe(1100);
  const line = calculateEcoclimaBom(restored).lines.find(
    (item) => item.kind === "terminal",
  );
  expect(line?.unitPriceCents).toBeNull();
  expect(line?.reason).toContain("quotazione a Ecoclima");
  for (const lengthMm of [0, -1, NaN, 10001])
    expect(() =>
      saveTerminalOnPlan(base, { ...custom, lengthMm }, { x: 4, y: 2 }),
    ).toThrow();
  expect(() =>
    saveTerminalOnPlan(
      base,
      { ...input(base, [1100, 1000]), customLength: true },
      { x: 4, y: 2 },
    ),
  ).toThrow("catalogo");
});

it("persists incomplete machines and terminals without model data or calculation entries, and opens v5 projects", () => {
  const base = fixture();
  const legacy = { ...base, schemaVersion: 5 };
  const restoredLegacy = decodeProject(JSON.stringify(legacy));
  expect(restoredLegacy.hvacSystems).toEqual(
    base.hvacSystems.map((system) => ({ ...system, roomIds: [] })),
  );
  const empty = { ...base, hvacSystems: [], airTerminals: [] };
  let project = placeDuctedDraft(
    empty,
    base.installations[0].id,
    base.rooms[0].id,
    { x: 4, y: 2 },
    "terminal",
  );
  project = placeDuctedDraft(
    project,
    base.installations[0].id,
    base.rooms[0].id,
    { x: 2, y: 4 },
    "machine",
  );
  const restored = decodeProject(encodeProject(project));
  expect(restored.ductedDrafts).toEqual(project.ductedDrafts);
  expect(restored.hvacSystems).toHaveLength(0);
  expect(restored.airTerminals).toHaveLength(0);
  expect(
    validateProject(restored).filter(
      (item) => item.code === "ducted-incomplete",
    ),
  ).toHaveLength(2);
  expect(calculateEcoclimaBom(restored).lines).toHaveLength(0);
  expect(
    removeInstallation(restored, base.installations[0].id).ductedDrafts,
  ).toEqual([]);
  expect(() =>
    placeDuctedDraft(
      empty,
      base.installations[0].id,
      base.rooms[0].id,
      { x: NaN, y: 2 },
      "terminal",
    ),
  ).toThrow();
  expect(() =>
    projectSchema.parse({
      ...restored,
      ductedDrafts: [{ ...project.ductedDrafts[0], installationId: "missing" }],
    }),
  ).toThrow();
});

it("configures a terminal before any machine without assigning one; catalog options are enforced", () => {
  const base = fixture();
  const empty = { ...base, hvacSystems: [] };
  const draft = placeDuctedDraft(
    empty,
    base.installations[0].id,
    base.rooms[0].id,
    { x: 4, y: 2 },
    "terminal",
  );
  const independent = {
    ...input(base),
    systemId: null,
    installationId: base.installations[0].id,
  };
  const saved = saveTerminalOnPlan(
    draft,
    independent,
    { x: 4, y: 2 },
    undefined,
    draft.ductedDrafts[0].id,
  );
  expect(saved.ductedDrafts).toEqual([]);
  expect(saved.airTerminals[0]).toMatchObject({
    systemId: null,
    requiredAirflowM3h: 0,
    installationId: base.installations[0].id,
  });
  expect(saved.airTerminals[0].pendingSystemId).toBeUndefined();
  expect(decodeProject(encodeProject(saved)).airTerminals).toEqual(
    saved.airTerminals,
  );
  expect(() =>
    saveTerminalOnPlan(
      draft,
      { ...independent, color: "inesistente" },
      { x: 4, y: 2 },
    ),
  ).toThrow("catalogo");
  expect(() =>
    saveTerminalOnPlan(
      draft,
      { ...independent, lengthMm: 999 },
      { x: 4, y: 2 },
    ),
  ).toThrow("catalogo");
  expect(() =>
    connectTerminalOnPlan(saved, saved.airTerminals[0].id, "missing"),
  ).toThrow();
});

it("moves and copies incomplete room contents, and removes them with the room", () => {
  const base = fixture();
  const project = placeDuctedDraft(
    { ...base, hvacSystems: [] },
    base.installations[0].id,
    base.rooms[0].id,
    { x: 4, y: 2 },
    "terminal",
  );
  const selection = [{ kind: "room" as const, id: base.rooms[0].id }];
  const moved = translateSelection(project, selection, { x: 12, y: 0 });
  expect(moved.ductedDrafts?.[0].position).toEqual({ x: 16, y: 2 });
  const copied = duplicateSelection(project, selection, { x: 12, y: 0 });
  expect(copied.ductedDrafts).toHaveLength(2);
  expect(copied.ductedDrafts?.[1].id).not.toBe(project.ductedDrafts[0].id);
  expect(() => projectSchema.parse(copied)).not.toThrow();
  expect(removeSelection(project, selection).ductedDrafts).toEqual([]);
});

it("keeps terminal identity, elevation and accessories when editing catalog length", () => {
  const base = fixture();
  const saved = saveTerminalOnPlan(base, input(base), { x: 4, y: 2 });
  const before = {
    ...saved.airTerminals[0],
    productCode: "Codice storico",
    elevationM: base.rooms[0].heightM,
    commercialOptions: {
      fixingBridges: false,
      continuityKit: false,
    },
  };
  const changed = saveTerminalOnPlan(
    { ...saved, airTerminals: [before] },
    input(saved, [2000]),
    { x: 4, y: 2 },
    before.id,
  );
  expect(changed.airTerminals[0]).toMatchObject({
    id: before.id,
    elevationM: base.rooms[0].heightM,
    productCode: "Codice storico",
    widthMm: 2000,
    commercialOptions: {
      fixingBridges: false,
      continuityKit: false,
    },
  });
});

it("saves an unconnected 2+1 point, its intended machine and modules without consuming flow", () => {
  const original = fixture();
  const project = saveTerminalOnPlan(original, input(original, [2000, 1000]), {
    x: 4,
    y: 2,
  });
  expect(original.airTerminals).toHaveLength(0);
  expect(project.airTerminals.map((terminal) => terminal.widthMm)).toEqual([
    2000, 1000,
  ]);
  expect(
    project.airTerminals.every(
      (terminal) =>
        terminal.systemId === null &&
        terminal.pendingSystemId === project.hvacSystems[0].id,
    ),
  ).toBe(true);
  expect(
    terminalAirflowBalance(project, project.hvacSystems[0].id, "supply")
      .remaining,
  ).toBe(900);
  const restored = decodeProject(encodeProject(project));
  expect(restored.airTerminals).toEqual(project.airTerminals);
  const connected = connectTerminalOnPlan(
    restored,
    restored.airTerminals[1].id,
    restored.hvacSystems[0].id,
  );
  const capacity = connected.airTerminals.reduce(
    (sum, terminal) => sum + terminal.availableAirflowM3h,
    0,
  );
  expect(
    connected.airTerminals.every(
      (terminal) =>
        terminal.systemId === project.hvacSystems[0].id &&
        !terminal.pendingSystemId,
    ),
  ).toBe(true);
  expect(
    terminalAirflowBalance(connected, project.hvacSystems[0].id, "supply")
      .remaining,
  ).toBe(Math.max(0, 900 - capacity));
  const disconnected = connectTerminalOnPlan(
    connected,
    connected.airTerminals[0].id,
    null,
  );
  expect(
    disconnected.airTerminals.every(
      (terminal) => terminal.pendingSystemId === project.hvacSystems[0].id,
    ),
  ).toBe(true);
  expect(
    terminalAirflowBalance(disconnected, project.hvacSystems[0].id, "supply")
      .remaining,
  ).toBe(900);
  expect(() => projectSchema.parse(disconnected)).not.toThrow();
});

it("changes length and modularity on a connected point without adding a second point or losing its association", () => {
  let project = fixture();
  project = saveTerminalOnPlan(project, input(project), { x: 4, y: 2 });
  project = connectTerminalOnPlan(
    project,
    project.airTerminals[0].id,
    project.hvacSystems[0].id,
  );
  const savedId = project.airTerminals[0].id;
  const changed = saveTerminalOnPlan(
    project,
    input(project, [2000, 1000]),
    { x: 4, y: 2 },
    savedId,
  );
  expect(changed.airTerminals).toHaveLength(2);
  expect(
    changed.airTerminals.every(
      (terminal) => terminal.systemId === project.hvacSystems[0].id,
    ),
  ).toBe(true);
  expect(linearRunMembers(changed, changed.airTerminals[1])).toHaveLength(2);
  const single = saveTerminalOnPlan(
    changed,
    input(changed),
    { x: 4, y: 2 },
    changed.airTerminals[1].id,
  );
  expect(single.airTerminals).toHaveLength(1);
  expect(single.airTerminals[0].position).toEqual({ x: 4, y: 2 });
  expect(() => projectSchema.parse(single)).not.toThrow();
});

it("keeps independent balances for two machines in the same room and installation", () => {
  let project = fixture();
  const first = project.hvacSystems[0];
  project = applyManualDuctedSystem(
    project,
    first.roomIds,
    { ...first.genericMachine!, model: "Seconda macchina", maxAirflowM3h: 500 },
    null,
    first.installationId,
  );
  const second = project.hvacSystems[1];
  project = placeMachineOnPlan(project, second.id, project.rooms[0].id, {
    x: 6,
    y: 4,
  });
  project = saveTerminalOnPlan(
    project,
    { ...input(project), systemId: second.id },
    { x: 4, y: 2 },
  );
  project = connectTerminalOnPlan(
    project,
    project.airTerminals[0].id,
    second.id,
  );
  const capacity = project.airTerminals[0].availableAirflowM3h;
  expect(
    terminalAirflowBalance(project, first.id, "supply", project.rooms[0].id),
  ).toMatchObject({ required: 0, installed: 0, remaining: 0 });
  expect(
    terminalAirflowBalance(project, second.id, "supply", project.rooms[0].id),
  ).toMatchObject({
    required: 500,
    installed: capacity,
    remaining: Math.max(0, 500 - capacity),
  });
  const reassigned = connectTerminalOnPlan(
    project,
    project.airTerminals[0].id,
    first.id,
  );
  expect(
    terminalAirflowBalance(reassigned, second.id, "supply").installed,
  ).toBe(0);
  expect(terminalAirflowBalance(reassigned, first.id, "supply").installed).toBe(
    capacity,
  );
});

it("deletes pending points with their intended installation and rejects incoherent pending references", () => {
  let project = fixture();
  project = saveTerminalOnPlan(project, input(project), { x: 4, y: 2 });
  expect(
    removeInstallation(project, project.installations[0].id).airTerminals,
  ).toHaveLength(0);
  expect(() =>
    projectSchema.parse({
      ...project,
      airTerminals: [
        { ...project.airTerminals[0], pendingSystemId: "missing" },
      ],
    }),
  ).toThrow();
});

it("copies a room with pending terminals without linking the copied points to the original machine", () => {
  let project = fixture();
  project = saveTerminalOnPlan(project, input(project), { x: 4, y: 2 });
  const copied = duplicateSelection(
    project,
    [{ kind: "room", id: project.rooms[0].id }],
    { x: 12, y: 0 },
  );
  expect(copied.airTerminals).toHaveLength(2);
  expect(copied.airTerminals[1].pendingSystemId).not.toBe(
    project.hvacSystems[0].id,
  );
  expect(() => projectSchema.parse(copied)).not.toThrow();
});

it("rejects invalid requests, recenters out-of-room positions and rejects missing dimensions, incompatible machines and locked modules without mutating the original", () => {
  const project = fixture();
  const snapshot = structuredClone(project);
  expect(() =>
    saveTerminalOnPlan(project, input(project), { x: 4, y: 2 }, "missing"),
  ).toThrow("non esiste più");
  expect(() =>
    placeMachineOnPlan(
      project,
      project.hvacSystems[0].id,
      project.rooms[0].id,
      { x: 0, y: 0 },
    ),
  ).toThrow("rientrare");
  const pushed = saveTerminalOnPlan(project, input(project, [2000, 1000]), {
    x: 0.2,
    y: 2,
  });
  const pushedRoom = pushed.rooms.find(
    (room) => room.id === pushed.airTerminals[0].roomId,
  )!;
  expect(
    pushed.airTerminals.every((terminal) =>
      footprintInsideRoom(
        pushedRoom,
        terminal.position,
        terminal.widthMm / 1000,
        terminal.heightMm / 1000,
        terminal.rotation,
      ),
    ),
  ).toBe(true);
  expect(pushed.airTerminals.some((terminal) => terminal.position.x === 0.2)).toBe(
    false,
  );
  expect(() =>
    saveTerminalOnPlan(project, input(project), { x: NaN, y: 2 }),
  ).toThrow();
  const unplaced = {
    ...project,
    hvacSystems: project.hvacSystems.map((system) => ({
      ...system,
      genericMachine: { ...system.genericMachine!, widthMm: undefined },
      indoorUnits: [],
    })),
  };
  expect(() =>
    placeMachineOnPlan(
      unplaced,
      project.hvacSystems[0].id,
      project.rooms[0].id,
      { x: 2, y: 4 },
    ),
  ).toThrow("dimensioni");
  let configured = saveTerminalOnPlan(project, input(project, [2000, 1000]), {
    x: 4,
    y: 2,
  });
  configured = addRectangle(configured, configured.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    origin: { x: 10, y: 0 },
    name: "Non servito",
  });
  const wrong = {
    ...configured,
    hvacSystems: configured.hvacSystems.map((system) => ({
      ...system,
      roomIds: [configured.rooms[1].id],
    })),
  };
  expect(
    connectTerminalOnPlan(
      wrong,
      configured.airTerminals[0].id,
      project.hvacSystems[0].id,
    ).hvacSystems[0].roomIds,
  ).toEqual([configured.rooms[0].id]);
  configured.airTerminals[1].locked = true;
  expect(() =>
    connectTerminalOnPlan(
      configured,
      configured.airTerminals[0].id,
      project.hvacSystems[0].id,
    ),
  ).toThrow("Sbloccare");
  expect(() =>
    saveTerminalOnPlan(
      configured,
      input(configured),
      { x: 4, y: 2 },
      configured.airTerminals[0].id,
    ),
  ).toThrow("Sbloccare");
  expect(project).toEqual(snapshot);
});

it("moves a terminal to the independent installation of its new machine", () => {
  let project = fixture();
  const first = project.hvacSystems[0];
  project = saveTerminalOnPlan(project, input(project), { x: 4, y: 2 });
  project = connectTerminalOnPlan(
    project,
    project.airTerminals[0].id,
    first.id,
  );
  project = createInstallation(project, "ducted", project.rooms[0].id);
  const installationId = project.installations.at(-1)!.id;
  project = applyManualDuctedSystem(
    project,
    first.roomIds,
    { ...first.genericMachine!, model: "Indipendente", maxAirflowM3h: 500 },
    null,
    installationId,
  );
  const second = project.hvacSystems.at(-1)!;
  project = placeMachineOnPlan(project, second.id, project.rooms[0].id, {
    x: 6,
    y: 4,
  });
  const connected = connectTerminalOnPlan(
    project,
    project.airTerminals[0].id,
    second.id,
  );
  expect(connected.airTerminals[0]).toMatchObject({
    systemId: second.id,
    installationId,
  });
  expect(terminalAirflowBalance(connected, first.id, "supply").installed).toBe(
    0,
  );
  expect(
    terminalAirflowBalance(connected, second.id, "supply").installed,
  ).toBeGreaterThan(0);
  expect(
    removeInstallation(connected, first.installationId!).airTerminals,
  ).toHaveLength(1);
  expect(
    decodeProject(encodeProject(connected)).airTerminals[0].installationId,
  ).toBe(installationId);
});

it("moves an incomplete machine to another room without making it a served room", () => {
  let project = ensureInstallations(guidedProjectFixture());
  project = addRectangle(project, project.floors[0].id, {
    width: 20,
    length: 18,
    height: 4,
    name: "Sala enorme",
    origin: { x: 20, y: 0 },
  });
  const installationId = project.installations.find(
    (item) => item.type === "ducted",
  )!.id;
  const target = project.rooms[1];
  project = placeDuctedDraft(
    { ...project, hvacSystems: [] },
    installationId,
    project.rooms[0].id,
    { x: 4, y: 2 },
    "machine",
  );
  const draftId = project.ductedDrafts![0].id;
  expect(
    project.installations.find((item) => item.id === installationId)!.roomIds,
  ).toEqual([project.rooms[0].id]);
  const moved = moveDuctedDraft(project, draftId, target.centroid);
  expect(moved.ductedDrafts).toHaveLength(1);
  expect(moved.ductedDrafts![0]).toMatchObject({
    id: draftId,
    roomId: target.id,
    floorId: target.floorId,
    position: target.centroid,
  });
  expect(
    moved.installations.find((item) => item.id === installationId)!.roomIds,
  ).toEqual([project.rooms[0].id]);
  expect(() => projectSchema.parse(moved)).not.toThrow();
  expect(() => moveDuctedDraft(project, draftId, { x: -5, y: -5 })).toThrow(
    "Scegli un punto in un ambiente valido",
  );
});

it("keeps a placed machine assigned to the room it is moved into", () => {
  let project = fixture();
  project = addRectangle(project, project.floors[0].id, {
    width: 6,
    length: 5,
    height: 2.7,
    name: "Sala enorme",
    origin: { x: 20, y: 0 },
  });
  const unit = project.hvacSystems[0].indoorUnits[0];
  const target = project.rooms[1];
  const moved = movePlacedDevice(project, unit.id, target.centroid);
  expect(moved.hvacSystems[0].indoorUnits[0]).toMatchObject({
    id: unit.id,
    roomId: target.id,
    position: target.centroid,
  });
  expect(() => projectSchema.parse(moved)).not.toThrow();
});

it("placeDuctedDraft eredita scenarioId/exclusions dall'impianto e lo spostamento li conserva", () => {
  let project = ensureInstallations(guidedProjectFixture());
  project = addRectangle(project, project.floors[0].id, {
    width: 20,
    length: 18,
    height: 4,
    name: "Sala enorme",
    origin: { x: 20, y: 0 },
  });
  const installationId = project.installations.find(
    (item) => item.type === "ducted",
  )!.id;
  const patchInstallation = (
    patch: (item: Project["installations"][number]) => Project["installations"][number],
  ): Project => ({
    ...project,
    hvacSystems: [],
    installations: project.installations.map((item) =>
      item.id === installationId ? patch(item) : item,
    ),
  });
  const excluded = patchInstallation((item) => ({
    ...item,
    scenarioExclusions: ["scen-x"],
  }));
  const placed = placeDuctedDraft(
    excluded,
    installationId,
    project.rooms[0].id,
    { x: 4, y: 2 },
    "machine",
  );
  const draft = placed.ductedDrafts!.at(-1)!;
  expect(draft.scenarioExclusions).toEqual(["scen-x"]);
  expect(draft.scenarioId).toBeUndefined();
  expect(draft.scenarioExclusions).not.toBe(
    excluded.installations.find((item) => item.id === installationId)
      ?.scenarioExclusions,
  );
  const moved = moveDuctedDraft(placed, draft.id, project.rooms[1].centroid);
  expect(moved.ductedDrafts!.at(-1)?.scenarioExclusions).toEqual(["scen-x"]);

  const assigned = patchInstallation((item) => ({
    ...item,
    scenarioId: "scen-y",
  }));
  const placedAssigned = placeDuctedDraft(
    assigned,
    installationId,
    project.rooms[0].id,
    { x: 4, y: 2 },
    "machine",
  );
  expect(placedAssigned.ductedDrafts!.at(-1)).toMatchObject({
    scenarioId: "scen-y",
  });
});

// Controsoffitto a 2,40 m: macchina e bocchetta a soffitto condividono la
// stessa fascia Z, così l'overlap in pianta è anche collisione fisica.
function withLowCeiling(project: Project): Project {
  return {
    ...project,
    rooms: project.rooms.map((room, index) =>
      index === 0 ? { ...room, ceilingHeightM: 2.4 } : room,
    ),
  };
}

it("rifiuta una bocchetta salvata sopra la macchina canalizzata", () => {
  const project = withLowCeiling(fixture());
  const unit = project.hvacSystems[0].indoorUnits[0];
  expect(() =>
    saveTerminalOnPlan(project, input(project), unit.position),
  ).toThrow(/sovrappone alla macchina/);
});

it("rifiuta una bocchetta salvata sopra il plenum della macchina", () => {
  let project = withLowCeiling(fixture());
  project = placeSupplyPlenum(project, project.hvacSystems[0].id);
  const plenum = project.plenums.find(
    (item) => item.systemId === project.hvacSystems[0].id,
  )!;
  expect(() =>
    saveTerminalOnPlan(project, input(project), plenum.position),
  ).toThrow(/sovrappone al plenum/);
});

it("rifiuta il collegamento di una bocchetta già sopra la macchina o il suo plenum libero", () => {
  const project = withLowCeiling(fixture());
  const saved = saveTerminalOnPlan(project, input(project), { x: 4, y: 2 });
  const unit = saved.hvacSystems[0].indoorUnits[0];
  const dirty = {
    ...saved,
    airTerminals: saved.airTerminals.map((terminal) => ({
      ...terminal,
      position: unit.position,
    })),
  };
  expect(() =>
    connectTerminalOnPlan(
      dirty,
      dirty.airTerminals[0].id,
      dirty.hvacSystems[0].id,
    ),
  ).toThrow(/sovrappone alla macchina/);
  // Plenum macchina libero che il collegamento assegnerebbe: già intersecato.
  let withPlenum = placeSupplyPlenum(saved, saved.hvacSystems[0].id);
  const plenum = withPlenum.plenums.find(
    (item) => item.systemId === withPlenum.hvacSystems[0].id,
  )!;
  withPlenum = {
    ...withPlenum,
    airTerminals: withPlenum.airTerminals.map((terminal) => ({
      ...terminal,
      position: plenum.position,
    })),
  };
  expect(() =>
    connectTerminalOnPlan(
      withPlenum,
      withPlenum.airTerminals[0].id,
      withPlenum.hvacSystems[0].id,
    ),
  ).toThrow(/sovrappone al plenum/);
});

it("la validation segnala la bocchetta sopra macchina/plenum ed esenta il diretto sul suo plenum", () => {
  const project = withLowCeiling(fixture());
  const saved = saveTerminalOnPlan(project, input(project), { x: 4, y: 2 });
  expect(
    validateProject(saved).filter(
      (check) => check.code === "terminalMachineCollision",
    ),
  ).toEqual([]);
  const unit = saved.hvacSystems[0].indoorUnits[0];
  const dirty = {
    ...saved,
    airTerminals: saved.airTerminals.map((terminal) => ({
      ...terminal,
      position: unit.position,
    })),
  };
  const issues = validateProject(dirty).filter(
    (check) => check.code === "terminalMachineCollision",
  );
  expect(issues).toHaveLength(1);
  expect(issues[0]).toMatchObject({
    status: "invalid",
    message: `${dirty.rooms[0].name}: bocchetta sovrapposta alla macchina canalizzata`,
  });
  // Bocchetta diretta sotto il suo plenum: esente, nessuna issue.
  let direct = connectTerminalOnPlan(
    saved,
    saved.airTerminals[0].id,
    saved.hvacSystems[0].id,
  );
  direct = addPlenumOnMachine(direct, unit.id);
  const machinePlenum = direct.plenums.find(
    (item) => item.systemId === direct.hvacSystems[0].id,
  )!;
  direct = attachDirectTerminal(
    direct,
    machinePlenum.id,
    direct.airTerminals[0].id,
  );
  expect(
    validateProject(direct).filter(
      (check) => check.code === "terminalMachineCollision",
    ),
  ).toEqual([]);
});

it("in saveTerminalOnPlan la collisione con una macchina NON target non blocca, quella col target sì", () => {
  let project = withLowCeiling(fixture());
  const first = project.hvacSystems[0];
  project = applyManualDuctedSystem(
    project,
    first.roomIds,
    { ...first.genericMachine!, model: "Seconda macchina", maxAirflowM3h: 500 },
    null,
    first.installationId,
  );
  const second = project.hvacSystems.at(-1)!;
  project = placeMachineOnPlan(project, second.id, project.rooms[0].id, {
    x: 6,
    y: 4,
  });
  const firstUnit = project.hvacSystems[0].indoorUnits[0];
  const secondUnit = project.hvacSystems[1].indoorUnits[0];
  // Sopra la prima macchina ma il target è la seconda: consentito.
  const saved = saveTerminalOnPlan(
    project,
    { ...input(project), systemId: second.id },
    firstUnit.position,
  );
  expect(saved.airTerminals.at(-1)?.position).toEqual(firstUnit.position);
  // Sopra la macchina target: rifiutato.
  expect(() =>
    saveTerminalOnPlan(
      project,
      { ...input(project), systemId: second.id },
      secondUnit.position,
    ),
  ).toThrow(/sovrappone alla macchina/);
});

it("in saveTerminalOnPlan il plenum proprio del terminale resta esente", () => {
  let project = withLowCeiling(fixture());
  project = saveTerminalOnPlan(project, input(project), { x: 4, y: 2 });
  const terminalId = project.airTerminals[0].id;
  project = connectTerminalOnPlan(
    project,
    terminalId,
    project.hvacSystems[0].id,
  );
  project = addTerminalPlenum(project, terminalId);
  const ownPlenum = project.plenums.find(
    (item) => item.attachmentId === terminalId,
  )!;
  expect(ownPlenum).toBeTruthy();
  const resaved = saveTerminalOnPlan(
    project,
    input(project),
    ownPlenum.position,
    terminalId,
  );
  expect(
    resaved.airTerminals.find((item) => item.id === terminalId)?.plenumId,
  ).toBe(ownPlenum.id);
});

it("un terminale pending senza sistema si salva sopra una macchina altrui (nessun assert)", () => {
  const project = withLowCeiling(fixture());
  const unit = project.hvacSystems[0].indoorUnits[0];
  const saved = saveTerminalOnPlan(
    project,
    { ...input(project), systemId: null },
    unit.position,
  );
  expect(saved.airTerminals.at(-1)).toMatchObject({
    systemId: null,
    position: unit.position,
  });
});
