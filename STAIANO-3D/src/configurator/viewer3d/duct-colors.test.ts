import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { addGuidedTerminal } from "../../../tests/guided-fixture";
import {
  COLLIDING_DUCT_COLOR,
  ductColor,
  ductUse,
  RETURN_DUCT_COLOR,
  RETURN_RIGID_COLOR,
  SELECTED_DUCT_COLOR,
  SUPPLY_DUCT_COLOR,
  SUPPLY_RIGID_COLOR,
} from "./duct-colors";

function fixture() {
  const project = guidedProjectFixture();
  const supply = addGuidedTerminal(project, 1000);
  const returned = addGuidedTerminal(supply, 1000, "EDLS", "wall");
  const returnTerminal = returned.airTerminals.find(
    (terminal) => terminal.use === "return",
  );
  return { project: returned, returnTerminal };
}

it("riconosce mandata e ripresa dal terminale, o dal plenum per i tubi senza bocchetta", () => {
  const { project, returnTerminal } = fixture();
  const supplyTerminal = project.airTerminals.find(
    (terminal) => terminal.use === "supply",
  )!;
  expect(ductUse(project, { terminalId: supplyTerminal.id })).toBe("supply");
  if (returnTerminal)
    expect(ductUse(project, { terminalId: returnTerminal.id })).toBe("return");
  // Tubo tracciato senza bocchetta: vale il lato del plenum.
  const plenum = {
    id: "plenum-test",
    use: "return" as const,
  };
  expect(
    ductUse(
      { ...project, plenums: [...project.plenums, plenum] } as never,
      { plenumId: plenum.id },
    ),
  ).toBe("return");
  // Senza nessun riferimento resta mandata.
  expect(ductUse(project, {})).toBe("supply");
});

it("colora la mandata in blu e la ripresa in ambra, anche nei flessibili", () => {
  const { project, returnTerminal } = fixture();
  const supplyTerminal = project.airTerminals.find(
    (terminal) => terminal.use === "supply",
  )!;
  const state = { collisions: false, selected: false } as const;
  expect(
    ductColor(project, { terminalId: supplyTerminal.id }, {
      ...state,
      flexible: true,
    }),
  ).toBe(SUPPLY_DUCT_COLOR);
  expect(
    ductColor(project, { terminalId: supplyTerminal.id }, {
      ...state,
      flexible: false,
    }),
  ).toBe(SUPPLY_RIGID_COLOR);
  if (returnTerminal) {
    expect(
      ductColor(project, { terminalId: returnTerminal.id }, {
        ...state,
        flexible: true,
      }),
    ).toBe(RETURN_DUCT_COLOR);
    expect(
      ductColor(project, { terminalId: returnTerminal.id }, {
        ...state,
        flexible: false,
      }),
    ).toBe(RETURN_RIGID_COLOR);
  }
});

it("la mandata è blu in ogni forma, anche per il flessibile nero di catalogo", () => {
  const { project } = fixture();
  const supplyTerminal = project.airTerminals.find(
    (terminal) => terminal.use === "supply",
  )!;
  for (const color of [SUPPLY_DUCT_COLOR, SUPPLY_RIGID_COLOR]) {
    const [r, g, b] = [1, 3, 5].map((index) =>
      Number.parseInt(color.slice(index, index + 2), 16),
    );
    expect(b).toBeGreaterThan(r + 40);
    expect(b).toBeGreaterThan(g + 20);
  }
  expect(
    ductColor(
      project,
      { terminalId: supplyTerminal.id, flexibleProductId: "ecoclima-etf10" },
      { collisions: false, selected: false, flexible: true },
    ),
  ).toBe(SUPPLY_DUCT_COLOR);
});

it("collisione e selezione restano più urgenti del colore di mandata", () => {
  const { project } = fixture();
  const supplyTerminal = project.airTerminals.find(
    (terminal) => terminal.use === "supply",
  )!;
  expect(
    ductColor(
      project,
      { terminalId: supplyTerminal.id },
      { collisions: true, selected: true, flexible: true },
    ),
  ).toBe(COLLIDING_DUCT_COLOR);
  expect(
    ductColor(
      project,
      { terminalId: supplyTerminal.id },
      { collisions: false, selected: true, flexible: true },
    ),
  ).toBe(SELECTED_DUCT_COLOR);
});
