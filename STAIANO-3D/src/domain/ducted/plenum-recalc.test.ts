import { expect, it } from "vitest";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import {
  addOperatorTerminal,
  editOperatorTerminal,
} from "@/domain/air-terminals/operator";
import { resolveTerminalAccessorySpecification } from "@/domain/air-terminals/commercial-bom";
import {
  addPlenumOnMachine,
  addTerminalPlenum,
  connectPlenum,
  syncAttachedPlenums,
} from "./attached-plenums";
import { placeMachineOnPlan, saveTerminalOnPlan } from "./graphic-installation";
import { placedPlenumGeometry } from "./placement";
import { clearManualRoutesForMovedMachines } from "./manual-routes";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import type { Project } from "@/schemas/project";

const family = airTerminalCatalog.families.find(
  (item) => item.familyCode === "EDLS",
)!;

/** Bocchetta lineare con il punto valido della variante e la sua lunghezza. */
function input(
  project: ReturnType<typeof guidedProjectFixture>,
  productId: string,
  lengthMm: number,
) {
  const variant = family.variants.find((item) => item.id === productId)!;
  return {
    familyCode: "EDLS",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "supply"),
    ),
    roomId: project.rooms[0].id,
    systemId: project.hvacSystems[0].id,
    use: "supply" as const,
    mounting: "ceiling" as const,
    lengthMm,
    color: "RAL9016",
    style: "",
    finish: "",
  };
}

function plenumOf(project: Project, terminalId: string) {
  return project.plenums.find((plenum) => plenum.attachmentId === terminalId)!;
}

function start(productId: string, lengthMm: number) {
  let project = guidedProjectFixture();
  project.rooms[0].ceilingHeightM = 2.4;
  project = placeMachineOnPlan(
    project,
    project.hvacSystems[0].id,
    project.rooms[0].id,
    { x: 3, y: 3 },
  );
  project = addPlenumOnMachine(
    project,
    project.hvacSystems[0].indoorUnits[0].id,
  );
  project = connectPlenum(
    project,
    project.plenums.find((plenum) => !plenum.attachmentId)!.id,
    project.hvacSystems[0].indoorUnits[0].id,
  );
  project = addOperatorTerminal(
    project,
    input(project, productId, lengthMm) as never,
  );
  const terminalId = project.airTerminals.at(-1)!.id;
  project = addTerminalPlenum(project, terminalId);
  return { project, terminalId };
}

it("cambiando lunghezza e modello della bocchetta il plenum segue la scheda", () => {
  const [first, last] = [family.variants[0], family.variants.at(-1)!];
  const { project, terminalId } = start(first.id, 1000);
  const initial = plenumOf(project, terminalId);
  expect(initial.widthMm).toBe(1000);

  // Punto a x=5: la bocchetta da 2000 mm centrata a x=4 entrava nella macchina (x=3).
  const switched = syncAttachedPlenums(
    saveTerminalOnPlan(
      project,
      input(project, last.id, 2000) as never,
      { x: 5, y: 3 },
      terminalId,
    ),
    project,
  );
  const updated = plenumOf(switched, terminalId);
  const terminal = switched.airTerminals.find((item) => item.id === terminalId)!;
  const spec = resolveTerminalAccessorySpecification(terminal)!.plenum!;
  expect(updated.id).toBe(initial.id);
  // Larghezza = faccia del diffusore; canna, numero e diametro dalla scheda nuova.
  expect(updated.widthMm).toBe(2000);
  expect(updated.model).toBe(spec.modelCode);
  expect(updated.portCount).toBe(spec.portCount);
  expect(updated.portDiameterMm).toBe(spec.portDiameterMm);
});

it("un plenum con misure dichiarate non viene riscritto", () => {
  const { project, terminalId } = start(family.variants[0].id, 1000);
  const custom = {
    ...project,
    plenums: project.plenums.map((plenum) =>
      plenum.attachmentId === terminalId
        ? { ...plenum, depthMm: plenum.depthMm + 120, status: "manual" as const }
        : plenum,
    ),
  };
  const switched = syncAttachedPlenums(
    saveTerminalOnPlan(
      custom,
      input(custom, family.variants.at(-1)!.id, 2000) as never,
      { x: 5, y: 3 },
      terminalId,
    ),
    custom,
  );
  const plenum = switched.plenums.find(
    (item) => item.attachmentId === terminalId,
  )!;
  expect(plenum.depthMm).toBe(
    custom.plenums.find((item) => item.attachmentId === terminalId)!.depthMm,
  );
});

