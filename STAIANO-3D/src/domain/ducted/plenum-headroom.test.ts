import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { addTerminalPlenum, plenumConnectionSide } from "./attached-plenums";
import { roofHeightAt } from "../geometry/ceilings";

it("stacco superiore di catalogo senza spazio sotto il solaio: il flessibile esce di lato", () => {
  let p = guidedProjectFixture();
  const system = p.hvacSystems[0];
  const room = p.rooms.find((r) => r.id === system.roomIds[0])!;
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
    position: room.centroid,
  } as Parameters<typeof addOperatorTerminal>[1]);
  p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
  const plenum = p.plenums.at(-1)!;
  const roof = roofHeightAt(p, room, plenum.position);
  const low = { ...plenum, elevationM: roof - plenum.heightMm / 2000 - 0.1 };
  expect(plenumConnectionSide(p, low)).not.toBe("top");
});
