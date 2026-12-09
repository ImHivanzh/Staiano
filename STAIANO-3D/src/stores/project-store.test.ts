import { beforeEach, expect, it, vi } from "vitest";
import { useProjectStore } from "./project-store";
import { optimizePlenumPortOrders } from "@/domain/ducted/auto-ports";

vi.mock("@/domain/ducted/auto-ports", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/domain/ducted/auto-ports")>();
  return {
    ...actual,
    optimizePlenumPortOrders: vi.fn(actual.optimizePlenumPortOrders),
  };
});
import {
  guidedProjectFixture,
  addGuidedTerminal,
} from "../../tests/guided-fixture";
import {
  connectPlenum,
  insertPlenum,
} from "@/domain/ducted/attached-plenums";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { placeSupplyPlenum } from "@/domain/ducted/placement";
import { createDuctFromEndpoints } from "@/domain/ducted/routes";
import { movePlacedDevice } from "@/domain/geometry/move-device";
import { removeSelection } from "@/domain/geometry/selection";
import { rotateDevice90 } from "@/domain/geometry/rotate-device";
import { addRectangle } from "@/domain/project";

beforeEach(() => {
  // `load` non spegne l'attesa di un ricalcolo rimasto acceso dal test prima.
  useProjectStore.setState({ readOnly: false, busy: null });
  useProjectStore.getState().load(guidedProjectFixture());
});

it("apre un progetto salvato così com'è, senza ricalcolo", () => {
  const stored = structuredClone(guidedProjectFixture());
  stored.rooms[0].designLoadW = 0;
  stored.rooms[0].netAreaM2 = 0;
  useProjectStore.getState().loadStored(stored);
  const state = useProjectStore.getState();
  expect(state.project).toBe(stored);
  expect(state.project?.rooms[0].designLoadW).toBe(0);
  expect(state.dirty).toBe(false);
  expect(state.saveStatus).toBe("saved");
});

it("prevents edits, undo and redo while another tab owns the shared project", () => {
  const state = useProjectStore.getState();
  state.commit((project) => ({ ...project, name: "Prima modifica" }));
  const project = useProjectStore.getState().project;
  useProjectStore.setState({ readOnly: true });
  state.commit((current) => ({ ...current, name: "Modifica negata" }));
  state.undo();
  state.redo();
  expect(useProjectStore.getState().project).toBe(project);
  expect(useProjectStore.getState().error).toContain("sola lettura");
  useProjectStore.setState({ readOnly: false });
  state.undo();
  expect(useProjectStore.getState().project?.name).not.toBe("Prima modifica");
});

it("opens an installation plan without modifying saved project or history", () => {
  const before = useProjectStore.getState();
  const installation = before.project!.installations[0];
  before.select({ kind: "room", id: before.project!.rooms[0].id });
  before.setView("3d");
  before.openInstallationPlan(installation.id);
  const after = useProjectStore.getState();
  expect(after.installationPlanId).toBeNull();
  expect(after.ductedInstallationId).toBe(installation.id);
  expect(after.activeFloorId).toBe(before.project!.rooms[0].floorId);
  expect(after.view).toBe("2d");
  expect(after.selection).toEqual([]);
  expect(after.project).toBe(before.project);
  expect(after.revision).toBe(before.revision);
  expect(after.dirty).toBe(false);
  expect(after.past).toEqual([]);
});

it("ignores an unknown installation and clears the plan on view, floor or project changes", () => {
  const state = useProjectStore.getState();
  const id = state.project!.installations[0].id;
  state.openInstallationPlan("missing");
  expect(useProjectStore.getState().installationPlanId).toBeNull();
  state.openInstallationPlan(id);
  state.setView("3d");
  expect(useProjectStore.getState().installationPlanId).toBeNull();
  state.openInstallationPlan(id);
  state.setFloor(state.activeFloorId);
  expect(useProjectStore.getState().installationPlanId).toBeNull();
  state.openInstallationPlan(id);
  state.load(guidedProjectFixture());
  expect(useProjectStore.getState().installationPlanId).toBeNull();
});

