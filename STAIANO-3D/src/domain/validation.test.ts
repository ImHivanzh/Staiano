import { describe, expect, it } from "vitest";
import { addRectangle, createProject, updateRoom } from "./project";
import { upsertFloorHeatingSystem } from "./floor-heating/apply";
import {
  projectProgress,
  resolveCheckTarget,
  validateProject,
  filterProjectChecks,
} from "./validation";
import { saveOpening } from "./geometry/openings";
import { radiatorProducts } from "./catalogs/radiators";
import { sizeRadiators } from "./radiators/size";
import { applyRadiatorSolution } from "./radiators/apply";
import {
  guidedProjectFixture,
  addGuidedTerminal,
} from "../../tests/guided-fixture";
import { placeDuctedMachine, placeSupplyPlenum } from "./ducted/placement";
import { placeMachineOnPlan } from "./ducted/graphic-installation";
import {
  insertPlenum,
  connectPlenum,
  syncAttachedPlenums,
} from "./ducted/attached-plenums";

function roomProject() {
  const project = createProject();
  return addRectangle(project, project.floors[0].id, {
    width: 4.2,
    length: 3.8,
    height: 2.7,
    name: "Studio",
  });
}

function radiatorProject() {
  const project = roomProject();
  const solution = sizeRadiators(
    project.rooms[0].designLoadW,
    radiatorProducts.filter((product) => product.id === "global-vip-600"),
    50,
    { manufacturer: "Global", family: "VIP", numberOfRadiators: 1 },
  )[0];
  return applyRadiatorSolution(project, project.rooms[0].id, solution, null);
}

