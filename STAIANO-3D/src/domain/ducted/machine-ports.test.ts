import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { projectSchema } from "@/schemas/project";
import {
  addPlenumOnMachine,
  addTerminalPlenum,
  connectPlenum,
} from "./attached-plenums";
import { placeMachineOnPlan } from "./graphic-installation";
import { ductRoute } from "./routes";

it("più bocchette sulla stessa macchina: il plenum macchina ha uno stacco per ramo e ogni tubo parte dal suo", () => {
  let p = guidedProjectFixture();
  const system = p.hvacSystems[0];
  const room = p.rooms.find((r) => r.id === system.roomIds[0])!;
  p = placeMachineOnPlan(p, system.id, room.id, room.centroid);
  const unitId = p.hvacSystems[0].indoorUnits[0].id;
  p = addPlenumOnMachine(p, unitId);
  p = connectPlenum(p, p.plenums[0].id, unitId);
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EBLS")!
    .variants.find((v) => v.id === "ecoclima-ebls-400x200")!;
  const operatingPointIndex = variant.operatingPoints.findIndex(
    (op) => op.quality === "valid" && (!op.use || op.use === "supply"),
  );
  for (let i = 0; i < 3; i++) {
    p = addOperatorTerminal(p, {
      familyCode: "EBLS",
      variantId: variant.id,
      operatingPointIndex,
      roomId: room.id,
      systemId: system.id,
      use: "supply",
      mounting: "ceiling",
      lengthMm: 400,
      position: { x: room.centroid.x + (i - 1) * 0.9, y: room.centroid.y + 1 },
    } as Parameters<typeof addOperatorTerminal>[1]);
    p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
  }
  const machinePlenum = p.plenums.find(
    (pl) =>
      pl.use === "supply" &&
      pl.attachmentId === p.hvacSystems[0].indoorUnits[0].id,
  )!;
  const capacity = Math.floor(
    machinePlenum.widthMm / ((machinePlenum.portDiameterMm ?? 160) + 30),
  );
  expect(machinePlenum.portCount).toBe(Math.min(3, capacity));
  expect(projectSchema.safeParse(p).success).toBe(true);
  const starts = (p.ducts ?? [])
    .map((d) => ductRoute(p, d)[0])
    .filter(Boolean)
    .map((q) => `${q.x.toFixed(3)},${q.y.toFixed(3)}`);
  expect(new Set(starts).size).toBe(starts.length);
});
