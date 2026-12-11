import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import { addMachinePlenum } from "./placement";
import {
  addTerminalPlenum,
  connectPlenum,
  insertPlenum,
  syncAttachedPlenums,
  terminalPlenum,
} from "./attached-plenums";
import { airConnectionRoutes, generateDuctRoutes } from "./routes";
import { editOperatorTerminal } from "../air-terminals/operator";
import {
  calculateEcoclimaBom,
  resolveTerminalAccessorySpecification,
} from "../air-terminals/commercial-bom";
import { useProjectStore } from "@/stores/project-store";
import { projectSchema } from "@/schemas/project";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { syncCeilingTerminals } from "@/domain/geometry/ceilings";
import {
  attachTerminalsToStructures,
  movePlacedDevice,
} from "@/domain/geometry/move-device";
import { addPillar } from "@/domain/geometry/pillars";

function fixture() {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  return addGuidedTerminal(p, 1000);
}

it("creates a connected machine plenum only for a configured unlocked machine", () => {
  const p = fixture();
  expect(() => addMachinePlenum(p, p.airTerminals[0].id)).toThrow(
    /macchina configurata/,
  );
  const machine = p.hvacSystems[0].indoorUnits[0];
  const next = addMachinePlenum(p, machine.id);
  expect(next.plenums).toHaveLength(1);
  expect(next.plenums[0].systemId).toBe(p.hvacSystems[0].id);
  expect(next.plenums[0].position).not.toEqual(machine.position);
  expect(projectSchema.safeParse(next).success).toBe(true);
  // Ripresa senza quote dichiarate: nasce provvisoria; il terzo plenum non si crea.
  const both = addMachinePlenum(next, machine.id);
  expect(both.plenums.map((pl) => pl.use).sort()).toEqual(["return", "supply"]);
  expect(() => addMachinePlenum(both, machine.id)).toThrow(/già i plenum/);
  machine.locked = true;
  expect(() => addMachinePlenum(p, machine.id)).toThrow(/Sblocca/);
});

it("creates the bocchetta plenum only for a configured unlocked bocchetta", () => {
  const p = fixture();
  const terminal = p.airTerminals[0];
  expect(() =>
    addTerminalPlenum(p, p.hvacSystems[0].indoorUnits[0].id),
  ).toThrow(/bocchetta configurata/);
  terminal.locked = true;
  expect(() => addTerminalPlenum(p, terminal.id)).toThrow(/Sblocca/);
  terminal.locked = false;
  const next = addTerminalPlenum(p, terminal.id);
  expect(next.plenums).toHaveLength(1);
  const plenum = next.plenums[0];
  expect(plenum.attachmentId).toBe(terminal.id);
  expect(plenum.status).toBe("proposed");
  expect(next.airTerminals[0].plenumId).toBe(plenum.id);
  expect(projectSchema.safeParse(next).success).toBe(true);
  expect(() => addTerminalPlenum(next, terminal.id)).toThrow(/già un plenum/);
});

it("keeps the catalogue price of a bocchetta plenum and quotes only custom bodies separately", () => {
  let p = fixture();
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const catalogue = calculateEcoclimaBom(p);
  const price = catalogue.lines.find(
    (line) => line.kind === "insulated-plenum",
  );
  expect(price?.unitPriceCents).not.toBeNull();
  expect(catalogue.lines.some((line) => line.id.endsWith(":plenum"))).toBe(
    false,
  );
  const custom = {
    ...p,
    plenums: p.plenums.map((plenum) => ({
      ...plenum,
      model: "Plenum su misura",
      depthMm: plenum.depthMm + 100,
    })),
  };
  const separate = calculateEcoclimaBom(custom);
  expect(
    separate.lines.filter((line) => line.kind === "insulated-plenum"),
  ).toHaveLength(1);
  expect(
    separate.lines.find((line) => line.id.endsWith(":plenum")),
  ).toMatchObject({ status: "unknown", unitPriceCents: null });
});

