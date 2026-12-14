import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/schemas/project";
import { addRectangle, createProject } from "@/domain/project";
import { scenarioProject } from "@/domain/scenarios";

type CapturedLink = {
  title?: string;
  request?: (roomId: string) => Promise<unknown>;
  refreshModel?: (token: string, roomId: string) => Promise<unknown>;
  switchRoom?: (roomId: string, token: string) => Promise<unknown>;
};

const ar = vi.hoisted(() => ({
  shareHouseAr: vi.fn<(project: Project) => Promise<{ urls: string[]; expiresAt: number }>>(
    async () => ({ urls: ["https://example.invalid/ar"], expiresAt: 1 }),
  ),
  updateHouseAr: vi.fn<
    (project: Project, token: string) => Promise<{ version: number }>
  >(async () => ({ version: 2 })),
  shareRoomAr: vi.fn<
    (
      project: Project,
      roomId: string,
      architectureOnly?: boolean,
    ) => Promise<{ urls: string[]; expiresAt: number }>
  >(async () => ({ urls: ["https://example.invalid/ar-room"], expiresAt: 1 })),
  updateRoomAr: vi.fn<
    (
      project: Project,
      roomId: string,
      token: string,
      architectureOnly?: boolean,
    ) => Promise<{ version: number }>
  >(async () => ({ version: 2 })),
  links: [] as CapturedLink[],
}));
vi.mock("@/services/render3d/ar-house", () => ({
  shareHouseAr: ar.shareHouseAr,
  updateHouseAr: ar.updateHouseAr,
  shareRoomAr: ar.shareRoomAr,
  updateRoomAr: ar.updateRoomAr,
}));
vi.mock("./ArLink", () => ({
  ArLink: (props: CapturedLink) => {
    ar.links.push(props);
    return null;
  },
}));

import { ArModes } from "./ArModes";

function fixture(): Project {
  let project = createProject("AR scenari");
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Sala",
  });
  const [room] = project.rooms;
  project.scenarios = [
    { id: "scen-a", label: "Scenario A" },
    { id: "scen-b", label: "Scenario B" },
  ];
  project.activeScenarioId = "scen-b";
  project.installations = [
    {
      id: "inst-a",
      scenarioId: "scen-a",
      name: "Impianto A",
      type: "radiator",
      roomIds: [room.id],
    },
    {
      id: "inst-b",
      scenarioId: "scen-b",
      name: "Impianto B",
      type: "radiator",
      roomIds: [room.id],
    },
    {
      id: "inst-legacy",
      name: "Impianto legacy",
      type: "split",
      roomIds: [room.id],
    },
  ];
  return project;
}

describe("ArModes: export AR limitato allo scenario attivo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ar.links.length = 0;
  });

  it("inoltra a share/update House/Room solo il progetto filtrato (attivo + legacy)", async () => {
    const project = fixture();
    const roomId = project.rooms[0].id;
    // Stesso calcolo di Configurator: scenarioView = scenarioProject(p, p.activeScenarioId).
    const filtered = scenarioProject(project, project.activeScenarioId);
    renderToStaticMarkup(createElement(ArModes, { project: filtered }));
    const house = ar.links.find((l) => l.title === "Crea QR per il plastico");
    const room = ar.links.find((l) => l.title === "Crea QR per la stanza 1:1");
    expect(house).toBeDefined();
    expect(room).toBeDefined();

    await house!.request?.("");
    await house!.refreshModel?.("tok-house", "");
    await room!.request?.(roomId);
    await room!.refreshModel?.("tok-room", roomId);
    await room!.switchRoom?.(roomId, "tok-room");

    const expectOnlyActive = (received: Project) => {
      expect(received).toBe(filtered);
      expect(received.installations.map((i) => i.id)).toEqual([
        "inst-b",
        "inst-legacy",
      ]);
      expect(received.installations.map((i) => i.scenarioId)).not.toContain(
        "scen-a",
      );
    };
    expect(ar.shareHouseAr).toHaveBeenCalledTimes(1);
    expectOnlyActive(ar.shareHouseAr.mock.calls[0][0]);
    expect(ar.updateHouseAr).toHaveBeenCalledTimes(1);
    expectOnlyActive(ar.updateHouseAr.mock.calls[0][0]);
    expect(ar.updateHouseAr.mock.calls[0][1]).toBe("tok-house");
    expect(ar.shareRoomAr).toHaveBeenCalledTimes(1);
    expectOnlyActive(ar.shareRoomAr.mock.calls[0][0]);
    expect(ar.shareRoomAr.mock.calls[0][1]).toBe(roomId);
    expect(ar.updateRoomAr).toHaveBeenCalledTimes(2);
    for (const call of ar.updateRoomAr.mock.calls) {
      expectOnlyActive(call[0]);
      expect(call[1]).toBe(roomId);
      expect(call[2]).toBe("tok-room");
    }
    // Il progetto completo resta intatto (nessun impianto A filtrato via mutazione).
    expect(project.installations.map((i) => i.id)).toEqual([
      "inst-a",
      "inst-b",
      "inst-legacy",
    ]);
  });

  it("wiring: Configurator passa ad ArModes scenarioView, non il progetto intero", () => {
    // Configurator è troppo grande per essere montato in Vitest (env node):
    // si blinda il punto di passaggio, così un revert a project={p} fa fallire qui.
    const source = readFileSync(
      new URL("../Configurator.tsx", import.meta.url),
      "utf8",
    );
    const arModes = source.match(/<ArModes[\s\S]*?\/>/)?.[0] ?? "";
    expect(arModes).toMatch(/project=\{\s*scenarioView\s*\?\?\s*p\s*\}/);
    expect(source).toMatch(/scenarioProject\(\s*p\s*,\s*p\.activeScenarioId\s*\)/);
  });
});
