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
  addTerminalPlenum,
  attachDirectTerminal,
  connectPlenum,
  insertPlenum,
  syncAttachedPlenums,
} from "@/domain/ducted/attached-plenums";
import { syncCeilingTerminals } from "@/domain/geometry/ceilings";
import { addPillar } from "@/domain/geometry/pillars";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import {
  addMachinePlenum,
  placeSupplyPlenum,
} from "@/domain/ducted/placement";
import { createDuctFromEndpoints } from "@/domain/ducted/routes";
import {
  attachTerminalsToStructures,
  movePlacedDevice,
} from "@/domain/geometry/move-device";
import {
  duplicateSelection,
  translateSelection,
} from "@/domain/geometry/selection";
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

function casingTerminalFixture() {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000, "EDLS", "wall");
  const terminalId = p.airTerminals.at(-1)!.id;
  const center = { ...p.rooms[0].centroid };
  p = {
    ...p,
    airTerminals: p.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, position: center } : t,
    ),
  };
  p = addTerminalPlenum(p, terminalId);
  const plenumId = p.plenums.at(-1)!.id;
  p = addPillar(p, p.floors[0].id, {
    kind: "drywall",
    position: { x: center.x, y: center.y + 0.05 },
    rotation: 0,
    widthMm: 1000,
    depthMm: 450,
    heightMm: 2700,
  });
  return { p, terminalId, plenumId, center, casingId: p.pillars!.at(-1)!.id };
}

it("R5/F1: loadStored con terminale in cassa, commit non correlato non azzera le route congelate", () => {
  const { p, terminalId, plenumId } = casingTerminalFixture();
  const terminal = p.airTerminals.find((t) => t.id === terminalId)!;
  const plenum = p.plenums.find((pl) => pl.id === plenumId)!;
  // Plenum sganciato di 200 mm oltre la posa di catalogo lungo il suo asse.
  const axis = {
    x: plenum.position.x - terminal.position.x,
    y: plenum.position.y - terminal.position.y,
  };
  const axisLen = Math.hypot(axis.x, axis.y);
  // Specchio del test a riga 308 sulla route manuale del plenum bocchetta:
  // origine "manual" (tracciata dall'operatore), che la fit/F5 in baseline
  // non riaprono mai; pre-F1 la baseline senza snap la contava come mossa
  // operatore e clearManual la azzerava.
  const detached = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === plenumId
        ? {
            ...pl,
            position: {
              x: pl.position.x + (axis.x / axisLen) * 0.2,
              y: pl.position.y + (axis.y / axisLen) * 0.2,
            },
          }
        : pl,
    ),
    ducts: (p.ducts ?? []).map((d) =>
      d.plenumId === plenumId
        ? {
            ...d,
            routing: "manual" as const,
            decisionOrigin: "manual" as const,
            waypoints: [{ x: 2.5, y: 2.5, elevationM: 2.4 }],
          }
        : d,
    ),
  };
  const planStatusBefore = detached.hvacSystems[0].linearPlan?.status;
  useProjectStore.getState().loadStored(detached);
  useProjectStore.getState().commit((project) => ({
    ...project,
    name: "Rinominato",
  }));
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  const after = state.project!;
  // Route congelata preservata: snap+heal stanno nella baseline normalizzata.
  const duct = after.ducts!.find((d) => d.plenumId === plenumId)!;
  expect(duct.routing).toBe("manual");
  expect(duct.waypoints).toEqual([{ x: 2.5, y: 2.5, elevationM: 2.4 }]);
  if (planStatusBefore !== undefined)
    expect(after.hvacSystems[0].linearPlan?.status).toBe(planStatusBefore);
  // Plenum riallineato alla distanza di catalogo dalla bocchetta agganciata.
  const t1 = after.airTerminals.find((t) => t.id === terminalId)!;
  const pl1 = after.plenums.find((pl) => pl.id === plenumId)!;
  const catalogueGap = ((t1.depthMm ?? 0) + pl1.depthMm) / 2000;
  expect(
    Math.hypot(pl1.position.x - t1.position.x, pl1.position.y - t1.position.y),
  ).toBeCloseTo(catalogueGap, 6);
});

