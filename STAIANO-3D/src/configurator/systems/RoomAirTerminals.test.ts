import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { pdfQaFixture } from "../../../scripts/verification/pdf-fixture";
import {
  guidedTerminalPoint,
  threeRoomTerminalFixture,
} from "../../../tests/guided-fixture";
import { ductedRoomAllocation } from "@/domain/ducted/apply";
import { ductedMaximumAirflow } from "@/domain/ducted/machine";
import { sizeAirTerminal } from "@/domain/air-terminals/size";
import { terminalSizingFlow } from "@/domain/air-terminals/airflow-balance";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { installationRoom } from "@/domain/installations";
import { formatNumber } from "@/utils/format";
import { RoomAirTerminals } from "./RoomAirTerminals";
import {
  defaultTerminalNoise,
  preferredTerminalSolution,
  terminalNoiseLevels,
} from "./TerminalSizeChoices";

it("mostra i metri lineari necessari per la stanza con il modello scelto", () => {
  const project = pdfQaFixture();
  const terminal = project.airTerminals.find(
    (item) => item.family === "EDLS" && item.use === "supply",
  )!;
  const room = project.rooms.find((item) => item.id === terminal.roomId)!;
  const allocation = ductedRoomAllocation(
    project,
    room.id,
    undefined,
    terminal.systemId!,
  )!;
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === terminal.family,
  )!;
  // MINOR 8: attesi indipendenti dall'helper, calcolati a mano dai dati
  // fixture — allocazione stanza, punti dichiarati e available da catalogo
  // (operating point × larghezza) dei piazzati escluso il terminale in modifica.
  const catalogAvailable = (
    item: (typeof project.airTerminals)[number],
  ): number => {
    const itemFamily = airTerminalCatalog.families.find(
      (entry) => entry.familyCode === item.family,
    )!;
    const variant = itemFamily.variants.find(
      (entry) => entry.id === item.productId,
    )!;
    const op = variant.operatingPoints[item.operatingPointIndex!]!;
    return itemFamily.isLinearPerMeter
      ? (op.airflowPerMeterM3h ?? 0) * (item.widthMm / 1000)
      : op.airflowM3h;
  };
  const roomView = installationRoom(
    project,
    room,
    allocation.system.installationId,
  );
  const declaredPoints = roomView.supplyPoints;
  const others = project.airTerminals.filter(
    (item) =>
      item.systemId === terminal.systemId &&
      item.use === "supply" &&
      item.roomId === room.id &&
      item.id !== terminal.id,
  );
  const placedPoints = new Set(
    others.map((item) =>
      item.commercialOptions?.linearRunId
        ? `run:${item.commercialOptions.linearRunId}`
        : item.pointIndex != null
          ? `point:${item.use}:${item.roomId}:${item.pointIndex}`
          : item.id,
    ),
  ).size;
  const sizingPoints = Math.max(1, declaredPoints - placedPoints);
  const remaining = Math.max(
    0,
    allocation.airflowM3h -
      others.reduce((sum, item) => sum + catalogAvailable(item), 0),
  );
  const totalPoints = placedPoints + sizingPoints;
  const ctx = terminalSizingFlow({
    project,
    systemId: terminal.systemId!,
    use: "supply",
    roomId: room.id,
    totalAirflowM3h: allocation.airflowM3h,
    currentTerminalId: terminal.id,
  });
  expect(ctx.plannedPoints).toBe(declaredPoints);
  expect(ctx.placedPoints).toBe(placedPoints);
  expect(ctx.remainingAirflowM3h).toBeCloseTo(remaining);
  expect(ctx.sizingPoints).toBe(sizingPoints);
  expect(ctx.totalPoints).toBe(totalPoints);
  const sized = sizeAirTerminal(
    remaining > 0 ? remaining : null,
    sizingPoints,
    family,
    "supply",
  );
  const solution =
    sized.find(
      (item) =>
        item.variant.id === terminal.productId &&
        item.variant.operatingPoints.indexOf(item.operatingPoint) ===
          terminal.operatingPointIndex,
    ) ??
    preferredTerminalSolution(
      sized,
      defaultTerminalNoise(terminalNoiseLevels(sized), family.familyCode),
    ) ??
    sized[0]!;
  const perPoint = remaining / sizingPoints;
  const expected =
    (perPoint * totalPoints) /
    solution.operatingPoint.airflowPerMeterM3h!;

  const html = renderToStaticMarkup(
    createElement(RoomAirTerminals, {
      project,
      room,
      point: room.centroid,
      existingTerminalId: terminal.id,
      initialUse: "supply",
      onPlaced: () => {},
      systemId: terminal.systemId,
    }),
  );
  expect(html).toContain("stessa larghezza feritoia e stesso modello");
  expect(html).toContain("servirebbero");
  expect(html).toContain(formatNumber(expected, 3));
  expect(html).toContain(
    `${formatNumber(perPoint / solution.operatingPoint.airflowPerMeterM3h!, 3)} m per punto`,
  );
  expect(html).toContain(formatNumber(perPoint, 0));
  expect(html).toContain("Portata / punto");
  // MAJOR 1: carico/nota sui punti dichiarati della stanza (2), non sui totali.
  expect(html).toContain(
    formatNumber(
      room.designLoadW / 1000 / Math.max(1, declaredPoints),
      2,
    ),
  );
  expect(html).toContain(`su ${declaredPoints} punti`);
});