describe("project completeness", () => {
  it("distinguishes verified geometry from a room without equipment", () => {
    const project = roomProject();
    const checks = validateProject(project);
    expect(checks).toContainEqual(
      expect.objectContaining({
        code: "systemConfiguration",
        status: "warning",
        entityId: project.rooms[0].id,
      }),
    );
    expect(projectProgress(project, checks)).toEqual({
      geometryVerified: true,
      status: "warning",
      label: "Impianti da completare: 1",
    });
    project.rooms[0].systemType = "radiator";
    expect(validateProject(project)).toContainEqual(
      expect.objectContaining({
        code: "systemConfiguration",
        status: "warning",
      }),
    );
  });

  it("checks actual equipment, keeps technical warnings and rechecks after removal", () => {
    const project = radiatorProject();
    expect(projectProgress(project, validateProject(project))).toMatchObject({
      geometryVerified: true,
      status: "valid",
      label: "Pronto per dossier preliminare",
    });
    project.radiators = [];
    expect(projectProgress(project, validateProject(project)).status).toBe(
      "invalid",
    );
    expect(validateProject(project)).toContainEqual(
      expect.objectContaining({
        code: "systemConfiguration",
        status: "warning",
      }),
    );
  });

  it("stanza a pavimento radiante configurata: niente warning da completare", () => {
    const base = roomProject();
    const project = upsertFloorHeatingSystem(base, {
      roomId: base.rooms[0].id,
      options: { supplyTempC: 45, returnTempC: 40, maxSurfaceTempC: 35 },
    });
    const checks = validateProject(project).filter(
      (c) =>
        c.code === "systemConfiguration" &&
        c.entityId === project.rooms[0].id,
    );
    expect(checks).toHaveLength(1);
    expect(checks[0].status).toBe("valid");
    // Dimensionamento fattibile alle temperature di default: nessun check radiante.
    expect(
      validateProject(project).filter((c) => c.code === "floorHeating"),
    ).toEqual([]);
  });

  it("stanza esclusa con riga radiante: equipment escluso segnalato, nessun check di design", () => {
    const base = roomProject();
    let project = upsertFloorHeatingSystem(base, {
      roomId: base.rooms[0].id,
    });
    project = updateRoom(project, project.rooms[0].id, {
      conditioningExclusion: { reason: "Ambiente non climatizzato" },
    });
    expect(project.rooms[0].designLoadW).toBe(0);
    const checks = validateProject(project);
    expect(checks).toContainEqual(
      expect.objectContaining({
        code: "excludedRoomEquipment",
        status: "warning",
        entityId: project.rooms[0].id,
      }),
    );
    expect(checks.filter((c) => c.code === "floorHeating")).toEqual([]);
  });

  it("pavimento radiante infattibile (carico enorme): issue presente", () => {
    const base = roomProject();
    const project = upsertFloorHeatingSystem(base, {
      roomId: base.rooms[0].id,
    });
    project.rooms[0].designLoadW = 500_000;
    const checks = validateProject(project).filter(
      (c) => c.code === "floorHeating",
    );
    expect(checks).toHaveLength(1);
    expect(checks[0].status).toBe("warning");
    expect(checks[0].message).toContain("temperatura superficiale");
  });

  it("pavimento radiante con parametri fuori intervallo: issue invalid invece di crash", () => {
    const base = roomProject();
    const project = upsertFloorHeatingSystem(base, {
      roomId: base.rooms[0].id,
      options: { supplyTempC: 35, returnTempC: 30, activeAreaFraction: 2 },
    });
    const checks = validateProject(project).filter(
      (c) => c.code === "floorHeating",
    );
    expect(checks).toHaveLength(1);
    expect(checks[0].status).toBe("invalid");
    expect(checks[0].message).toContain("parametri non validi");
  });

  it("designLoadW = 0 con riga radiante: nessun crash e nessun check di design", () => {
    const base = roomProject();
    const project = upsertFloorHeatingSystem(base, {
      roomId: base.rooms[0].id,
    });
    project.rooms[0].designLoadW = 0;
    let checks: ReturnType<typeof validateProject> = [];
    expect(() => {
      checks = validateProject(project);
    }).not.toThrow();
    expect(checks.filter((c) => c.code === "floorHeating")).toEqual([]);
  });

  it("does not mark an empty project or an uncalibrated floor as ready", () => {
    const empty = createProject();
    expect(projectProgress(empty, validateProject(empty))).toMatchObject({
      geometryVerified: false,
      label: "Ambienti da definire",
    });
    const project = roomProject();
    project.floors[0].scaleVerified = false;
    expect(projectProgress(project, validateProject(project))).toMatchObject({
      geometryVerified: false,
      status: "invalid",
      label: "Errori da correggere",
    });
  });

  it("recognizes a ducted machine shared by rooms without requiring one machine per room", () => {
    const base = guidedProjectFixture();
    const project = placeDuctedMachine(base, base.hvacSystems[0].id);
    const secondRoom = {
      ...project.rooms[0],
      id: "second-room",
      name: "Camera",
    };
    project.rooms.push(secondRoom);
    project.hvacSystems[0].roomIds.push(secondRoom.id);
    expect(
      validateProject(project)
        .filter((check) => check.code === "systemConfiguration")
        .every((check) => check.status === "valid"),
    ).toBe(true);
  });

  it("treats a fan-coil room served by a ducted fan coil placed elsewhere as configured", () => {
    const base = guidedProjectFixture();
    const project = placeDuctedMachine(base, base.hvacSystems[0].id);
    const room = project.rooms[0];
    room.systemType = "fanCoil";
    project.fanCoils = [];
    const check = validateProject(project).find(
      (item) =>
        item.code === "systemConfiguration" && item.entityId === room.id,
    );
    expect(check?.status).toBe("valid");
    project.hvacSystems[0].roomIds = [];
    expect(
      validateProject(project).find(
        (item) =>
          item.code === "systemConfiguration" && item.entityId === room.id,
      )?.status,
    ).toBe("warning");
  });

  it("reuses the check of the same project object until its content changes", () => {
    const project = roomProject();
    const first = validateProject(project);
    const second = validateProject(project);
    expect(second).toEqual(first);
    // Stessa voce, non una copia ricalcolata: la cache ha risposto.
    expect(second[0]).toBe(first[0]);
    project.floors[0].scaleVerified = false;
    const changed = validateProject(project);
    expect(changed).not.toEqual(first);
    expect(changed[0]).not.toBe(first[0]);
    expect(validateProject(roomProject())[0]).not.toBe(changed[0]);
  });
});

