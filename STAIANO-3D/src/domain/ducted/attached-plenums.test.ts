import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  addGuidedTerminal,
} from "../../../tests/guided-fixture";
import {
  placeMachineOnPlan,
  connectTerminalOnPlan,
} from "./graphic-installation";
import {
  addTerminalPlenum,
  attachDirectTerminal,
  healProposedPlenums,
  withCatalogueBody,
  detachDirectTerminal,
  directPlenumTerminal,
  insertPlenum,
  connectPlenum,
  syncAttachedPlenums,
  terminalPlenum,
  attachedPlenumPorts,
  trapezoidalNeckForTerminal,
  trapezoidalPlenumBodyFor,
  plenumConnectionSide,
  plenumPortLocal,
  ATTACHED_PLENUM_COLLAR_LENGTH_M,
} from "./attached-plenums";
import {
  addMachinePlenum,
  machinePlenum,
  placedPlenumGeometry,
  placeSupplyPlenum,
  missingMachinePlenums,
} from "./placement";
import { plenumFitsCasing, fitPlenumsToCasings } from "./attached-plenums";
import { validateProject } from "../validation";
import { movePlacedDevice } from "../geometry/move-device";
import { rotateDevice90, rotatePlenum180 } from "../geometry/rotate-device";
import {
  airConnectionRoutes,
  computeDuctRoute,
  ductRoute,
  plenumLocalToPlan,
  setDuctRoute,
} from "./routes";
import { frozenDuct } from "./freeze-routes";
import { projectSchema } from "@/schemas/project";
import { removeSelection } from "../geometry/selection";
import { recordOperatorChanges } from "../project-commands";
import { checkLockedObjects } from "../project-commands";
import { connectionSelection } from "@/configurator/viewer3d/connection-selection";
import {
  calculateEcoclimaBom,
  terminalPlenumConnections,
} from "../air-terminals/commercial-bom";
import { flexibleDuctCurve } from "./flexible-curve";
import { casingAt } from "../geometry/pillars";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { TRAPEZOIDAL_PLENUM_MM } from "../air-terminals/trapezoidal-plenum";
import { decodeProject } from "@/services/project/format";
import { airTerminalFaceWidthMm } from "../air-terminals/geometry";
import {
  attachedPlenumInlet,
  plenumOpeningFaceMm,
} from "@/configurator/viewer3d/plenum-shell";

/** Sfalsamento del trapezio fra parte alta e collo, in metri. */
const mouthShiftM = (
  terminal: ReturnType<typeof guidedProjectFixture>["airTerminals"][number],
) =>
  (TRAPEZOIDAL_PLENUM_MM.wideMm - trapezoidalNeckForTerminal(terminal)) / 2000;

function fixture(mounting: "ceiling" | "wall" = "ceiling") {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(
    p,
    1000,
    mounting === "wall" ? "EDLH" : "EDLS",
    mounting,
  );
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  return connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
}

it("il corpo trapezoidale prende le misure del disegno, in entrambe le pose", () => {
  const ceiling = fixture("ceiling");
  expect(trapezoidalPlenumBodyFor(ceiling.airTerminals[0], 2000)).toEqual({
    widthMm: 2000,
    heightMm: TRAPEZOIDAL_PLENUM_MM.heightMm,
    depthMm: TRAPEZOIDAL_PLENUM_MM.wideMm,
  });
  const wall = fixture("wall");
  expect(trapezoidalPlenumBodyFor(wall.airTerminals[0], 1200)).toEqual({
    widthMm: 1200,
    heightMm: TRAPEZOIDAL_PLENUM_MM.wideMm,
    depthMm: TRAPEZOIDAL_PLENUM_MM.heightMm,
  });
  // Famiglia senza trapezio: nessuna misura da imporre.
  const round = guidedProjectFixture();
  const edsc = addGuidedTerminal(round, 500, "EDSC-C");
  expect(trapezoidalPlenumBodyFor(edsc.airTerminals.at(-1)!, 500)).toBeNull();
});

it("applica una bocchetta direttamente al plenum macchina, senza flessibile", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const machine = p.hvacSystems[0].indoorUnits[0];
  const plenum = p.plenums.find(
    (pl) =>
      pl.systemId === p.hvacSystems[0].id &&
      pl.use === "supply" &&
      (pl.attachmentId === undefined || pl.attachmentId === machine.id),
  )!;
  const terminal = p.airTerminals[0];
  expect(terminal.roomId).toBe(plenum.roomId);
  p = attachDirectTerminal(p, plenum.id, terminal.id);
  expect(projectSchema.safeParse(p).success).toBe(true);
  const attached = p.plenums.find((pl) => pl.id === plenum.id)!;
  expect(attached.directTerminalId).toBe(terminal.id);
  expect(directPlenumTerminal(p, attached)?.id).toBe(terminal.id);
  expect(p.airTerminals.find((t) => t.id === terminal.id)!.plenumId).toBe(
    plenum.id,
  );
  expect(p.ducts?.some((d) => d.terminalId === terminal.id)).toBe(false);
  expect(terminalPlenum(p, p.airTerminals[0])?.id).toBe(plenum.id);
  const placed = p.airTerminals.find((t) => t.id === terminal.id)!;
  expect(placed.position.x).toBeCloseTo(attached.position.x, 5);
  expect(placed.position.y).toBeCloseTo(attached.position.y, 5);
  expect(placed.elevationM).toBeLessThan(attached.elevationM!);
  // La macchina si sposta: corpo e bocchetta restano solidali.
  const moved = {
    ...p,
    hvacSystems: p.hvacSystems.map((s) => ({
      ...s,
      indoorUnits: s.indoorUnits.map((u) =>
        u.id === machine.id
          ? { ...u, position: { x: u.position.x + 1, y: u.position.y + 0.5 } }
          : u,
      ),
    })),
  };
  const synced = syncAttachedPlenums(moved, p);
  expect(projectSchema.safeParse(synced).success).toBe(true);
  const movedPlenum = synced.plenums.find((pl) => pl.id === plenum.id)!;
  const movedTerminal = synced.airTerminals.find((t) => t.id === terminal.id)!;
  expect(movedPlenum.position.x).toBeCloseTo(attached.position.x + 1, 5);
  expect(movedPlenum.position.y).toBeCloseTo(attached.position.y + 0.5, 5);
  expect(movedTerminal.position.x).toBeCloseTo(movedPlenum.position.x, 5);
  expect(movedTerminal.position.y).toBeCloseTo(movedPlenum.position.y, 5);
  expect(synced.ducts?.some((d) => d.terminalId === terminal.id)).toBe(false);
  p = synced;
  // Staccandola resta dov'è: nessun flessibile ricreato.
  p = detachDirectTerminal(p, plenum.id);
  expect(p.plenums.find((pl) => pl.id === plenum.id)!.directTerminalId).toBe(
    null,
  );
  expect(p.airTerminals.find((t) => t.id === terminal.id)!.plenumId).toBeNull();
  expect(p.ducts?.some((d) => d.terminalId === terminal.id)).toBe(false);
});

it("sfilo: lo stacco salvato esclude la diretta e la riconta allo stacco", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = addGuidedTerminal(p, 1000);
  const [direct, other] = p.airTerminals;
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const machinePlenum = p.plenums.find(
    (pl) => pl.systemId === p.hvacSystems[0].id && pl.use === "supply",
  )!;
  p = addTerminalPlenum(p, direct.id);
  p = addTerminalPlenum(p, other.id);
  expect(p.plenums.find((pl) => pl.id === machinePlenum.id)?.portCount).toBe(2);
  p = attachDirectTerminal(p, machinePlenum.id, direct.id);
  expect(p.plenums.find((pl) => pl.id === machinePlenum.id)?.portCount).toBe(1);
  p = detachDirectTerminal(p, machinePlenum.id);
  expect(p.plenums.find((pl) => pl.id === machinePlenum.id)?.portCount).toBe(2);
});

it("bocchetta diretta sul corpo: niente route flessibile, freeze né riapertura", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const machine = p.hvacSystems[0].indoorUnits[0];
  const plenum = p.plenums.find(
    (pl) =>
      pl.systemId === p.hvacSystems[0].id &&
      pl.use === "supply" &&
      (pl.attachmentId === undefined || pl.attachmentId === machine.id),
  )!;
  const terminal = p.airTerminals[0];
  p = attachDirectTerminal(p, plenum.id, terminal.id);
  const attached = p.plenums.find((pl) => pl.id === plenum.id)!;
  // Un flessibile stantio per la bocchetta diretta (salvato prima del diretto):
  // nessun percorso va calcolato, congelato o riaperto per lui.
  const base = {
    id: "direct-duct",
    systemId: p.hvacSystems[0].id,
    plenumId: plenum.id,
    terminalId: terminal.id,
    branchId: `${plenum.id}:0`,
    kind: "flexible" as const,
    shape: "circle" as const,
    diameterMm: 160,
    widthMm: null,
    heightMm: null,
    routing: "orthogonal" as const,
    waypoints: [],
    decisionOrigin: "suggested" as const,
    locked: false,
  };
  const withDuct = { ...p, ducts: [base] };
  expect(computeDuctRoute(withDuct, base)).toEqual([]);
  expect(frozenDuct(withDuct, base)).toBe(base);
  const frozen = {
    ...base,
    routing: "manual" as const,
    decisionOrigin: "calculated" as const,
    waypoints: [{ x: 1, y: 1, elevationM: 2.5 }],
  };
  const moved = {
    ...p,
    plenums: p.plenums.map((item) =>
      item.id === plenum.id
        ? {
            ...item,
            attachmentId: machine.id,
            position: { x: item.position.x + 0.1, y: item.position.y },
          }
        : item,
    ),
    ducts: [frozen],
  };
  const healed = healProposedPlenums(moved);
  expect(
    healed.plenums.find((item) => item.id === plenum.id)!.position.x,
  ).toBeCloseTo(attached.position.x, 6);
  const kept = healed.ducts!.find((item) => item.id === base.id)!;
  expect(kept.routing).toBe("manual");
  expect(kept.decisionOrigin).toBe("calculated");
  expect(kept.waypoints).toEqual(frozen.waypoints);
});

