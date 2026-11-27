import { expect, it } from "vitest";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import {
  addPlenumOnMachine,
  addTerminalPlenum,
  plenumConnectionSide,
  syncAttachedPlenums,
} from "./attached-plenums";
import {
  placeMachineOnPlan,
  saveTerminalOnPlan,
} from "./graphic-installation";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { TRAPEZOIDAL_PLENUM_MM } from "../air-terminals/trapezoidal-plenum";
import { decodeProject, encodeProject } from "@/services/project/format";

function terminalInput(
  project: ReturnType<typeof guidedProjectFixture>,
  mounting: "ceiling" | "wall",
) {
  const variant = airTerminalCatalog.families
    .find((family) => family.familyCode === "EDLS")!
    .variants[0];
  return {
    familyCode: "EDLS",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "supply"),
    ),
    roomId: project.rooms[0].id,
    systemId: project.hvacSystems[0].id,
    use: "supply" as const,
    mounting,
    lengthMm: 1000,
    color: "RAL9016",
    style: "",
    finish: "",
  };
}

/** Plenum della bocchetta come lo lascia la finestra «Configura bocchetta». */
function switchMounting(
  project: ReturnType<typeof guidedProjectFixture>,
  terminalId: string,
  mounting: "ceiling" | "wall",
) {
  return syncAttachedPlenums(
    saveTerminalOnPlan(
      project,
      terminalInput(project, mounting) as never,
      mounting === "wall" ? { x: 1.2, y: 3 } : { x: 4.15, y: 3.15 },
      terminalId,
    ),
    project,
  );
}

function fixture() {
  let project = guidedProjectFixture();
  project.rooms[0].ceilingHeightM = 2.4;
  project = placeMachineOnPlan(
    project,
    project.hvacSystems[0].id,
    project.rooms[0].id,
    { x: 3, y: 3 },
  );
  project = addPlenumOnMachine(
    project,
    project.hvacSystems[0].indoorUnits[0].id,
  );
  project = addOperatorTerminal(
    project,
    terminalInput(project, "ceiling") as never,
  );
  const terminalId = project.airTerminals.at(-1)!.id;
  project = addTerminalPlenum(project, terminalId);
  return { project, terminalId };
}

it("la bocchetta che passa a parete porta con sé il plenum nella posa nuova", () => {
  const { project, terminalId } = fixture();
  const ceiling = project.plenums.find(
    (plenum) => plenum.attachmentId === terminalId,
  )!;
  // A soffitto la sezione larga del trapezio è in basso: 240 alto, 149 profondo.
  expect([ceiling.heightMm, ceiling.depthMm]).toEqual([
    TRAPEZOIDAL_PLENUM_MM.heightMm,
    TRAPEZOIDAL_PLENUM_MM.wideMm,
  ]);
  expect(plenumConnectionSide(project, ceiling, 0)).toBe("right");

  const switched = switchMounting(project, terminalId, "wall");
  const wall = switched.plenums.find(
    (plenum) => plenum.attachmentId === terminalId,
  )!;
  const terminal = switched.airTerminals.find((item) => item.id === terminalId)!;
  // A parete il corpo gira: il profilo resta lo stesso, ma alto 149 e profondo 240.
  expect(wall.id).toBe(ceiling.id);
  expect([wall.widthMm, wall.heightMm, wall.depthMm]).toEqual([
    1000,
    TRAPEZOIDAL_PLENUM_MM.wideMm,
    TRAPEZOIDAL_PLENUM_MM.heightMm,
  ]);
  // Lo stacco esce dalla faccia alta, non più dal dietro della posa a soffitto.
  expect(plenumConnectionSide(switched, wall, 0)).toBe("top");
  // Il corpo si riavvicina alla faccia a parete invece di restare dentro il solaio.
  expect(wall.elevationM).toBeGreaterThan(terminal.elevationM! - 0.1);
  expect(wall.elevationM).toBeLessThan(terminal.elevationM! + 0.1);
  expect(wall.status).toBe("proposed");
});

