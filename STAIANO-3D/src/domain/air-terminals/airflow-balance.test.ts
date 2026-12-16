import { expect, it } from "vitest";
import {
  threeRoomTerminalFixture,
  addGuidedTerminal,
  guidedTerminalPoint,
} from "../../../tests/guided-fixture";
import { terminalAirflowBalance, terminalSizingFlow } from "./airflow-balance";
import { ductedRoomAllocation } from "../ducted/apply";
import { ductedMaximumAirflow } from "../ducted/machine";
import { sizeAirTerminal } from "./size";
import { terminalPointStacchi } from "./commercial-bom";
import { addOperatorTerminal } from "./operator";
import { airTerminalCatalog } from "../catalogs/air-terminals";
import type { Project } from "@/schemas/project";

function place(
  project: Project,
  roomId: string,
  use: "supply" | "return",
) {
  const systemId = project.hvacSystems[0].id;
  if (use === "supply") {
    return addOperatorTerminal(project, {
      ...guidedTerminalPoint(),
      roomId,
      systemId,
      use,
      mounting: "ceiling",
      lengthMm: 500,
    });
  }
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === "EDLS",
  )!;
  const solution = sizeAirTerminal(1000, 1, family, "return")[0]!;
  return addOperatorTerminal(project, {
    roomId,
    systemId,
    familyCode: "EDLS",
    variantId: solution.variant.id,
    operatingPointIndex: solution.variant.operatingPoints.indexOf(
      solution.operatingPoint,
    ),
    use,
    mounting: "ceiling",
    lengthMm: 500,
  });
}

it("keeps supply per room, centralized return and separate machines independent", () => {
  const project = addGuidedTerminal(threeRoomTerminalFixture(), 6000);
  const systemId = project.hvacSystems[0].id;
  const ownTerminal = project.airTerminals[0];
  project.hvacSystems.push({
    ...structuredClone(project.hvacSystems[0]),
    id: "other-machine",
  });
  project.airTerminals.push({
    ...ownTerminal,
    id: "other-terminal",
    systemId: "other-machine",
  });
  const room = terminalAirflowBalance(
    project,
    systemId,
    "supply",
    project.rooms[0].id,
  );
  expect(room.remaining).toBe(0);
  expect(room.excess).toBeGreaterThan(0);
  const emptyRoom = terminalAirflowBalance(
    project,
    systemId,
    "supply",
    project.rooms[1].id,
  );
  expect(emptyRoom.remaining).toBe(emptyRoom.required);
  expect(emptyRoom.installed).toBe(0);
  const total = terminalAirflowBalance(project, systemId, "supply");
  expect(total.remaining).toBeCloseTo(0);
  const returned = terminalAirflowBalance(
    project,
    systemId,
    "return",
    project.rooms[1].id,
  );
  expect(returned.required).toBe(total.required);
  expect(returned.installed).toBe(0);
  expect(
    terminalAirflowBalance(project, "other-machine", "supply").installed,
  ).toBe(ownTerminal.availableAirflowM3h);
  project.airTerminals.push({
    ...ownTerminal,
    id: "return-grille",
    use: "return",
    roomId: project.rooms[0].id,
  });
  expect(
    terminalAirflowBalance(project, systemId, "return", project.rooms[1].id)
      .installed,
  ).toBe(ownTerminal.availableAirflowM3h);
});

it("supply su stanza a 2 punti: prima posa dimezza il divisore e scala il residuo", () => {
  const base = threeRoomTerminalFixture();
  const systemId = base.hvacSystems[0].id;
  const room = base.rooms[1];
  const allocation = ductedRoomAllocation(base, room.id, undefined, systemId)!;
  const before = terminalSizingFlow({
    project: base,
    systemId,
    use: "supply",
    roomId: room.id,
    totalAirflowM3h: allocation.airflowM3h,
  });
  expect(before).toMatchObject({
    plannedPoints: 2,
    placedPoints: 0,
    sizingPoints: 2,
    totalPoints: 2,
  });
  expect(before.remainingAirflowM3h).toBeCloseTo(allocation.airflowM3h);

  const placed = place(base, room.id, "supply");
  const first = placed.airTerminals.at(-1)!;
  const after = terminalSizingFlow({
    project: placed,
    systemId,
    use: "supply",
    roomId: room.id,
    totalAirflowM3h: allocation.airflowM3h,
  });
  expect(after).toMatchObject({
    plannedPoints: 2,
    placedPoints: 1,
    sizingPoints: 1,
    totalPoints: 2,
  });
  expect(after.remainingAirflowM3h).toBeCloseTo(
    Math.max(0, allocation.airflowM3h - first.availableAirflowM3h),
  );
});

