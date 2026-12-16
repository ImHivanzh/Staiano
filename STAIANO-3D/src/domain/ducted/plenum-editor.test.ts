import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { projectSchema } from "@/schemas/project";
import { addPlenumOnMachine, attachedPlenumPorts } from "./attached-plenums";
import { placeMachineOnPlan } from "./graphic-installation";
import { editPlenum, plenumLayout, portIssues, replacePlenum } from "./plenum-editor";

function machinePlenum() {
  const base = guidedProjectFixture();
  const room = base.rooms[0];
  const placed = placeMachineOnPlan(
    base,
    base.hvacSystems[0].id,
    room.id,
    room.centroid,
  );
  const project = addPlenumOnMachine(
    placed,
    placed.hvacSystems[0].indoorUnits[0].id,
  );
  const plenum = { ...project.plenums[0], portCount: 3, portDiameterMm: 160 };
  return { project: replacePlenum(project, plenum), plenum };
}

it("uno stacco spostato su un fianco resta lì, gli altri non si muovono", () => {
  const { project, plenum } = machinePlenum();
  const before = plenumLayout(project, plenum);
  expect(before.ports.length).toBeGreaterThan(0);
  const edited = editPlenum(before, plenum, {
    port: { index: 0, face: "left", u: 0.1, v: 0 },
  });
  const after = plenumLayout(project, edited);
  expect(after.ports[0]).toMatchObject({ face: "left" });
  expect(after.ports[0].u).toBeCloseTo(0.1, 6);
  for (const port of after.ports.slice(1))
    expect(port.u).toBeCloseTo(before.ports[port.index].u, 6);
  expect(
    projectSchema.safeParse(replacePlenum(project, edited)).success,
  ).toBe(true);
});

it("le misure scelte valgono e gli stacchi fuori faccia si segnalano", () => {
  const { project, plenum } = machinePlenum();
  const before = plenumLayout(project, plenum);
  const edited = editPlenum(before, plenum, {
    size: { widthMm: before.widthMm + 200, heightMm: before.heightMm + 100 },
  });
  const after = plenumLayout(project, edited);
  expect(after.widthMm).toBe(before.widthMm + 200);
  expect(after.heightMm).toBe(before.heightMm + 100);
  const out = editPlenum(after, edited, {
    port: { index: 0, face: "front", u: 0.5, v: 0 },
  });
  expect(portIssues(plenumLayout(project, out)).has(0)).toBe(true);
});

it("plenum di bocchetta: la posizione scelta arriva allo stacco reale", () => {
  const plenum = {
    ...machinePlenum().plenum,
    attachmentId: null,
    systemId: null,
    portCount: 1,
    portDiameterMm: 160,
    widthMm: 600,
    heightMm: 300,
    depthMm: 300,
    rotation: 0,
    portPositions: [{ u: 0.25, v: 0 }],
  };
  const project = { ...machinePlenum().project, plenums: [plenum] };
  const [port] = attachedPlenumPorts(project, plenum);
  expect(port.x - plenum.position.x).toBeCloseTo(0.15, 6);
});

it("plenum di bocchetta: cambiare misura non fissa gli stacchi", () => {
  const { project, plenum } = machinePlenum();
  const attached = { ...plenum, attachmentId: null, systemId: null };
  const before = plenumLayout({ ...project, plenums: [attached] }, attached);
  const edited = editPlenum(before, attached, {
    size: { widthMm: before.widthMm + 100 },
  });
  expect(edited.widthMm).toBe(before.widthMm + 100);
  expect(edited.portPositions).toBeUndefined();
});
