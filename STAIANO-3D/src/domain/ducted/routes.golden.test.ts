import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  addGuidedTerminal,
  threeRoomTerminalFixture,
} from "../../../tests/guided-fixture";
import {
  insertPlenum,
  connectPlenum,
  syncAttachedPlenums,
  terminalPlenum,
  attachedPlenumPorts,
} from "./attached-plenums";
import { placeMachineOnPlan } from "./graphic-installation";
import { machinePlenum, placeSupplyPlenum } from "./placement";
import {
  airConnectionRoutes,
  ductRoute,
  generateDuctRoutes,
  reviewDuctRoutes,
  type RoutePoint,
} from "./routes";
import { flexibleDuctOuterRadiusM } from "@/domain/catalogs/flexible-ducts";
import type { Project } from "@/schemas/project";

/**
 * Rete di sicurezza dei refactor: i percorsi automatici su progetti fissi non
 * devono cambiare. Il file golden si rigenera solo di proposito, con
 * `UPDATE_GOLDEN=1`, dopo aver guardato il diff dei percorsi.
 */
const goldenFile = new URL("./golden-routes.json", import.meta.url);

type Golden = Record<string, number[][]>;

const mm = (value: number) => Math.round(value * 1000) / 1000;
const rounded = (points: RoutePoint[]) =>
  points.map((point) => [mm(point.x), mm(point.y), mm(point.elevationM)]);

/** Bocchetta e macchina con i plenum salvati, come nelle prove di instradamento. */
function fixture(mounting: "wall" | "ceiling" = "ceiling") {
  let p = guidedProjectFixture();
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
    x: 3,
    y: 3,
  });
  p = addGuidedTerminal(
    p,
    2000,
    mounting === "wall" ? "EDLH" : "EDLS",
    mounting,
  );
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  return placeSupplyPlenum(p, p.hvacSystems[0].id);
}

function twinFixture() {
  const p = fixture();
  p.plenums = p.plenums.map((plenum) =>
    plenum.attachmentId === p.airTerminals[0].id
      ? { ...plenum, portCount: 2 }
      : plenum,
  );
  return syncAttachedPlenums(p);
}

function fanFixture() {
  const p = fixture();
  p.plenums = p.plenums.map((plenum) => ({
    ...plenum,
    fanRouting: true,
    routeRoomIds: [p.rooms[0].id],
  }));
  return syncAttachedPlenums(p);
}

function threeRoomFixture() {
  let p = threeRoomTerminalFixture();
  const room = p.rooms[0];
  room.ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, room.id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 2000);
  p = insertPlenum(p, room.id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  return syncAttachedPlenums(p);
}

/** Chiavi stabili: gli id casuali non entrano nel golden. */
function routeSnapshot(
  project: Project,
  label: string,
): Array<[string, number[][]]> {
  const terminalIndex = (id: string | null) =>
    project.airTerminals.findIndex((terminal) => terminal.id === id);
  const branchIndex = (branchId: string | null) =>
    Number(branchId?.split(":").at(-1) ?? 0);
  return (project.ducts ?? [])
    .map((duct) => ({ duct, route: ductRoute(project, duct) }))
    .sort(
      (a, b) =>
        terminalIndex(a.duct.terminalId) - terminalIndex(b.duct.terminalId) ||
        branchIndex(a.duct.branchId) - branchIndex(b.duct.branchId) ||
        a.duct.kind.localeCompare(b.duct.kind),
    )
    .filter(({ route }) => route.length > 1)
    .map(({ route }, index) => [`${label}#${index}`, rounded(route)]);
}

/** Invarianti fisiche di ogni percorso prodotto. */
function checkInvariants(project: Project, ductId: string) {
  const duct = project.ducts!.find((item) => item.id === ductId)!;
  const route = ductRoute(project, duct);
  if (route.length < 2 || duct.kind !== "flexible") return;
  const terminal = project.airTerminals.find(
    (item) => item.id === duct.terminalId,
  )!;
  const target = terminalPlenum(project, terminal)!;
  const ends = attachedPlenumPorts(project, target);
  const tail = route.at(-1)!;
  // Ultimo punto sul collare della bocchetta.
  expect(
    Math.min(
      ...ends.map((end) =>
        Math.hypot(
          end.x - tail.x,
          end.y - tail.y,
          end.elevationM - tail.elevationM,
        ),
      ),
    ),
  ).toBeLessThan(0.02);
  const source = machinePlenum(project, duct.systemId, terminal.use)!;
  const head = route[0];
  expect(
    Math.hypot(head.x - source.position.x, head.y - source.position.y),
  ).toBeLessThan(source.widthMm / 1000 + 0.5);
  // Il tubo non sale sopra la quota massima dei due collari.
  const top = Math.max(route[0].elevationM, tail.elevationM);
  expect(route.filter((point) => point.elevationM > top + 0.65)).toEqual([]);
  // Nessun cappio stretto lontano dai collari.
  const radius = flexibleDuctOuterRadiusM(duct.diameterMm ?? 160);
  for (let i = 1; i < route.length - 1; i++) {
    const a = route[i - 1],
      b = route[i],
      c = route[i + 1];
    const ux = b.x - a.x,
      uy = b.y - a.y,
      vx = c.x - b.x,
      vy = c.y - b.y;
    const lu = Math.hypot(ux, uy),
      lv = Math.hypot(vx, vy);
    if (lu < 0.06 || lv < 0.06) continue;
    if ((ux * vx + uy * vy) / (lu * lv) >= -0.72) continue;
    const nearCollar =
      Math.hypot(b.x - route[0].x, b.y - route[0].y) < radius + 0.35 ||
      Math.hypot(b.x - tail.x, b.y - tail.y) < radius + 0.35;
    expect(nearCollar, `cappio a ${b.x},${b.y}`).toBe(true);
  }
}

const scenarios = {
  "ceiling-single": () => fixture(),
  "wall-single": () => fixture("wall"),
  "ceiling-twin": twinFixture,
  "ceiling-fan": fanFixture,
  "three-rooms": threeRoomFixture,
};

it("mantiene identici i percorsi automatici dei progetti fissi", () => {
  const golden: Golden = existsSync(goldenFile)
    ? JSON.parse(readFileSync(goldenFile, "utf8"))
    : {};
  const actual: Golden = {};
  for (const [name, build] of Object.entries(scenarios)) {
    const project = build();
    for (const [key, points] of routeSnapshot(project, name))
      actual[key] = points;
    for (const duct of project.ducts ?? []) checkInvariants(project, duct.id);
    // La review non peggiora i percorsi: sono quelli del golden.
    const reviewed = structuredClone(project);
    reviewDuctRoutes(reviewed);
    for (const [key, points] of routeSnapshot(reviewed, `${name}:review`))
      actual[key] = points;
  }
  // Mandata e ripresa della macchina, canali rigidi compresi.
  const base = fixture();
  const generated = generateDuctRoutes(base, base.hvacSystems[0].id);
  for (const [key, points] of routeSnapshot(generated, "generated"))
    actual[key] = points;
  // Proposte per le bocchette ancora senza canale.
  const proposals = { ...fixture(), ducts: [] };
  for (const [index, proposal] of airConnectionRoutes(
    proposals,
    proposals.rooms[0].floorId,
  ).entries())
    actual[`air-connection#${index}`] = rounded(proposal.points);

  if (process.env.UPDATE_GOLDEN) {
    writeFileSync(goldenFile, `${JSON.stringify(actual, null, 1)}\n`);
    return;
  }
  expect(actual).toEqual(golden);
});
