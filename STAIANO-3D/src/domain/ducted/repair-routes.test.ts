import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import { attachedPlenumPorts, connectPlenum, insertPlenum } from "./attached-plenums";
import { placeSupplyPlenum } from "./placement";
import { movePlacedDevice } from "../geometry/move-device";
import { freezeComputedRoutes } from "./freeze-routes";
import { ductScenePaths, findDuctCollisions } from "./collisions";
import { canReverseMachinePorts, ductPathHits, ductRoute } from "./routes";
import { machinePlenum, placedPlenumGeometry } from "./placement";
import { flexibleDuctCurve } from "./flexible-curve";
import { repairCollidingRoutes } from "./repair-routes";
import {
  decodeProject,
  encodeProject,
  parseProject,
} from "@/services/project/format";

const snap = {
  enabled: true,
  grid: false,
  stepM: 0.1,
  toleranceM: 0.5,
  orthogonal: false,
  angle45: false,
  parallel: false,
};

/**
 * Due flessibili con i percorsi congelati; il primo devia nel corridoio del
 * secondo, come dopo uno spostamento o un ricalcolo.
 */
function crossingFixture() {
  let project = guidedProjectFixture();
  project.rooms[0].ceilingHeightM = 2.4;
  project = placeMachineOnPlan(
    project,
    project.hvacSystems[0].id,
    project.rooms[0].id,
    { x: 3, y: 3 },
  );
  project = addGuidedTerminal(project, 2000);
  project = addGuidedTerminal(project, 2000);
  project = movePlacedDevice(
    project,
    project.airTerminals[1].id,
    { x: 6.5, y: 5.5 },
    snap,
  );
  project = insertPlenum(project, project.rooms[0].id, { x: 2, y: 2 });
  project = insertPlenum(project, project.rooms[0].id, { x: 6, y: 2 });
  project = connectPlenum(project, project.plenums[0].id, project.airTerminals[0].id);
  project = connectPlenum(project, project.plenums[1].id, project.airTerminals[1].id);
  project = placeSupplyPlenum(project, project.hvacSystems[0].id);
  project = freezeComputedRoutes(project);
  const [first, second] = project.ducts!;
  return {
    project: {
      ...project,
      ducts: project.ducts!.map((duct) =>
        duct.id === first.id
          ? {
              ...duct,
              waypoints: [
                { x: 4, y: 4.2, elevationM: 2.56 },
                { x: 5.2, y: 4.6, elevationM: 2.56 },
              ],
            }
          : duct,
      ),
    },
    firstId: first.id,
    secondId: second.id,
  };
}

/** Collisioni fra due percorsi, non con corpi, soffitti o pavimento. */
function tubeCollisions(project: Project) {
  const paths = ductScenePaths(project);
  const ids = new Set(paths.map((path) => path.id));
  return [...findDuctCollisions(project, paths)].filter(
    ([key, collision]) =>
      ids.has(key) &&
      collision.withIds.some((id) => id !== key && ids.has(id)),
  );
}

it("non inverte stacchi condivisi da terminali diversi nel fallback senza geometria", () => {
  const { project } = crossingFixture();
  const systemId = project.hvacSystems[0].id;
  const terminal = project.airTerminals[0];
  const machine = machinePlenum(project, systemId, terminal.use)!;
  const fallback = { ...project, plenums: project.plenums.map((p) => p.id === machine.id ? { ...p, portCount: 2, connectionPosition: "upper" as const, connectionPositions: ["upper" as const] } : p) };
  expect(placedPlenumGeometry(fallback, fallback.plenums.find((p) => p.id === machine.id)!)).toBeNull();
  expect(attachedPlenumPorts(fallback, machinePlenum(fallback, systemId, terminal.use)!).length).toBe(2);
  expect(fallback.airTerminals.filter((item) => item.systemId === systemId && item.use === terminal.use)).toHaveLength(2);
  expect(canReverseMachinePorts(fallback, systemId, terminal.id)).toBe(false);
});