it("dimensiona la ripresa sul totale macchina, non sulla quota della stanza", () => {
  const base = threeRoomTerminalFixture();
  const system = base.hvacSystems[0];
  const room = base.rooms.find((item) => item.id === system.roomIds[0])!;
  const flow = ductedMaximumAirflow(system)!;
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === "EDLS",
  )!;
  const placement = sizeAirTerminal(
    flow,
    room.returnPoints,
    family,
    "return",
  )[0]!;
  const project = addOperatorTerminal(base, {
    roomId: room.id,
    systemId: system.id,
    familyCode: "EDLS",
    variantId: placement.variant.id,
    operatingPointIndex: placement.variant.operatingPoints.indexOf(
      placement.operatingPoint,
    ),
    use: "return",
    mounting: "ceiling",
    lengthMm: 1000,
  });
  // La ripresa installata non copre la macchina: il calcolo deve usare il
  // totale macchina, non la quota del singolo ambiente.
  project.airTerminals.at(-1)!.availableAirflowM3h = 0;
  const terminal = project.airTerminals.at(-1)!;
  // MINOR 8: attesi indipendenti, a mano dai dati fixture — flusso macchina,
  // somma dei returnPoints dichiarati delle 3 stanze e nessun altro piazzato
  // escluso il terminale in modifica (la sua available è azzerata sopra).
  const plannedPoints = system.roomIds.reduce((sum, roomId) => {
    const systemRoom = project.rooms.find((item) => item.id === roomId)!;
    return (
      sum +
      installationRoom(project, systemRoom, system.installationId)
        .returnPoints
    );
  }, 0);
  const others = project.airTerminals.filter(
    (item) =>
      item.systemId === system.id &&
      item.use === "return" &&
      item.id !== terminal.id,
  );
  const placedPoints = others.length;
  const sizingPoints = Math.max(1, plannedPoints - placedPoints);
  const remaining = Math.max(
    0,
    flow -
      others.reduce((sum, item) => sum + item.availableAirflowM3h, 0),
  );
  const totalPoints = placedPoints + sizingPoints;
  const ctx = terminalSizingFlow({
    project,
    systemId: system.id,
    use: "return",
    roomId: room.id,
    totalAirflowM3h: flow,
    currentTerminalId: terminal.id,
  });
  expect(ctx.plannedPoints).toBe(plannedPoints);
  expect(ctx.placedPoints).toBe(placedPoints);
  expect(ctx.remainingAirflowM3h).toBeCloseTo(remaining);
  expect(ctx.sizingPoints).toBe(sizingPoints);
  expect(ctx.totalPoints).toBe(totalPoints);
  const sized = sizeAirTerminal(
    remaining > 0 ? remaining : null,
    sizingPoints,
    family,
    "return",
  );
  const solution =
    sized.find(
      (item) =>
        item.variant.id === terminal.productId &&
        item.variant.operatingPoints.indexOf(item.operatingPoint) ===
          terminal.operatingPointIndex,
    ) ??
    preferredTerminalSolution(
      sized,
      defaultTerminalNoise(terminalNoiseLevels(sized), family.familyCode),
    ) ??
    sized[0]!;
  const perPoint = remaining / sizingPoints;
  const expected =
    (perPoint * totalPoints) /
    solution.operatingPoint.airflowPerMeterM3h!;

  const html = renderToStaticMarkup(
    createElement(RoomAirTerminals, {
      project,
      room,
      point: room.centroid,
      existingTerminalId: terminal.id,
      initialUse: "return",
      onPlaced: () => {},
      systemId: system.id,
    }),
  );
  expect(html).toContain("per la ripresa della macchina");
  expect(html).toContain(formatNumber(expected, 3));
  expect(html).toContain(
    `${formatNumber(perPoint / solution.operatingPoint.airflowPerMeterM3h!, 3)} m per punto`,
  );
  expect(html).toContain(formatNumber(perPoint, 0));
  expect(html).toContain("Portata / punto");
  // MAJOR 1: in return totalPoints è machine-wide (3), ma carico e nota
  // "su N punti" seguono i punti dichiarati della stanza (1 per questa).
  const declaredPoints = installationRoom(
    project,
    room,
    system.installationId,
  ).returnPoints;
  expect(totalPoints).toBe(3);
  expect(declaredPoints).toBe(1);
  expect(html).toContain(
    formatNumber(
      room.designLoadW / 1000 / Math.max(1, declaredPoints),
      2,
    ),
  );
  expect(html).toContain(`su ${declaredPoints} punto`);
  expect(html).not.toContain(`su ${totalPoints} punti`);
});