it("supply oltre piano: sizingPoints resta 1 e il residuo scala entrambe le pose", () => {
  const base = threeRoomTerminalFixture();
  const systemId = base.hvacSystems[0].id;
  const room = base.rooms[0];
  const allocation = ductedRoomAllocation(base, room.id, undefined, systemId)!;
  const once = place(base, room.id, "supply");
  const twice = place(once, room.id, "supply");
  const installed = twice.airTerminals
    .filter((item) => item.use === "supply" && item.roomId === room.id)
    .reduce((sum, item) => sum + item.availableAirflowM3h, 0);
  const ctx = terminalSizingFlow({
    project: twice,
    systemId,
    use: "supply",
    roomId: room.id,
    totalAirflowM3h: allocation.airflowM3h,
  });
  expect(ctx).toMatchObject({ plannedPoints: 1, placedPoints: 2, sizingPoints: 1 });
  expect(ctx.remainingAirflowM3h).toBeCloseTo(
    Math.max(0, allocation.airflowM3h - installed),
  );
});

it("return multi-stanza: planned somma le stanze della macchina, placed conta le altre stanze", () => {
  const base = threeRoomTerminalFixture();
  const system = base.hvacSystems[0];
  const roomA = base.rooms[0];
  const roomB = base.rooms[1];
  const flow = ductedMaximumAirflow(system)!;
  const placed = place(base, roomA.id, "return");
  const first = placed.airTerminals.at(-1)!;
  const ctx = terminalSizingFlow({
    project: placed,
    systemId: system.id,
    use: "return",
    roomId: roomB.id,
    totalAirflowM3h: flow,
  });
  expect(ctx).toMatchObject({
    plannedPoints: 3,
    placedPoints: 1,
    sizingPoints: 2,
    totalPoints: 3,
  });
  expect(ctx.remainingAirflowM3h).toBeCloseTo(flow - first.availableAirflowM3h);

  // MINOR 5: una stanza esclusa dal condizionamento non conta punti di
  // ripresa fantasma, né come planned né come piazzati.
  const roomC = base.rooms[2];
  const excluded: Project = {
    ...placed,
    rooms: placed.rooms.map((room) =>
      room.id === roomC.id
        ? { ...room, conditioningExclusion: { reason: "Locale tecnico" } }
        : room,
    ),
    airTerminals: [
      ...placed.airTerminals,
      { ...first, id: "excluded-return-clone", roomId: roomC.id },
    ],
  };
  const excludedCtx = terminalSizingFlow({
    project: excluded,
    systemId: system.id,
    use: "return",
    roomId: roomB.id,
    totalAirflowM3h: flow,
  });
  expect(excludedCtx).toMatchObject({
    plannedPoints: 2,
    placedPoints: 1,
    sizingPoints: 1,
    totalPoints: 2,
  });
  expect(excludedCtx.remainingAirflowM3h).toBeCloseTo(
    flow - first.availableAirflowM3h,
  );

  // Caso limite: la stanza corrente è mantenuta nello scope anche se
  // esclusa — planned la include e i suoi piazzati contano nel residuo.
  const currentExcludedCtx = terminalSizingFlow({
    project: excluded,
    systemId: system.id,
    use: "return",
    roomId: roomC.id,
    totalAirflowM3h: flow,
  });
  expect(currentExcludedCtx).toMatchObject({
    plannedPoints: 3,
    placedPoints: 2,
    sizingPoints: 1,
    totalPoints: 3,
  });
  expect(currentExcludedCtx.remainingAirflowM3h).toBeCloseTo(
    flow - 2 * first.availableAirflowM3h,
  );
});

