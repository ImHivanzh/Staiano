import { describe, expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { addRectangle, createProject } from "@/domain/project";
import { applyFanCoil } from "@/domain/fan-coils/apply";
import { ensureInstallations } from "@/domain/installations";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { connectFanCoilAirOnPlan } from "@/domain/fan-coils/connect";
import { guidedTerminalPoint } from "../../../tests/guided-fixture";
import {
  addPlenumOnMachine,
  connectPlenum,
  insertPlenum,
} from "./attached-plenums";
import { ductScenePaths, findDuctCollisions } from "./collisions";

/** Camera con FCZ a soffitto, bagno con una bocchetta: il flessibile deve arrivarci. */
function scenario(rotation: number, vent: { x: number; y: number }): Project {
  let p = createProject("Flessibile FCZ");
  const floor = p.floors[0].id;
  p = addRectangle(p, floor, { width: 12, length: 8, height: 3, name: "Sala" });
  const [bagno] = p.rooms;
  const camera = bagno;
  bagno.ceilingHeightM = 2.4;
  p = applyFanCoil(p, camera.id, "aermec-fcz200po", { mounting: "ceiling" });
  p = ensureInstallations(p);
  p = {
    ...p,
    fanCoils: p.fanCoils!.map((u) => ({
      ...u,
      rotation,
      position: { x: 8, y: 4 },
    })),
  };
  const unit = p.fanCoils![0];
  p = addPlenumOnMachine(p, unit.id);
  p = addOperatorTerminal(p, {
    ...guidedTerminalPoint(),
    roomId: bagno.id,
    systemId: null,
    use: "supply",
    mounting: "ceiling",
    lengthMm: 1000,
  });
  const terminal = p.airTerminals.at(-1)!;
  p = {
    ...p,
    airTerminals: p.airTerminals.map((t) =>
      t.id === terminal.id ? { ...t, position: vent } : t,
    ),
  };
  const inserted = insertPlenum(p, bagno.id, vent);
  p = connectPlenum(inserted, inserted.plenums.at(-1)!.id, terminal.id);
  return connectFanCoilAirOnPlan(p, terminal.id, unit.id);
}

describe("flessibile dal plenum del FCZ alla bocchetta", () => {
  for (const rotation of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2])
    for (const vent of [
      { x: 2.5, y: 4 },
      { x: 8, y: 1 },
      { x: 8, y: 7 },
      { x: 11, y: 4 },
    ])
      it(`rotazione ${Math.round((rotation * 180) / Math.PI)}°, bocchetta in (${vent.x}; ${vent.y}): nessuna collisione con controsoffitto, macchina o plenum`, () => {
        const p = scenario(rotation, vent);
        const collisions = findDuctCollisions(p, ductScenePaths(p));
        const messages = [...collisions.values()].map((c) => c.message);
        expect(messages).toEqual([]);
      });
});
