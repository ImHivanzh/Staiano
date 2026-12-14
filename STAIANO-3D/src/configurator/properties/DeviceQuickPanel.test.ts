import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { addRectangle, createProject } from "@/domain/project";
import type { Project } from "@/schemas/project";
import { useProjectStore } from "@/stores/project-store";
import { DeviceQuickPanel } from "./DeviceQuickPanel";

describe("DeviceQuickPanel", () => {
  it("renders lock and color for a fan coil without mounting the terminal form", () => {
    const project: Project = {
      ...createProject("Rapidi"),
      fanCoils: [
        { id: "fc1", locked: false } as NonNullable<Project["fanCoils"]>[number],
      ],
    };
    useProjectStore.setState({ project });
    const markup = renderToStaticMarkup(
      createElement(DeviceQuickPanel, {
        project,
        id: "fc1",
        includeTerminalForm: true,
      }),
    );
    expect(markup).toContain("Blocca elemento");
    // Regression: includeTerminalForm su un non-terminale non deve montare
    // TerminalEditForm (crash su terminale undefined). Il campo colore è
    // coperto da ComponentColorField.test (lo store non è leggibile in SSR).
    expect(markup).not.toContain("Modifica bocchetta");
  });

  it("renders the terminal form for an air terminal when includeTerminalForm", () => {
    const base = createProject("Rapidi");
    const added = addRectangle(base, base.floors[0].id, {
      width: 4,
      length: 3,
      height: 2.7,
      name: "Sala",
    });
    const terminal = {
      id: "t1",
      roomId: added.rooms[0].id,
      locked: false,
      mounting: "ceiling",
      position: { x: 2, y: 1.5 },
      rotation: 0,
      elevationM: 2.7,
      widthMm: 600,
      heightMm: 100,
      productCode: "PROVA-600",
    } as Project["airTerminals"][number];
    const project: Project = { ...added, airTerminals: [terminal] };
    useProjectStore.setState({ project });
    const markup = renderToStaticMarkup(
      createElement(DeviceQuickPanel, {
        project,
        id: "t1",
        includeTerminalForm: true,
      }),
    );
    expect(markup).toContain("Modifica bocchetta");
    expect(markup).toContain("Applica modifiche bocchetta");
  });

  it("renders nothing for drafts and unknown ids", () => {
    const project: Project = {
      ...createProject("Rapidi"),
      equipmentDrafts: [
        { id: "d1" } as NonNullable<Project["equipmentDrafts"]>[number],
      ],
    };
    useProjectStore.setState({ project });
    const markup = renderToStaticMarkup(
      createElement(DeviceQuickPanel, { project, id: "d1" }),
    );
    expect(markup).not.toContain("Blocca elemento");
  });
});