it("retains machine geometry and saved hoses when the historic attachment is null", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const source = p.plenums.find((pl) => pl.attachmentId === undefined)!;
  const expected = placedPlenumGeometry(p, source);
  expect(expected?.ports.length).toBeGreaterThan(0);
  const nullAttachment = { ...source, attachmentId: null };
  const loaded = projectSchema.parse({
    ...p,
    plenums: p.plenums.map((pl) => (pl.id === source.id ? nullAttachment : pl)),
  });
  expect(placedPlenumGeometry(loaded, nullAttachment)).toEqual(expected);
  expect(loaded.ducts!.length).toBeGreaterThan(0);
  for (const duct of loaded.ducts!)
    expect(
      flexibleDuctCurve(ductRoute(loaded, duct), duct.diameterMm!),
    ).not.toBeNull();
});

it("salva il percorso tracciato in pianta come tubi flessibili fra i due plenum", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 2000, "EDLH", "wall");
  const terminal = p.airTerminals[0];
  expect(p.plenums).toHaveLength(0);
  const points = [
    { x: 3.6, y: 3 },
    { x: 4.4, y: 3.8 },
  ];
  expect(() => setDuctRoute(p, terminal.id, points)).toThrow(
    /strumento Plenum/,
  );
  p = addTerminalPlenum(p, terminal.id);
  p = setDuctRoute(p, terminal.id, points);
  expect(projectSchema.safeParse(p).success).toBe(true);
  const plenum = p.plenums.find((pl) => pl.attachmentId === terminal.id)!;
  expect(plenum).toBeDefined();
  expect(p.airTerminals.find((item) => item.id === terminal.id)!.plenumId).toBe(
    plenum.id,
  );
  // Una bocchetta a due stacchi: un tubo per stacco, non un disegno unico.
  expect(p.ducts).toHaveLength(plenum.portCount!);
  for (const duct of p.ducts!) {
    expect(duct.kind).toBe("flexible");
    expect(duct.routing).toBe("manual");
    expect(duct.waypoints).toHaveLength(points.length);
    expect(ductRoute(p, duct).length).toBeGreaterThanOrEqual(2);
  }
});

it("saves a separate terminal plenum, its real port count and flexible 3D routes", () => {
  const p = fixture();
  expect(projectSchema.safeParse(p).success).toBe(true);
  const plenum = p.plenums[0];
  expect(plenum.attachmentId).toBe(p.airTerminals[0].id);
  expect(p.ducts).toHaveLength(plenum.portCount!);
  for (const duct of p.ducts!) {
    expect(duct.kind).toBe("flexible");
    expect(ductRoute(p, duct).length).toBeGreaterThanOrEqual(2);
    const start = ductRoute(p, duct)[0],
      machine = p.hvacSystems[0].indoorUnits[0];
    expect(
      (start.y - machine.position.y) * Math.cos(machine.rotation) -
        (start.x - machine.position.x) * Math.sin(machine.rotation),
    ).toBeGreaterThan(machine.depthMm / 2000);
    expect(ductRoute(p, duct).at(-1)!.elevationM).toBeGreaterThan(
      p.airTerminals[0].elevationM!,
    );
  }
  const edited = {
    ...p,
    ducts: p.ducts!.map((d) => ({
      ...d,
      routing: "manual" as const,
      waypoints: [{ x: 3, y: 2, elevationM: 2.5 }],
    })),
  };
  expect(ductRoute(edited, edited.ducts[0])).toContainEqual({
    x: 3,
    y: 2,
    elevationM: 2.5,
  });
});

it("follows the terminal while proposed, then keeps its offset and follows the terminal, cascading deletion", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
    x: 3,
    y: 3,
  });
  p = addGuidedTerminal(p, 1000);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const id = p.airTerminals[0].id;
  const plenumId = p.plenums[0].id;
  expect(p.plenums[0].status).toBe("proposed");
  const following = syncAttachedPlenums(
    movePlacedDevice(p, id, { x: 4, y: 3 }),
    p,
  );
  // Il plenum segue la bocchetta conservando il distacco di catalogo.
  const offset = (state: typeof p) => ({
    x: state.plenums[0].position.x - state.airTerminals[0].position.x,
    y: state.plenums[0].position.y - state.airTerminals[0].position.y,
  });
  expect(offset(following)).toEqual(offset(p));
  // Trascinare il plenum agganciato sposta anche la bocchetta: restano uniti.
  const placed = syncAttachedPlenums(
    movePlacedDevice(following, plenumId, { x: 5, y: 4 }),
    following,
  );
  expect(placed.plenums[0].position.x).toBeCloseTo(5, 9);
  expect(placed.plenums[0].position.y).toBeCloseTo(4, 9);
  expect(offset(placed)).toEqual(offset(following));
  const ownerMoved = syncAttachedPlenums(
    movePlacedDevice(placed, id, { x: 4.5, y: 2.5 }),
    placed,
  );
  expect(offset(ownerMoved)).toEqual(offset(placed));
  const rotated = rotateDevice90(ownerMoved, plenumId);
  expect(rotated.plenums[0].rotation).toBeCloseTo(
    ownerMoved.plenums[0].rotation + Math.PI / 2,
  );
  const deleted = syncAttachedPlenums(
    removeSelection(rotated, [{ kind: "device", id }]),
  );
  expect(deleted.plenums).toHaveLength(0);
  expect(deleted.ducts).toHaveLength(0);
});

it("eliminando il plenum della macchina spariscono i flessibili del suo lato", () => {
  let p = fixture();
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const machine = p.plenums.find(
    (pl) =>
      pl.systemId === p.hvacSystems[0].id &&
      !p.airTerminals.some((t) => t.id === pl.attachmentId),
  )!;
  const ductIds = p.ducts!.map((d) => d.id);
  expect(ductIds.length).toBeGreaterThan(0);
  const deleted = removeSelection(p, [{ kind: "device", id: machine.id }]);
  // Il commit dello store risincronizza dopo la cancellazione.
  const next = syncAttachedPlenums(deleted, p);
  expect(next.plenums.some((pl) => pl.id === machine.id)).toBe(false);
  expect(next.ducts!.filter((d) => ductIds.includes(d.id))).toHaveLength(0);
  expect(next.ducts!.filter((d) => d.terminalId)).toHaveLength(0);
});

it("keeps the terminal plenum when reconnecting and supports a return plenum on the machine", () => {
  let p = fixture();
  const terminal = p.airTerminals[0];
  p = syncAttachedPlenums(
    connectTerminalOnPlan(p, terminal.id, p.hvacSystems[0].id),
  );
  expect(p.airTerminals[0].plenumId).toBe(p.plenums[0].id);
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  const id = p.plenums.at(-1)!.id;
  p = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === id ? { ...pl, use: "return" as const } : pl,
    ),
  };
  p = connectPlenum(p, id, p.hvacSystems[0].indoorUnits[0].id);
  const plenum = p.plenums.find((pl) => pl.id === id)!;
  expect(plenum.use).toBe("return");
  // Ripresa senza quote dichiarate: attacco provvisorio uguale alla mandata (700 × 200).
  expect(plenum.widthMm).toBe(700);
  expect(plenum.heightMm).toBe(200);
  // Secondo lato: un altro plenum della stessa macchina prende la mandata.
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 1 });
  const supplyId = p.plenums.at(-1)!.id;
  p = connectPlenum(p, supplyId, p.hvacSystems[0].indoorUnits[0].id);
  expect(
    p.plenums
      .filter(
        (pl) =>
          pl.attachmentId &&
          pl.attachmentId === p.hvacSystems[0].indoorUnits[0].id,
      )
      .map((pl) => pl.use)
      .sort(),
  ).toEqual(["return", "supply"]);
  const moved = rotateDevice90(p, p.hvacSystems[0].indoorUnits[0].id);
  // Il plenum collegato alla macchina ruota con lei, conservando il distacco.
  expect(moved.plenums.find((pl) => pl.id === id)!.rotation).toBeCloseTo(
    plenum.rotation + Math.PI / 2,
  );
  expect(projectSchema.safeParse(moved).success).toBe(true);
  // Spostare il plenum della macchina trascina la macchina: restano uniti.
  const relocated = syncAttachedPlenums(
    movePlacedDevice(moved, id, { x: 4, y: 4 }),
    moved,
  );
  const unit = relocated.hvacSystems[0].indoorUnits[0];
  const before = moved.hvacSystems[0].indoorUnits[0];
  const relocatedPlenum = relocated.plenums.find((pl) => pl.id === id)!;
  expect(relocatedPlenum.position.x).toBeCloseTo(4);
  expect(relocatedPlenum.position.y).toBeCloseTo(4);
  expect(unit.position).not.toEqual(before.position);
  expect(recordOperatorChanges(p, moved).ducts!.length).toBeGreaterThan(0);
});

it("wall terminals snap and rotate onto perpendicular walls even with fine snapping disabled", () => {
  const p = fixture("wall");
  const terminal = p.airTerminals[0];
  const snap = {
    enabled: true,
    grid: false,
    stepM: 0.1,
    toleranceM: 0.12,
    orthogonal: false,
    angle45: false,
    parallel: false,
  };
  const first = syncAttachedPlenums(
    movePlacedDevice(p, terminal.id, { x: 4, y: 0.3 }, snap),
    p,
  );
  const second = syncAttachedPlenums(
    movePlacedDevice(
      first,
      terminal.id,
      { x: 7.7, y: 3 },
      { ...snap, enabled: false },
    ),
    first,
  );
  expect(second.airTerminals[0].wallId).not.toBe(first.airTerminals[0].wallId);
  expect(
    Math.abs(
      Math.sin(
        second.airTerminals[0].rotation - first.airTerminals[0].rotation,
      ),
    ),
  ).toBeCloseTo(1);
  // Il plenum è agganciato: conserva il distacco dalla bocchetta e ruota con lei.
  const before = {
    x: p.plenums[0].position.x - p.airTerminals[0].position.x,
    y: p.plenums[0].position.y - p.airTerminals[0].position.y,
  };
  const turned = second.airTerminals[0].rotation - p.airTerminals[0].rotation;
  const expected = {
    x: before.x * Math.cos(turned) - before.y * Math.sin(turned),
    y: before.x * Math.sin(turned) + before.y * Math.cos(turned),
  };
  expect(
    second.plenums[0].position.x - second.airTerminals[0].position.x,
  ).toBeCloseTo(expected.x, 6);
  expect(
    second.plenums[0].position.y - second.airTerminals[0].position.y,
  ).toBeCloseTo(expected.y, 6);
  expect(second.plenums[0].rotation).toBeCloseTo(
    p.plenums[0].rotation + turned,
    6,
  );
  expect(projectSchema.safeParse(second).success).toBe(true);
});