/** Somma degli stacchi dichiarati dai plenum delle bocchette dello stesso impianto. */
function branchesOf(project: Project, systemId: string) {
  return project.plenums
    .filter(
      (plenum) =>
        plenum.systemId === systemId &&
        !!plenum.attachmentId &&
        project.airTerminals.some((t) => t.id === plenum.attachmentId),
    )
    .reduce((sum, plenum) => sum + (plenum.portCount ?? 1), 0);
}

it("il plenum spostato segue la bocchetta nuova e il plenum macchina perde gli stacchi di troppo", () => {
  const { project, terminalId } = start(family.variants[0].id, 2000);
  const systemId = project.hvacSystems[0].id;
  // Plenum spostato dall'operatore: status manual, misure ancora quelle di catalogo.
  const moved = {
    ...project,
    plenums: project.plenums.map((plenum) =>
      plenum.attachmentId === terminalId
        ? { ...plenum, status: "manual" as const }
        : plenum,
    ),
  };
  expect(branchesOf(moved, systemId)).toBe(2);
  const edited = editOperatorTerminal(moved, terminalId, { widthMm: 1000 });
  const synced = syncAttachedPlenums(edited, moved);
  const terminal = synced.airTerminals.find((item) => item.id === terminalId)!;
  const spec = resolveTerminalAccessorySpecification(terminal)!.plenum!;
  const plenum = plenumOf(synced, terminalId);
  expect(plenum.widthMm).toBe(1000);
  expect(plenum.portCount).toBe(spec.portCount);
  expect(plenum.portDiameterMm).toBe(spec.portDiameterMm);
  // Il plenum macchina scende ai rami reali: 1 bocchetta da 1 stacco.
  const machine = synced.plenums.find(
    (item) => item.attachmentId === synced.hvacSystems[0].indoorUnits[0].id,
  )!;
  const branches = branchesOf(synced, systemId);
  expect(branches).toBe(1);
  expect(machine.portCount).toBe(branches);
  expect(placedPlenumGeometry(synced, machine)!.ports).toHaveLength(branches);
});

it("cambiare misura alla bocchetta non butta via i percorsi tracciati a mano", () => {
  const { project, terminalId } = start(family.variants[0].id, 2000);
  const systemId = project.hvacSystems[0].id;
  const plenum = project.plenums.find((item) => item.attachmentId === terminalId)!;
  const duct = {
    id: "percorso-a-mano",
    systemId,
    plenumId: plenum.id,
    terminalId,
    branchId: `${plenum.id}:0`,
    kind: "flexible" as const,
    shape: "circle" as const,
    diameterMm: 145,
    widthMm: null,
    heightMm: null,
    routing: "manual" as const,
    waypoints: [{ x: 2, y: 2, elevationM: 2.4 }],
    decisionOrigin: "manual" as const,
    locked: false,
  };
  const routed = { ...project, ducts: [duct] };
  const synced = syncAttachedPlenums(
    editOperatorTerminal(routed, terminalId, { widthMm: 1000 }),
    routed,
  );
  // Il plenum macchina perde uno stacco: il tubo manuale resta com'è.
  const settled = clearManualRoutesForMovedMachines(routed, synced);
  const kept = settled.ducts!.find((item) => item.id === duct.id)!;
  expect(kept.routing).toBe("manual");
  expect(kept.waypoints).toEqual(duct.waypoints);
});

it("il plenum macchina automatico cambia stacchi senza toccare i percorsi a mano", () => {
  const { project, terminalId } = start(family.variants[0].id, 2000);
  const systemId = project.hvacSystems[0].id;
  const plenum = project.plenums.find((item) => item.attachmentId === terminalId)!;
  const duct = {
    id: "percorso-a-mano",
    systemId,
    plenumId: plenum.id,
    terminalId,
    branchId: `${plenum.id}:0`,
    kind: "flexible" as const,
    shape: "circle" as const,
    diameterMm: 145,
    widthMm: null,
    heightMm: null,
    routing: "manual" as const,
    waypoints: [{ x: 2, y: 2, elevationM: 2.4 }],
    decisionOrigin: "manual" as const,
    locked: false,
  };
  const routed = { ...project, ducts: [duct] };
  const synced = syncAttachedPlenums(
    editOperatorTerminal(routed, terminalId, { widthMm: 1000 }),
    routed,
  );
  const kept = synced.ducts!.find((item) => item.id === duct.id)!;
  expect(kept.routing).toBe("manual");
  expect(kept.waypoints).toEqual(duct.waypoints);
});

