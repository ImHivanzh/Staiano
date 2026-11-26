import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { addPlenumOnMachine, addTerminalPlenum } from "./attached-plenums";
import { placeMachineOnPlan } from "./graphic-installation";
import { placedPlenumGeometry } from "./placement";

/** Macchina con plenum di mandata e due bocchette: due stacchi reali. */
function fixture() {
  let p = guidedProjectFixture();
  const system = p.hvacSystems[0];
  const room = p.rooms.find((r) => r.id === system.roomIds[0])!;
  p = placeMachineOnPlan(p, system.id, room.id, room.centroid);
  const unitId = p.hvacSystems[0].indoorUnits[0].id;
  p = addPlenumOnMachine(p, unitId);
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EBLS")!
    .variants.find((v) => v.id === "ecoclima-ebls-400x200")!;
  const operatingPointIndex = variant.operatingPoints.findIndex(
    (op) => op.quality === "valid" && (!op.use || op.use === "supply"),
  );
  for (let i = 0; i < 2; i++) {
    p = addOperatorTerminal(p, {
      familyCode: "EBLS",
      variantId: variant.id,
      operatingPointIndex,
      roomId: room.id,
      systemId: system.id,
      use: "supply",
      mounting: "ceiling",
      lengthMm: 400,
      position: {
        x: room.centroid.x + (i - 0.5) * 0.9,
        y: room.centroid.y + 1,
      },
    } as Parameters<typeof addOperatorTerminal>[1]);
    p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
  }
  const machine = p.plenums.find(
    (pl) => pl.use === "supply" && pl.systemId === system.id,
  )!;
  return { p, machineId: machine.id };
}

function withSides(
  p: ReturnType<typeof fixture>["p"],
  id: string,
  connectionPositions: ("left" | "right" | "front")[],
) {
  return {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === id ? { ...pl, connectionPositions } : pl,
    ),
  };
}

it("di default il plenum macchina tiene gli stacchi sulla faccia frontale", () => {
  const { p, machineId } = fixture();
  const plenum = p.plenums.find((pl) => pl.id === machineId)!;
  const ports = placedPlenumGeometry(p, plenum)!.ports;
  expect(ports).toHaveLength(2);
  expect(ports.map((port) => port.face ?? "front")).toEqual(["front", "front"]);
});

it("uno stacco a sinistra e uno a destra sullo stesso plenum macchina", () => {
  const { p, machineId } = fixture();
  const next = withSides(p, machineId, ["left", "right"]);
  const plenum = next.plenums.find((pl) => pl.id === machineId)!;
  const ports = placedPlenumGeometry(next, plenum)!.ports;
  expect(ports.map((port) => port.face)).toEqual(["left", "right"]);
  expect(ports[0].centerMm[0]).toBeCloseTo(-plenum.widthMm / 2);
  expect(ports[1].centerMm[0]).toBeCloseTo(plenum.widthMm / 2);
  // Il collare resta dentro la profondità del corpo.
  expect(ports[0].centerMm[2]).toBeGreaterThan(0);
  expect(ports[0].centerMm[2]).toBeLessThan(plenum.depthMm);
});