it("rotating a machine plenum rotates the machine so body, text and ports stay aligned", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const machine = p.hvacSystems[0].indoorUnits[0];
  const plenum = p.plenums[0];
  expect(plenum.attachmentId).toBeUndefined();
  const rotated = rotateDevice90(p, plenum.id);
  const turnedMachine = rotated.hvacSystems[0].indoorUnits[0];
  expect(turnedMachine.rotation).toBeCloseTo(machine.rotation + Math.PI / 2);
  expect(rotated.plenums[0].rotation).toBeCloseTo(
    plenum.rotation + Math.PI / 2,
  );
  // Il plenum resta davanti alla macchina, alla stessa distanza.
  const offset = (item: typeof plenum, unit: typeof machine) => ({
    x: item.position.x - unit.position.x,
    y: item.position.y - unit.position.y,
  });
  const before = offset(plenum, machine),
    after = offset(rotated.plenums[0], turnedMachine);
  expect(Math.hypot(after.x, after.y)).toBeCloseTo(
    Math.hypot(before.x, before.y),
  );
  expect(Math.atan2(after.y, after.x)).toBeCloseTo(
    Math.atan2(before.y, before.x) + Math.PI / 2,
  );
  expect(projectSchema.safeParse(rotated).success).toBe(true);
  expect(() =>
    rotateDevice90(
      { ...p, plenums: p.plenums.map((pl) => ({ ...pl, locked: true })) },
      plenum.id,
    ),
  ).toThrow(/Sblocca il plenum/);
});

it("pairs plenum connections in both orders, blocks locked plenum motion and counts the saved plenum once", () => {
  const p = fixture();
  const plenum = p.plenums[0],
    terminal = p.airTerminals[0];
  expect(connectionSelection(p, plenum.id, terminal.id)?.plenumId).toBe(
    plenum.id,
  );
  expect(connectionSelection(p, terminal.id, plenum.id)?.plenumId).toBe(
    plenum.id,
  );
  const locked = { ...p, plenums: [{ ...plenum, locked: true }] };
  expect(() => movePlacedDevice(locked, plenum.id, { x: 4, y: 3 })).toThrow(
    /Sbloccare l’elemento/,
  );
  expect(() =>
    checkLockedObjects(locked, {
      ...locked,
      plenums: [{ ...locked.plenums[0], position: { x: 4, y: 3 } }],
    }),
  ).toThrow(/bloccato/);
  const bom = calculateEcoclimaBom(p);
  // Corpo separato con misure libere: una sola riga, da quotare.
  const plenumLines = bom.lines.filter(
    (line) => line.kind === "insulated-plenum",
  );
  expect(plenumLines).toHaveLength(1);
  expect(plenumLines[0]).toMatchObject({
    id: `${plenum.id}:plenum`,
    status: "unknown",
  });
});

it.each([0, Math.PI / 2, Math.PI])(
  "connects each catalogue collar between the two visible plenums at rotation %s without rewriting the project",
  (rotation) => {
    let p = guidedProjectFixture();
    p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
      x: 3,
      y: 3,
    });
    p = addGuidedTerminal(p, 1000);
    p = addTerminalPlenum(p, p.airTerminals[0].id);
    // Qui si provano i percorsi proposti: i flessibili salvati non contano.
    p = { ...p, ducts: [] };
    p.hvacSystems[0].indoorUnits[0].rotation = rotation;
    const before = JSON.stringify(p);
    const terminal = p.airTerminals[0];
    const body = terminalPlenum(p, terminal)!;
    const source = machinePlenum(p, terminal.systemId!, "supply")!;
    const ports = placedPlenumGeometry(p, source)!.ports.filter((port) =>
      port.branch.terminalIds.includes(terminal.id),
    );
    const connections = airConnectionRoutes(p, p.floors[0].id);
    expect(connections).toHaveLength(body.portCount!);
    for (const [index, connection] of connections.entries()) {
      expect(
        flexibleDuctCurve(connection.points, connection.diameterMm),
      ).not.toBeNull();
      const port = ports[index];
      expect(connection.points[0]).toEqual(
        plenumLocalToPlan(source, [
          port.centerMm[0] / 1000,
          port.centerMm[1] / 1000,
          (port.centerMm[2] + port.collarLengthMm) / 1000,
        ]),
      );
      const { diameterMm: diameter, ...end } = attachedPlenumPorts(p, body)[
        index
      ];
      expect(connection.points.at(-1)).toMatchObject(end);
      expect(connection.diameterMm).toBe(diameter);
      const [start, lead] = connection.points;
      expect(
        (lead.y - start.y) * Math.cos(source.rotation) -
          (lead.x - start.x) * Math.sin(source.rotation),
      ).toBeGreaterThan(0);
    }
    expect(JSON.stringify(p)).toBe(before);
    const moved = movePlacedDevice(p, terminal.id, { x: 5, y: 3 });
    const next = airConnectionRoutes(moved, p.floors[0].id);
    expect(next[0].points[0]).toEqual(connections[0].points[0]);
    expect(next[0].points.at(-1)).not.toEqual(connections[0].points.at(-1));
  },
);

it("does not invent a terminal plenum: only the saved connected body exists", () => {
  const p = fixture();
  p.plenums = [];
  p.ducts = [];
  const terminal = p.airTerminals[0];
  terminal.plenumId = null;
  expect(terminalPlenum(p, terminal)).toBeNull();
  expect(airConnectionRoutes(p, p.floors[0].id)).toEqual([]);
  terminal.catalogVersion = "missing";
  expect(terminalPlenum(p, terminal)).toBeNull();
  expect(() => addTerminalPlenum(p, terminal.id)).toThrow(/catalogo/);
});

it.each([
  ["rear", 0, -0.16, 0],
  ["front", 0, 0.16, 0],
  ["upper", 0, 0, 0.21],
  ["lower", 0, 0, -0.21],
  ["left", -0.36, 0, 0],
  ["right", 0.36, 0, 0],
] as const)(
  "places the %s collar on the chosen side of the plenum",
  (side, dx, dy, dz) => {
    const p = fixture();
    for (const rotation of [0, Math.PI / 2, 0.7])
      for (const elevationM of [1.7, 2.5]) {
        const plenum = {
          ...p.plenums[0],
          // Corpo libero: qui conta solo la geometria del collare, non la
          // famiglia della bocchetta (che ammette solo alcuni lati).
          attachmentId: null,
          position: { x: 2, y: 2 },
          rotation,
          elevationM,
          widthMm: 600,
          depthMm: 200,
          heightMm: 300,
          portCount: 1,
          connectionPosition: side,
        };
        const [port] = attachedPlenumPorts(p, plenum);
        expect(port.x).toBeCloseTo(
          2 + dx * Math.cos(rotation) - dy * Math.sin(rotation),
        );
        expect(port.y).toBeCloseTo(
          2 + dx * Math.sin(rotation) + dy * Math.cos(rotation),
        );
        expect(port.elevationM).toBeCloseTo(elevationM + dz);
      }
  },
);

it("tutti gli stacchi escono dallo stesso lato, anche se il progetto ne salvava due", () => {
  const p = fixture();
  const plenum = {
    ...p.plenums[0],
    // Plenum libero: qui conta la regola "un solo lato", non il vincolo di
    // catalogo della bocchetta.
    attachmentId: null,
    position: { x: 2, y: 2 },
    rotation: 0,
    elevationM: 2,
    widthMm: 600,
    depthMm: 200,
    heightMm: 300,
    portCount: 2,
    // Progetto vecchio: uno stacco per lato. Ora vale il primo per tutto il corpo.
    connectionPositions: ["left", "right"] as ("left" | "right")[],
  };
  const [first, second] = attachedPlenumPorts(p, plenum);
  // Entrambi sulla faccia sinistra, distribuiti lungo il lato del corpo.
  expect(first.x).toBeCloseTo(2 - 0.36);
  expect(second.x).toBeCloseTo(2 - 0.36);
  expect(first.y).toBeLessThan(2);
  expect(second.y).toBeGreaterThan(2);
});

it("turns a machine plenum together with its machine", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
    x: 3,
    y: 3,
  });
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  const machine = p.hvacSystems[0].indoorUnits[0];
  p = connectPlenum(p, p.plenums[0].id, machine.id);
  expect(p.plenums[0].attachmentId).toBe(machine.id);
  // Collegato, il plenum fitta sulla bocca: a contatto con la macchina, non dov'era.
  const gap = (machine.depthMm! + p.plenums[0].depthMm) / 2000;
  const distance = (plenum: (typeof p.plenums)[number], unit: typeof machine) =>
    Math.hypot(
      plenum.position.x - unit.position.x,
      plenum.position.y - unit.position.y,
    );
  expect(distance(p.plenums[0], machine)).toBeCloseTo(gap);
  const turned = rotateDevice90(p, machine.id);
  const turnedMachine = turned.hvacSystems[0].indoorUnits[0];
  expect(turned.plenums[0].rotation).toBeCloseTo(
    p.plenums[0].rotation + Math.PI / 2,
  );
  expect(distance(turned.plenums[0], turnedMachine)).toBeCloseTo(gap);
});