it("mandata già coperta dalle altre bocchette: nota dedicata invece del fallback generico", () => {
  const base = threeRoomTerminalFixture();
  const system = base.hvacSystems[0];
  const room = base.rooms[1];
  const placed = addOperatorTerminal(base, {
    ...guidedTerminalPoint(),
    roomId: room.id,
    systemId: system.id,
    use: "supply",
    mounting: "ceiling",
    lengthMm: 500,
  });
  const current = placed.airTerminals.at(-1)!;
  // Un'altra bocchetta copre già da sola la quota mandata della stanza:
  // in modifica il terminale corrente è escluso e il residuo resta 0.
  const project = {
    ...placed,
    airTerminals: [
      ...placed.airTerminals,
      { ...current, id: "covering-terminal", availableAirflowM3h: 99999 },
    ],
  };
  const html = renderToStaticMarkup(
    createElement(RoomAirTerminals, {
      project,
      room,
      point: room.centroid,
      existingTerminalId: current.id,
      initialUse: "supply",
      onPlaced: () => {},
      systemId: system.id,
    }),
  );
  expect(html).toContain(
    "Mandata di questo ambiente già coperta dalle altre bocchette.",
  );
  expect(html).not.toContain(
    "Collega la bocchetta a una macchina per calcolare la misura consigliata",
  );
});

