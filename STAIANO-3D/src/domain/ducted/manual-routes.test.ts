import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import {
  clearManualRoutesForMovedMachines,
  releaseFlexibleRoutes,
} from "./manual-routes";

const project = (plenum: Partial<Project["plenums"][number]> = {}) =>
  ({
    hvacSystems: [],
    fanCoils: [],
    plenums: [
      {
        id: "p",
        systemId: "s",
        roomId: "r",
        position: { x: 1, y: 1 },
        rotation: 0,
        status: "confirmed",
        ...plenum,
      },
    ],
    airTerminals: [],
    ducts: [
      {
        id: "d",
        systemId: "s",
        plenumId: "p",
        kind: "flexible",
        routing: "manual",
        waypoints: [{ x: 2, y: 2, elevationM: 2.6 }],
        decisionOrigin: "calculated",
        locked: false,
      },
    ],
  }) as unknown as Project;

const routed = (before: Project, after: Project) =>
  clearManualRoutesForMovedMachines(before, after).ducts![0].routing;

it("cambiare le stanze del percorso rifà i flessibili congelati", () => {
  expect(routed(project(), project({ routeRoomIds: ["r"] }))).toBe(
    "orthogonal",
  );
});

it("cambiare il ventaglio rifà i flessibili congelati", () => {
  expect(routed(project(), project({ fanRouting: true }))).toBe("orthogonal");
});

it("cambiare forma o stacchi del plenum preserva il percorso dell'operatore", () => {
  const manualProject = (plenum: Partial<Project["plenums"][number]> = {}) => {
    const p = project(plenum);
    p.ducts![0].decisionOrigin = "manual";
    return p;
  };
  expect(
    routed(manualProject(), manualProject({ shape: "trapezoidal" })),
  ).toBe("manual");
  expect(
    routed(
      manualProject({ status: "manual", portCount: 2 }),
      manualProject({ status: "manual", portCount: 3 }),
    ),
  ).toBe("manual");
  expect(
    routed(
      manualProject({ status: "manual", portDiameterMm: 160 }),
      manualProject({ status: "manual", portDiameterMm: 200 }),
    ),
  ).toBe("manual");
});

it("cambiare forma del plenum rilascia il flessibile calcolato", () => {
  expect(routed(project(), project({ shape: "trapezoidal" }))).toBe(
    "orthogonal",
  );
});

it("spostare il plenum rilascia anche il percorso dell'operatore", () => {
  const manualProject = (plenum: Partial<Project["plenums"][number]> = {}) => {
    const p = project(plenum);
    p.ducts![0].decisionOrigin = "manual";
    return p;
  };
  expect(
    routed(manualProject(), manualProject({ position: { x: 2, y: 1 } })),
  ).toBe("orthogonal");
});

it("ridimensionare il corpo del plenum rilascia il flessibile calcolato, non quello manuale", () => {
  const dims = { widthMm: 600, heightMm: 200, depthMm: 200 };
  expect(
    routed(project(dims), project({ ...dims, widthMm: 700 })),
  ).toBe("orthogonal");
  expect(
    routed(project(dims), project({ ...dims, heightMm: 250 })),
  ).toBe("orthogonal");
  expect(
    routed(project(dims), project({ ...dims, depthMm: 260 })),
  ).toBe("orthogonal");
  const manual = project(dims);
  manual.ducts![0].decisionOrigin = "manual";
  const manualResized = project({ ...dims, widthMm: 700 });
  manualResized.ducts![0].decisionOrigin = "manual";
  expect(routed(manual, manualResized)).toBe("manual");
});

it("riordinare gli stacchi (portOrder) rilascia il flessibile calcolato", () => {
  expect(
    routed(
      project({ portOrder: ["a", "b"] }),
      project({ portOrder: ["b", "a"] }),
    ),
  ).toBe("orthogonal");
});

it("senza cambi di percorso il flessibile resta com'è", () => {
  expect(routed(project(), project())).toBe("manual");
});

it("applicare il plenum preserva il percorso tracciato dall'operatore", () => {
  const manual = project();
  manual.ducts![0].decisionOrigin = "manual";
  const released = releaseFlexibleRoutes(manual, "s").ducts![0];
  expect(released.routing).toBe("manual");
  expect(released.waypoints).toEqual([{ x: 2, y: 2, elevationM: 2.6 }]);
  expect(released.decisionOrigin).toBe("manual");
});

it("applicare il plenum rifà i flessibili anche se il percorso è valido", () => {
  const released = releaseFlexibleRoutes(project(), "s").ducts![0];
  expect(released.routing).toBe("orthogonal");
  expect(released.waypoints).toEqual([]);
  expect(releaseFlexibleRoutes(project(), "altro").ducts![0].routing).toBe(
    "manual",
  );
});