it("keeps the plenum inlet direction when the body is unconnected", () => {
  const p = fixture();
  const plenum = {
    ...p.plenums[0],
    attachmentId: null,
    connectionPosition: "upper" as const,
  };
  for (const port of attachedPlenumPorts(p, plenum)) {
    expect(port.elevationM).toBeCloseTo(
      (plenum.elevationM ?? 2) + plenum.heightMm / 2000 + 0.06,
    );
  }
});

it("places the machine plenum beside an existing terminal plenum and aligns it with the machine above a suspended ceiling", () => {
  let p = fixture();
  const attached = p.plenums[0];
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  expect(p.plenums).toHaveLength(2);
  expect(p.airTerminals[0].plenumId).toBe(attached.id);
  const source = machinePlenum(p, p.hvacSystems[0].id, "supply")!;
  // Macchina al centro del vuoto: metà fra controsoffitto (2,4) e solaio (2,7).
  expect(source.elevationM).toBeCloseTo(
    (p.rooms[0].ceilingHeightM! + p.rooms[0].heightM) / 2,
  );
  expect(placeSupplyPlenum(p, p.hvacSystems[0].id).plenums).toHaveLength(2);
});

it("riaggancia in verticale il plenum staccato dalla bocchetta a parete", () => {
  const p = fixture("wall");
  const terminal = p.airTerminals[0];
  const detached = {
    ...p,
    plenums: p.plenums.map((item) => ({
      ...item,
      status: "manual" as const,
      elevationM: (terminal.elevationM ?? 2) - 0.5,
    })),
  };
  const healed = syncAttachedPlenums(detached, detached);
  expect(healed.plenums[0].elevationM).toBe(terminal.elevationM);
  // Un piccolo distacco scelto, ancora a contatto, resta com'è.
  const near = {
    ...detached,
    plenums: detached.plenums.map((item) => ({
      ...item,
      elevationM: (terminal.elevationM ?? 2) - 0.05,
    })),
  };
  expect(syncAttachedPlenums(near, near).plenums[0].elevationM).toBeCloseTo(
    (terminal.elevationM ?? 2) - 0.05,
  );
});

it("segnala il plenum macchina mancante e lo toglie quando viene creato", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const system = p.hvacSystems[0];
  expect(missingMachinePlenums(p, system.id)).toEqual(["supply"]);
  expect(
    validateProject(p).some((check) => check.code === "machinePlenumMissing"),
  ).toBe(true);
  const placed = placeSupplyPlenum(p, system.id);
  expect(missingMachinePlenums(placed, system.id)).toEqual([]);
});

it("attaches every plenum with the grille footprint, trapezoidal or not", () => {
  for (const [family, length, mounting] of [
    ["EDSC-C", 500, "ceiling"],
    ["EDLS", 2000, "ceiling"],
    ["EDLH", 1000, "wall"],
  ] as const) {
    let p = guidedProjectFixture();
    p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
      x: 3,
      y: 3,
    });
    p = addGuidedTerminal(p, length, family, mounting);
    const grille = p.airTerminals[0];
    const [plenum] = addTerminalPlenum(p, grille.id).plenums;
    // Lungo la bocchetta il plenum e lungo quanto la faccia; il lato trasversale
    // e la larghezza della bocchetta (solo il trapezio ha la parte alta piu larga).
    expect(plenum.widthMm).toBe(grille.widthMm);
    const across = mounting === "ceiling" ? plenum.depthMm : plenum.heightMm;
    expect(across).toBe(family === "EDSC-C" ? grille.heightMm : 149);
  }
});

it("il foro del plenum attaccato non supera la faccia della bocchetta", () => {
  for (const [family, length, mounting] of [
    ["EDSC-C", 500, "ceiling"],
    ["EDLS", 2000, "ceiling"],
    ["EDLH", 1000, "wall"],
  ] as const) {
    let p = guidedProjectFixture();
    p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
      x: 3,
      y: 3,
    });
    p = addGuidedTerminal(p, length, family, mounting);
    const grille = p.airTerminals[0];
    const [plenum] = addTerminalPlenum(p, grille.id).plenums;
    const variant = airTerminalCatalog.families
      .find((f) => f.familyCode === family)
      ?.variants.find((v) => v.id === grille.productId);
    const nominal =
      variant?.nominalDiameterMm ??
      grille.commercialOptions?.mountingDuctDiameterMm;
    const side = mounting === "ceiling" ? "bottom" : "front";
    const faceMm = plenumOpeningFaceMm({
      side,
      faceWidthMm: airTerminalFaceWidthMm(grille),
      faceHeightMm: grille.heightMm,
      wallVertical: grille.wallVertical,
    });
    const inlet = attachedPlenumInlet({
      side,
      plenumWidthMm: plenum.widthMm,
      plenumCrossMm: mounting === "ceiling" ? plenum.depthMm : plenum.heightMm,
      faceWidthMm: faceMm.widthMm,
      faceHeightMm: faceMm.heightMm,
      circular:
        grille.shape === "circle" || grille.family.startsWith("EDSC-"),
      nominalDiameterMm: nominal,
    });
    expect(inlet, family).not.toBeNull();
    if (inlet && "radius" in inlet) {
      expect(inlet.radius * 2000).toBeLessThanOrEqual(
        Math.min(faceMm.widthMm, faceMm.heightMm) - 12 + 1e-9,
      );
    } else if (inlet) {
      expect(inlet.width * 1000).toBeLessThanOrEqual(faceMm.widthMm - 12 + 1e-9);
      expect(inlet.height * 1000).toBeLessThanOrEqual(
        faceMm.heightMm - 12 + 1e-9,
      );
    }
  }
});

it.each(["EDSC-C", "EDLS"] as const)(
  "mette il plenum a soffitto %s sopra la bocchetta, centrato",
  (family) => {
    let p = guidedProjectFixture();
    p.rooms[0].heightM = 3;
    p.rooms[0].ceilingHeightM = 2.4;
    p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
      x: 3,
      y: 3,
    });
    p = addGuidedTerminal(
      p,
      family === "EDSC-C" ? 500 : 1000,
      family,
      "ceiling",
    );
    p = addTerminalPlenum(p, p.airTerminals[0].id);
    const terminal = p.airTerminals[0];
    const plenum = terminalPlenum(p, terminal)!;
    if (family === "EDSC-C") {
      expect(plenum.position.x).toBeCloseTo(terminal.position.x);
      expect(plenum.position.y).toBeCloseTo(terminal.position.y);
    } else {
      // Il trapezio sposta il corpo solo lungo il lato della bocchetta.
      expect(
        Math.hypot(
          plenum.position.x - terminal.position.x,
          plenum.position.y - terminal.position.y,
        ),
      ).toBeLessThan(0.05);
    }
    // Il corpo non scende dentro la bocchetta né sotto il soffitto.
    const face = terminal.elevationM!;
    const bottom =
      face +
      (family === "EDSC-C"
        ? 0.05
        : Math.max(
            (terminal.depthMm ?? 0) / 1000,
            ATTACHED_PLENUM_COLLAR_LENGTH_M,
          ));
    expect(plenum.elevationM! - plenum.heightMm / 2000).toBeGreaterThanOrEqual(
      bottom - 1e-9,
    );
  },
);

it("EDSC-C 125 con 30 cm di vuoto resta sotto il solaio", () => {
  let p = guidedProjectFixture();
  p.rooms[0].heightM = 2.7;
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EDSC-C")!
    .variants.find((v) => v.id === "ecoclima-edsc-c-125")!;
  p = addOperatorTerminal(p, {
    familyCode: "EDSC-C",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "supply"),
    ),
    roomId: p.rooms[0].id,
    systemId: p.hvacSystems[0].id,
    use: "supply",
    mounting: "ceiling",
    lengthMm: 238,
    position: p.rooms[0].centroid,
  } as Parameters<typeof addOperatorTerminal>[1]);
  p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
  const plenum = terminalPlenum(p, p.airTerminals.at(-1)!)!;
  expect(plenum.elevationM! + plenum.heightMm / 2000).toBeLessThanOrEqual(
    2.7 + 1e-9,
  );
});

it("EDSC-C 160 con 30 cm: il corpo non attraversa il solaio", () => {
  let p = guidedProjectFixture();
  p.rooms[0].heightM = 2.7;
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EDSC-C")!
    .variants.find((v) => v.id === "ecoclima-edsc-c-160")!;
  p = addOperatorTerminal(p, {
    familyCode: "EDSC-C",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "supply"),
    ),
    roomId: p.rooms[0].id,
    systemId: p.hvacSystems[0].id,
    use: "supply",
    mounting: "ceiling",
    lengthMm: 298,
    position: p.rooms[0].centroid,
  } as Parameters<typeof addOperatorTerminal>[1]);
  p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
  const terminal = p.airTerminals.at(-1)!;
  const plenum = terminalPlenum(p, terminal)!;
  // EDSC-C: il corpo del diffusore entra nel plenum; 50 + 250 = 300 mm.
  expect(plenum.elevationM! + plenum.heightMm / 2000).toBeLessThanOrEqual(
    2.7 + 1e-9,
  );
  expect(plenum.position).toEqual(terminal.position);
});