it("keeps a connected plenum and its flexible branch through a terminal edit", () => {
  let p = fixture();
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  p = addMachinePlenum(p, p.hvacSystems[0].indoorUnits[0].id);
  const id = p.airTerminals[0].id;
  const bodyBefore = p.plenums.find((pl) => pl.attachmentId === id)!;
  const waypoint = { x: 3.5, y: 3.5, elevationM: 2.5 };
  p.ducts![0] = { ...p.ducts![0], routing: "manual", waypoints: [waypoint] };
  const ductId = p.ducts![0].id;
  useProjectStore.setState({
    project: p,
    readOnly: false,
    past: [],
    future: [],
  });
  useProjectStore
    .getState()
    .commit((current) => editOperatorTerminal(current, id, { widthMm: 2000 }));
  expect(useProjectStore.getState().error).toBeNull();
  const next = useProjectStore.getState().project!;
  const body = next.plenums.find((pl) => pl.attachmentId === id)!;
  // Corpo separato: la modifica della bocchetta non ne cambia misure o stacchi.
  expect(body.widthMm).toBe(bodyBefore.widthMm);
  expect(body.portCount).toBe(bodyBefore.portCount);
  expect(body.portDiameterMm).toBe(bodyBefore.portDiameterMm ?? 160);
  expect(next.ducts).toHaveLength(body.portCount ?? 1);
  expect(next.ducts!.find((d) => d.id === ductId)!.waypoints).toEqual([
    waypoint,
  ]);
  useProjectStore
    .getState()
    .commit((current) => editOperatorTerminal(current, id, { widthMm: 1000 }));
  expect(useProjectStore.getState().error).toBeNull();
  const smaller = useProjectStore.getState().project!;
  expect(smaller.ducts).toHaveLength(body.portCount ?? 1);
  expect(smaller.ducts![0].id).toBe(ductId);
  expect(smaller.ducts![0].waypoints).toEqual([waypoint]);
});

it("il plenum di catalogo si ricalcola quando la bocchetta cambia misura", () => {
  let p = fixture();
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = addMachinePlenum(p, p.hvacSystems[0].indoorUnits[0].id);
  p = generateDuctRoutes(p, p.hvacSystems[0].id);
  const bodyBefore = p.plenums.find(
    (pl) => pl.attachmentId === p.airTerminals[0].id,
  )!;
  const first = p.ducts!.find((d) => d.terminalId)!;
  first.routing = "manual";
  first.waypoints = [{ x: 3.5, y: 3.5, elevationM: 2.5 }];
  const next = syncAttachedPlenums(
    editOperatorTerminal(p, p.airTerminals[0].id, { widthMm: 2000 }),
    p,
  );
  const bodyAfter = next.plenums.find(
    (pl) => pl.attachmentId === next.airTerminals[0].id,
  )!;
  const spec = resolveTerminalAccessorySpecification(
    next.airTerminals[0],
  )!.plenum!;
  // Corpo del catalogo: segue la faccia del diffusore, la canna e gli stacchi.
  expect(bodyAfter.widthMm).toBe(2000);
  expect(bodyAfter.widthMm).not.toBe(bodyBefore.widthMm);
  expect(bodyAfter.model).toBe(spec.modelCode);
  expect(bodyAfter.portCount).toBe(spec.portCount);
  expect(bodyAfter.portDiameterMm).toBe(spec.portDiameterMm);
  // I percorsi tracciati a mano non si perdono.
  expect(next.ducts!.find((d) => d.id === first.id)!.waypoints).toEqual(
    first.waypoints,
  );
});

it("creates no connection and no body for a terminal without its own plenum", () => {
  let p = fixture();
  p = addMachinePlenum(p, p.hvacSystems[0].indoorUnits[0].id);
  const terminal = p.airTerminals[0];
  expect(terminal.plenumId).toBeNull();
  expect(terminalPlenum(p, terminal)).toBeNull();
  expect(airConnectionRoutes(p, terminal.floorId)).toEqual([]);
  p = addTerminalPlenum(p, terminal.id);
  expect(terminalPlenum(p, p.airTerminals[0])).not.toBeNull();
});

it("keeps a galvanized separate body and its connection", () => {
  let p = fixture();
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = {
    ...p,
    plenums: p.plenums.map((pl) => ({ ...pl, material: "galvanized" })),
  };
  expect(terminalPlenum(p, p.airTerminals[0])?.material).toBe("galvanized");
  expect(p.airTerminals[0].plenumId).toBe(p.plenums[0].id);
});