it("F1: rimuovere la cassa mantiene terminale e plenum alla posa baseline agganciata", () => {
  const { p, terminalId, plenumId, center, casingId } = casingTerminalFixture();
  useProjectStore.getState().loadStored(p);
  useProjectStore.getState().commit((project) => ({
    ...project,
    pillars: (project.pillars ?? []).filter((c) => c.id !== casingId),
  }));
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  const after = state.project!;
  const t1 = after.airTerminals.find((t) => t.id === terminalId)!;
  const pl1 = after.plenums.find((pl) => pl.id === plenumId)!;
  // La baseline aveva agganciato la bocchetta alla faccia sud della cassa:
  // tolta la cassa, terminale e plenum restano coerenti a quella posa.
  expect(t1.position.y).toBeLessThan(center.y - 0.1);
  const catalogueGap = ((t1.depthMm ?? 0) + pl1.depthMm) / 2000;
  expect(
    Math.hypot(pl1.position.x - t1.position.x, pl1.position.y - t1.position.y),
  ).toBeCloseTo(catalogueGap, 6);
});

function ceilingTerminalFixture() {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000, "EDLS", "ceiling");
  const terminalId = p.airTerminals.at(-1)!.id;
  p = {
    ...p,
    airTerminals: p.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, position: { x: 3, y: 3 } } : t,
    ),
  };
  p = addTerminalPlenum(p, terminalId);
  return { p, terminalId, plenumId: p.plenums.at(-1)!.id };
}

it("N1: group-drag [terminale, plenum] a soffitto, delta piccolo senza clamp", () => {
  const { p, terminalId, plenumId } = ceilingTerminalFixture();
  useProjectStore.getState().loadStored(p);
  const displayed = useProjectStore.getState().project!;
  useProjectStore
    .getState()
    .commit((current) =>
      translateSelection(
        current,
        [
          { kind: "device", id: terminalId },
          { kind: "device", id: plenumId },
        ],
        { x: 0.4, y: -0.3 },
        displayed,
      ),
    );
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  // A mano: visualizzate (3,3) + delta = (3.4, 2.7); plenum centrato sopra.
  expect(
    state.project!.airTerminals.find((t) => t.id === terminalId)!.position,
  ).toEqual({ x: 3.4, y: 2.7 });
  expect(
    state.project!.plenums.find((pl) => pl.id === plenumId)!.position,
  ).toEqual({ x: 3.4, y: 2.7 });
});

it("guardia: N1 group-drag [plenum, terminale] ordine inverso, stessi attesi a mano (passa anche senza fix: baseline=visualizzata a soffitto senza cassa)", () => {
  const { p, terminalId, plenumId } = ceilingTerminalFixture();
  useProjectStore.getState().loadStored(p);
  const displayed = useProjectStore.getState().project!;
  useProjectStore
    .getState()
    .commit((current) =>
      translateSelection(
        current,
        [
          { kind: "device", id: plenumId },
          { kind: "device", id: terminalId },
        ],
        { x: 0.4, y: -0.3 },
        displayed,
      ),
    );
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  expect(
    state.project!.airTerminals.find((t) => t.id === terminalId)!.position,
  ).toEqual({ x: 3.4, y: 2.7 });
  expect(
    state.project!.plenums.find((pl) => pl.id === plenumId)!.position,
  ).toEqual({ x: 3.4, y: 2.7 });
});