it("riporta sopra il plenum EDSC-C rimasto di fianco con 30 cm di vuoto", () => {
  let p = guidedProjectFixture();
  p.rooms[0].heightM = 2.7;
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EDSC-C")!
    .variants.find((v) => v.id === "ecoclima-edsc-c-160")!;
  p = addOperatorTerminal(p, {
    familyCode: "EDSC-C",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "supply"),
    ),
    roomId: p.rooms[0].id,
    systemId: p.hvacSystems[0].id,
    use: "supply",
    mounting: "ceiling",
    lengthMm: 298,
    position: p.rooms[0].centroid,
  } as Parameters<typeof addOperatorTerminal>[1]);
  p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
  const terminal = p.airTerminals.at(-1)!;
  const plenum = p.plenums.at(-1)!;
  // Posa della release precedente: di fianco, a cavallo del soffitto.
  const gap = (terminal.heightMm + plenum.depthMm) / 2000;
  p = {
    ...p,
    plenums: p.plenums.map((pl) => ({
      ...pl,
      status: "manual" as const,
      position: { x: terminal.position.x + gap, y: terminal.position.y },
      elevationM: 2.7 - pl.heightMm / 2000,
    })),
  };
  const healed = syncAttachedPlenums(p, p);
  expect(healed.plenums[0].position).toEqual(terminal.position);
  expect(
    healed.plenums[0].elevationM! + healed.plenums[0].heightMm / 2000,
  ).toBeLessThanOrEqual(2.7 + 1e-9);
});

/** EDLS a soffitto come nel progetto reale: camera con 30 cm di vuoto. */
function ceilingTerminalFixture(lengthMm = 1500) {
  let p = guidedProjectFixture();
  p.rooms[0].heightM = 3;
  p.rooms[0].ceilingHeightM = 2.7;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, lengthMm);
  const id = p.airTerminals[0].id;
  p = {
    ...p,
    airTerminals: p.airTerminals.map((t) =>
      t.id === id ? { ...t, rotation: Math.PI } : t,
    ),
  };
  return addTerminalPlenum(p, id);
}

/** Posa salvata dalla release precedente: corpo ruotato e spostato di 12 cm di lato. */
function staleCeilingPose(p: ReturnType<typeof ceilingTerminalFixture>) {
  const terminal = p.airTerminals[0];
  return {
    ...p,
    plenums: p.plenums.map((pl) => ({
      ...pl,
      status: "manual" as const,
      heightMm: pl.depthMm,
      depthMm: pl.heightMm,
      position: { x: terminal.position.x, y: terminal.position.y + 0.12 },
      elevationM: 2.88,
    })),
  };
}

function ceilingOffset(p: ReturnType<typeof ceilingTerminalFixture>) {
  const terminal = p.airTerminals[0];
  const plenum = p.plenums[0];
  return {
    x: plenum.position.x - terminal.position.x,
    y: plenum.position.y - terminal.position.y,
    gap: Math.hypot(
      plenum.position.x - terminal.position.x,
      plenum.position.y - terminal.position.y,
    ),
  };
}

it("una bocchetta a soffitto riprende il plenum manuale rimasto nella posa a parete", () => {
  const p = staleCeilingPose(ceilingTerminalFixture());
  expect(ceilingOffset(p).gap).toBeCloseTo(0.12, 6);
  const locked = {
    ...p,
    plenums: p.plenums.map((pl) => ({ ...pl, locked: true })),
  };
  // Anche un plenum bloccato non deve restare staccato: il lock blocca lo
  // spostamento interattivo, non la posa vincolata alla bocchetta.
  for (const synced of [
    syncAttachedPlenums(p, p),
    syncAttachedPlenums(p),
    syncAttachedPlenums(locked, locked),
    decodeProject(JSON.stringify(projectSchema.parse(p))),
  ]) {
    const terminal = synced.airTerminals[0];
    const plenum = synced.plenums[0];
    expect(plenum.position.x).toBeCloseTo(terminal.position.x, 9);
    // Forma = Rettangolare (default): il corpo dritto ha la bocca centrata e
    // resta in asse con la bocchetta, non come la vecchia posa a parete
    // (12 cm di lato).
    expect(plenum.position.y).toBeCloseTo(terminal.position.y, 9);
    expect(ceilingOffset(synced).gap).toBeCloseTo(0, 9);
    // Non è più il distacco della posa a parete (12 cm).
    expect(ceilingOffset(synced).gap).toBeLessThan(0.1);
    expect([plenum.heightMm, plenum.depthMm]).toEqual([
      TRAPEZOIDAL_PLENUM_MM.heightMm,
      TRAPEZOIDAL_PLENUM_MM.wideMm,
    ]);
    expect(plenum.status).toBe("manual");
  }
});

it("con Forma = Trapezoidale il corpo si sposta verso il lato largo", () => {
  const base = ceilingTerminalFixture();
  const terminal = base.airTerminals[0];
  const shift = mouthShiftM(terminal);
  expect(shift).toBeGreaterThan(0);
  const p = {
    ...base,
    plenums: base.plenums.map((pl) => ({
      ...pl,
      status: "manual" as const,
      shape: "trapezoidal" as const,
    })),
  };
  for (const synced of [
    syncAttachedPlenums(p, p),
    syncAttachedPlenums(p),
    decodeProject(JSON.stringify(projectSchema.parse(p))),
  ]) {
    const plenum = synced.plenums[0];
    expect(plenum.shape).toBe("trapezoidal");
    expect(plenum.position.x).toBeCloseTo(terminal.position.x, 9);
    expect(plenum.position.y).toBeCloseTo(terminal.position.y - shift, 9);
    expect(ceilingOffset(synced).gap).toBeCloseTo(shift, 9);
  }
});

it("il trapezio a soffitto non specchia gli stacchi sulla bocca", () => {
  const base = ceilingTerminalFixture();
  const p = {
    ...base,
    plenums: base.plenums.map((pl) => ({
      ...pl,
      status: "manual" as const,
      shape: "trapezoidal" as const,
      connectionPosition: "lateral" as const,
      connectionMirrored: true,
    })),
  };
  const synced = syncAttachedPlenums(p, p);
  const plenum = synced.plenums[0];
  // La faccia opposta del trapezio è la bocca del diffusore: lo specchio non
  // deve portare il collare lì. Lo stacco resta sulla parete piana.
  expect(plenum.shape).toBe("trapezoidal");
  expect(plenumConnectionSide(synced, plenum)).toBe("rear");
});

it("trapezoidale EDLH a parete: gli stacchi escono sopra, verso il vuoto", () => {
  const base = fixture("wall");
  const p = {
    ...base,
    plenums: base.plenums.map((pl) => ({
      ...pl,
      status: "manual" as const,
      shape: "trapezoidal" as const,
      model: "EPI-EDL",
      widthMm: 1000,
      heightMm: TRAPEZOIDAL_PLENUM_MM.wideMm,
      depthMm: TRAPEZOIDAL_PLENUM_MM.heightMm,
      portCount: 1,
      portDiameterMm: 145,
    })),
  };
  const synced = syncAttachedPlenums(p, p);
  const plenum = synced.plenums[0];
  expect(plenum.depthMm).toBe(TRAPEZOIDAL_PLENUM_MM.heightMm);
  expect(plenum.heightMm).toBe(TRAPEZOIDAL_PLENUM_MM.wideMm);
  // La faccia larga del trapezio a parete guarda in alto: il collare deve
  // uscire da lì, non dal fondo pieno verso la stanza.
  expect(plenumConnectionSide(synced, plenum)).toBe("top");
  const [port] = attachedPlenumPorts(synced, plenum);
  expect(port.elevationM).toBeCloseTo(
    (plenum.elevationM ?? 2) +
      plenum.heightMm / 2000 +
      ATTACHED_PLENUM_COLLAR_LENGTH_M,
    9,
  );
});

it("il trapezio a parete porta la bocca sulla bocchetta, non 42 mm più in alto", () => {
  const base = fixture("wall");
  const terminal = base.airTerminals[0];
  const shift = mouthShiftM(terminal);
  expect(shift).toBeGreaterThan(0);
  // Posa della scatola dritta: centro del corpo alla quota della bocchetta.
  const p = {
    ...base,
    plenums: base.plenums.map((pl) => ({
      ...pl,
      status: "manual" as const,
      shape: "trapezoidal" as const,
      model: "EPI-EDL",
      widthMm: 1000,
      heightMm: TRAPEZOIDAL_PLENUM_MM.wideMm,
      depthMm: TRAPEZOIDAL_PLENUM_MM.heightMm,
      elevationM: terminal.elevationM ?? 2,
    })),
  };
  for (const synced of [
    syncAttachedPlenums(p, p),
    syncAttachedPlenums(p),
    decodeProject(JSON.stringify(projectSchema.parse(p))),
  ]) {
    const plenum = synced.plenums[0];
    // La bocca del trapezio sta (larga - collo) / 2 sopra il centro: il corpo
    // scende di tanto per restare a contatto del diffusore.
    expect(plenum.elevationM).toBeCloseTo(terminal.elevationM! - shift, 9);
    // Il distacco dal muro resta quello della bocchetta.
    expect(ceilingOffset(synced).gap).toBeCloseTo(
      ((terminal.depthMm ?? 0) + plenum.depthMm) / 2000,
      9,
    );
  }
});

it("una bocchetta a parete mantiene il plenum dietro il muro", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000, "EDLH", "wall");
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const before = ceilingOffset(p);
  expect(before.gap).toBeGreaterThan(0.1);
  for (const synced of [
    syncAttachedPlenums(p, p),
    syncAttachedPlenums(p),
    decodeProject(JSON.stringify(projectSchema.parse(p))),
  ]) {
    expect(ceilingOffset(synced).x).toBeCloseTo(before.x, 9);
    expect(ceilingOffset(synced).y).toBeCloseTo(before.y, 9);
  }
});

it("a soffitto con vuoto insufficiente il plenum resta sopra la bocchetta, non di lato", () => {
  let p = guidedProjectFixture();
  p.rooms[0].heightM = 2.65;
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1500);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const terminal = p.airTerminals[0];
  const plenum = p.plenums[0];
  // Corpo dritto (default): centrato sulla bocchetta, nessuno sfalsamento.
  // Il vuoto non basta per corpo e collo: il corpo si abbassa sotto il solaio
  // ma resta sopra la bocchetta.
  expect(ceilingOffset(p).gap).toBeCloseTo(0, 6);
  expect(plenum.elevationM! + plenum.heightMm / 2000).toBeLessThanOrEqual(
    2.65 + 1e-9,
  );
  // La vecchia posa di lato viene recuperata senza rimetterlo nel vuoto.
  const sidewaysGap = (terminal.heightMm + plenum.depthMm) / 2000;
  const sideways = {
    ...p,
    plenums: p.plenums.map((item) => ({
      ...item,
      status: "manual" as const,
      position: {
        x: terminal.position.x,
        y: terminal.position.y - sidewaysGap,
      },
    })),
  };
  const healed = syncAttachedPlenums(sideways, sideways);
  expect(ceilingOffset(healed).gap).toBeCloseTo(0, 6);
});

