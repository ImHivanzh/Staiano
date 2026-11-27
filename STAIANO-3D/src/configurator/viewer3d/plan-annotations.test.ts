import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { terminalAirflowBalance } from "@/domain/air-terminals/airflow-balance";
import { deviceCodes } from "@/services/export/device-codes";
import { planAnnotations } from "./plan-annotations";

function fixture(lengthMm = 6000) {
  const p = guidedProjectFixture();
  return addGuidedTerminal(
    placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 }),
    lengthMm,
  );
}

function annotations(project: ReturnType<typeof fixture>) {
  return planAnnotations(project, project.floors[0].id, deviceCodes(project));
}

it("riporta nel 3D quote dei muri, codici, stato e portate della pianta", () => {
  const project = fixture();
  const floorId = project.floors[0].id;
  const codes = deviceCodes(project);
  const items = planAnnotations(project, floorId, codes);
  const terminal = project.airTerminals[0];
  const machine = project.hvacSystems[0].indoorUnits[0];

  expect(items.filter((item) => item.kind === "wall")).toHaveLength(
    project.walls.filter((wall) => wall.floorId === floorId).length,
  );
  const placed = items.find((item) => item.id === terminal.id)!;
  expect(placed.at).toEqual([
    terminal.position.x,
    terminal.elevationM,
    terminal.position.y,
  ]);
  expect(placed.text).toContain(codes.get(terminal.id));
  const ducted = items.find((item) => item.id === machine.id)!;
  expect(ducted.lines).toHaveLength(4);
  expect(ducted.lines![0]).toMatch(/^Mandata: /);
  expect(ducted.lines![1]).toMatch(/^Da coprire: /);
});

// Regressione: la bocchetta più grande della portata della macchina non è un
// problema. Prima del 27/11/2026 ogni bocchetta di un progetto reale risultava
// «da aggiornare» perché l'eccesso di portata veniva trattato come avviso.
it("una bocchetta che copre la macchina non mostra il pallino «da aggiornare»", () => {
  const project = fixture();
  const system = project.hvacSystems[0];
  const balance = terminalAirflowBalance(project, system.id, "supply");

  expect(balance.remaining).toBe(0);
  expect(balance.excess).toBeGreaterThan(1);
  expect(annotations(project).filter((item) => item.alert)).toEqual([]);
});

it("un progetto senza portate mancanti non produce pallini", () => {
  // Bocchetta dimensionata sulla portata della macchina: copertura esatta.
  const project = fixture(4200);
  const balance = terminalAirflowBalance(
    project,
    project.hvacSystems[0].id,
    "supply",
  );

  expect(balance.remaining).toBe(0);
  expect(balance.excess).toBe(0);
  expect(annotations(project).filter((item) => item.alert)).toEqual([]);
});

it("segnala la bocchetta che non copre la portata della macchina", () => {
  // Macchina da 4,2 m di portata con una bocchetta da 3 m: qui il pallino serve.
  const project = fixture(3000);
  const terminal = project.airTerminals[0];
  const balance = terminalAirflowBalance(
    project,
    project.hvacSystems[0].id,
    "supply",
  );

  expect(balance.remaining).toBeGreaterThan(1);
  expect(
    annotations(project).find((item) => item.id === terminal.id)?.alert,
  ).toMatch(/^Mancano /);
});

it("non riporta apparecchi di un altro piano", () => {
  const project = fixture();
  expect(planAnnotations(project, "altro-piano", deviceCodes(project))).toEqual(
    [],
  );
});
