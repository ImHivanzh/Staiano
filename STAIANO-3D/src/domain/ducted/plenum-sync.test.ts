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