it("il plenum della macchina resta a filo della bocca con la profondità del corpo disegnato", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  const machine = p.hvacSystems[0].indoorUnits[0];
  p = addMachinePlenum(p, machine.id);
  // Macchina 453 mm come nel progetto reale; il corpo del plenum è 360 mm.
  p = {
    ...p,
    hvacSystems: p.hvacSystems.map((system) => ({
      ...system,
      indoorUnits: system.indoorUnits.map((unit) => ({
        ...unit,
        depthMm: 453,
      })),
    })),
  };
  const created = p.plenums[0];
  // Il corpo del plenum è auto-dimensionato: la sincronizzazione può ampliarlo
  // oltre la misura di creazione, e il gap segue la profondità disegnata.
  const bodyDepthMm = created.depthMm;
  expect(bodyDepthMm).toBeGreaterThan(0);
  // Posa salvata vecchia: 366,5 mm invece del gap corretto.
  const stale = {
    ...p,
    plenums: p.plenums.map((plenum) => ({
      ...plenum,
      attachmentId: machine.id,
      status: "manual" as const,
      position: {
        x: machine.position.x - Math.sin(machine.rotation) * 0.3665,
        y: machine.position.y + Math.cos(machine.rotation) * 0.3665,
      },
    })),
  };
  const gap = (state: typeof p) => {
    const unit = state.hvacSystems[0].indoorUnits[0];
    const body = state.plenums[0];
    return Math.hypot(
      body.position.x - unit.position.x,
      body.position.y - unit.position.y,
    );
  };
  expect(gap(stale)).toBeCloseTo(0.3665, 4);
  for (const synced of [
    syncAttachedPlenums(stale),
    syncAttachedPlenums(stale, stale),
    decodeProject(JSON.stringify(projectSchema.parse(stale))),
  ]) {
    const unit = synced.hvacSystems[0].indoorUnits[0];
    const body = synced.plenums[0];
    expect(body.depthMm).toBeGreaterThanOrEqual(bodyDepthMm);
    expect(gap(synced)).toBeCloseTo((unit.depthMm + body.depthMm) / 2000, 9);
    // La faccia di aspirazione resta a filo della bocca macchina: nessuna
    // compenetrazione del corpo nell'unità.
    expect(gap(synced) - body.depthMm / 2000 / 2).toBeGreaterThanOrEqual(
      unit.depthMm / 2000 - 1e-9,
    );
  }
});

it("EDLS ammette solo lo stacco laterale: l'upper salvato ricade sul lato lungo", () => {
  const p = ceilingTerminalFixture(1200);
  expect(
    terminalPlenumConnections("EDLS").map((item) => item.position),
  ).toEqual(["lateral"]);
  const stored = {
    ...p.plenums[0],
    status: "manual" as const,
    connectionPosition: "upper" as const,
    connectionPositions: ["upper" as const, "upper" as const],
  };
  expect(plenumConnectionSide(p, stored)).toBe("rear");
  // Stacchi sulla faccia lunga (la parete alta da 240 mm del disegno), non sul
  // lato corto: la quota locale y esce dalla profondità del corpo, la x resta
  // dentro la lunghezza.
  const halfDepth = stored.depthMm / 2000;
  const ports = attachedPlenumPorts(p, stored);
  expect(ports).toHaveLength(2);
  const localX = ports.map((port) => {
    const dx = port.x - stored.position.x,
      dy = port.y - stored.position.y;
    const localY =
      -dx * Math.sin(stored.rotation) + dy * Math.cos(stored.rotation);
    expect(localY).toBeCloseTo(-halfDepth - ATTACHED_PLENUM_COLLAR_LENGTH_M, 9);
    return dx * Math.cos(stored.rotation) + dy * Math.sin(stored.rotation);
  });
  for (const x of localX)
    expect(Math.abs(x)).toBeLessThan(stored.widthMm / 2000);
  // Due stacchi distinti lungo la lunghezza (a un quarto e tre quarti).
  expect(localX[1] - localX[0]).toBeCloseTo(stored.widthMm / 2000, 9);
});

it("un EDLS salvato con il vecchio lato corto usa il lato lungo di catalogo", () => {
  const p = ceilingTerminalFixture(1200);
  for (const saved of ["right", "left"] as const) {
    const stored = {
      ...p.plenums[0],
      status: "manual" as const,
      connectionPosition: saved,
      connectionPositions: [saved],
    };
    // "right"/"left" sono l'alias storico di "laterale": non bloccano il
    // passaggio alla faccia lunga.
    expect(plenumConnectionSide(p, stored)).toBe("rear");
  }
});

it("gira di 180 solo il plenum della bocchetta, senza muovere la bocchetta", () => {
  const p = ceilingTerminalFixture(1200);
  const terminal = p.airTerminals[0];
  const plenum = p.plenums[0];
  const before = attachedPlenumPorts(p, plenum)[0];
  const turned = rotatePlenum180(p, plenum.id);
  const next = turned.plenums[0];
  expect(next.rotation).toBeCloseTo(plenum.rotation + Math.PI, 9);
  expect(next.status).toBe("manual");
  expect(turned.airTerminals[0].rotation).toBeCloseTo(terminal.rotation, 9);
  // Il corpo resta sopra la bocchetta, ma ruota intorno al centro: gli stacchi
  // passano sul lato opposto.
  const after = attachedPlenumPorts(turned, next)[0];
  expect(after.x - next.position.x).toBeCloseTo(
    -(before.x - plenum.position.x),
    9,
  );
  expect(after.y - next.position.y).toBeCloseTo(
    -(before.y - plenum.position.y),
    9,
  );
  // Una seconda sincronizzazione non riporta l'angolo di catalogo.
  const again = syncAttachedPlenums(turned, turned);
  expect(again.plenums[0].rotation).toBeCloseTo(next.rotation, 9);
});

it("EBLS ammette superiore e laterale; una faccia fuori catalogo ricade sulla scheda", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 400, "EBLS", "ceiling");
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const plenum = p.plenums[0];
  expect(
    new Set(terminalPlenumConnections("EBLS").map((item) => item.position)),
  ).toEqual(new Set(["lateral", "upper"]));
  expect(
    plenumConnectionSide(p, {
      ...plenum,
      connectionPosition: "upper",
      connectionPositions: ["upper"],
    }),
  ).toBe("top");
  expect(
    plenumConnectionSide(p, {
      ...plenum,
      connectionPosition: "lateral",
      connectionPositions: ["lateral"],
    }),
  ).toBe("rear");
  const catalogue = plenumConnectionSide(p, {
    ...plenum,
    connectionPosition: undefined,
    connectionPositions: undefined,
  });
  expect(
    plenumConnectionSide(p, {
      ...plenum,
      connectionPosition: "front",
      connectionPositions: ["front"],
    }),
  ).toBe(catalogue);
  expect(catalogue).not.toBe("front");
});

it("un plenum della macchina resta libero di scegliere front, left e right", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const plenum = p.plenums[0];
  for (const side of ["front", "left", "right"] as const)
    expect(
      plenumConnectionSide(p, { ...plenum, connectionPosition: side }),
    ).toBe(side);
});

it("alla riapertura un EDLS con stacco fuori catalogo torna al lato pubblicato", () => {
  const p = ceilingTerminalFixture(1000);
  const stale = {
    ...p,
    plenums: p.plenums.map((plenum) => ({
      ...plenum,
      status: "manual" as const,
      connectionPosition: "upper" as const,
      connectionPositions: ["upper" as const, "upper" as const],
    })),
  };
  const reopened = decodeProject(JSON.stringify(projectSchema.parse(stale)));
  const plenum = reopened.plenums[0];
  expect(plenum.connectionPosition).toBeUndefined();
  expect(plenum.connectionPositions).toBeUndefined();
  expect(plenumConnectionSide(reopened, plenum)).toBe("rear");
});

it("lo specchio a 180° mette gli stacchi sulla faccia lunga opposta, stessa linea", () => {
  const p = ceilingTerminalFixture(1200);
  const plenum = p.plenums[0];
  const base = {
    ...plenum,
    status: "manual" as const,
    connectionPosition: "lateral" as const,
    connectionPositions: ["lateral" as const, "lateral" as const],
  };
  const mirrored = { ...base, connectionMirrored: true };
  // Senza il flag resta la faccia di catalogo; con il flag è quella opposta.
  expect(plenumConnectionSide(p, plenum)).toBe("rear");
  expect(plenumConnectionSide(p, base)).toBe("rear");
  expect(plenumConnectionSide(p, mirrored)).toBe("front");
  // Stessa linea d'asse: la proiezione sulla normale del corpo cambia segno, la
  // coordinata lungo la linea e la quota restano.
  const local = (port: { x: number; y: number }) => {
    const dx = port.x - plenum.position.x;
    const dy = port.y - plenum.position.y;
    return {
      along: dx * Math.cos(plenum.rotation) + dy * Math.sin(plenum.rotation),
      normal: -dx * Math.sin(plenum.rotation) + dy * Math.cos(plenum.rotation),
    };
  };
  const before = attachedPlenumPorts(p, base);
  const after = attachedPlenumPorts(p, mirrored);
  expect(after).toHaveLength(before.length);
  before.forEach((port, index) => {
    expect(local(after[index]).normal).toBeCloseTo(-local(port).normal, 9);
    expect(local(after[index]).along).toBeCloseTo(local(port).along, 9);
    expect(after[index].elevationM).toBeCloseTo(port.elevationM, 9);
  });
});