it("eliminando il plenum macchina non ricrea i flessibili appesi", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const machine = p.plenums.find(
    (pl) =>
      pl.systemId && !p.airTerminals.some((t) => t.id === pl.attachmentId),
  )!;
  expect(p.ducts!.length).toBeGreaterThan(0);
  useProjectStore.getState().load(p);
  useProjectStore
    .getState()
    .commit((project) =>
      removeSelection(project, [{ kind: "device", id: machine.id }]),
    );
  const after = useProjectStore.getState().project!;
  expect(after.plenums.some((pl) => pl.id === machine.id)).toBe(false);
  expect(after.ducts ?? []).toHaveLength(0);
});

it("ruota una volta la macchina e il suo plenum manuale", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  const id = p.plenums[0].id;
  const machineId = p.hvacSystems[0].indoorUnits[0].id;
  p = connectPlenum(p, id, machineId);
  useProjectStore.getState().load(p);
  const before = p.plenums.find((pl) => pl.id === id)!;
  useProjectStore
    .getState()
    .commit((project) => rotateDevice90(project, machineId));
  const after = useProjectStore.getState().project!;
  expect(after.hvacSystems[0].indoorUnits[0].rotation).toBeCloseTo(
    Math.PI / 2,
  );
  expect(after.plenums.find((pl) => pl.id === id)!.rotation).toBeCloseTo(
    before.rotation + Math.PI / 2,
  );
});

it("una rotazione che rifà i percorsi accende lo skeleton fuori thread", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const machineId = p.hvacSystems[0].indoorUnits[0].id;
  const frozen = (p.ducts ?? []).map((duct) => ({
    ...duct,
    routing: "manual" as const,
    decisionOrigin: "calculated" as const,
    waypoints: [{ x: 2.5, y: 2.5, elevationM: 2.4 }],
  }));
  expect(frozen.length).toBeGreaterThan(0);
  useProjectStore.getState().load({ ...p, ducts: frozen });
  useProjectStore
    .getState()
    .commitRoutes((project) => rotateDevice90(project, machineId));
  const state = useProjectStore.getState();
  expect(state.busy?.label).toBe("Ricalcolo percorsi…");
  expect(state.project?.ducts?.some((duct) => duct.routing !== "manual")).toBe(
    true,
  );
});

it("cambiare il tubo di un flessibile riapre il percorso congelato nel commit", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const frozen = (p.ducts ?? []).map((duct) => ({
    ...duct,
    routing: "manual" as const,
    decisionOrigin: "calculated" as const,
    waypoints: [{ x: 2.5, y: 2.5, elevationM: 2.4 }],
  }));
  expect(frozen.length).toBeGreaterThan(0);
  useProjectStore.getState().load({ ...p, ducts: frozen });
  const id = frozen[0].id;
  const duct = () =>
    useProjectStore.getState().project!.ducts!.find((item) => item.id === id)!;
  // Una modifica che non tocca tubo, quote o pilastri lascia il percorso com'è.
  useProjectStore
    .getState()
    .commit((project) => ({ ...project, name: "Rinominato" }));
  expect(useProjectStore.getState().error).toBeNull();
  expect(duct().routing).toBe("manual");
  // Un pilastro nuovo sul tracciato: nessun altro meccanismo lo intercetta,
  // quindi il test prova davvero lo scongelamento.
  const waypoint = frozen[0].waypoints[0];
  useProjectStore.getState().commit((project) => ({
    ...project,
    pillars: [
      ...(project.pillars ?? []),
      {
        id: "pil1",
        floorId: project.floors[0].id,
        position: { x: waypoint.x, y: waypoint.y },
        widthMm: 300,
        depthMm: 300,
        heightMm: 4000,
        rotation: 0,
        locked: false,
      },
    ],
  }));
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  expect(duct().routing).toBe("orthogonal");
  expect(duct().waypoints).toEqual([]);
  expect(state.busy?.label).toBe("Ricalcolo percorsi…");
});