it("N1: group-drag [plenum] solo, titolare in cascata a base+delta", () => {
  const { p, terminalId, plenumId } = ceilingTerminalFixture();
  useProjectStore.getState().loadStored(p);
  const displayed = useProjectStore.getState().project!;
  useProjectStore
    .getState()
    .commit((current) =>
      translateSelection(
        current,
        [{ kind: "device", id: plenumId }],
        { x: 0.4, y: -0.3 },
        displayed,
      ),
    );
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  expect(
    state.project!.airTerminals.find((t) => t.id === terminalId)!.position,
  ).toEqual({ x: 3.4, y: 2.7 });
  expect(
    state.project!.plenums.find((pl) => pl.id === plenumId)!.position,
  ).toEqual({ x: 3.4, y: 2.7 });
});

it("N1: group-drag [terminale, plenum] in cassa verso parete ovest, atteso a mano", () => {
  const { p, terminalId, plenumId, center } = casingTerminalFixture();
  useProjectStore.getState().loadStored(p);
  const displayed = useProjectStore.getState().project!;
  useProjectStore
    .getState()
    .commit((current) =>
      translateSelection(
        current,
        [
          { kind: "device", id: terminalId },
          { kind: "device", id: plenumId },
        ],
        { x: -3.2, y: 0 },
        displayed,
      ),
    );
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  const t1 = state.project!.airTerminals.find((t) => t.id === terminalId)!;
  const pl1 = state.project!.plenums.find((pl) => pl.id === plenumId)!;
  // A mano: parete ovest, faccia interna x=0.15 + mezza profondità terminale
  // (60/2 mm) + gioco 0.02 = 0.20; quota lungo parete = visualizzata (delta y=0).
  expect(t1.position.x).toBeCloseTo(0.2, 6);
  expect(t1.position.y).toBeCloseTo(center.y, 6);
  const catalogueGap = ((t1.depthMm ?? 0) + pl1.depthMm) / 2000;
  expect(
    Math.hypot(pl1.position.x - t1.position.x, pl1.position.y - t1.position.y),
  ).toBeCloseTo(catalogueGap, 6);
});

it("N1: group-drag room+plenum esplicito, una sola applicazione del delta", () => {
  const { p, terminalId, plenumId, center } = casingTerminalFixture();
  useProjectStore.getState().loadStored(p);
  const displayed = useProjectStore.getState().project!;
  const plenumBefore = displayed.plenums.find((pl) => pl.id === plenumId)!;
  useProjectStore
    .getState()
    .commit((current) =>
      translateSelection(
        current,
        [
          { kind: "room", id: displayed.rooms[0].id },
          { kind: "device", id: plenumId },
        ],
        { x: 0.5, y: -0.5 },
        displayed,
      ),
    );
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  // A mano dal ramo-room (add diretto, nessun clamp a parete):
  // terminale visualizzato + delta; plenum idem, una sola volta.
  const t1 = state.project!.airTerminals.find((t) => t.id === terminalId)!;
  expect(t1.position.x).toBeCloseTo(center.x + 0.5, 6);
  expect(t1.position.y).toBeCloseTo(center.y - 0.5, 6);
  const pl1 = state.project!.plenums.find((pl) => pl.id === plenumId)!;
  expect(pl1.position.x).toBeCloseTo(plenumBefore.position.x + 0.5, 6);
  expect(pl1.position.y).toBeCloseTo(plenumBefore.position.y - 0.5, 6);
});