it("rifà il flessibile che ne attraversa un altro, restando sui collari", () => {
  const { project, firstId, secondId } = crossingFixture();
  expect(tubeCollisions(project).length).toBeGreaterThan(0);
  const before = new Map(
    project.ducts!.map((duct) => [duct.id, ductRoute(project, duct)] as const),
  );

  const repaired = repairCollidingRoutes(project);

  expect(repaired).not.toBe(project);
  expect(tubeCollisions(repaired)).toHaveLength(0);
  const duct = repaired.ducts!.find((item) => item.id === firstId)!;
  expect(duct.routing).toBe("manual");
  expect(duct.decisionOrigin).toBe("calculated");
  expect(duct.waypoints.length).toBeGreaterThan(0);
  const route = ductRoute(repaired, duct);
  expect(
    flexibleDuctCurve(route, duct.diameterMm ?? 160, duct.flexibleProductId),
  ).not.toBeNull();
  expect(ductPathHits(repaired, duct)).toBe(false);
  // Le bocche dei collari non si spostano: cambia solo il tratto in mezzo.
  for (const id of [firstId, secondId]) {
    const current = ductRoute(
      repaired,
      repaired.ducts!.find((item) => item.id === id)!,
    );
    for (const index of [0, -1]) {
      expect(current.at(index)!.x).toBeCloseTo(before.get(id)!.at(index)!.x, 6);
      expect(current.at(index)!.y).toBeCloseTo(before.get(id)!.at(index)!.y, 6);
      expect(current.at(index)!.elevationM).toBeCloseTo(
        before.get(id)!.at(index)!.elevationM,
        6,
      );
    }
  }
  // Il ramo che già era pulito non si tocca.
  expect(
    repaired.ducts!.find((item) => item.id === secondId)!.waypoints,
  ).toEqual(project.ducts!.find((item) => item.id === secondId)!.waypoints);
  // Idempotente: la seconda passata non cambia nulla.
  expect(repairCollidingRoutes(repaired)).toBe(repaired);
});

it("rifà un flessibile «calculated» che attraversa un corpo", () => {
  let project = guidedProjectFixture();
  project.rooms[0].ceilingHeightM = 2.4;
  project = placeMachineOnPlan(
    project,
    project.hvacSystems[0].id,
    project.rooms[0].id,
    { x: 3, y: 3 },
  );
  project = addGuidedTerminal(project, 2000);
  project = insertPlenum(project, project.rooms[0].id, { x: 2, y: 2 });
  project = connectPlenum(project, project.plenums[0].id, project.airTerminals[0].id);
  project = placeSupplyPlenum(project, project.hvacSystems[0].id);
  project = freezeComputedRoutes(project);
  const firstId = project.ducts![0].id;
  const first = project.ducts![0];
  expect(first.decisionOrigin).toBe("calculated");
  // Pilastro alto a metà del tratto più lungo: nessun altro tubo, quindi solo
  // la collisione con un corpo può innescare la riparazione.
  const route = ductRoute(project, first);
  const [a, b] = route
    .slice(1)
    .map((point, i) => [route[i], point] as const)
    .sort(
      ([p1, p2], [p3, p4]) =>
        Math.hypot(p4.x - p3.x, p4.y - p3.y) -
        Math.hypot(p2.x - p1.x, p2.y - p1.y),
    )[0];
  const blocked: Project = {
    ...project,
    pillars: [
      {
        id: "obstacle",
        floorId: project.floors[0].id,
        position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        widthMm: 300,
        depthMm: 300,
        heightMm: 4000,
        rotation: 0,
        locked: false,
      },
    ],
  };
  expect(tubeCollisions(blocked)).toHaveLength(0);
  expect(ductPathHits(blocked, first)).toBe(true);

  const repaired = repairCollidingRoutes(blocked);
  const duct = repaired.ducts!.find((item) => item.id === firstId)!;
  expect(ductPathHits(repaired, duct)).toBe(false);
  expect(duct.waypoints).not.toEqual(first.waypoints);
});

