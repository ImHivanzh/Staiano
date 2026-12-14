import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import { addMachinePlenum, placeSupplyPlenum } from "./placement";
import {
  addTerminalPlenum,
  healProposedPlenums,
  terminalPlenum,
} from "./attached-plenums";
import { ductedMachineElevationM } from "./machine";
import { defaultPlenumMaterial, plenumMaterial } from "./plenum-material";
import { calculateEcoclimaBom } from "../air-terminals/commercial-bom";

function fixture() {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  return addGuidedTerminal(p, 1000);
}

/** Percorso calculated già congelato: l'heal deve riaprirlo, non tenerlo. */
function freezeCalculated(p: ReturnType<typeof fixture>, plenumId: string) {
  const duct = (p.ducts ?? []).find((item) => item.plenumId === plenumId)!;
  const frozen = {
    ...duct,
    routing: "manual" as const,
    decisionOrigin: "calculated" as const,
    waypoints: [{ x: 1, y: 1, elevationM: 2.5 }],
  };
  return {
    ...p,
    ducts: (p.ducts ?? []).map((item) => (item.id === duct.id ? frozen : item)),
  };
}

function expectReopened(p: ReturnType<typeof fixture>, ductId: string) {
  const reopened = (p.ducts ?? []).find((item) => item.id === ductId)!;
  expect(reopened.routing).toBe("orthogonal");
  expect(reopened.decisionOrigin).toBe("suggested");
  expect(reopened.waypoints).toEqual([]);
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

it("l'heal riallinea il plenum a soffitto sfalsato e riapre solo i percorsi calcolati", () => {
  let p = fixture();
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  const duct = (p.ducts ?? []).find((item) => item.plenumId === plenum.id)!;
  expect(duct).toBeDefined();
  const waypoints = [{ x: 1, y: 1, elevationM: 2.5 }];
  const frozen = { ...duct, routing: "manual" as const, decisionOrigin: "calculated" as const, waypoints };
  const operatorDuct = {
    ...duct,
    id: `${duct.id}-op`,
    routing: "manual" as const,
    decisionOrigin: "manual" as const,
    waypoints,
  };
  const offset = {
    ...p,
    plenums: p.plenums.map((item) =>
      item.id === plenum.id
        ? { ...item, position: { x: item.position.x, y: item.position.y + 0.037 } }
        : item,
    ),
    ducts: (p.ducts ?? []).map((item) =>
      item.id === duct.id ? frozen : item,
    ).concat(operatorDuct),
  };
  const healed = healProposedPlenums(offset);
  const healedPlenum = healed.plenums.find((item) => item.id === plenum.id)!;
  expect(healedPlenum.position.x).toBeCloseTo(terminal.position.x, 6);
  expect(healedPlenum.position.y).toBeCloseTo(terminal.position.y, 6);
  const reopened = healed.ducts!.find((item) => item.id === duct.id)!;
  expect(reopened.routing).toBe("orthogonal");
  expect(reopened.decisionOrigin).toBe("suggested");
  expect(reopened.waypoints).toEqual([]);
  // Il percorso tracciato dall'operatore resta com'è.
  expect(healed.ducts!.find((item) => item.id === operatorDuct.id)).toEqual(
    operatorDuct,
  );
});

it("l'heal a soffitto corregge la quota salvata sbagliata anche con x/y giusti", () => {
  let p = fixture();
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  const expected = terminalPlenum(p, terminal)!;
  p = freezeCalculated(p, plenum.id);
  const ductId = (p.ducts ?? []).find((item) => item.plenumId === plenum.id)!.id;
  const wrongQuota = {
    ...p,
    plenums: p.plenums.map((item) =>
      item.id === plenum.id && item.elevationM != null
        ? { ...item, elevationM: item.elevationM + 0.1 }
        : item,
    ),
  };
  const healed = healProposedPlenums(wrongQuota);
  const healedPlenum = healed.plenums.find((item) => item.id === plenum.id)!;
  expect(healedPlenum.elevationM).toBeCloseTo(expected.elevationM!, 6);
  expect(healedPlenum.position.x).toBeCloseTo(plenum.position.x, 6);
  expect(healedPlenum.position.y).toBeCloseTo(plenum.position.y, 6);
  expectReopened(healed, ductId);
});

it("l'heal non sposta la quota del plenum a soffitto manuale né riapre il suo percorso calcolato", () => {
  let p = fixture();
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  p = freezeCalculated(p, plenum.id);
  const ductId = (p.ducts ?? []).find((item) => item.plenumId === plenum.id)!.id;
  const savedElevation = plenum.elevationM! + 0.1;
  const manualWrongQuota = {
    ...p,
    plenums: p.plenums.map((item) =>
      item.id === plenum.id
        ? { ...item, status: "manual" as const, elevationM: savedElevation }
        : item,
    ),
  };
  const healed = healProposedPlenums(manualWrongQuota);
  const healedPlenum = healed.plenums.find((item) => item.id === plenum.id)!;
  // La quota salvata del manuale resta intatta al load (come a parete/macchina).
  expect(healedPlenum.elevationM).toBeCloseTo(savedElevation, 9);
  const kept = healed.ducts!.find((item) => item.id === ductId)!;
  expect(kept.routing).toBe("manual");
  expect(kept.decisionOrigin).toBe("calculated");
  expect(kept.waypoints).toEqual([{ x: 1, y: 1, elevationM: 2.5 }]);
});

it("l'heal del plenum macchina manuale riallinea x/y e conserva lo scostamento di quota scelto", () => {
  let p = fixture();
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const system = p.hvacSystems[0];
  const unit = system.indoorUnits[0];
  const created = p.plenums.find(
    (item) =>
      item.systemId === system.id &&
      !item.directTerminalId &&
      !p.airTerminals.some((t) => t.id === item.attachmentId),
  )!;
  expect(created).toBeDefined();
  const machineElevation = ductedMachineElevationM(p, system, unit);
  const savedElevation = machineElevation + 0.03;
  const stale = {
    ...p,
    plenums: p.plenums.map((item) =>
      item.id === created.id
        ? {
            ...item,
            attachmentId: unit.id,
            status: "manual" as const,
            elevationM: savedElevation,
            position: { x: item.position.x + 0.1, y: item.position.y + 0.05 },
          }
        : item,
    ),
  };
  const healed = healProposedPlenums(stale);
  const healedPlenum = healed.plenums.find((item) => item.id === created.id)!;
  // Scostamento di quota dell'operatore preservato (come manualElevation in sync).
  expect(healedPlenum.elevationM).toBeCloseTo(savedElevation, 9);
  // Faccia di aspirazione di nuovo a filo della bocca macchina.
  const gap = Math.hypot(
    healedPlenum.position.x - unit.position.x,
    healedPlenum.position.y - unit.position.y,
  );
  expect(gap).toBeCloseTo((unit.depthMm + healedPlenum.depthMm) / 2000, 6);
});

it("l'heal del plenum macchina in proposta riallinea la sola quota al centro macchina; il manuale con scostamento resta intatto", () => {
  let p = fixture();
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const system = p.hvacSystems[0];
  const unit = system.indoorUnits[0];
  const created = p.plenums.find(
    (item) =>
      item.systemId === system.id &&
      !item.directTerminalId &&
      !p.airTerminals.some((t) => t.id === item.attachmentId),
  )!;
  expect(created).toBeDefined();
  const machineElevation = ductedMachineElevationM(p, system, unit);
  const withPlenum = (patch: Partial<typeof created>) => ({
    ...p,
    plenums: p.plenums.map((item) =>
      item.id === created.id
        ? { ...item, attachmentId: unit.id, ...patch }
        : item,
    ),
  });

  // Proposta con x/y già giusti e quota sbagliata: l'heal la riallinea.
  const proposedWrongQuota = withPlenum({
    status: "proposed" as const,
    elevationM: machineElevation + 0.1,
  });
  const healedProposed = healProposedPlenums(proposedWrongQuota);
  const healedProposedPlenum = healedProposed.plenums.find(
    (item) => item.id === created.id,
  )!;
  expect(healedProposedPlenum.elevationM).toBeCloseTo(machineElevation, 6);
  expect(healedProposedPlenum.position.x).toBeCloseTo(created.position.x, 6);
  expect(healedProposedPlenum.position.y).toBeCloseTo(created.position.y, 6);

  // Manuale con scostamento scelto: la sola quota non lo rende stale.
  const manualOffset = machineElevation + 0.03;
  const manualWithOffset = withPlenum({
    status: "manual" as const,
    elevationM: manualOffset,
  });
  const healedManual = healProposedPlenums(manualWithOffset);
  const healedManualPlenum = healedManual.plenums.find(
    (item) => item.id === created.id,
  )!;
  expect(healedManualPlenum.elevationM).toBeCloseTo(manualOffset, 9);
  expect(healedManualPlenum.position.x).toBeCloseTo(created.position.x, 6);
  expect(healedManualPlenum.position.y).toBeCloseTo(created.position.y, 6);
});

it("l'heal riallinea il plenum a parete in proposta e riapre il percorso calculated", () => {
  let p = fixture();
  p = addGuidedTerminal(p, 1000, "EDLH", "wall");
  const terminal = p.airTerminals.at(-1)!;
  p = addTerminalPlenum(p, terminal.id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  expect(plenum).toBeDefined();
  p = freezeCalculated(p, plenum.id);
  const ductId = (p.ducts ?? []).find((item) => item.plenumId === plenum.id)!.id;
  const corrupt = {
    ...p,
    plenums: p.plenums.map((item) =>
      item.id === plenum.id
        ? {
            ...item,
            widthMm: item.widthMm + 100,
            position: { x: item.position.x + 0.05, y: item.position.y },
          }
        : item,
    ),
  };
  const expected = terminalPlenum(corrupt, terminal)!;
  const healed = healProposedPlenums(corrupt);
  const healedPlenum = healed.plenums.find((item) => item.id === plenum.id)!;
  expect(healedPlenum.widthMm).toBe(expected.widthMm);
  expect(healedPlenum.heightMm).toBe(expected.heightMm);
  expect(healedPlenum.depthMm).toBe(expected.depthMm);
  expect(healedPlenum.position.x).toBeCloseTo(expected.position.x, 6);
  expect(healedPlenum.position.y).toBeCloseTo(expected.position.y, 6);
  expectReopened(healed, ductId);
});

it("l'heal toglie gli stacchi fuori catalogo e riapre il percorso calculated", () => {
  let p = fixture();
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  p = freezeCalculated(p, plenum.id);
  const ductId = (p.ducts ?? []).find((item) => item.plenumId === plenum.id)!.id;
  const stored = {
    ...p,
    plenums: p.plenums.map((item) =>
      item.id === plenum.id
        ? {
            ...item,
            connectionPosition: "upper" as const,
            connectionPositions: ["upper" as const, "upper" as const],
          }
        : item,
    ),
  };
  const healed = healProposedPlenums(stored);
  const healedPlenum = healed.plenums.find((item) => item.id === plenum.id)!;
  expect(healedPlenum.connectionPosition).toBeUndefined();
  expect(healedPlenum.connectionPositions).toBeUndefined();
  expectReopened(healed, ductId);
});
