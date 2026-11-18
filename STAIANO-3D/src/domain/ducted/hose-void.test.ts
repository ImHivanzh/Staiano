import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import {
  addPlenumOnMachine,
  addTerminalPlenum,
  connectPlenum,
} from "./attached-plenums";
import { ductScenePaths, findDuctCollisions } from "./collisions";
import { placeMachineOnPlan } from "./graphic-installation";

it("il flessibile corre nel vuoto sopra il controsoffitto senza toccarlo", () => {
  let p = guidedProjectFixture();
  const system = p.hvacSystems[0];
  const room = p.rooms.find((r) => r.id === system.roomIds[0])!;
  room.ceilingHeightM = room.heightM - 0.3;
  p = placeMachineOnPlan(p, system.id, room.id, room.centroid);
  const unitId = p.hvacSystems[0].indoorUnits[0].id;
  p = addPlenumOnMachine(p, unitId);
  p = connectPlenum(p, p.plenums[0].id, unitId);
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EBLS")!
    .variants.find((v) => v.id === "ecoclima-ebls-400x200")!;
  p = addOperatorTerminal(p, {
    familyCode: "EBLS",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "supply"),
    ),
    roomId: room.id,
    systemId: system.id,
    use: "supply",
    mounting: "ceiling",
    lengthMm: 400,
    position: { x: room.centroid.x + 1.5, y: room.centroid.y + 1 },
  } as Parameters<typeof addOperatorTerminal>[1]);
  p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
  const paths = ductScenePaths(p);
  expect(paths.some((path) => path.flexible)).toBe(true);
  const hits = [...findDuctCollisions(p, paths).values()];
  expect(hits.filter((hit) => hit.withIds.some((id) => id.startsWith("ceiling:")))).toEqual([]);
});
