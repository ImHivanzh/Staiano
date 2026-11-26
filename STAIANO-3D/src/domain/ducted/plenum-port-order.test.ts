import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { placeMachineOnPlan } from "./graphic-installation";
import { movePlacedDevice } from "../geometry/move-device";
import { addMachinePlenum } from "./placement";
import { addTerminalPlenum } from "./attached-plenums";
import { ductRoute, generateDuctRoutes } from "./routes";
import { ductScenePaths, findDuctCollisions } from "./collisions";

/**
 * Gli stacchi del plenum seguono la posizione delle bocchette: la ripresa non
 * parte più dallo stacco sbagliato, quindi i tubi non si incrociano.
 */
it("abbina ogni bocchetta allo stacco più vicino e non incrocia i canali", () => {
  let p = guidedProjectFixture();
  p = { ...p, rooms: p.rooms.map((r) => ({ ...r, ceilingHeightM: 2.3 })) };
  const system = p.hvacSystems[0];
  p = placeMachineOnPlan(p, system.id, p.rooms[0].id, { x: 3, y: 3 });
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EBLS")!
    .variants.find((v) => v.id === "ecoclima-ebls-400x200")!;
  const add = (use: "supply" | "return") => {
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
    return p.airTerminals.at(-1)!.id;
  };
  const move = (id: string, x: number, y: number) => {
    p = movePlacedDevice(p, id, { x, y }, {
      enabled: true,
      grid: false,
      stepM: 0.1,
      toleranceM: 0.12,
      orthogonal: false,
      angle45: false,
      parallel: false,
    });
  };
  // Creazione in ordine opposto alla posizione: il plenum deve riordinarli.
  const supplyLeft = add("supply");
  const supplyRight = add("supply");
  const returnLeft = add("return");
  const returnRight = add("return");
  move(supplyLeft, 2, 4.5);
  move(supplyRight, 4, 4.5);
  move(returnLeft, 1.5, 1.5);
  move(returnRight, 4.5, 1.5);
  for (const id of [supplyLeft, supplyRight, returnLeft, returnRight])
    p = addTerminalPlenum(p, id);
  const machine = p.hvacSystems[0].indoorUnits[0];
  p = addMachinePlenum(p, machine.id);
  p = addMachinePlenum(p, machine.id);
  p = generateDuctRoutes(p, system.id);

  const startX = (terminalId: string) => {
    const duct = p.ducts!.find((d) => d.terminalId === terminalId)!;
    return ductRoute(p, duct)[0].x;
  };
  // Chi sta a sinistra parte dallo stacco a sinistra, per mandata e ripresa.
  for (const [left, right] of [
    [supplyLeft, supplyRight],
    [returnLeft, returnRight],
  ]) {
    expect(startX(left)).toBeLessThan(startX(right));
  }
  expect(findDuctCollisions(p, ductScenePaths(p)).size).toBe(0);
});