describe("check navigation", () => {
  it("resolves floor, room, opening wall and device; rejects stale identifiers", () => {
    const base = radiatorProject();
    const project = saveOpening(base, base.walls[0].id, {
      type: "door",
      offsetM: 2,
      widthM: 0.8,
      heightM: 2.1,
      sillHeightM: null,
    });
    expect(resolveCheckTarget(project, project.floors[0].id)).toEqual({
      floorId: project.floors[0].id,
      selection: null,
    });
    for (const [id, kind] of [
      [project.rooms[0].id, "room"],
      [project.walls[0].id, "wall"],
      [project.radiators[0].id, "device"],
    ])
      expect(resolveCheckTarget(project, id)).toEqual({
        floorId: project.floors[0].id,
        selection: { kind, id },
      });
    expect(
      resolveCheckTarget(project, project.openings[0].id)?.selection,
    ).toEqual({
      kind: "wall",
      id: project.walls[0].id,
    });
    expect(resolveCheckTarget(project, undefined)).toBeNull();
    expect(resolveCheckTarget(project, "removed-object")).toBeNull();
  });

  it("resolves a system to its machine on the correct floor", () => {
    const base = guidedProjectFixture();
    const project = placeDuctedMachine(base, base.hvacSystems[0].id);
    const machine = project.hvacSystems[0].indoorUnits[0];
    expect(resolveCheckTarget(project, project.hvacSystems[0].id)).toEqual({
      floorId: machine.floorId,
      selection: { kind: "device", id: machine.id },
    });
    project.hvacSystems[0].indoorUnits = [];
    expect(
      resolveCheckTarget(project, project.hvacSystems[0].id)?.selection,
    ).toEqual({
      kind: "room",
      id: project.rooms[0].id,
    });
  });
});

describe("ductConnection causes", () => {
  /** Macchina, bocchetta e plenum piazzati con un flessibile di percorso valido. */
  function ductedFixture() {
    let p = guidedProjectFixture();
    p.rooms[0].ceilingHeightM = 2.4;
    p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
      x: 3,
      y: 3,
    });
    p = addGuidedTerminal(p, 2000, "EDLS", "ceiling");
    p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
    p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
    return placeSupplyPlenum(p, p.hvacSystems[0].id);
  }

  const connectionCheck = (project: ReturnType<typeof ductedFixture>) =>
    validateProject(project).find(
      (check) =>
        check.code === "ductConnection" &&
        check.entityId === project.ducts![0].id,
    );

  it("plenumId orfano: la causa specifica resta un warning", () => {
    const p = ductedFixture();
    expect(connectionCheck(p)).toBeUndefined();
    p.ducts![0].plenumId = "missing-plenum";
    const check = connectionCheck(p);
    expect(check?.status).toBe("warning");
    expect(check?.message).toMatch(/riferimento orfano/);
  });

  it("stacco assente dalla geometria piazzata del plenum", () => {
    const p = ductedFixture();
    const machinePlenumBody = p.plenums.find(
      (plenum) => !plenum.attachmentId && !plenum.directTerminalId,
    )!;
    p.ducts![0].plenumId = machinePlenumBody.id;
    p.ducts![0].branchId = "bogus:0";
    expect(connectionCheck(p)?.message).toMatch(/geometria piazzata/);
  });

  it("percorso manuale senza plenum macchina: raccordo impossibile", () => {
    const p = ductedFixture();
    const machinePlenumBody = p.plenums.find(
      (plenum) => !plenum.attachmentId && !plenum.directTerminalId,
    )!;
    p.plenums = p.plenums.filter((plenum) => plenum.id !== machinePlenumBody.id);
    // Senza sistema ducted `machinePlenum` non sintetizza la proposta.
    (p.hvacSystems[0] as unknown as { type: string }).type = "split";
    p.ducts![0].routing = "manual";
    expect(connectionCheck(p)?.message).toMatch(
      /raccordo del percorso manuale/,
    );
  });

  it("nessuno stacco macchina verso la bocchetta: stacchi sbilanciati", () => {
    let p = ductedFixture();
    // Il plenum macchina del fixture non ha `attachmentId`: con una sola
    // unità interna il resolver lo risolve e la geometria piazzata conta
    // davvero gli stacchi verso la bocchetta. Con due unità il resolver
    // rifiuta (non indovina la prima), il sync non riconta e la geometria
    // è nulla: nessuno stacco verificato, validation segnala lo sbilancio.
    p.hvacSystems[0].indoorUnits.push({
      ...p.hvacSystems[0].indoorUnits[0],
      id: "seconda-unita",
    });
    const terminalPlenumBody = p.plenums.find(
      (plenum) => plenum.attachmentId === p.airTerminals[0].id,
    )!;
    terminalPlenumBody.portCount = 2;
    p = syncAttachedPlenums(p);
    const machinePlenumBody = p.plenums.find(
      (plenum) => !plenum.attachmentId && !plenum.directTerminalId,
    )!;
    machinePlenumBody.portCount = 3;
    // Rami non verificati (Ø null): `calculatePlenum` non ha stacchi complete
    // verso la bocchetta, quindi il messaggio di sbilanciamento resta.
    p.airTerminals[0].decisionOrigin = "calculated";
    p.ducts = p.ducts!.map((duct) => ({
      ...duct,
      plenumId: terminalPlenumBody.id,
      branchId: `${terminalPlenumBody.id}:1`,
    }));
    expect(connectionCheck(p)?.message).toMatch(
      /nessuno stacco del plenum macchina parte verso/,
    );
  });

  it("macchina multi-unità senza attachmentId: gli stacchi complete escludono il falso 'nessuno stacco'", () => {
    let p = ductedFixture();
    // Due unità: il resolver rifiuta il plenum macchina senza `attachmentId`
    // e la geometria piazzata è nulla (dichiarati 2, rami calcolati 1).
    // `calculatePlenum` ha comunque uno stacco verso la bocchetta: niente
    // falso positivo "nessuno stacco del plenum macchina parte verso".
    p.hvacSystems[0].indoorUnits.push({
      ...p.hvacSystems[0].indoorUnits[0],
      id: "seconda-unita",
    });
    const machinePlenumBody = p.plenums.find(
      (plenum) => !plenum.attachmentId && !plenum.directTerminalId,
    )!;
    machinePlenumBody.portCount = 2;
    // starts>=1 dal complete e branch<starts: cade sul messaggio flessibili,
    // non sul falso "nessuno stacco" e non sparisce del tutto.
    const check = connectionCheck(p);
    expect(check).toBeDefined();
    expect(check!.message).toMatch(/nessun percorso flessibile possibile/);
    expect(check!.message).not.toMatch(
      /nessuno stacco del plenum macchina parte verso/,
    );
  });
});

