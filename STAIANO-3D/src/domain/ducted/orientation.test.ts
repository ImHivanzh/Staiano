import { describe, expect, it } from "vitest";
import type { Plenum, Project } from "@/schemas/project";
import { addRectangle, createProject } from "@/domain/project";
import { applyFanCoil } from "@/domain/fan-coils/apply";
import { fanCoilAirSystem } from "@/domain/fan-coils/air";
import { ensureInstallations } from "@/domain/installations";
import { applyDuctedSystem, ductedRoomAllocation } from "./apply";
import { refreshDuctedBindings } from "./refresh";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { applyAirTerminalSolution } from "@/domain/air-terminals/apply";
import { sizeAirTerminal } from "@/domain/air-terminals/size";
import { placeDuctedMachine, placePlenum } from "./placement";
import { addPlenumOnMachine, attachedPlenumPorts } from "./attached-plenums";
import { plenumLocalToPlan } from "./routes";
import { placedPlenumGeometry } from "./placement";

const ROTATIONS = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);
/** Fronte della macchina in pianta (lo stesso asse locale +z del disegno 3D). */
const front = (rotation: number) => ({
  x: -Math.sin(rotation),
  y: Math.cos(rotation),
});
const along = (
  from: { x: number; y: number },
  to: { x: number; y: number },
  dir: { x: number; y: number },
) => (to.x - from.x) * dir.x + (to.y - from.y) * dir.y;

function terminals(
  project: Project,
  roomId: string,
  use: "supply" | "return",
  points: number,
) {
  const allocation = ductedRoomAllocation(project, roomId)!;
  const family = airTerminalCatalog.families.find(
    (f) => f.familyCode === (use === "supply" ? "EDLS" : "EGQ"),
  )!;
  const solution = sizeAirTerminal(allocation.airflowM3h, points, family, use)[0];
  return applyAirTerminalSolution(
    project,
    roomId,
    allocation.system.id,
    use,
    family.familyCode,
    solution,
    family.mountings!.includes("ceiling") ? "ceiling" : "wall",
  );
}

function room() {
  let project = createProject("Orientamenti");
  project = addRectangle(project, project.floors[0].id, {
    width: 10,
    length: 8,
    height: 2.7,
    name: "Salone",
  });
  project.rooms[0].ceilingHeightM = 2.2;
  return project;
}

/** Porte reali del plenum, qualunque sia il percorso che le calcola. */
function ports(project: Project, plenum: Plenum) {
  const geometry = placedPlenumGeometry(project, plenum);
  return geometry
    ? geometry.ports.map((port) =>
        plenumLocalToPlan(plenum, [
          port.centerMm[0] / 1000,
          port.centerMm[1] / 1000,
          (port.centerMm[2] + port.collarLengthMm) / 1000,
        ]),
      )
    : attachedPlenumPorts(project, plenum);
}

function expectOutward(
  project: Project,
  plenum: Plenum,
  machine: { position: { x: number; y: number }; rotation: number },
  sign: 1 | -1,
) {
  const dir = front(machine.rotation);
  // Il corpo sta davanti (mandata) o dietro (ripresa) la macchina…
  expect(along(machine.position, plenum.position, dir) * sign).toBeGreaterThan(0);
  // …e ogni stacco esce dal lato opposto alla macchina.
  const list = ports(project, plenum);
  // Una ripresa con la sola scatola sul raccordo può non avere stacchi propri.
  if (plenum.use === "supply" || plenum.attachmentId)
    expect(list.length).toBeGreaterThan(0);
  for (const port of list)
    expect(dist(port, machine.position)).toBeGreaterThan(
      dist(plenum.position, machine.position),
    );
}

describe("orientamento di macchina, plenum e stacchi", () => {
  for (const mounting of ["ceiling", "wall"] as const)
    for (const rotation of ROTATIONS)
      it(`ventilconvettore FCZ PO ${mounting}, rotazione ${Math.round((rotation * 180) / Math.PI)}°: mandata davanti, ripresa dietro, stacchi in fuori`, () => {
        const base = room();
        let project = applyFanCoil(base, base.rooms[0].id, "aermec-fcz200po", {
          mounting,
        });
        project = ensureInstallations(project);
        project = {
          ...project,
          fanCoils: project.fanCoils!.map((u) => ({ ...u, rotation })),
        };
        const unit = project.fanCoils![0];
        const machine = { position: unit.position, rotation };
        project = addPlenumOnMachine(project, unit.id);
        expect(fanCoilAirSystem(project, unit.id)!.indoorUnits[0].rotation).toBe(
          rotation,
        );
        project = addPlenumOnMachine(project, unit.id);
        const plenums = project.plenums;
        expect(plenums).toHaveLength(2);
        const s = plenums.find((p) => p.use === "supply")!;
        const r = plenums.find((p) => p.use === "return")!;
        expectOutward(project, s, machine, 1);
        expectOutward(project, r, machine, -1);
      });
});

describe("macchina canalizzata con attacchi dichiarati", () => {
  for (const rotation of ROTATIONS)
    it(`rotazione ${Math.round((rotation * 180) / Math.PI)}°: mandata davanti, ripresa dietro`, () => {
      let project = room();
      const roomId = project.rooms[0].id;
      project = applyDuctedSystem(project, [roomId], "Mitsubishi Electric", null);
      project = terminals(project, roomId, "supply", 2);
      project = terminals(project, roomId, "return", 1);
      project = refreshDuctedBindings(project);
      project = placeDuctedMachine(project, project.hvacSystems[0].id);
      project = {
        ...project,
        hvacSystems: project.hvacSystems.map((system) => ({
          ...system,
          indoorUnits: system.indoorUnits.map((u) => ({ ...u, rotation })),
          returnConnection: {
            connectionWidthMm: 600,
            connectionHeightMm: 250,
            dimensionBasis: "ductOpening" as const,
          },
        })),
      };
      const system = project.hvacSystems[0];
      project = placePlenum(project, system.id, "supply");
      project = placePlenum(project, system.id, "return");
      const machine = project.hvacSystems[0].indoorUnits[0];
      const s = project.plenums.find((p) => p.use === "supply")!;
      const r = project.plenums.find((p) => p.use === "return")!;
      expectOutward(project, s, machine, 1);
      expectOutward(project, r, machine, -1);
    });
});