function wallEga6Fixture(customFace: boolean) {
  let p = guidedProjectFixture();
  const room = p.rooms[0];
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EGA6")!
    .variants.find((v) => v.widthMm === 1000 && v.heightMm === 300)!;
  const operatingPointIndex = variant.operatingPoints.findIndex(
    (op) => op.quality === "valid" && (!op.use || op.use === "return"),
  );
  p = addOperatorTerminal(p, {
    familyCode: "EGA6",
    variantId: variant.id,
    operatingPointIndex,
    roomId: room.id,
    systemId: p.hvacSystems[0].id,
    use: "return",
    mounting: "wall",
    lengthMm: 1000,
    position: { x: room.centroid.x, y: room.centroid.y },
  } as Parameters<typeof addOperatorTerminal>[1]);
  const terminalId = p.airTerminals.at(-1)!.id;
  p = addTerminalPlenum(p, terminalId);
  const plenumId = p.plenums.at(-1)!.id;
  // Manuale con profondità custom (500, come PL20 in S.P.): la faccia resta
  // quella di scheda, salvo il caso custom esplicito.
  p = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === plenumId
        ? {
            ...pl,
            status: "manual" as const,
            catalogueBody: false,
            depthMm: 500,
            ...(customFace ? { widthMm: pl.widthMm + 100 } : {}),
          }
        : pl,
    ),
  };
  return { p, plenumId, terminalId };
}

it("plenum a parete manuale che segue la scheda aggiorna la faccia al cambio bocchetta", () => {
  const { p, plenumId, terminalId } = wallEga6Fixture(false);
  const baseline = syncAttachedPlenums(structuredClone(p), p);
  const changed = {
    ...structuredClone(baseline),
    airTerminals: baseline.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, widthMm: 300, heightMm: 1000 } : t,
    ),
  };
  const synced = syncAttachedPlenums(syncCeilingTerminals(changed), baseline);
  const after = synced.plenums.find((pl) => pl.id === plenumId)!;
  expect(after.widthMm).toBe(300);
  expect(after.heightMm).toBe(1000);
  // La profondità scelta dall'operatore resta sua.
  expect(after.depthMm).toBe(500);
});

it("plenum a parete manuale custom preserva le quote al cambio bocchetta", () => {
  const { p, plenumId, terminalId } = wallEga6Fixture(true);
  const customWidth = p.plenums.find((pl) => pl.id === plenumId)!.widthMm;
  const baseline = syncAttachedPlenums(structuredClone(p), p);
  const changed = {
    ...structuredClone(baseline),
    airTerminals: baseline.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, widthMm: 300, heightMm: 1000 } : t,
    ),
  };
  const synced = syncAttachedPlenums(syncCeilingTerminals(changed), baseline);
  const after = synced.plenums.find((pl) => pl.id === plenumId)!;
  expect(after.widthMm).toBe(customWidth);
  expect(after.heightMm).toBe(
    p.plenums.find((pl) => pl.id === plenumId)!.heightMm,
  );
  expect(after.depthMm).toBe(500);
});

function wallManualBaseline() {
  const { p, plenumId, terminalId } = wallEga6Fixture(false);
  const baseline = syncAttachedPlenums(structuredClone(p), p);
  const terminal = baseline.airTerminals.find((t) => t.id === terminalId)!;
  const plenum = baseline.plenums.find((pl) => pl.id === plenumId)!;
  return { baseline, plenumId, terminalId, terminal, plenum };
}

it("attach prima della sync: lo snap alla cassa trascina il plenum a parete manuale", () => {
  const { baseline, plenumId, terminalId, terminal, plenum } =
    wallManualBaseline();
  // Orientamento come R4/PL20 in S.P.: bocchetta ruotata di pi greco, plenum
  // dietro di lei a 200 mm (più vicino dei 250 mm di catalogo con depth 500).
  const oriented = {
    ...structuredClone(baseline),
    airTerminals: baseline.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, rotation: Math.PI } : t,
    ),
    plenums: baseline.plenums.map((pl) =>
      pl.id === plenumId
        ? {
            ...pl,
            rotation: Math.PI,
            position: {
              x: terminal.position.x,
              y: terminal.position.y + 0.2,
            },
          }
        : pl,
    ),
  };
  const base = syncAttachedPlenums(structuredClone(oriented), oriented);
  const t0 = base.airTerminals.find((t) => t.id === terminalId)!;
  const pl0 = base.plenums.find((pl) => pl.id === plenumId)!;
  expect(Math.hypot(pl0.position.x - t0.position.x, pl0.position.y - t0.position.y)).toBeCloseTo(0.2, 6);
  const rawChanged = addPillar(base, t0.floorId, {
    kind: "drywall",
    // Centro spostato a nord: la faccia sud è la più vicina e il plenum che
    // segue finisce fuori dall'impronta (niente fit nel cavedio a spostarlo).
    position: { x: t0.position.x, y: t0.position.y + 0.3 },
    rotation: 0,
    widthMm: 1153,
    depthMm: 950,
    heightMm: 2500,
  });
  // Composizione degli step del commit: attach, poi sync col baseline.
  const synced = syncAttachedPlenums(
    syncCeilingTerminals(attachTerminalsToStructures(rawChanged)),
    base,
  );
  const t1 = synced.airTerminals.find((t) => t.id === terminalId)!;
  const pl1 = synced.plenums.find((pl) => pl.id === plenumId)!;
  expect(t1.position.y).toBeLessThan(t0.position.y - 0.15);
  expect(pl1.position.x - pl0.position.x).toBeCloseTo(t1.position.x - t0.position.x, 6);
  expect(pl1.position.y - pl0.position.y).toBeCloseTo(t1.position.y - t0.position.y, 6);
  expect(Math.hypot(pl1.position.x - t1.position.x, pl1.position.y - t1.position.y)).toBeCloseTo(0.2, 6);
  expect(pl1.depthMm).toBe(500);
  // Nessun doppio spostamento al giro successivo.
  const again = syncAttachedPlenums(synced, synced);
  expect(again.plenums.find((pl) => pl.id === plenumId)!.position).toEqual(pl1.position);
});