it("run composta: più moduli con lo stesso linearRunId contano un punto solo", () => {
  const base = threeRoomTerminalFixture();
  const systemId = base.hvacSystems[0].id;
  const room = base.rooms[1];
  const allocation = ductedRoomAllocation(base, room.id, undefined, systemId)!;
  const placed = place(base, room.id, "supply");
  const original = placed.airTerminals.at(-1)!;
  const withRun: Project = {
    ...placed,
    airTerminals: [
      ...placed.airTerminals.map((item) =>
        item.id === original.id
          ? {
              ...item,
              commercialOptions: {
                fixingBridges: true,
                continuityKit: true,
                linearRunId: "run-test-1",
              },
            }
          : item,
      ),
      {
        ...original,
        id: "run-test-clone",
        commercialOptions: {
          fixingBridges: true,
          continuityKit: true,
          linearRunId: "run-test-1",
        },
      },
    ],
  };
  const ctx = terminalSizingFlow({
    project: withRun,
    systemId,
    use: "supply",
    roomId: room.id,
    totalAirflowM3h: allocation.airflowM3h,
  });
  expect(ctx.placedPoints).toBe(1);
  expect(ctx.sizingPoints).toBe(1);

  // MINOR 6: in modifica, un membro del run esclude l'intero run — punti e
  // portata installata di entrambi i moduli.
  const editing = terminalSizingFlow({
    project: withRun,
    systemId,
    use: "supply",
    roomId: room.id,
    totalAirflowM3h: allocation.airflowM3h,
    currentTerminalId: original.id,
  });
  expect(editing).toMatchObject({
    plannedPoints: 2,
    placedPoints: 0,
    sizingPoints: 2,
    totalPoints: 2,
  });
  expect(editing.remainingAirflowM3h).toBeCloseTo(allocation.airflowM3h);
});

it("modifica: currentTerminalId esclude il suo run da placed e dal residuo", () => {
  const base = threeRoomTerminalFixture();
  const systemId = base.hvacSystems[0].id;
  const room = base.rooms[1];
  const allocation = ductedRoomAllocation(base, room.id, undefined, systemId)!;
  const placed = place(base, room.id, "supply");
  const first = placed.airTerminals.at(-1)!;
  const ctx = terminalSizingFlow({
    project: placed,
    systemId,
    use: "supply",
    roomId: room.id,
    totalAirflowM3h: allocation.airflowM3h,
    currentTerminalId: first.id,
  });
  expect(ctx).toMatchObject({
    plannedPoints: 2,
    placedPoints: 0,
    sizingPoints: 2,
    totalPoints: 2,
  });
  expect(ctx.remainingAirflowM3h).toBeCloseTo(allocation.airflowM3h);
});

it("pointIndex calculated: la chiave distingue stanza/use, le unità sullo stesso punto contano 1", () => {
  const base = threeRoomTerminalFixture();
  const systemId = base.hvacSystems[0].id;
  const [roomA, roomB] = base.rooms;
  const placedProject = place(base, roomB.id, "supply");
  const template = placedProject.airTerminals.at(-1)!;
  const synth = (
    id: string,
    roomId: string,
    use: "supply" | "return",
    pointIndex: number,
  ): Project["airTerminals"][number] => ({
    ...template,
    id,
    roomId,
    use,
    pointIndex,
    systemId,
    decisionOrigin: "calculated",
    commercialOptions: { fixingBridges: true, continuityKit: true },
  });
  const synthetic: Project = {
    ...placedProject,
    airTerminals: [
      synth("calc-a1", roomB.id, "return", 0),
      // Seconda unità sullo stesso punto (stessa stanza/use/pointIndex): 1 punto.
      synth("calc-a2", roomB.id, "return", 0),
      // Stesso pointIndex in un'altra stanza della macchina: punto distinto.
      synth("calc-b1", roomA.id, "return", 0),
      synth("calc-s1", roomB.id, "supply", 0),
      synth("calc-s2", roomA.id, "supply", 0),
    ],
  };
  const flow = ductedMaximumAirflow(base.hvacSystems[0])!;
  const returned = terminalSizingFlow({
    project: synthetic,
    systemId,
    use: "return",
    roomId: roomB.id,
    totalAirflowM3h: flow,
  });
  expect(returned).toMatchObject({
    plannedPoints: 3,
    placedPoints: 2,
    sizingPoints: 1,
    totalPoints: 3,
  });
  // Le tre unità return contano tutte nella portata installata.
  expect(returned.remainingAirflowM3h).toBeCloseTo(
    flow - 3 * template.availableAirflowM3h,
  );
  const allocationB = ductedRoomAllocation(base, roomB.id, undefined, systemId)!;
  const supplyB = terminalSizingFlow({
    project: synthetic,
    systemId,
    use: "supply",
    roomId: roomB.id,
    totalAirflowM3h: allocationB.airflowM3h,
  });
  // Lo supply in roomA (altro punto, stesso indice) non entra nello scope di roomB.
  expect(supplyB).toMatchObject({
    plannedPoints: 2,
    placedPoints: 1,
    sizingPoints: 1,
    totalPoints: 2,
  });
  expect(supplyB.remainingAirflowM3h).toBeCloseTo(
    allocationB.airflowM3h - template.availableAirflowM3h,
  );
});