it("applyCalculatedRoutes salva i percorsi senza passare dall'undo", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  useProjectStore.getState().load(p);
  const state = useProjectStore.getState();
  const roomId = state.project!.rooms[0].id;
  state.select({ kind: "room", id: roomId });
  const ducts = state.project!.ducts!.map((duct) => ({
    ...duct,
    routing: "manual" as const,
    decisionOrigin: "calculated" as const,
    waypoints: [{ x: 2.5, y: 2.5, elevationM: 2.4 }],
  }));
  expect(ducts.length).toBeGreaterThan(0);
  useProjectStore.getState().applyCalculatedRoutes(ducts);
  const after = useProjectStore.getState();
  expect(after.project!.ducts).toEqual(ducts);
  expect(after.dirty).toBe(true);
  expect(after.revision).toBe(state.revision + 1);
  expect(after.saveStatus).toBe("saving");
  expect(after.past).toEqual([]);
  expect(after.future).toEqual([]);
  expect(after.selection).toEqual([{ kind: "room", id: roomId }]);
  useProjectStore.setState({ readOnly: true });
  useProjectStore.getState().applyCalculatedRoutes([]);
  expect(useProjectStore.getState().project!.ducts).toEqual(ducts);
});

it("keeps every equipment type on the main plan", () => {
  const state = useProjectStore.getState();
  const project = state.project!;
  const id = "split-installation";
  useProjectStore.setState({
    project: {
      ...project,
      installations: [
        ...project.installations,
        { id, name: "Split", type: "split", roomIds: [project.rooms[0].id] },
      ],
    },
  });
  const before = useProjectStore.getState().project;
  state.openInstallationPlan(id);
  expect(useProjectStore.getState().installationPlanId).toBeNull();
  expect(useProjectStore.getState().view).toBe("2d");
  expect(useProjectStore.getState().project).toBe(before);
});

it("sceglie le stanze del percorso in pianta, senza togliere quella del plenum", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addRectangle(p, p.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    name: "Camera",
    origin: { x: 10, y: 0 },
  });
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  useProjectStore.getState().load(p);
  const plenum = p.plenums.find((pl) => pl.systemId)!;
  const extra = p.rooms.find((room) => room.id !== plenum.roomId)!;
  const routeOf = () =>
    useProjectStore
      .getState()
      .project!.plenums.find((pl) => pl.id === plenum.id)!.routeRoomIds;
  const state = useProjectStore.getState();
  state.setRoutePickPlenumId(plenum.id);
  state.toggleRouteRoom(extra.id);
  expect(routeOf()).toEqual([extra.id]);
  // La stanza del plenum resta sempre nel percorso.
  useProjectStore.getState().toggleRouteRoom(plenum.roomId!);
  expect(routeOf()).toEqual([extra.id]);
  useProjectStore.getState().toggleRouteRoom(extra.id);
  expect(routeOf()).toBeUndefined();
  // Plenum bloccato: la pianta non lo modifica.
  const locked = structuredClone(useProjectStore.getState().project!);
  locked.plenums = locked.plenums.map((pl) =>
    pl.id === plenum.id ? { ...pl, locked: true } : pl,
  );
  useProjectStore.setState({ project: locked });
  useProjectStore.getState().toggleRouteRoom(extra.id);
  expect(routeOf()).toBeUndefined();
  // Cambiando piano la scelta in pianta si spegne.
  useProjectStore.getState().setFloor(useProjectStore.getState().activeFloorId);
  expect(useProjectStore.getState().routePickPlenumId).toBeNull();
});

