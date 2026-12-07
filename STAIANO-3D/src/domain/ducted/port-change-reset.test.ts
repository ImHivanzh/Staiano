import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { placeMachineOnPlan } from "./graphic-installation";
import { addMachinePlenum } from "./placement";
import {
  addTerminalPlenum,
  syncAttachedPlenums,
} from "./attached-plenums";
import { generateDuctRoutes } from "./routes";
import { rotatePlenum180 } from "../geometry/rotate-device";

function fixture() {
  let p = guidedProjectFixture();
  p = { ...p, rooms: p.rooms.map((r) => ({ ...r, ceilingHeightM: 2.3 })) };
  const system = p.hvacSystems[0];
  p = placeMachineOnPlan(p, system.id, p.rooms[0].id, { x: 3, y: 3 });
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EBLS")!
    .variants.find((v) => v.id === "ecoclima-ebls-400x200")!;
  p = addOperatorTerminal(p, {
    familyCode: "EBLS",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "supply"),
    ),
    roomId: p.rooms[0].id,
    systemId: system.id,
    use: "supply",
    mounting: "ceiling",
    lengthMm: 400,
  } as Parameters<typeof addOperatorTerminal>[1]);
  p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
  const machine = p.hvacSystems[0].indoorUnits[0];
  p = addMachinePlenum(p, machine.id);
  p = generateDuctRoutes(p, system.id);
  return p;
}

it("cambiare gli stacchi del plenum macchina riporta i tubi al percorso automatico", () => {
  const built = fixture();
  const duct = built.ducts!.find((item) => item.terminalId)!;
  const manual = {
    ...built,
    ducts: built.ducts!.map((item) =>
      item.id === duct.id
        ? {
            ...item,
            routing: "manual" as const,
            waypoints: [{ x: 1.5, y: 2, elevationM: 2.5 }],
            decisionOrigin: "manual" as const,
          }
        : item,
    ),
  };
  const terminalId = manual.airTerminals.at(-1)!.id;
  const machine = manual.plenums.find(
    (plenum) =>
      plenum.use === "supply" &&
      plenum.attachmentId !== terminalId &&
      plenum.systemId === manual.hvacSystems[0].id,
  )!;
  const portCount = machine.portCount ?? 1;
  const changed = {
    ...manual,
    plenums: manual.plenums.map((plenum) =>
      plenum.id === machine.id
        ? {
            ...plenum,
            connectionPosition: "left" as const,
            connectionPositions: Array.from(
              { length: portCount },
              () => "left" as const,
            ),
          }
        : plenum,
    ),
  };
  const synced = syncAttachedPlenums(changed, manual);
  expect(synced.ducts!.find((item) => item.id === duct.id)!.waypoints).toEqual(
    [],
  );
  expect(synced.ducts!.find((item) => item.id === duct.id)!.routing).toBe(
    "orthogonal",
  );
});

it("girare di 180 gli stacchi riporta al percorso automatico il tubo manuale", () => {
  const built = fixture();
  const plenum = built.plenums.find(
    (item) =>
      item.attachmentId &&
      built.airTerminals.some((t) => t.id === item.attachmentId),
  )!;
  const duct = built.ducts!.find((item) => item.plenumId === plenum.id)!;
  const manual = {
    ...built,
    ducts: built.ducts!.map((item) =>
      item.id === duct.id
        ? {
            ...item,
            routing: "manual" as const,
            waypoints: [{ x: 1.5, y: 2, elevationM: 2.5 }],
            decisionOrigin: "manual" as const,
          }
        : item,
    ),
  };
  const turned = rotatePlenum180(manual, plenum.id);
  const after = turned.ducts!.find((item) => item.id === duct.id)!;
  expect(after.routing).toBe("orthogonal");
  expect(after.waypoints).toEqual([]);
});

it("una modifica che non tocca gli stacchi lascia il percorso manuale", () => {
  const built = fixture();
  const duct = built.ducts!.find((item) => item.terminalId)!;
  const manual = {
    ...built,
    name: "Progetto rinominato",
    ducts: built.ducts!.map((item) =>
      item.id === duct.id
        ? {
            ...item,
            routing: "manual" as const,
            waypoints: [{ x: 1.5, y: 2, elevationM: 2.5 }],
            decisionOrigin: "manual" as const,
          }
        : item,
    ),
  };
  const synced = syncAttachedPlenums({ ...manual, name: "Altro nome" }, manual);
  expect(
    synced.ducts!.find((item) => item.id === duct.id)!.waypoints,
  ).toHaveLength(1);
});