it("tornando a soffitto il plenum riprende la posa a soffitto", () => {
  const { project, terminalId } = fixture();
  const wall = switchMounting(project, terminalId, "wall");
  const back = switchMounting(wall, terminalId, "ceiling");
  const plenum = back.plenums.find(
    (item) => item.attachmentId === terminalId,
  )!;
  expect([plenum.heightMm, plenum.depthMm]).toEqual([
    TRAPEZOIDAL_PLENUM_MM.heightMm,
    TRAPEZOIDAL_PLENUM_MM.wideMm,
  ]);
  expect(plenumConnectionSide(back, plenum, 0)).toBe("right");
  const terminal = back.airTerminals.find((item) => item.id === terminalId)!;
  expect(plenum.elevationM).toBeGreaterThan(terminal.elevationM!);
});

it("un plenum su misura non viene riscritto dal cambio di posa", () => {
  const { project, terminalId } = fixture();
  // L'operatore ha dichiarato un corpo diverso dal catalogo: resta suo.
  const custom = {
    ...project,
    plenums: project.plenums.map((plenum) =>
      plenum.attachmentId === terminalId
        ? { ...plenum, widthMm: plenum.widthMm - 100, status: "manual" as const }
        : plenum,
    ),
  };
  const switched = switchMounting(custom, terminalId, "wall");
  const plenum = switched.plenums.find(
    (item) => item.attachmentId === terminalId,
  )!;
  expect(plenum.widthMm).toBe(custom.plenums.find((p) => p.attachmentId === terminalId)!.widthMm);
});

it("un progetto salvato con il plenum rimasto a soffitto si riapre già adattato", () => {
  const { project, terminalId } = fixture();
  const switched = switchMounting(project, terminalId, "wall");
  // Stato salvato da una versione precedente: corpo ancora nella posa a soffitto.
  const stale = {
    ...switched,
    plenums: switched.plenums.map((plenum) =>
      plenum.attachmentId === terminalId
        ? {
            ...plenum,
            widthMm: 1000,
            heightMm: TRAPEZOIDAL_PLENUM_MM.heightMm,
            depthMm: TRAPEZOIDAL_PLENUM_MM.wideMm,
            elevationM: 2.58,
            position: { x: 4.15, y: 3.1845 },
            rotation: 0,
          }
        : plenum,
    ),
  };
  const reopened = decodeProject(encodeProject(stale));
  const plenum = reopened.plenums.find(
    (item) => item.attachmentId === terminalId,
  )!;
  const terminal = reopened.airTerminals.find((item) => item.id === terminalId)!;
  expect([plenum.heightMm, plenum.depthMm]).toEqual([
    TRAPEZOIDAL_PLENUM_MM.wideMm,
    TRAPEZOIDAL_PLENUM_MM.heightMm,
  ]);
  expect(plenum.elevationM).toBeGreaterThan(terminal.elevationM! - 0.1);
  expect(plenum.elevationM).toBeLessThan(terminal.elevationM! + 0.1);
  expect(plenumConnectionSide(reopened, plenum, 0)).toBe("top");
});

it("un progetto già corretto non cambia salvandolo e riaprendolo", () => {
  const { project, terminalId } = fixture();
  const before = project.plenums.find((item) => item.attachmentId === terminalId)!;
  const reopened = decodeProject(encodeProject(project));
  const after = reopened.plenums.find((item) => item.attachmentId === terminalId)!;
  expect([
    after.widthMm,
    after.heightMm,
    after.depthMm,
    after.position.x,
    after.position.y,
    after.rotation,
  ]).toEqual([
    before.widthMm,
    before.heightMm,
    before.depthMm,
    before.position.x,
    before.position.y,
    before.rotation,
  ]);
  expect(after.elevationM).toBeCloseTo(before.elevationM!, 6);
});
