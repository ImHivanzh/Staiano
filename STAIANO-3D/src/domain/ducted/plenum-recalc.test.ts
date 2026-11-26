import { expect, it } from "vitest";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { resolveTerminalAccessorySpecification } from "@/domain/air-terminals/commercial-bom";
import {
  addPlenumOnMachine,
  addTerminalPlenum,
  syncAttachedPlenums,
} from "./attached-plenums";
import { placeMachineOnPlan, saveTerminalOnPlan } from "./graphic-installation";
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

  const switched = syncAttachedPlenums(
    saveTerminalOnPlan(
      project,
      input(project, last.id, 2000) as never,
      { x: 4, y: 3 },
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
      { x: 4, y: 3 },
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