// MAJOR 3: addOperatorTerminal NON chiama refreshDuctedBindings (lo applicano
// store/format a monte); gli assert pinnano il requiredAirflowM3h appena
// scritto alla seconda posa. Dopo un refresh il valore verrebbe comunque
// riscritto in proporzione alla capacità dei pezzi operator (refresh.ts).
it("required salvato alla seconda posa supply: allocation − available della prima, divisore 1", () => {
  const base = threeRoomTerminalFixture();
  const systemId = base.hvacSystems[0].id;
  const room = base.rooms[1]; // 2 supplyPoints dichiarati
  const allocation = ductedRoomAllocation(base, room.id, undefined, systemId)!;
  const firstPlaced = place(base, room.id, "supply");
  const first = firstPlaced.airTerminals.at(-1)!;
  const secondPlaced = place(firstPlaced, room.id, "supply");
  const second = secondPlaced.airTerminals.at(-1)!;
  expect(second.requiredAirflowM3h).toBeCloseTo(
    Math.max(0, allocation.airflowM3h - first.availableAirflowM3h) / 1,
  );
});

it("required salvato alla seconda posa return multi-stanza: (flow − available della prima) / 2", () => {
  const base = threeRoomTerminalFixture();
  const system = base.hvacSystems[0];
  const flow = ductedMaximumAirflow(system)!;
  const firstPlaced = place(base, base.rooms[0].id, "return");
  const first = firstPlaced.airTerminals.at(-1)!;
  const secondPlaced = place(firstPlaced, base.rooms[1].id, "return");
  const second = secondPlaced.airTerminals.at(-1)!;
  // 3 stanze × 1 ripresa dichiarata, una già piazzata: restano 2 punti.
  expect(second.requiredAirflowM3h).toBeCloseTo(
    Math.max(0, flow - first.availableAirflowM3h) / 2,
  );
});

it("punti in pianta non ancora configurati dividono la portata", () => {
  const project = threeRoomTerminalFixture();
  const system = project.hvacSystems[0];
  const roomId = project.rooms[0].id;
  const draft = {
    installationId: system.installationId!,
    roomId,
    floorId: project.rooms[0].floorId,
    position: { x: 1, y: 1 },
    kind: "terminal" as const,
    use: "supply" as const,
  };
  project.ductedDrafts = [
    { ...draft, id: "d1" },
    { ...draft, id: "d2" },
    { ...draft, id: "d3" },
  ];
  const flow = terminalSizingFlow({
    project,
    systemId: system.id,
    use: "supply",
    roomId,
    totalAirflowM3h: 900,
  });
  expect(flow.sizingPoints).toBe(3);
});

it("stacchi per punto: numero e diametro dalla scheda plenum", () => {
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === "EDLS",
  )!;
  const solution = sizeAirTerminal(300, 1, family, "supply")[0]!;
  expect(terminalPointStacchi("EDLS", solution)?.label).toMatch(
    /^\d+ stacch[io] Ø [\d/]+ mm$/,
  );
});
