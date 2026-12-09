import { expect, it } from "vitest";
import type { Project, Room, Wall } from "@/schemas/project";
import {
  addAdjacentRoom,
  addRectangle,
  createProject,
  recomputeProject,
  updateRoom,
} from "../project";
import { calculateBetaRoomLoad } from "./beta";
import { validateProject } from "../validation";
import { roomWallSpan } from "../geometry/placement";

function fixture() {
  const project = createProject("Beta");
  return addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Sala",
  });
}

function withWindow(project: ReturnType<typeof fixture>) {
  const room = project.rooms[0];
  return {
    ...project,
    openings: [
      ...project.openings,
      {
        id: "win-1",
        wallId: room.wallIds[0],
        floorId: room.floorId,
        offsetM: 0.5,
        widthM: 1,
        heightM: 1.2,
        type: "window" as const,
        sillHeightM: 0.9,
      },
    ],
  };
}

/** Atteso calcolato a mano: (trasmissione + ventilazione) × ΔT, ΔT = 20 − (−5). */
function expectedSingleRoom(project: ReturnType<typeof withWindow>) {
  const room = project.rooms[0];
  const params = project.projectSettings.thermalBeta;
  const deltaT = params.indoorTempC - params.outdoorDesignTempC;
  const windowAreaM2 = 1 * 1.2;
  const grossWallAreaM2 = room.perimeterM * room.heightM;
  const transmissionW =
    ((grossWallAreaM2 - windowAreaM2) * params.uExternalWallWm2k +
      windowAreaM2 * params.uWindowWm2k +
      room.netAreaM2 * params.uRoofWm2k +
      room.netAreaM2 * params.uFloorWm2k) *
    deltaT;
  const ventilationW =
    0.34 * params.airChangesPerHour * room.volumeM3 * deltaT;
  return { totalW: Math.round(transmissionW + ventilationW), transmissionW, ventilationW, deltaT };
}

it("calcola a mano pareti esterne, finestra, tetto, pavimento e ventilazione", () => {
  const project = withWindow(fixture());
  const room = project.rooms[0];
  const beta = calculateBetaRoomLoad(
    project,
    room,
    project.projectSettings.thermalBeta,
  );
  const expected = expectedSingleRoom(project);
  expect(beta.totalW).toBe(expected.totalW);
  expect(beta.transmissionW).toBeCloseTo(expected.transmissionW, 6);
  expect(beta.ventilationW).toBeCloseTo(expected.ventilationW, 6);
  expect(beta.deltaT).toBe(25);
  expect(beta.externalAreaM2).toBeCloseTo(
    room.perimeterM * room.heightM - 1.2,
    6,
  );
  expect(beta.roofAreaM2).toBeCloseTo(room.netAreaM2, 6);
  expect(beta.floorAreaM2).toBeCloseTo(room.netAreaM2, 6);
});

it("conventional invariato sullo stesso fixture; beta via recompute", () => {
  const conventional = withWindow(fixture());
  const room = conventional.rooms[0];
  expect(room.designLoadW).toBe(room.volumeM3 * 37);
  expect(conventional.projectSettings.thermalMethod).toBe("conventional");

  const betaProject = recomputeProject({
    ...conventional,
    projectSettings: {
      ...conventional.projectSettings,
      thermalMethod: "uni12831-beta",
    },
  });
  const betaRoom = betaProject.rooms[0];
  const beta = calculateBetaRoomLoad(
    betaProject,
    betaRoom,
    betaProject.projectSettings.thermalBeta,
    betaRoom.volumeM3,
  );
  expect(betaRoom.designLoadW).toBe(beta.totalW);
  expect(betaProject.rooms[0].volumeM3).toBe(room.volumeM3);
  expect(
    validateProject(betaProject).find((c) => c.code === "thermal")?.status,
  ).toBe("valid");
});

it("stanza esclusa: carico zero anche in beta", () => {
  const base = withWindow(fixture());
  const betaProject = {
    ...base,
    projectSettings: {
      ...base.projectSettings,
      thermalMethod: "uni12831-beta" as const,
    },
  };
  const excluded = updateRoom(betaProject, betaProject.rooms[0].id, {
    conditioningExclusion: { reason: "Ripostiglio" },
  });
  expect(excluded.rooms[0].designLoadW).toBe(0);
});

