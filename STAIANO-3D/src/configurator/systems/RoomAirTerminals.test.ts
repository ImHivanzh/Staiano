import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { pdfQaFixture } from "../../../scripts/verification/pdf-fixture";
import { threeRoomTerminalFixture } from "../../../tests/guided-fixture";
import { ductedRoomAllocation } from "@/domain/ducted/apply";
import { ductedMaximumAirflow } from "@/domain/ducted/machine";
import { sizeAirTerminal } from "@/domain/air-terminals/size";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { formatNumber } from "@/utils/format";
import { RoomAirTerminals } from "./RoomAirTerminals";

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
  const solution = sizeAirTerminal(
    allocation.airflowM3h,
    room.supplyPoints,
    family,
    "supply",
  ).find(
    (item) =>
      item.variant.id === terminal.productId &&
      item.variant.operatingPoints.indexOf(item.operatingPoint) ===
        terminal.operatingPointIndex,
  )!;
  const expected =
    allocation.airflowM3h / solution.operatingPoint.airflowPerMeterM3h!;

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
});

it("dimensiona la ripresa sul totale macchina, non sulla quota della stanza", () => {
  const base = threeRoomTerminalFixture();
  const system = base.hvacSystems[0];
  const room = base.rooms.find((item) => item.id === system.roomIds[0])!;
  const flow = ductedMaximumAirflow(system)!;
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === "EDLS",
  )!;
  const solution = sizeAirTerminal(
    flow,
    room.returnPoints,
    family,
    "return",
  )[0]!;
  const project = addOperatorTerminal(base, {
    roomId: room.id,
    systemId: system.id,
    familyCode: "EDLS",
    variantId: solution.variant.id,
    operatingPointIndex: solution.variant.operatingPoints.indexOf(
      solution.operatingPoint,
    ),
    use: "return",
    mounting: "ceiling",
    lengthMm: 1000,
  });
  // La ripresa installata non copre la macchina: il calcolo deve usare il
  // totale macchina, non la quota del singolo ambiente.
  project.airTerminals.at(-1)!.availableAirflowM3h = 0;
  const expected = flow / solution.operatingPoint.airflowPerMeterM3h!;

  const html = renderToStaticMarkup(
    createElement(RoomAirTerminals, {
      project,
      room,
      point: room.centroid,
      existingTerminalId: project.airTerminals.at(-1)!.id,
      initialUse: "return",
      onPlaced: () => {},
      systemId: system.id,
    }),
  );
  expect(html).toContain("per la ripresa della macchina");
  expect(html).toContain(formatNumber(expected, 3));
});