it("dentro un finto pilastro il plenum si allunga nel cavedio", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000, "EDLH", "wall");
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = syncAttachedPlenums(p);
  const center = p.rooms[0].centroid;
  // Cavedio 1000x500 centrato in stanza; il plenum (200 profondo) sta a filo
  // della faccia frontale, la bocchetta sul filo esterno.
  const casing = {
    id: "casing",
    floorId: p.floors[0].id,
    kind: "drywall" as const,
    position: { ...center },
    rotation: 0,
    widthMm: 1000,
    depthMm: 500,
    heightMm: 2700,
    locked: false,
  };
  const plenum = {
    ...p.plenums[0],
    status: "manual" as const,
    position: { x: center.x, y: center.y + 0.15 },
    rotation: 0,
    depthMm: 200,
    heightMm: 200,
    portDiameterMm: 198,
    elevationM: 0.2,
  };
  const terminal = {
    ...p.airTerminals[0],
    position: { x: center.x, y: center.y + 0.25 },
    rotation: 0,
    elevationM: 0.2,
  };
  const project = {
    ...p,
    plenums: [plenum],
    airTerminals: [terminal],
    pillars: [casing],
    walls: [],
  };
  const fitted = plenumFitsCasing(project, plenum);
  // Il tubo da 160 (ingombro ~200) non stava tra il centro del corpo e il
  // pannello: il corpo si allunga e il suo centro arretra.
  expect(fitted.depthMm).toBeGreaterThanOrEqual(250);
  expect(fitted.depthMm).toBeLessThanOrEqual(400);
  expect(fitted.catalogueBody).toBe(false);
  expect(fitted.position.y).toBeLessThan(plenum.position.y);
  // La faccia frontale resta quella scelta (a filo della bocchetta).
  expect(fitted.position.y + fitted.depthMm / 2000).toBeCloseTo(
    plenum.position.y + plenum.depthMm / 2000,
    9,
  );
  // Fuori dal cavedio il corpo resta com'è.
  expect(plenumFitsCasing({ ...project, pillars: [] }, plenum)).toBe(plenum);
  // Il percorso congelato valeva per la posa vecchia: torna da calcolare.
  const frozen = {
    id: "duct",
    systemId: "system",
    plenumId: plenum.id,
    terminalId: terminal.id,
    branchId: `${plenum.id}:0`,
    kind: "flexible" as const,
    shape: "circle" as const,
    diameterMm: 198,
    widthMm: null,
    heightMm: null,
    routing: "manual" as const,
    waypoints: [{ x: 1, y: 1, elevationM: 2.4 }],
    decisionOrigin: "calculated" as const,
    locked: false,
  };
  const reopened = fitPlenumsToCasings({ ...project, ducts: [frozen] });
  expect(reopened.ducts?.[0].routing).toBe("orthogonal");
  expect(reopened.ducts?.[0].waypoints).toEqual([]);
});

it("dentro una falsa trave cava il plenum si allunga nel vano (fit da bocchetta)", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000, "EDLH", "wall");
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = syncAttachedPlenums(p);
  const center = p.rooms[0].centroid;
  // Fascia 1000x500 in alto (soffitto stanza 2,7 m, fascia 500: vano 2,2–2,7);
  // il plenum sta a quota 2,35 dentro il vano, come una bocchetta alta.
  const beam = {
    id: "beam",
    floorId: p.floors[0].id,
    kind: "beam" as const,
    hollow: true,
    position: { ...center },
    rotation: 0,
    widthMm: 1000,
    depthMm: 500,
    heightMm: 500,
    locked: false,
  };
  const plenum = {
    ...p.plenums[0],
    status: "manual" as const,
    position: { x: center.x, y: center.y + 0.15 },
    rotation: 0,
    depthMm: 200,
    heightMm: 200,
    portDiameterMm: 198,
    elevationM: 2.35,
  };
  const terminal = {
    ...p.airTerminals[0],
    position: { x: center.x, y: center.y + 0.25 },
    rotation: 0,
    elevationM: 2.35,
  };
  const project = {
    ...p,
    plenums: [plenum],
    airTerminals: [terminal],
    pillars: [beam],
    walls: [],
  };
  // Il default di casingAt esclude la trave (rotte/collisioni invariati):
  // solo il fit del plenum la include.
  expect(
    casingAt(project, plenum.floorId, plenum.position, plenum.elevationM),
  ).toBeUndefined();
  expect(
    casingAt(project, plenum.floorId, plenum.position, plenum.elevationM, true)
      ?.id,
  ).toBe("beam");
  const fitted = plenumFitsCasing(project, plenum);
  expect(fitted.depthMm).toBeGreaterThanOrEqual(250);
  expect(fitted.depthMm).toBeLessThanOrEqual(400);
  expect(fitted.catalogueBody).toBe(false);
  expect(fitted.position.y).toBeLessThan(plenum.position.y);
  expect(fitted.position.y + fitted.depthMm / 2000).toBeCloseTo(
    plenum.position.y + plenum.depthMm / 2000,
    9,
  );
  expect(plenumFitsCasing({ ...project, pillars: [] }, plenum)).toBe(plenum);
});

it("sugli stacchi laterali il corpo verticale distribuisce lungo z, quello orizzontale lungo y", () => {
  // Verticale a parete (1000x300 ruotato): faccia laterale 350x1000, i due
  // stacchi Ø248 si impilano in quota a ±250 mm, non lungo la profondità.
  const vertical = { widthMm: 300, heightMm: 1000, depthMm: 350 };
  const [low, high] = [0, 1].map((ordinal) =>
    plenumPortLocal(vertical, "right", ordinal, 2),
  );
  expect(low).toMatchObject({ x: 0.21, y: 0, z: -0.25 });
  expect(high).toMatchObject({ x: 0.21, y: 0, z: 0.25 });
  expect(plenumPortLocal(vertical, "left", 0, 2)).toMatchObject({
    x: -0.21,
    y: 0,
    z: -0.25,
  });
  // Orizzontale: distribuzione invariata lungo la profondità, z = 0.
  const horizontal = { widthMm: 1000, heightMm: 300, depthMm: 350 };
  expect(plenumPortLocal(horizontal, "right", 0, 2)).toMatchObject({
    x: 0.56,
    y: -0.0875,
    z: 0,
  });
});

it("il flag wallVertical esplicito decide la distribuzione: alto/stretto non verticale resta lungo y", () => {
  // Plenum manuale alto e stretto (altezza dominante): senza flag varrebbe
  // l'euristica dimensionale (z), ma la bocchetta è orizzontale a soffitto.
  const tall = { widthMm: 300, heightMm: 1000, depthMm: 350 };
  const [first, second] = [0, 1].map((ordinal) =>
    plenumPortLocal(tall, "right", ordinal, 2, undefined, false),
  );
  expect(first).toMatchObject({ x: 0.21, y: -0.0875, z: 0 });
  expect(second).toMatchObject({ x: 0.21, y: 0.0875, z: 0 });
  expect(plenumPortLocal(tall, "left", 0, 2, undefined, false)).toMatchObject({
    x: -0.21,
    y: -0.0875,
    z: 0,
  });
  // Verticale reale: gli stacchi si impilano in quota, anche a parità di misure.
  expect(plenumPortLocal(tall, "right", 0, 2, undefined, true)).toMatchObject({
    x: 0.21,
    y: 0,
    z: -0.25,
  });
  // Orizzontale 600×300: lungo y con flag false o euristica; in quota solo col flag true.
  const horizontal = { widthMm: 600, heightMm: 300, depthMm: 200 };
  for (const flag of [false, true, undefined] as const) {
    const port = plenumPortLocal(horizontal, "right", 0, 2, undefined, flag);
    if (flag === true) expect(port.z).toBeCloseTo(-0.075);
    else expect(port).toMatchObject({ y: -0.05, z: 0 });
  }
  // Senza flag (nessuna bocchetta risolvibile) resta l'euristica storica.
  expect(plenumPortLocal(tall, "right", 0, 2)).toMatchObject({ y: 0, z: -0.25 });
});

it("plenum manuale alto/stretto su bocchetta a soffitto con lato right: stacchi lungo y, non in quota", () => {
  // Terminale di fixture fuori catalogo: nessuna faccia pubblicata, così il
  // lato esplicito "right" dell'operatore vale senza alias di catalogo.
  const base = fixture("ceiling");
  const terminal = {
    ...base.airTerminals[0],
    family: "TEST-XX",
    productId: "test-xx",
    mounting: "ceiling" as const,
    wallVertical: false,
  };
  const p = {
    ...base,
    airTerminals: base.airTerminals.map((item) =>
      item.id === terminal.id ? terminal : item,
    ),
  };
  const manual = {
    ...p.plenums[0],
    attachmentId: terminal.id,
    status: "manual" as const,
    catalogueBody: false,
    widthMm: 300,
    heightMm: 1000,
    depthMm: 350,
    portCount: 2,
    connectionPosition: "right" as const,
    position: { x: 2, y: 2 },
    rotation: 0,
    elevationM: 2,
  };
  expect(plenumConnectionSide(p, manual)).toBe("right");
  const [first, second] = attachedPlenumPorts(
    { ...p, plenums: [manual] },
    manual,
  );
  // Distribuzione lungo il lato (y in pianta a rotazione 0), quota invariata:
  // con la vecchia euristica dimensionale sarebbero impilati in quota (z).
  expect(first.y).toBeLessThan(2);
  expect(second.y).toBeGreaterThan(2);
  expect(first.elevationM).toBeCloseTo(2);
  expect(second.elevationM).toBeCloseTo(2);
});