it("ripresa oltre 100 punti pianificati: niente crash e metri col divisore reale", () => {
  const raised = threeRoomTerminalFixture();
  // Somma macchina 60 + 60 + 1 = 121 punti di ripresa pianificati.
  const base = {
    ...raised,
    rooms: raised.rooms.map((item, index) => ({
      ...item,
      returnPoints: [60, 60, 1][index]!,
    })),
  };
  const system = base.hvacSystems[0];
  const room = base.rooms.find((item) => item.id === system.roomIds[0])!;
  const flow = ductedMaximumAirflow(system)!;
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === "EDLS",
  )!;
  const placement = sizeAirTerminal(flow, 1, family, "return")[0]!;
  const project = addOperatorTerminal(base, {
    roomId: room.id,
    systemId: system.id,
    familyCode: "EDLS",
    variantId: placement.variant.id,
    operatingPointIndex: placement.variant.operatingPoints.indexOf(
      placement.operatingPoint,
    ),
    use: "return",
    mounting: "ceiling",
    lengthMm: 1000,
  });
  project.airTerminals.at(-1)!.availableAirflowM3h = 0;
  const terminal = project.airTerminals.at(-1)!;
  // Attesi a mano: planned somma i returnPoints dichiarati, nessun altro
  // piazzato escluso il terminale in modifica (available azzerata sopra).
  const plannedPoints = system.roomIds.reduce((sum, roomId) => {
    const systemRoom = project.rooms.find((item) => item.id === roomId)!;
    return (
      sum +
      installationRoom(project, systemRoom, system.installationId)
        .returnPoints
    );
  }, 0);
  expect(plannedPoints).toBe(121);
  const others = project.airTerminals.filter(
    (item) =>
      item.systemId === system.id &&
      item.use === "return" &&
      item.id !== terminal.id,
  );
  const placedPoints = others.length;
  const sizingPoints = Math.max(1, plannedPoints - placedPoints);
  const remaining = Math.max(
    0,
    flow -
      others.reduce((sum, item) => sum + item.availableAirflowM3h, 0),
  );
  const totalPoints = placedPoints + sizingPoints;
  const ctx = terminalSizingFlow({
    project,
    systemId: system.id,
    use: "return",
    roomId: room.id,
    totalAirflowM3h: flow,
    currentTerminalId: terminal.id,
  });
  expect(ctx).toMatchObject({
    plannedPoints,
    placedPoints,
    sizingPoints,
    totalPoints,
  });
  expect(ctx.remainingAirflowM3h).toBeCloseTo(remaining);
  // Il clamp a 100 resta solo per sizeAirTerminal (taglia consigliata).
  const sized = sizeAirTerminal(
    remaining > 0 ? remaining : null,
    Math.min(100, sizingPoints),
    family,
    "return",
  );
  const solution =
    sized.find(
      (item) =>
        item.variant.id === terminal.productId &&
        item.variant.operatingPoints.indexOf(item.operatingPoint) ===
          terminal.operatingPointIndex,
    ) ??
    preferredTerminalSolution(
      sized,
      defaultTerminalNoise(terminalNoiseLevels(sized), family.familyCode),
    ) ??
    sized[0]!;
  const perMeter = solution.operatingPoint.airflowPerMeterM3h!;
  const expected =
    ((remaining / sizingPoints) * totalPoints) / perMeter;
  const expectedPerPoint = remaining / sizingPoints / perMeter;
  const buggyExpected =
    ((remaining / 100) * totalPoints) / perMeter;
  const buggyPerPoint = remaining / 100 / perMeter;

  const html = renderToStaticMarkup(
    createElement(RoomAirTerminals, {
      project,
      room,
      point: room.centroid,
      existingTerminalId: terminal.id,
      initialUse: "return",
      onPlaced: () => {},
      systemId: system.id,
    }),
  );
  expect(html).toContain("per la ripresa della macchina");
  expect(html).toContain("servirebbero");
  expect(html).toContain(formatNumber(expected, 3));
  expect(html).toContain(
    `${formatNumber(expectedPerPoint, 3)} m per punto`,
  );
  expect(html).not.toContain(formatNumber(buggyExpected, 3));
  expect(html).not.toContain(
    `${formatNumber(buggyPerPoint, 3)} m per punto`,
  );
  // La taglia resta dimensionata col clamp: portata/punto su 100.
  expect(html).toContain(formatNumber(remaining / 100, 0));
});