it("heal assiale: il plenum a parete già sganciato torna alla distanza di catalogo", () => {
  const { baseline, plenumId, terminalId, terminal } = wallManualBaseline();
  const detached = {
    ...structuredClone(baseline),
    plenums: baseline.plenums.map((pl) =>
      pl.id === plenumId
        ? {
            ...pl,
            // 450 mm assiali (catalogo: 250 con depth 500) + 100 mm laterali.
            position: { x: terminal.position.x + 0.1, y: terminal.position.y - 0.45 },
          }
        : pl,
    ),
  };
  const synced = syncAttachedPlenums(detached, detached);
  const after = synced.plenums.find((pl) => pl.id === plenumId)!;
  const t = synced.airTerminals.find((item) => item.id === terminalId)!;
  expect(t.position.y - after.position.y).toBeCloseTo(0.25, 6);
  expect(after.position.x - t.position.x).toBeCloseTo(0.1, 6);
  expect(after.depthMm).toBe(500);
  expect(after.widthMm).toBe(1000);
  expect(after.heightMm).toBe(300);
});

it("heal assiale: chi è più vicino del catalogo non si muove", () => {
  const { baseline, plenumId, plenum } = wallManualBaseline();
  const synced = syncAttachedPlenums(structuredClone(baseline), baseline);
  const after = synced.plenums.find((pl) => pl.id === plenumId)!;
  expect(after.position).toEqual(plenum.position);
  expect(after.depthMm).toBe(500);
});

it("commit: il resize della cassa aggancia la bocchetta e il plenum la segue", () => {
  const { baseline, plenumId, terminalId, terminal } = wallManualBaseline();
  const oriented = {
    ...structuredClone(baseline),
    airTerminals: baseline.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, rotation: Math.PI } : t,
    ),
    plenums: baseline.plenums.map((pl) =>
      pl.id === plenumId
        ? {
            ...pl,
            rotation: Math.PI,
            position: { x: terminal.position.x, y: terminal.position.y + 0.2 },
          }
        : pl,
    ),
  };
  const withCasing = addPillar(
    syncAttachedPlenums(structuredClone(oriented), oriented),
    terminal.floorId,
    {
      kind: "drywall",
      position: { x: terminal.position.x, y: terminal.position.y + 0.3 },
      rotation: 0,
      widthMm: 1153,
      depthMm: 450,
      heightMm: 2500,
    },
  );
  const casingId = withCasing.pillars!.at(-1)!.id;
  useProjectStore.setState({ readOnly: false, busy: null, past: [], future: [] });
  useProjectStore.getState().loadStored(withCasing);
  // Il commit confronta col baseline normalizzato (fit nel cavedio incluso):
  // gli spostamenti si misurano da lì, non dal dato caricato così com'è.
  const normalized = syncAttachedPlenums(
    syncCeilingTerminals(structuredClone(withCasing)),
    withCasing,
  );
  const t0 = normalized.airTerminals.find((t) => t.id === terminalId)!;
  const pl0 = normalized.plenums.find((pl) => pl.id === plenumId)!;
  const dist0 = Math.hypot(
    pl0.position.x - t0.position.x,
    pl0.position.y - t0.position.y,
  );
  useProjectStore.getState().commit((p) => ({
    ...p,
    pillars: (p.pillars ?? []).map((c) =>
      c.id === casingId ? { ...c, depthMm: 950 } : c,
    ),
  }));
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  const t1 = state.project!.airTerminals.find((t) => t.id === terminalId)!;
  const pl1 = state.project!.plenums.find((pl) => pl.id === plenumId)!;
  expect(t1.position.y).toBeLessThan(t0.position.y - 0.15);
  expect(pl1.position.x - pl0.position.x).toBeCloseTo(t1.position.x - t0.position.x, 6);
  expect(pl1.position.y - pl0.position.y).toBeCloseTo(t1.position.y - t0.position.y, 6);
  expect(Math.hypot(pl1.position.x - t1.position.x, pl1.position.y - t1.position.y)).toBeCloseTo(dist0, 6);
  expect(pl1.depthMm).toBe(pl0.depthMm);
  // Un secondo commit a parità di misura non sposta ancora il plenum.
  useProjectStore.getState().commit((p) => ({
    ...p,
    pillars: (p.pillars ?? []).map((c) =>
      c.id === casingId ? { ...c, depthMm: 950 } : c,
    ),
  }));
  const pl2 = useProjectStore.getState().project!.plenums.find((pl) => pl.id === plenumId)!;
  expect(pl2.position).toEqual(pl1.position);
});

