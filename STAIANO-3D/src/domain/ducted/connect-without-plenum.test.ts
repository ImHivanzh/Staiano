import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { guidedTerminalPoint } from "../../../tests/guided-fixture";
import { applyDuctedSystem } from "./apply";
import { placeDuctedMachine } from "./placement";
import { connectTerminalOnPlan } from "./graphic-installation";

describe("collegamento bocchetta-macchina", () => {
  it("la macchina canalizzata si collega senza plenum: il plenum serve solo ai flessibili", () => {
    let p = createProject("Senza plenum");
    p = addRectangle(p, p.floors[0].id, { width: 10, length: 8, height: 2.7, name: "Sala" });
    const roomId = p.rooms[0].id;
    p = applyDuctedSystem(p, [roomId], "Mitsubishi Electric", null);
    p = placeDuctedMachine(p, p.hvacSystems[0].id);
    p = addOperatorTerminal(p, {
      ...guidedTerminalPoint(),
      roomId,
      systemId: null,
      use: "supply",
      mounting: "ceiling",
      lengthMm: 1000,
    });
    expect(p.plenums).toHaveLength(0);
    const terminal = p.airTerminals.at(-1)!;
    const connected = connectTerminalOnPlan(p, terminal.id, p.hvacSystems[0].id);
    expect(connected.airTerminals.find((t) => t.id === terminal.id)?.systemId).toBe(
      p.hvacSystems[0].id,
    );
  });
});
