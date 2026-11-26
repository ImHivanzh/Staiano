import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import { addMachinePlenum } from "./placement";
import { addTerminalPlenum, healProposedPlenums } from "./attached-plenums";
import { defaultPlenumMaterial, plenumMaterial } from "./plenum-material";
import { calculateEcoclimaBom } from "../air-terminals/commercial-bom";

function fixture() {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  return addGuidedTerminal(p, 1000);
}

it("di serie la mandata è isolata e la ripresa in lamiera zincata", () => {
  expect(defaultPlenumMaterial("supply")).toBe("insulated");
  expect(defaultPlenumMaterial("return")).toBe("galvanized");
  expect(plenumMaterial({ use: "supply" })).toBe("insulated");
  expect(plenumMaterial({ use: "return" })).toBe("galvanized");
  // La scelta dell'operatore vince sempre sul valore di serie.
  expect(plenumMaterial({ use: "return", material: "insulated" })).toBe(
    "insulated",
  );
  expect(plenumMaterial({ use: "supply", material: "galvanized" })).toBe(
    "galvanized",
  );
});

it("il plenum della bocchetta nasce col materiale del suo lato", () => {
  const p = fixture();
  const supply = addTerminalPlenum(p, p.airTerminals[0].id);
  expect(supply.plenums[0].material).toBe("insulated");
  const returned = {
    ...p,
    airTerminals: p.airTerminals.map((terminal) => ({
      ...terminal,
      use: "return" as const,
    })),
  };
  const withReturn = addTerminalPlenum(returned, returned.airTerminals[0].id);
  expect(withReturn.plenums[0].use).toBe("return");
  expect(withReturn.plenums[0].material).toBe("galvanized");
});

it("anche i plenum della macchina seguono il lato", () => {
  const p = fixture();
  const machineId = p.hvacSystems[0].indoorUnits[0].id;
  const withSupply = addMachinePlenum(p, machineId);
  expect(
    withSupply.plenums.find((plenum) => plenum.use === "supply")?.material,
  ).toBe("insulated");
  const both = addMachinePlenum(withSupply, machineId);
  expect(
    both.plenums.find((plenum) => plenum.use === "return")?.material,
  ).toBe("galvanized");
});

it("il plenum di listino resta quotato anche quando la ripresa è zincata", () => {  let p = fixture();
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const galvanized = {
    ...p,
    plenums: p.plenums.map((plenum) => ({
      ...plenum,
      material: "galvanized" as const,
    })),
  };
  const bom = calculateEcoclimaBom(galvanized);
  expect(
    bom.lines.find((line) => line.kind === "insulated-plenum")?.unitPriceCents,
  ).not.toBeNull();
  // Nessuna quotazione separata: il materiale non cambia l'articolo.
  expect(bom.lines.some((line) => line.id.endsWith(":plenum"))).toBe(false);
});

it("allinea il materiale dei plenum rimasti in proposta, senza toccare le scelte fatte", () => {
  let p = fixture();
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  // Progetto salvato prima di questa regola: la proposta di ripresa era isolata.
  const legacy = {
    ...p,
    airTerminals: p.airTerminals.map((terminal) => ({
      ...terminal,
      use: "return" as const,
    })),
    plenums: p.plenums.map((plenum) => ({
      ...plenum,
      use: "return" as const,
      material: "insulated" as const,
    })),
  };
  expect(healProposedPlenums(legacy).plenums[0].material).toBe("galvanized");
  // Il corpo dichiarato dall'operatore resta com'è.
  const manual = {
    ...legacy,
    plenums: legacy.plenums.map((plenum) => ({
      ...plenum,
      status: "manual" as const,
    })),
  };
  expect(healProposedPlenums(manual).plenums[0].material).toBe("insulated");
});