it("stacchi dichiarati dall'operatore: il tubo manuale torna automatico", () => {
  const { project } = start(family.variants[0].id, 2000);
  const systemId = project.hvacSystems[0].id;
  const terminalId = project.airTerminals[0].id;
  const plenum = project.plenums.find((item) => item.attachmentId === terminalId)!;
  const machine = project.plenums.find(
    (item) => item.attachmentId === project.hvacSystems[0].indoorUnits[0].id,
  )!;
  const duct = {
    id: "percorso-a-mano",
    systemId,
    plenumId: plenum.id,
    terminalId,
    branchId: `${plenum.id}:0`,
    kind: "flexible" as const,
    shape: "circle" as const,
    diameterMm: 145,
    widthMm: null,
    heightMm: null,
    routing: "manual" as const,
    waypoints: [{ x: 2, y: 2, elevationM: 2.4 }],
    decisionOrigin: "manual" as const,
    locked: false,
  };
  const routed = { ...project, ducts: [duct] };
  // L'operatore dichiara il corpo del plenum macchina e ne cambia gli stacchi.
  const edited = {
    ...routed,
    plenums: routed.plenums.map((item) =>
      item.id === machine.id
        ? { ...item, status: "manual" as const, portCount: 3 }
        : item,
    ),
  };
  const synced = syncAttachedPlenums(edited, routed);
  const reset = synced.ducts!.find((item) => item.id === duct.id)!;
  expect(reset.routing).toBe("orthogonal");
  expect(reset.waypoints).toEqual([]);
});

it("un corpo quotato dall'operatore resta suo al cambio misura della bocchetta", () => {
  const { project, terminalId } = start(family.variants[0].id, 2000);
  const custom = {
    ...project,
    plenums: project.plenums.map((plenum) =>
      plenum.attachmentId === terminalId
        ? {
            ...plenum,
            widthMm: 800,
            catalogueBody: false,
            status: "manual" as const,
          }
        : plenum,
    ),
  };
  const synced = syncAttachedPlenums(
    editOperatorTerminal(custom, terminalId, { widthMm: 1000 }),
    custom,
  );
  const plenum = synced.plenums.find(
    (item) => item.attachmentId === terminalId,
  )!;
  expect(plenum.widthMm).toBe(800);
});

it("un plenum bloccato con corpo proprio non viene riquotato", () => {
  const { project, terminalId } = start(family.variants[0].id, 2000);
  const locked = {
    ...project,
    plenums: project.plenums.map((plenum) =>
      plenum.attachmentId === terminalId
        ? {
            ...plenum,
            widthMm: 800,
            catalogueBody: false,
            status: "manual" as const,
            locked: true,
          }
        : plenum,
    ),
  };
  const synced = syncAttachedPlenums(
    editOperatorTerminal(locked, terminalId, { widthMm: 1000 }),
    locked,
  );
  const plenum = synced.plenums.find(
    (item) => item.attachmentId === terminalId,
  )!;
  expect(plenum.widthMm).toBe(800);
});

it("tornando a 2000 mm il plenum macchina riprende il secondo stacco", () => {
  const { project, terminalId } = start(family.variants[0].id, 2000);
  const systemId = project.hvacSystems[0].id;
  const moved = {
    ...project,
    plenums: project.plenums.map((plenum) =>
      plenum.attachmentId === terminalId
        ? { ...plenum, status: "manual" as const }
        : plenum,
    ),
  };
  const smaller = syncAttachedPlenums(
    editOperatorTerminal(moved, terminalId, { widthMm: 1000 }),
    moved,
  );
  const back = syncAttachedPlenums(
    editOperatorTerminal(smaller, terminalId, { widthMm: 2000 }),
    smaller,
  );
  const terminal = back.airTerminals.find((item) => item.id === terminalId)!;
  const spec = resolveTerminalAccessorySpecification(terminal)!.plenum!;
  const plenum = plenumOf(back, terminalId);
  expect(plenum.widthMm).toBe(2000);
  expect(plenum.portCount).toBe(spec.portCount);
  expect(plenum.portDiameterMm).toBe(spec.portDiameterMm);
  const machine = back.plenums.find(
    (item) => item.attachmentId === back.hvacSystems[0].indoorUnits[0].id,
  )!;
  const branches = branchesOf(back, systemId);
  expect(branches).toBe(2);
  expect(machine.portCount).toBe(branches);
  expect(placedPlenumGeometry(back, machine)!.ports).toHaveLength(branches);
});