it("EGA6 a parete in verticale: corpo ruotato e stacchi sulla faccia laterale", () => {
  const fixture = (wallVertical: boolean) => {
    let p = guidedProjectFixture();
    const variant = airTerminalCatalog.families
      .find((f) => f.familyCode === "EGA6")!
      .variants.find(
        (v) => v.widthMm === 1000 && v.heightMm === 300,
      )!;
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
      lengthMm: 1000,
      position: p.rooms[0].centroid,
    } as Parameters<typeof addOperatorTerminal>[1]);
    p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
    if (wallVertical)
      p = {
        ...p,
        airTerminals: p.airTerminals.map((terminal) => ({
          ...terminal,
          wallVertical: true,
        })),
      };
    return syncAttachedPlenums(p);
  };
  const horizontal = fixture(false);
  const horizontalPlenum = horizontal.plenums.find(
    (plenum) =>
      plenum.attachmentId === horizontal.airTerminals.at(-1)!.id,
  )!;
  expect(horizontalPlenum.widthMm).toBe(1000);
  expect(horizontalPlenum.heightMm).toBe(300);
  // Default a parete: voce laterale (P=350), stacchi sulla faccia posteriore
  // del corpo girato — la superiore (P=200) metterebbe il Ø248 sulla faccia
  // alta 1000x200, dentro il prisma del muro.
  expect(horizontalPlenum.depthMm).toBe(350);
  expect(horizontalPlenum.connectionPosition).toBe("lateral");
  expect(plenumConnectionSide(horizontal, horizontalPlenum)).toBe("rear");

  const vertical = fixture(true);
  const verticalPlenum = vertical.plenums.find(
    (plenum) => plenum.attachmentId === vertical.airTerminals.at(-1)!.id,
  )!;
  // Il corpo segue la bocchetta ruotata: 300 di larghezza x 1000 di altezza,
  // mai più largo della griglia in pianta.
  expect(verticalPlenum.widthMm).toBe(300);
  expect(verticalPlenum.heightMm).toBe(1000);
  const side = plenumConnectionSide(vertical, verticalPlenum);
  expect(side).toBe("right");
  // I due stacchi stanno sulla faccia laterale, impilati in quota.
  const ports = attachedPlenumPorts(vertical, verticalPlenum);
  expect(ports).toHaveLength(2);
  expect(Math.abs(ports[1].elevationM - ports[0].elevationM)).toBeCloseTo(
    0.5,
    9,
  );
});

/** Griglia EGA6 con plenum: parete sul muro sud di default, soffitto su richiesta. */
function ega6Fixture(
  widthMm: number,
  heightMm: number,
  mounting: "wall" | "ceiling",
  tallVoid = false,
) {
  let p = guidedProjectFixture();
  if (tallVoid)
    p = {
      ...p,
      rooms: p.rooms.map((room) => ({
        ...room,
        heightM: 3.4,
        ceilingHeightM: 2.7,
      })),
    };
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EGA6")!
    .variants.find((v) => v.widthMm === widthMm && v.heightMm === heightMm)!;
  p = addOperatorTerminal(p, {
    familyCode: "EGA6",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "return"),
    ),
    roomId: p.rooms[0].id,
    systemId: p.hvacSystems[0].id,
    use: "return",
    mounting,
    lengthMm: widthMm,
    position: p.rooms[0].centroid,
  } as Parameters<typeof addOperatorTerminal>[1]);
  p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
  const plenum = p.plenums.find(
    (pl) => pl.attachmentId === p.airTerminals.at(-1)!.id,
  )!;
  return { project: p, plenum };
}

it("EGA6 1000x300 a parete: default laterale, stacchi posteriori Ø248", () => {
  const { project: p, plenum } = ega6Fixture(1000, 300, "wall");
  expect(plenum.connectionPosition).toBe("lateral");
  expect([plenum.widthMm, plenum.heightMm, plenum.depthMm]).toEqual([
    1000, 300, 350,
  ]);
  expect(plenum.portCount).toBe(2);
  expect(plenum.portDiameterMm).toBe(248);
  expect(plenumConnectionSide(p, plenum)).toBe("rear");
  // Locale: y = -235 (fondo corpo 350/2 + collare), z = 0, x a ±250.
  const locals = [0, 1].map((i) => plenumPortLocal(plenum, "rear", i, 2));
  expect(locals[0]).toMatchObject({ x: -0.25, y: -0.235, z: 0 });
  expect(locals[1]).toMatchObject({ x: 0.25, y: -0.235, z: 0 });
  // Senza faccia salvata la risoluzione resta la laterale di parete.
  const unsaved = {
    ...plenum,
    connectionPosition: undefined,
    connectionPositions: undefined,
  };
  expect(plenumConnectionSide(p, unsaved)).toBe("rear");
  const body = withCatalogueBody(p, unsaved);
  expect(body.depthMm).toBe(350);
  expect(body.portDiameterMm).toBe(248);
  const ports = attachedPlenumPorts(p, plenum);
  expect(ports.map((port) => port.diameterMm)).toEqual([248, 248]);
  expect(ports[0].elevationM).toBeCloseTo(plenum.elevationM!, 9);
});

it("EGA6 1000x300 a soffitto: default superiore invariato, stacchi in alto", () => {
  const { project: p, plenum } = ega6Fixture(1000, 300, "ceiling", true);
  expect(plenum.connectionPosition).toBe("upper");
  expect([plenum.widthMm, plenum.heightMm, plenum.depthMm]).toEqual([
    1000, 200, 300,
  ]);
  expect(plenumConnectionSide(p, plenum)).toBe("top");
  const locals = [0, 1].map((i) => plenumPortLocal(plenum, "top", i, 2));
  expect(locals[0]).toMatchObject({ x: -0.25, y: 0, z: 0.16 });
  expect(locals[1]).toMatchObject({ x: 0.25, y: 0, z: 0.16 });
});

it("EGA6 600x300: a parete Ø248 laterale, a soffitto Ø198 superiore", () => {
  const wall = ega6Fixture(600, 300, "wall");
  expect(wall.plenum.connectionPosition).toBe("lateral");
  expect(wall.plenum.depthMm).toBe(350);
  expect(wall.plenum.portDiameterMm).toBe(248);
  expect(plenumConnectionSide(wall.project, wall.plenum)).toBe("rear");
  const ceiling = ega6Fixture(600, 300, "ceiling");
  expect(ceiling.plenum.connectionPosition).toBe("upper");
  expect(ceiling.plenum.depthMm).toBe(300);
  expect(ceiling.plenum.portDiameterMm).toBe(198);
});

/** Corpo salvato col vecchio default superiore (1000x300x200, "upper" salvato). */
function asOldUpperBody(p: ReturnType<typeof ega6Fixture>["project"]) {
  const terminalId = p.airTerminals.at(-1)!.id;
  return {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.attachmentId === terminalId
        ? {
            ...pl,
            connectionPosition: "upper" as const,
            connectionPositions: ["upper" as const, "upper" as const],
            widthMm: 1000,
            heightMm: 300,
            depthMm: 200,
            portCount: 2,
            portDiameterMm: 248,
          }
        : pl,
    ),
  };
}

it("heal: il vecchio plenum superiore dietro il muro pieno migra alla laterale, idempotente", () => {
  const { project } = ega6Fixture(1000, 300, "wall");
  const healed = syncAttachedPlenums(asOldUpperBody(project));
  const plenum = healed.plenums.find(
    (pl) => pl.attachmentId === healed.airTerminals.at(-1)!.id,
  )!;
  expect(plenum.connectionPosition).toBe("lateral");
  expect([plenum.widthMm, plenum.heightMm, plenum.depthMm]).toEqual([
    1000, 300, 350,
  ]);
  expect(plenumConnectionSide(healed, plenum)).toBe("rear");
  // Idempotenza: un secondo sync non tocca più il corpo migrato.
  const again = syncAttachedPlenums(healed, healed);
  expect(
    again.plenums.find((pl) => pl.id === plenum.id),
  ).toEqual(plenum);
  // Il foro è possibile sulla faccia posteriore: nessuna issue dedicata.
  expect(
    validateProject(healed).filter(
      (check) =>
        check.code === "plenumDimensions" && check.entityId === plenum.id,
    ),
  ).toEqual([]);
});

it("upper esplicito sopra il controsoffitto: nessuna migrazione, foro impossibile segnalato", () => {
  const { project } = ega6Fixture(1000, 300, "wall");
  const terminalId = project.airTerminals.at(-1)!.id;
  const raised = asOldUpperBody({
    ...project,
    rooms: project.rooms.map((room) => ({ ...room, ceilingHeightM: 2.4 })),
    airTerminals: project.airTerminals.map((terminal) =>
      terminal.id === terminalId
        ? { ...terminal, elevationM: 2.55 }
        : terminal,
    ),
  });
  const synced = syncAttachedPlenums(raised);
  const plenum = synced.plenums.find(
    (pl) => pl.attachmentId === terminalId,
  )!;
  // Corpo nel vuoto sopra il controsoffitto: la superiore resta valida.
  expect(plenum.connectionPosition).toBe("upper");
  expect(plenum.depthMm).toBe(200);
  expect(plenumConnectionSide(synced, plenum)).toBe("top");
  const issues = validateProject(synced).filter(
    (check) =>
      check.code === "plenumDimensions" && check.entityId === plenum.id,
  );
  expect(issues).toHaveLength(1);
  expect(issues[0].message).toContain("foro impossibile");
  expect(issues[0].message).toContain("Ø248");
});

it("un plenum manuale su misura dietro il muro non viene migrato", () => {
  const { project } = ega6Fixture(1000, 300, "wall");
  const terminalId = project.airTerminals.at(-1)!.id;
  const manual = {
    ...project,
    plenums: project.plenums.map((pl) =>
      pl.attachmentId === terminalId
        ? {
            ...pl,
            status: "manual" as const,
            catalogueBody: false,
            connectionPosition: "upper" as const,
            widthMm: 900,
            heightMm: 280,
            depthMm: 210,
            portCount: 1,
            portDiameterMm: 200,
          }
        : pl,
    ),
  };
  const synced = syncAttachedPlenums(manual);
  const plenum = synced.plenums.find(
    (pl) => pl.attachmentId === terminalId,
  )!;
  expect(plenum.connectionPosition).toBe("upper");
  expect([plenum.widthMm, plenum.heightMm, plenum.depthMm]).toEqual([
    900, 280, 210,
  ]);
});