it("canale bloccato e percorso dell'operatore non si toccano", () => {
  const { project } = crossingFixture();
  const blocked: Project = {
    ...project,
    ducts: project.ducts!.map((duct, index) =>
      index === 0
        ? { ...duct, locked: true }
        : { ...duct, decisionOrigin: "manual" as const },
    ),
  };
  expect(repairCollidingRoutes(blocked)).toBe(blocked);
  expect(tubeCollisions(blocked).length).toBeGreaterThan(0);
});

it("encode e decode mantengono la riparazione", () => {
  const { project, firstId } = crossingFixture();
  const repaired = repairCollidingRoutes(project);
  const reopened = decodeProject(encodeProject(repaired));
  expect(tubeCollisions(reopened)).toHaveLength(0);
  const duct = reopened.ducts!.find((item) => item.id === firstId)!;
  expect(duct.routing).toBe("manual");
  expect(duct.decisionOrigin).toBe("calculated");
  expect(duct.waypoints).toEqual(
    repaired.ducts!.find((item) => item.id === firstId)!.waypoints,
  );
});

/**
 * Caso reale EDIL: due coppie di flessibili che si incrociavano. Con il router
 * attuale i percorsi automatici non producono più quegli incroci: la fixture
 * resta come rete di sicurezza, perché se tornassero la riparazione deve
 * comunque ripulirli. La fixture è locale e gitignored: in CI il test si salta.
 */
const file = "tmp/edil/project2.hvacproj";

const spFile = "C:/Users/Hivan/Downloads/S.P..hvacproj";
it.skipIf(!existsSync(spFile))("riassegna e ripara insieme i gemelli del progetto S.P.", () => {
  const project = parseProject(JSON.parse(readFileSync(spFile, "utf8")));
  const ids = ["b2089c25-adc9-47c0-b00c-01634ce285be", "45bee760-68ff-4133-82f8-6423e9785c49"];
  expect(findDuctCollisions(project, ductScenePaths(project)).get(ids[0])?.withIds).toContain(ids[1]);
  const fixed = repairCollidingRoutes(project);
  for (const other of project.ducts!.filter((d) => !ids.includes(d.id))) {
    const after = fixed.ducts!.find((d) => d.id === other.id)!;
    expect(ductRoute(fixed, after)).toEqual(ductRoute(project, other));
  }
  expect(ids.every((id) => fixed.ducts!.find((d) => d.id === id)?.reverseMachinePorts)).toBe(true);
  const reopened = parseProject(JSON.parse(JSON.stringify(fixed)));
  const collisions = findDuctCollisions(reopened, ductScenePaths(reopened));
  for (const id of ids) {
    expect(collisions.has(id)).toBe(false);
    expect(ductRoute(reopened, reopened.ducts!.find((d) => d.id === id)!)).toEqual(ductRoute(fixed, fixed.ducts!.find((d) => d.id === id)!));
  }
}, 300_000);

it.skipIf(!existsSync(file))(
  "il progetto EDIL non lascia incroci tubo-tubo dopo la riparazione",
  () => {
    const project = parseProject(JSON.parse(readFileSync(file, "utf8")));
    expect(project.ducts!.length).toBeGreaterThan(0);
    expect(ductScenePaths(project).length).toBeGreaterThan(0);
    const before = tubeCollisions(project);

    const repaired = repairCollidingRoutes(project);

    const left = tubeCollisions(repaired);
    const codes = (p: Project, id: string) =>
      p.ducts?.find((duct) => duct.id === id)?.id.slice(0, 6) ?? id.slice(0, 6);
    expect(
      left.map(
        ([key, collision]) =>
          `${codes(repaired, key)} con ${collision.withIds.map((id) => codes(repaired, id)).join(", ")}: ${collision.message}`,
      ),
      `collisioni tubo-tubo rimaste: ${left.length} su ${before.length}`,
    ).toHaveLength(0);
  },
  300_000,
);