it("divisorio verso stanza esclusa usa U_internalExcluded, verso climatizzata zero", () => {
  let project = fixture();
  project = addAdjacentRoom(project, project.rooms[0].wallIds[0], 3, "Camera", 2.7);
  const betaBase = {
    ...project,
    projectSettings: {
      ...project.projectSettings,
      thermalMethod: "uni12831-beta" as const,
    },
  };
  betaBase.rooms.find((r) => r.name === "Camera")!.conditioningExclusion = {
    reason: "Lavanderia",
  };
  const rec = recomputeProject(betaBase);
  const sala = rec.rooms.find((r) => r.name === "Sala")!;
  const camera = rec.rooms.find((r) => r.name === "Camera")!;
  const params = rec.projectSettings.thermalBeta;
  const deltaT = params.indoorTempC - params.outdoorDesignTempC;
  const sharedAreaM2 = sala.wallIds
    .filter((id) => camera.wallIds.includes(id))
    .reduce((sum, id) => {
      const wall = rec.walls.find((w) => w.id === id)!;
      return sum + (roomWallSpan(sala, wall)?.lengthM ?? 0) * sala.heightM;
    }, 0);
  expect(sharedAreaM2).toBeGreaterThan(0);
  const transmissionW =
    ((sala.perimeterM * sala.heightM - sharedAreaM2) *
      params.uExternalWallWm2k +
      sharedAreaM2 * params.uInternalExcludedWm2k +
      sala.netAreaM2 * (params.uRoofWm2k + params.uFloorWm2k)) *
    deltaT;
  const ventilationW =
    0.34 * params.airChangesPerHour * sala.volumeM3 * deltaT;
  expect(sala.designLoadW).toBe(
    Math.round(transmissionW + ventilationW),
  );
});

function rawRoom(overrides: Partial<Room> & Pick<Room, "id" | "floorId" | "polygon">): Room {
  return {
    name: overrides.id,
    wallIds: [],
    geometryStatus: "closed",
    netAreaM2: 12,
    perimeterM: 14,
    centroid: { x: 2, y: 1.5 },
    heightM: 2.7,
    ceilingHeightM: null,
    volumeM3: 32.4,
    designLoadW: 0,
    systemType: "none",
    supplyPoints: 1,
    returnPoints: 1,
    usage: "",
    ...overrides,
  };
}

it("lato condiviso metà con esclusa e metà con climatizzata: quote pesate per segmento", () => {
  const base = fixture();
  const floorId = base.floors[0].id;
  const wall = (
    id: string,
    start: { x: number; y: number },
    end: { x: number; y: number },
  ): Wall => ({
    id,
    floorId,
    start,
    end,
    thickness: 0.2,
    type: "ESTERNO",
    height: null,
    locked: false,
  });
  // Assi muro a 0,1 m dalle facce interne (mezzo spessore 0,2/2), così
  // roomWallSpan trova gli span reali di Sala e dei due vicini.
  const walls = [
    wall("w-shared", { x: 4.1, y: 0 }, { x: 4.1, y: 3 }),
    wall("w-sud", { x: 0, y: 0 }, { x: 4.1, y: 0 }),
    wall("w-nord", { x: 0, y: 3 }, { x: 4.1, y: 3 }),
    wall("w-ovest", { x: 0, y: 0 }, { x: 0, y: 3 }),
  ];
  const sala = rawRoom({
    id: "sala",
    floorId,
    name: "Sala",
    polygon: [
      { x: 0.1, y: 0.1 },
      { x: 4, y: 0.1 },
      { x: 4, y: 2.9 },
      { x: 0.1, y: 2.9 },
    ],
    wallIds: ["w-shared", "w-sud", "w-nord", "w-ovest"],
    netAreaM2: 3.9 * 2.8,
    perimeterM: 2 * (3.9 + 2.8),
    volumeM3: 3.9 * 2.8 * 2.7,
  });
  const esclusa = rawRoom({
    id: "esclusa",
    floorId,
    name: "Lavanderia",
    polygon: [
      { x: 4.2, y: 0.1 },
      { x: 6, y: 0.1 },
      { x: 6, y: 1.5 },
      { x: 4.2, y: 1.5 },
    ],
    wallIds: ["w-shared"],
    conditioningExclusion: { reason: "Lavanderia" },
  });
  const climatizzata = rawRoom({
    id: "climatizzata",
    floorId,
    name: "Camera",
    polygon: [
      { x: 4.2, y: 1.5 },
      { x: 6, y: 1.5 },
      { x: 6, y: 2.9 },
      { x: 4.2, y: 2.9 },
    ],
    wallIds: ["w-shared"],
  });
  const project: Project = {
    ...base,
    walls,
    rooms: [sala, esclusa, climatizzata],
    openings: [],
  };
  const params = project.projectSettings.thermalBeta;
  const deltaT = params.indoorTempC - params.outdoorDesignTempC;
  // Pareti esterne Sala: sud 3,9 + nord 3,9 + ovest 2,8 = 10,6 m × 2,7.
  const externalAreaM2 = 10.6 * 2.7;
  // Lato condiviso: 2,8 m × 2,7, metà verso esclusa (U interna), metà verso
  // climatizzata (0). Piano unico: tetto e pavimento entrambi pieni.
  const sharedExcludedAreaM2 = 1.4 * 2.7;
  const transmissionW =
    (externalAreaM2 * params.uExternalWallWm2k +
      sharedExcludedAreaM2 * params.uInternalExcludedWm2k +
      sala.netAreaM2 * (params.uRoofWm2k + params.uFloorWm2k)) *
    deltaT;
  const ventilationW =
    0.34 * params.airChangesPerHour * sala.volumeM3 * deltaT;
  const beta = calculateBetaRoomLoad(project, sala, params);
  expect(beta.externalAreaM2).toBeCloseTo(externalAreaM2, 6);
  expect(beta.totalW).toBe(Math.round(transmissionW + ventilationW));
});