it("F4 invariante: offset oltre catalogo riallineato, anche con rotazione pi greco", () => {
  const { baseline, plenumId, terminalId, terminal } = wallManualBaseline();
  // +100 mm oltre catalogo (assiale 350 vs 250): riparte a catalogo.
  const beyond = {
    ...structuredClone(baseline),
    plenums: baseline.plenums.map((pl) =>
      pl.id === plenumId
        ? { ...pl, position: { x: terminal.position.x, y: terminal.position.y - 0.35 } }
        : pl,
    ),
  };
  const healed = syncAttachedPlenums(beyond, beyond);
  expect(
    terminal.position.y -
      healed.plenums.find((pl) => pl.id === plenumId)!.position.y,
  ).toBeCloseTo(0.25, 6);
  // Rotazione pi greco: il catalogo sta a nord della bocchetta.
  const oriented = {
    ...structuredClone(baseline),
    airTerminals: baseline.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, rotation: Math.PI } : t,
    ),
    plenums: baseline.plenums.map((pl) =>
      pl.id === plenumId
        ? {
            ...pl,
            rotation: Math.PI,
            position: { x: terminal.position.x, y: terminal.position.y + 0.45 },
          }
        : pl,
    ),
  };
  const healedTurned = syncAttachedPlenums(oriented, oriented);
  expect(
    healedTurned.plenums.find((pl) => pl.id === plenumId)!.position.y -
      terminal.position.y,
  ).toBeCloseTo(0.25, 6);
});

it("F5: il riallineamento riapre i flessibili congelati calcolati, non quelli manuali", () => {
  const { baseline, plenumId, terminal } = wallManualBaseline();
  const frozen = (decisionOrigin: "calculated" | "manual") => ({
    ...structuredClone(baseline),
    plenums: baseline.plenums.map((pl) =>
      pl.id === plenumId
        ? { ...pl, position: { x: terminal.position.x, y: terminal.position.y - 0.45 } }
        : pl,
    ),
    ducts: (baseline.ducts ?? []).map((d) =>
      d.plenumId === plenumId
        ? {
            ...d,
            routing: "manual" as const,
            decisionOrigin,
            waypoints: [{ x: 1, y: 2, elevationM: 2.5 }],
          }
        : d,
    ),
  });
  const calcState = frozen("calculated");
  const calcDuct = syncAttachedPlenums(calcState, calcState).ducts!.find(
    (d) => d.plenumId === plenumId,
  )!;
  expect(calcDuct.routing).toBe("orthogonal");
  expect(calcDuct.decisionOrigin).toBe("suggested");
  expect(calcDuct.waypoints).toEqual([]);
  const manualState = frozen("manual");
  const manualDuct = syncAttachedPlenums(manualState, manualState).ducts!.find(
    (d) => d.plenumId === plenumId,
  )!;
  expect(manualDuct.routing).toBe("manual");
  expect(manualDuct.waypoints).toEqual([{ x: 1, y: 2, elevationM: 2.5 }]);
});

