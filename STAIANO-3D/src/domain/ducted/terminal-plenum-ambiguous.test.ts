import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { addTerminalPlenum } from "./attached-plenums";

it("EBLS 400x200: due stacchi di catalogo per la stessa misura, il plenum si crea comunque", () => {
  const base = guidedProjectFixture();
  const system = base.hvacSystems[0];
  const family = airTerminalCatalog.families.find((f) => f.familyCode === "EBLS")!;
  const variant = family.variants.find((v) => v.id === "ecoclima-ebls-400x200")!;
  // Ripresa: nessun limite acustico, quindi il primo punto valido va bene.
  const operatingPointIndex = variant.operatingPoints.findIndex(
    (op) => op.quality === "valid" && (!op.use || op.use === "return"),
  );
  const project = addOperatorTerminal(base, {
    familyCode: "EBLS",
    variantId: variant.id,
    operatingPointIndex,
    roomId: system.roomIds[0],
    systemId: system.id,
    use: "return",
    mounting: "wall",
    lengthMm: 400,
  });
  const terminal = project.airTerminals.at(-1)!;
  const withPlenum = addTerminalPlenum(project, terminal.id);
  const plenum = withPlenum.plenums.at(-1)!;
  expect([plenum.widthMm, plenum.heightMm, plenum.depthMm].sort()).toContain(200);
});

it("EGA6 300x400: il catalogo pubblica solo 400x300, il plenum si crea ruotato", () => {
  const base = guidedProjectFixture();
  const system = base.hvacSystems[0];
  const family = airTerminalCatalog.families.find((f) => f.familyCode === "EGA6")!;
  const variant = family.variants.find((v) => v.id === "ecoclima-ega6-300x400")!;
  const operatingPointIndex = variant.operatingPoints.findIndex(
    (op) => op.quality === "valid" && (!op.use || op.use === "return"),
  );
  const project = addOperatorTerminal(base, {
    familyCode: "EGA6",
    variantId: variant.id,
    operatingPointIndex,
    roomId: system.roomIds[0],
    systemId: system.id,
    use: "return",
    mounting: "ceiling",
    lengthMm: 300,
  });
  const terminal = project.airTerminals.at(-1)!;
  expect(addTerminalPlenum(project, terminal.id).plenums).toHaveLength(1);
});