it("piano intermedio: tetto verso esclusa sopra = U_roof sulla quota, verso climatizzata = 0", () => {
  const base = fixture();
  const floor1 = base.floors[0].id;
  const floor2 = "floor-2";
  const rect = (x: number, w: number) => [
    { x, y: 0 },
    { x: x + w, y: 0 },
    { x: x + w, y: 3 },
    { x, y: 3 },
  ];
  const project: Project = {
    ...base,
    floors: [
      ...base.floors,
      {
        id: floor2,
        name: "Primo piano",
        elevationM: 3,
        scaleVerified: true,
        background: null,
        importAnalysis: null,
      },
    ],
    walls: [],
    openings: [],
    rooms: [
      rawRoom({ id: "sotto-esclusa", floorId: floor1, polygon: rect(0, 4) }),
      rawRoom({
        id: "sopra-esclusa",
        floorId: floor2,
        polygon: rect(0, 4),
        conditioningExclusion: { reason: "Soffitta" },
      }),
      rawRoom({ id: "sotto-cond", floorId: floor1, polygon: rect(8, 4) }),
      rawRoom({ id: "sopra-cond", floorId: floor2, polygon: rect(8, 4) }),
      rawRoom({ id: "sotto-parziale", floorId: floor1, polygon: rect(20, 4) }),
      rawRoom({ id: "sopra-parziale", floorId: floor2, polygon: rect(20, 2) }),
    ],
  };
  const params = project.projectSettings.thermalBeta;
  const byId = (id: string) => project.rooms.find((r) => r.id === id)!;

  // Stessa impronta esclusa sopra: tutta la quota tetto è gravata da U_roof.
  const sottoEsclusa = calculateBetaRoomLoad(project, byId("sotto-esclusa"), params);
  expect(sottoEsclusa.roofAreaM2).toBeCloseTo(12, 6);
  // Climatizzata sopra con stessa impronta: nessuna quota gravata.
  const sottoCond = calculateBetaRoomLoad(project, byId("sotto-cond"), params);
  expect(sottoCond.roofAreaM2).toBeCloseTo(0, 6);
  // Copertura parziale (metà impronta climatizzata): l'altra metà resta
  // gravata come esterna.
  const sottoParziale = calculateBetaRoomLoad(
    project,
    byId("sotto-parziale"),
    params,
  );
  expect(sottoParziale.roofAreaM2).toBeCloseTo(6, 6);
  // Piano più alto: nessun piano sopra, tetto tutto esterno.
  const sopraCond = calculateBetaRoomLoad(project, byId("sopra-cond"), params);
  expect(sopraCond.roofAreaM2).toBeCloseTo(12, 6);
  // Pavimento del piano terra: nessun piano sotto, tutto gravato da U_floor.
  expect(sottoCond.floorAreaM2).toBeCloseTo(12, 6);
});