it("F3: distaccato in cassa, heal prima e fit dopo: fronte a filo e clearance", () => {
  const { baseline, plenumId, terminalId } = wallManualBaseline();
  const base = {
    ...structuredClone(baseline),
    airTerminals: baseline.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, position: { x: 4, y: 3 } } : t,
    ),
    plenums: baseline.plenums.map((pl) =>
      pl.id === plenumId
        ? { ...pl, position: { x: 4, y: 3 - 0.45 } }
        : pl,
    ),
  };
  // Cassa centrata sulla posa guarita (4, 2.75): fronte vicino al pannello
  // interno, la fit deve allungare il corpo tenendo il fronte a filo (y=3).
  const withCasing = addPillar(base, base.airTerminals[0].floorId, {
    kind: "drywall",
    position: { x: 4, y: 2.75 - 0.425 },
    rotation: 0,
    widthMm: 1153,
    depthMm: 950,
    heightMm: 2500,
  });
  const synced = syncAttachedPlenums(withCasing, withCasing);
  const pl = synced.plenums.find((item) => item.id === plenumId)!;
  expect(pl.position.y + pl.depthMm / 2000).toBeCloseTo(3, 6);
  expect(pl.depthMm).toBeGreaterThan(500);
  expect(pl.position.x).toBeCloseTo(4, 6);
});

it("F2: plenum bloccato, il resize della cassa non aggancia la bocchetta e il commit riesce", () => {
  const { baseline, plenumId, terminalId, terminal } = wallManualBaseline();
  const oriented = {
    ...structuredClone(baseline),
    airTerminals: baseline.airTerminals.map((t) =>
      t.id === terminalId ? { ...t, rotation: Math.PI } : t,
    ),
    plenums: baseline.plenums.map((pl) =>
      pl.id === plenumId
        ? {
            ...pl,
            rotation: Math.PI,
            position: { x: terminal.position.x, y: terminal.position.y + 0.2 },
          }
        : pl,
    ),
  };
  const cased = addPillar(
    syncAttachedPlenums(structuredClone(oriented), oriented),
    terminal.floorId,
    {
      kind: "drywall",
      position: { x: terminal.position.x, y: terminal.position.y + 0.3 },
      rotation: 0,
      widthMm: 1153,
      depthMm: 450,
      heightMm: 2500,
    },
  );
  const withLockedPlenum = {
    ...cased,
    plenums: cased.plenums.map((pl) =>
      pl.id === plenumId ? { ...pl, locked: true } : pl,
    ),
  };
  const casingId = withLockedPlenum.pillars!.at(-1)!.id;
  const tBefore = withLockedPlenum.airTerminals.find((t) => t.id === terminalId)!;
  const plBefore = withLockedPlenum.plenums.find((pl) => pl.id === plenumId)!;
  useProjectStore.setState({ readOnly: false, busy: null, past: [], future: [] });
  useProjectStore.getState().loadStored(withLockedPlenum);
  useProjectStore.getState().commit((p) => ({
    ...p,
    pillars: (p.pillars ?? []).map((c) =>
      c.id === casingId ? { ...c, depthMm: 950 } : c,
    ),
  }));
  const state = useProjectStore.getState();
  expect(state.error).toBeNull();
  expect(
    state.project!.airTerminals.find((t) => t.id === terminalId)!.position,
  ).toEqual(tBefore.position);
  expect(
    state.project!.plenums.find((pl) => pl.id === plenumId)!.position,
  ).toEqual(plBefore.position);
});

it("residuo F2: drag della bocchetta con plenum bloccato agganciato viene rifiutato", () => {
  const { baseline, plenumId, terminalId, terminal } = wallManualBaseline();
  const withLockedPlenum = {
    ...structuredClone(baseline),
    plenums: baseline.plenums.map((pl) =>
      pl.id === plenumId ? { ...pl, locked: true } : pl,
    ),
  };
  useProjectStore.setState({ readOnly: false, busy: null, past: [], future: [] });
  useProjectStore.getState().loadStored(withLockedPlenum);
  const loaded = useProjectStore.getState().project;
  useProjectStore.getState().commit((current) =>
    movePlacedDevice(current, terminalId, {
      x: terminal.position.x + 0.3,
      y: terminal.position.y,
    }),
  );
  const state = useProjectStore.getState();
  expect(state.error).toContain("bloccato");
  expect(state.project).toBe(loaded);
});