it("group-drag [plenum macchina legacy, unità] ordine inverso: centro ancorato alla faccia macchina sulla profondità della geometria", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const unitId = p.hvacSystems[0].indoorUnits[0].id;
  // Plenum macchina legacy: attachmentId assente, legame per systemId+use.
  const machinePlenum = p.plenums.find((pl) => pl.systemId)!;
  const unitBefore = p.hvacSystems[0].indoorUnits[0];
  const plenumBefore = machinePlenum;
  useProjectStore.getState().loadStored(p);
  const displayed = useProjectStore.getState().project!;
  useProjectStore
    .getState()
    .commit((current) =>
      translateSelection(
        current,
        [
          { kind: "device", id: machinePlenum.id },
          { kind: "device", id: unitId },
        ],
        { x: 0.4, y: -0.3 },
        displayed,
      ),
    );
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  const unitAfter = state.project!.hvacSystems[0].indoorUnits[0];
  expect(unitAfter.position.x).toBeCloseTo(unitBefore.position.x + 0.4, 6);
  expect(unitAfter.position.y).toBeCloseTo(unitBefore.position.y - 0.3, 6);
  const plenumAfter = state.project!.plenums.find(
    (pl) => pl.id === machinePlenum.id,
  )!;
  expect(plenumAfter.position.x).toBeCloseTo(plenumBefore.position.x + 0.4, 6);
  // A mano: unità finale (3.4, 2.7) rotazione 0, profondità 700 -> faccia
  // macchina a y=3.05. Il resize del corpo in sync àncora la faccia di
  // aspirazione a filo: centro = 3.05 + metà profondità della geometria
  // provvisoria (box 300 + transizione 40 + collare 60 = 400) = 3.25.
  // La vecchia attesa before+delta (3.23) valeva con la profondità salvata
  // 360, quando per il legacy senza attachmentId la geometria era nulla.
  expect(plenumAfter.position.y).toBeCloseTo(2.7 + (700 + 400) / 2000, 6);
});

it("N1 puro: [plenum, terminale] inverso in cassa, attesi a mano senza store", () => {
  const { p, terminalId, plenumId, center } = casingTerminalFixture();
  const baselineLike = syncAttachedPlenums(
    syncCeilingTerminals(attachTerminalsToStructures(structuredClone(p))),
    p,
  );
  const plenumBefore = p.plenums.find((pl) => pl.id === plenumId)!;
  const moved = translateSelection(
    baselineLike,
    [
      { kind: "device", id: plenumId },
      { kind: "device", id: terminalId },
    ],
    { x: -3.2, y: 0 },
    p,
  );
  const t1 = moved.airTerminals.find((t) => t.id === terminalId)!;
  const pl1 = moved.plenums.find((pl) => pl.id === plenumId)!;
  // Parete ovest a mano: x=0.20, quota visualizzata; plenum F1 =
  // titolareFinale + offset base ruotato di -pi/2 (0,-0.15)->(-0.15,0).
  expect(t1.position.x).toBeCloseTo(0.2, 6);
  expect(t1.position.y).toBeCloseTo(center.y, 6);
  expect(pl1.position.x).toBeCloseTo(0.05, 6);
  expect(pl1.position.y).toBeCloseTo(center.y, 6);
});

it("N1 puro: [plenum] solo in cassa, titolare in cascata a base+delta", () => {
  const { p, terminalId, plenumId, center } = casingTerminalFixture();
  const baselineLike = syncAttachedPlenums(
    syncCeilingTerminals(attachTerminalsToStructures(structuredClone(p))),
    p,
  );
  const plenumBefore = p.plenums.find((pl) => pl.id === plenumId)!;
  const moved = translateSelection(
    baselineLike,
    [{ kind: "device", id: plenumId }],
    { x: -3.2, y: 0 },
    p,
  );
  const t1 = moved.airTerminals.find((t) => t.id === terminalId)!;
  const pl1 = moved.plenums.find((pl) => pl.id === plenumId)!;
  // Come l'inverso: F1, plenum dall'offset ruotato del titolare clampato.
  expect(t1.position.x).toBeCloseTo(0.2, 6);
  expect(t1.position.y).toBeCloseTo(center.y, 6);
  expect(pl1.position.x).toBeCloseTo(0.05, 6);
  expect(pl1.position.y).toBeCloseTo(center.y, 6);
});