it("posare un elemento non canalizzato non azzera i percorsi dei flessibili", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const frozen = (p.ducts ?? []).map((duct) => ({
    ...duct,
    routing: "manual" as const,
    decisionOrigin: "calculated" as const,
    waypoints: [{ x: 2.5, y: 2.5, elevationM: 2.4 }],
  }));
  expect(frozen.length).toBeGreaterThan(0);
  // Un progetto salvato quando il corpo del plenum era meno profondo ha la
  // posa arretrata di (nuovaDifferenza / 2). È lo stato reale di un file
  // riaperto "così com'è": il plenum non è stato spostato dall'operatore, ma
  // `syncAttachedPlenums` lo riallinea al primo comando.
  const machinePlenum = p.plenums.find(
    (pl) => pl.systemId && !p.airTerminals.some((t) => t.id === pl.attachmentId),
  )!;
  const stale = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === machinePlenum.id
        ? { ...pl, position: { x: pl.position.x, y: pl.position.y - 0.04 } }
        : pl,
    ),
    ducts: frozen,
  };
  useProjectStore.getState().loadStored(stale);
  useProjectStore.getState().commit((project) => ({
    ...project,
    projectSettings: { ...project.projectSettings },
  }));
  const after = useProjectStore.getState().project!;
  expect(after.ducts?.map((duct) => duct.routing)).toEqual(
    frozen.map(() => "manual"),
  );
});

it("un canale già in attesa di percorso non riaccende il ricalcolo a ogni comando", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  // Canali nati automatici e ancora senza percorso: la condizione di partenza.
  useProjectStore.getState().load(p);
  expect(useProjectStore.getState().project!.ducts!.length).toBeGreaterThan(0);
  useProjectStore.getState().commit((project) => ({
    ...project,
    radiators: [...project.radiators],
  }));
  expect(useProjectStore.getState().busy).toBeNull();
});

it("spostare la macchina riporta i tubi manuali al percorso automatico", () => {
  let p = guidedProjectFixture();
  const systemId = p.hvacSystems[0].id;
  p = placeMachineOnPlan(p, systemId, p.rooms[0].id, { x: 3, y: 3 });
  const machineId = p.hvacSystems[0].indoorUnits[0].id;
  p = addGuidedTerminal(p, 1000);
  p = insertPlenum(p, p.rooms[0].id, p.airTerminals[0].position);
  const terminalPlenumId = p.plenums.at(-1)!.id;
  p = connectPlenum(p, terminalPlenumId, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, systemId);
  const created = createDuctFromEndpoints(p, terminalPlenumId, systemId);
  const ductId = created.ductIds[0];
  p = {
    ...created.project,
    ducts: created.project.ducts!.map((duct) =>
      duct.id === ductId
        ? {
            ...duct,
            routing: "manual" as const,
            decisionOrigin: "manual" as const,
            waypoints: [{ x: 1, y: 2, elevationM: 2.5 }],
          }
        : duct,
    ),
  };
  useProjectStore.getState().load(p);
  useProjectStore
    .getState()
    .commit((current) => movePlacedDevice(current, machineId, { x: 4, y: 3.5 }));
  const duct = useProjectStore
    .getState()
    .project!.ducts!.find((item) => item.id === ductId)!;
  expect(duct.routing).toBe("orthogonal");
  expect(duct.waypoints).toEqual([]);
});

it("RT-7: una mutazione a parità di riferimenti intercettata dal confronto col baseline lancia l'ottimizzazione degli stacchi", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  useProjectStore.getState().load(p);
  const optimize = vi.mocked(optimizePlenumPortOrders);
  optimize.mockClear();
  const before =
    useProjectStore.getState().project!.hvacSystems[0].indoorUnits[0].position.x;
  useProjectStore.getState().commit((project) => {
    // Stesso array e stesso oggetto macchina: il segnale per riferimento
    // non vede nulla, il confronto per valore col baseline sì (e i sync
    // propagano la nuova posa ai plenum attaccati).
    const unit = project.hvacSystems[0].indoorUnits[0];
    unit.position = { ...unit.position, x: unit.position.x + 0.5 };
    return project;
  });
  expect(useProjectStore.getState().error).toBeNull();
  expect(
    useProjectStore.getState().project!.hvacSystems[0].indoorUnits[0].position.x,
  ).toBeCloseTo(before + 0.5);
  expect(optimize).toHaveBeenCalled();
});

it("RT-7: un commit senza variazioni non lancia l'ottimizzazione degli stacchi", () => {
  const optimize = vi.mocked(optimizePlenumPortOrders);
  optimize.mockClear();
  useProjectStore.getState().commit((current) => current);
  expect(useProjectStore.getState().error).toBeNull();
  expect(optimize).not.toHaveBeenCalled();
});
