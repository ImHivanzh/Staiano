import { describe, expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { terminalPointLoadW, terminalUnitLoadW } from "./point-load";

function project(designLoadW: number): Project {
  return {
    rooms: [
      {
        id: "room",
        designLoadW,
        volumeM3: designLoadW / 40,
        supplyPoints: 3,
        returnPoints: 1,
      },
    ],
    airTerminals: [
      {
        id: "t1",
        roomId: "room",
        use: "supply",
        pointIndex: 0,
        systemId: "system",
      },
      {
        id: "t2",
        roomId: "room",
        use: "supply",
        pointIndex: 0,
        systemId: "system",
      },
      {
        id: "t3",
        roomId: "room",
        use: "supply",
        pointIndex: 1,
        systemId: "system",
      },
      {
        id: "r1",
        roomId: "room",
        use: "return",
        pointIndex: 0,
        systemId: "system",
      },
    ],
  } as unknown as Project;
}

describe("fabbisogno per punto", () => {
  it("ripartisce il carico della stanza sui punti, non su un valore fisso", () => {
    const small = project(1200);
    const large = project(2400);
    expect(terminalPointLoadW(small, small.airTerminals[0])).toBe(400);
    expect(terminalPointLoadW(large, large.airTerminals[0])).toBe(800);
    // La stanza più grande ha il doppio del fabbisogno per punto.
    expect(
      terminalPointLoadW(large, large.airTerminals[0])! /
        terminalPointLoadW(small, small.airTerminals[0])!,
    ).toBe(2);
  });

  it("divide ancora per le unità che condividono lo stesso punto", () => {
    const p = project(1200);
    expect(terminalUnitLoadW(p, p.airTerminals[0])).toBe(200);
    expect(terminalUnitLoadW(p, p.airTerminals[2])).toBe(400);
    expect(terminalPointLoadW(p, p.airTerminals[3])).toBe(1200);
  });
});