it("P2 duplicate: copia dalla posa visualizzata in cassa, non dalla faccia snappata", () => {
  const { p, terminalId, center } = casingTerminalFixture();
  // Dominio puro con project già normalizzato come la baseline del commit
  // (attach+sincronizzazioni): il commit store urterebbe invece la
  // coerenza schema del plenum condiviso, limite pre-esistente del
  // duplicato device-only con plenum, fuori da P2.
  const baselineLike = syncAttachedPlenums(
    syncCeilingTerminals(attachTerminalsToStructures(structuredClone(p))),
    p,
  );
  const duplicated = duplicateSelection(
    baselineLike,
    [{ kind: "device", id: terminalId }],
    { x: -3.2, y: 0 },
    p,
  );
  const copy = duplicated.airTerminals.find((t) => t.id !== terminalId)!;
  // A mano come il caso parete ovest di N1: x=0.20, quota = visualizzata.
  expect(copy.position.x).toBeCloseTo(0.2, 6);
  expect(copy.position.y).toBeCloseTo(center.y, 6);
});

it("P1a puro: [terminale, plenum] in cassa, plenum dall'offset ruotato del titolare clampato", () => {
  const { p, terminalId, plenumId, center } = casingTerminalFixture();
  const baselineLike = syncAttachedPlenums(
    syncCeilingTerminals(attachTerminalsToStructures(structuredClone(p))),
    p,
  );
  const moved = translateSelection(
    baselineLike,
    [
      { kind: "device", id: terminalId },
      { kind: "device", id: plenumId },
    ],
    { x: -3.2, y: 0 },
    p,
  );
  const t1 = moved.airTerminals.find((t) => t.id === terminalId)!;
  const pl1 = moved.plenums.find((pl) => pl.id === plenumId)!;
  // A mano: terminale clampato a parete ovest (0.20, center.y), rotazione
  // -pi/2 (span verso sud); offset base (0,-0.15) ruotato di -pi/2 = (-0.15,0).
  expect(t1.position.x).toBeCloseTo(0.2, 6);
  expect(t1.position.y).toBeCloseTo(center.y, 6);
  expect(pl1.position.x).toBeCloseTo(0.05, 6);
  expect(pl1.position.y).toBeCloseTo(center.y, 6);
});

function directTerminalFixture(lengthMm = 1000) {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, lengthMm, "EDLS", "ceiling");
  const terminalId = p.airTerminals.at(-1)!.id;
  p = {
    ...p,
    airTerminals: p.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, position: { x: 3, y: 3 } } : t,
    ),
  };
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const machinePlenum = p.plenums.find((pl) => pl.systemId)!;
  p = attachDirectTerminal(p, machinePlenum.id, terminalId);
  return {
    p,
    terminalId,
    unitId: p.hvacSystems[0].indoorUnits[0].id,
    plenumId: machinePlenum.id,
  };
}

it("P1b puro: directTerminalId derivato dalla cascata, ordine [unità, plenum]", () => {
  const { p, terminalId, unitId, plenumId } = directTerminalFixture();
  const baseUnit = p.hvacSystems[0].indoorUnits[0];
  const basePlenum = p.plenums.find((pl) => pl.id === plenumId)!;
  const baseDirect = p.airTerminals.find((t) => t.id === terminalId)!;
  // Baseline simulata: unità spostata di 0.3 (il project passato a fn).
  const shifted = structuredClone(p);
  shifted.hvacSystems[0].indoorUnits[0].position = {
    x: baseUnit.position.x + 0.3,
    y: baseUnit.position.y,
  };
  const moved = translateSelection(
    shifted,
    [
      { kind: "device", id: unitId },
      { kind: "device", id: plenumId },
    ],
    { x: 0.4, y: -0.3 },
    p,
  );
  const unitAfter = moved.hvacSystems[0].indoorUnits[0];
  const plenumAfter = moved.plenums.find((pl) => pl.id === plenumId)!;
  const directAfter = moved.airTerminals.find((t) => t.id === terminalId)!;
  // A mano: tutti base+delta (rotazioni invariate in questo gesto).
  expect(unitAfter.position.x).toBeCloseTo(baseUnit.position.x + 0.4, 6);
  expect(unitAfter.position.y).toBeCloseTo(baseUnit.position.y - 0.3, 6);
  expect(plenumAfter.position.x).toBeCloseTo(basePlenum.position.x + 0.4, 6);
  expect(plenumAfter.position.y).toBeCloseTo(basePlenum.position.y - 0.3, 6);
  expect(directAfter.position.x).toBeCloseTo(baseDirect.position.x + 0.4, 6);
  expect(directAfter.position.y).toBeCloseTo(baseDirect.position.y - 0.3, 6);
});

