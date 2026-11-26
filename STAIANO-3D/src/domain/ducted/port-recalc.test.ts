import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { placeMachineOnPlan } from "./graphic-installation";
import { movePlacedDevice } from "../geometry/move-device";
import { addMachinePlenum } from "./placement";
import { addTerminalPlenum } from "./attached-plenums";
import { ductRoute, generateDuctRoutes } from "./routes";
import { decodeProject, encodeProject } from "@/services/project/format";

const move = (
  p: ReturnType<typeof project>["p"],
  id: string,
  x: number,
  y: number,
) =>
  movePlacedDevice(p, id, { x, y }, {
    enabled: true,
    grid: false,
    stepM: 0.1,
    toleranceM: 0.12,
    orthogonal: false,
    angle45: false,
    parallel: false,
  });

function project(use: "supply" | "return") {
  let p = guidedProjectFixture();
  p = { ...p, rooms: p.rooms.map((r) => ({ ...r, ceilingHeightM: 2.3 })) };
  const system = p.hvacSystems[0];
  p = placeMachineOnPlan(p, system.id, p.rooms[0].id, { x: 3, y: 3 });
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EBLS")!
    .variants.find((v) => v.id === "ecoclima-ebls-400x200")!;
  const add = (x: number) => {
    p = addOperatorTerminal(p, {
      familyCode: "EBLS",
      variantId: variant.id,
      operatingPointIndex: variant.operatingPoints.findIndex(
        (op) => op.quality === "valid" && (!op.use || op.use === use),
      ),
      roomId: p.rooms[0].id,
      systemId: system.id,
      use,
      mounting: "ceiling",
      lengthMm: 400,
    } as Parameters<typeof addOperatorTerminal>[1]);
    const id = p.airTerminals.at(-1)!.id;
    p = move(p, id, x, 4.5);
    return id;
  };
  // Creazione in ordine opposto alla posizione: il plenum deve riordinarli.
  const right = add(4);
  const left = add(2);
  for (const id of [left, right]) p = addTerminalPlenum(p, id);
  const machine = p.hvacSystems[0].indoorUnits[0];
  p = addMachinePlenum(p, machine.id);
  p = addMachinePlenum(p, machine.id);
  return { p: generateDuctRoutes(p, system.id), left, right };
}

const startX = (p: ReturnType<typeof project>["p"], terminalId: string) => {
  const duct = p.ducts!.find((d) => d.terminalId === terminalId)!;
  return ductRoute(p, duct)[0].x;
};

for (const use of ["supply", "return"] as const) {
  it(`${use}: gli stacchi si ricalcolano quando cambia la posizione`, () => {
    let { p, left, right } = project(use);
    expect(startX(p, left)).toBeLessThan(startX(p, right));
    // Sposta la bocchetta di sinistra oltre quella di destra: gli stacchi si scambiano.
    p = move(p, left, 5, 4.5);
    p = generateDuctRoutes(p, p.hvacSystems[0].id);
    expect(startX(p, left)).toBeGreaterThan(startX(p, right));
  });

  it(`${use}: gli stacchi restano corretti dopo salvataggio e riapertura`, () => {
    const { p, left, right } = project(use);
    const saved = decodeProject(encodeProject(p));
    expect(startX(saved, left)).toBeLessThan(startX(saved, right));
  });
}