describe("check filters", () => {
  it("shows problems first, filters by status, and keeps general checks visible", () => {
    const project = roomProject();
    const otherFloor = {
      ...project.floors[0],
      id: "another-floor",
      name: "Altro piano",
    };
    project.floors.push(otherFloor);
    const otherRoom = {
      ...project.rooms[0],
      id: "another-room",
      floorId: otherFloor.id,
      name: "Camera",
    };
    project.rooms.push(otherRoom);
    const checks = [
      {
        code: "name",
        status: "warning" as const,
        entityId: otherRoom.id,
        message: "Altro ambiente",
      },
      {
        code: "geometry",
        status: "valid" as const,
        entityId: project.rooms[0].id,
        message: "Valido",
      },
      {
        code: "power",
        status: "invalid" as const,
        entityId: project.rooms[0].id,
        message: "Potenza",
      },
      {
        code: "overlap",
        status: "warning" as const,
        message: "Controllo generale",
      },
    ];
    expect(
      filterProjectChecks(project, checks, {
        status: "problems",
        floorId: "",
        roomId: "",
      }).map((check) => check.code),
    ).toEqual(["power", "name", "overlap"]);
    expect(
      filterProjectChecks(project, checks, {
        status: "all",
        floorId: project.floors[0].id,
        roomId: project.rooms[0].id,
      }).map((check) => check.code),
    ).toEqual(["power", "overlap", "geometry"]);
    expect(
      filterProjectChecks(project, checks, {
        status: "invalid",
        floorId: otherFloor.id,
        roomId: otherRoom.id,
      }),
    ).toEqual([]);
  });

  it("finds opening checks through the wall and shared system checks through all served rooms", () => {
    const base = guidedProjectFixture();
    let project = placeDuctedMachine(base, base.hvacSystems[0].id);
    const originalRoom = project.rooms[0];
    project = addRectangle(project, project.floors[0].id, {
      width: 4,
      length: 3,
      height: 2.7,
      name: "Camera",
      origin: { x: 12, y: 0 },
    });
    const second = project.rooms.find((room) => room.id !== originalRoom.id)!;
    project.hvacSystems[0].roomIds.push(second.id);
    project = saveOpening(project, originalRoom.wallIds[0], {
      type: "door",
      offsetM: 1,
      widthM: 0.8,
      heightM: 2.1,
      sillHeightM: null,
    });
    const checks = [
      {
        code: "machinePower",
        status: "warning" as const,
        entityId: project.hvacSystems[0].id,
        message: "Macchina",
      },
      {
        code: "openingDimensions",
        status: "invalid" as const,
        entityId: project.openings[0].id,
        message: "Porta",
      },
    ];
    expect(
      filterProjectChecks(project, checks, {
        status: "all",
        floorId: "",
        roomId: second.id,
      }).map((check) => check.code),
    ).toEqual(["machinePower"]);
    expect(
      filterProjectChecks(project, checks, {
        status: "all",
        floorId: "",
        roomId: originalRoom.id,
      }).map((check) => check.code),
    ).toEqual(["openingDimensions", "machinePower"]);
  });
});