it("P1b puro: directTerminalId locked selezionato per primo, il salto evita il ramo generico", () => {
  // A livello store il checkLockedObjects resta la guardia in commit; qui
  // si prova solo che il salto evita il ramo generico in dominio puro:
  // il trattamento generico lancerebbe su locked, la derivazione no.
  const fixture = directTerminalFixture(2000);
  const { terminalId, unitId, plenumId } = fixture;
  const p = {
    ...fixture.p,
    airTerminals: fixture.p.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, locked: true } : t,
    ),
  };
  const baseUnit = p.hvacSystems[0].indoorUnits[0];
  const baseDirect = p.airTerminals.find((t) => t.id === terminalId)!;
  const basePlenum = p.plenums.find((pl) => pl.id === plenumId)!;
  const shifted = structuredClone(p);
  shifted.hvacSystems[0].indoorUnits[0].position = {
    x: baseUnit.position.x + 0.3,
    y: baseUnit.position.y,
  };
  const moved = translateSelection(
    shifted,
    [
      { kind: "device", id: terminalId },
      { kind: "device", id: plenumId },
      { kind: "device", id: unitId },
    ],
    { x: 4.2, y: 0 },
    p,
  );
  const directAfter = moved.airTerminals.find((t) => t.id === terminalId)!;
  expect(directAfter.position.x).toBeCloseTo(baseDirect.position.x + 4.2, 6);
  expect(directAfter.position.y).toBeCloseTo(baseDirect.position.y, 6);
  const plenumAfter = moved.plenums.find((pl) => pl.id === plenumId)!;
  expect(plenumAfter.position.x).toBeCloseTo(basePlenum.position.x + 4.2, 6);
  expect(plenumAfter.position.y).toBeCloseTo(basePlenum.position.y, 6);
});

it("P1c puro: plenum agganciato all'unità, roomId/wallId riallineati dalla base", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addRectangle(p, p.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    name: "Camera",
    origin: { x: 10, y: 0 },
  });
  const unitId = p.hvacSystems[0].indoorUnits[0].id;
  const baseUnit = p.hvacSystems[0].indoorUnits[0];
  p = addMachinePlenum(p, unitId);
  const machinePlenum = p.plenums.find((pl) => pl.systemId)!;
  p = connectPlenum(p, machinePlenum.id, unitId);
  const plenum = p.plenums.find((pl) => pl.attachmentId === unitId)!;
  const basePlenum = plenum;
  // Baseline simulata: unità in altra stanza e spostata di 0.3.
  const shifted = structuredClone(p);
  const otherRoom = shifted.rooms.find((r) => r.id !== baseUnit.roomId)!;
  shifted.hvacSystems[0].indoorUnits[0] = {
    ...shifted.hvacSystems[0].indoorUnits[0],
    roomId: otherRoom.id,
    position: { x: baseUnit.position.x + 0.3, y: baseUnit.position.y },
  };
  const moved = translateSelection(
    shifted,
    [
      { kind: "device", id: plenum.id },
      { kind: "device", id: unitId },
    ],
    { x: 0.4, y: -0.3 },
    p,
  );
  const unitAfter = moved.hvacSystems[0].indoorUnits[0];
  expect(unitAfter.roomId).toBe(baseUnit.roomId);
  expect(unitAfter.wallId ?? null).toBe(baseUnit.wallId ?? null);
  expect(unitAfter.position.x).toBeCloseTo(baseUnit.position.x + 0.4, 6);
  expect(unitAfter.position.y).toBeCloseTo(baseUnit.position.y - 0.3, 6);
  const plenumAfter = moved.plenums.find((pl) => pl.id === plenum.id)!;
  expect(plenumAfter.position.x).toBeCloseTo(basePlenum.position.x + 0.4, 6);
  expect(plenumAfter.position.y).toBeCloseTo(basePlenum.position.y - 0.3, 6);
});

it("F2 puro: room+plenum mosso dal ramo-room deriva il diretto", () => {
  const fixture = directTerminalFixture();
  const { terminalId, plenumId } = fixture;
  // Diretto in un'altra stanza NON selezionata: moveRoomDevice non può
  // muoverlo, solo la derivazione dal plenum mosso dal ramo-room lo sposta.
  let p = addRectangle(fixture.p, fixture.p.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    name: "Altra",
    origin: { x: 10, y: 0 },
  });
  const otherRoom = p.rooms.at(-1)!;
  p = {
    ...p,
    airTerminals: p.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, roomId: otherRoom.id } : t,
    ),
  };
  const baseDirect = p.airTerminals.find((t) => t.id === terminalId)!;
  const basePlenum = p.plenums.find((pl) => pl.id === plenumId)!;
  // Project simulato con diretto spostato rispetto alla base visualizzata:
  // il ramo-room da solo lascerebbe il diretto alla posa del project.
  const shifted = structuredClone(p);
  shifted.airTerminals = shifted.airTerminals.map((t) =>
    t.id === terminalId
      ? { ...t, position: { x: t.position.x + 0.3, y: t.position.y } }
      : t,
  );
  const moved = translateSelection(
    shifted,
    [
      { kind: "room", id: p.rooms[0].id },
      { kind: "device", id: plenumId },
    ],
    { x: 0.4, y: -0.3 },
    p,
  );
  const plenumAfter = moved.plenums.find((pl) => pl.id === plenumId)!;
  const directAfter = moved.airTerminals.find((t) => t.id === terminalId)!;
  expect(plenumAfter.position.x).toBeCloseTo(basePlenum.position.x + 0.4, 6);
  expect(plenumAfter.position.y).toBeCloseTo(basePlenum.position.y - 0.3, 6);
  expect(directAfter.position.x).toBeCloseTo(baseDirect.position.x + 0.4, 6);
  expect(directAfter.position.y).toBeCloseTo(baseDirect.position.y - 0.3, 6);
});

it("F2 puro: plenum senza attachmentId con diretto, derivazione dopo il move generico", () => {
  const { p, terminalId, plenumId } = directTerminalFixture();
  const baseDirect = p.airTerminals.find((t) => t.id === terminalId)!;
  const basePlenum = p.plenums.find((pl) => pl.id === plenumId)!;
  // Legacy: directTerminalId presente ma attachmentId assente nel project,
  // e diretto shiftato di 0.3 rispetto alla base (baseline simulata) così
  // il generico darebbe shiftato+delta e la derivazione base+delta.
  const legacy = structuredClone(p);
  legacy.plenums = legacy.plenums.map((pl) =>
    pl.id === plenumId ? { ...pl, attachmentId: undefined } : pl,
  );
  legacy.airTerminals = legacy.airTerminals.map((t) =>
    t.id === terminalId
      ? { ...t, position: { x: t.position.x + 0.3, y: t.position.y } }
      : t,
  );
  const moved = translateSelection(
    legacy,
    [
      { kind: "device", id: terminalId },
      { kind: "device", id: plenumId },
    ],
    { x: 0.4, y: -0.3 },
    p,
  );
  const plenumAfter = moved.plenums.find((pl) => pl.id === plenumId)!;
  const directAfter = moved.airTerminals.find((t) => t.id === terminalId)!;
  expect(plenumAfter.position.x).toBeCloseTo(basePlenum.position.x + 0.4, 6);
  expect(plenumAfter.position.y).toBeCloseTo(basePlenum.position.y - 0.3, 6);
  expect(directAfter.position.x).toBeCloseTo(baseDirect.position.x + 0.4, 6);
  expect(directAfter.position.y).toBeCloseTo(baseDirect.position.y - 0.3, 6);
});
