import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  addGuidedTerminal,
} from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { hvacCatalog } from "@/domain/catalogs/hvac";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import {
  addPlenumOnMachine,
  addTerminalPlenum,
  attachDirectTerminal,
  connectPlenum,
  syncAttachedPlenums,
} from "./attached-plenums";
import { placeMachineOnPlan } from "./graphic-installation";
import { machinePlenumGeometry } from "./machine-plenum";
import {
  machinePlenum,
  placedPlenumGeometry,
  placeSupplyPlenum,
} from "./placement";
import type { PlenumBranch } from "./plenum";

/** Macchina con plenum di mandata e due bocchette: due stacchi reali. */
function fixture() {
  let p = guidedProjectFixture();
  const system = p.hvacSystems[0];
  const room = p.rooms.find((r) => r.id === system.roomIds[0])!;
  p = placeMachineOnPlan(p, system.id, room.id, room.centroid);
  const unitId = p.hvacSystems[0].indoorUnits[0].id;
  p = addPlenumOnMachine(p, unitId);
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EBLS")!
    .variants.find((v) => v.id === "ecoclima-ebls-400x200")!;
  const operatingPointIndex = variant.operatingPoints.findIndex(
    (op) => op.quality === "valid" && (!op.use || op.use === "supply"),
  );
  for (let i = 0; i < 2; i++) {
    p = addOperatorTerminal(p, {
      familyCode: "EBLS",
      variantId: variant.id,
      operatingPointIndex,
      roomId: room.id,
      systemId: system.id,
      use: "supply",
      mounting: "ceiling",
      lengthMm: 400,
      position: {
        x: room.centroid.x + (i - 0.5) * 0.9,
        y: room.centroid.y + 1,
      },
    } as Parameters<typeof addOperatorTerminal>[1]);
    p = addTerminalPlenum(p, p.airTerminals.at(-1)!.id);
  }
  const machine = p.plenums.find(
    (pl) => pl.use === "supply" && pl.systemId === system.id,
  )!;
  return { p, machineId: machine.id };
}

function withSides(
  p: ReturnType<typeof fixture>["p"],
  id: string,
  connectionPositions: ("left" | "right" | "front")[],
) {
  return {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === id ? { ...pl, connectionPositions } : pl,
    ),
  };
}

it("di default il plenum macchina tiene gli stacchi sulla faccia frontale", () => {
  const { p, machineId } = fixture();
  const plenum = p.plenums.find((pl) => pl.id === machineId)!;
  const ports = placedPlenumGeometry(p, plenum)!.ports;
  expect(ports).toHaveLength(2);
  expect(ports.map((port) => port.face ?? "front")).toEqual(["front", "front"]);
});

it("uno stacco a sinistra e uno a destra sullo stesso plenum macchina", () => {
  const { p, machineId } = fixture();
  const next = withSides(p, machineId, ["left", "right"]);
  const plenum = next.plenums.find((pl) => pl.id === machineId)!;
  const ports = placedPlenumGeometry(next, plenum)!.ports;
  expect(ports.map((port) => port.face)).toEqual(["left", "right"]);
  expect(ports[0].centerMm[0]).toBeCloseTo(-plenum.widthMm / 2);
  expect(ports[1].centerMm[0]).toBeCloseTo(plenum.widthMm / 2);
  // Il collare resta dentro la profondità del corpo.
  expect(ports[0].centerMm[2]).toBeGreaterThan(0);
  expect(ports[0].centerMm[2]).toBeLessThan(plenum.depthMm);
});

it("un ramo invalido prima del valido: il valido tiene la faccia salvata del suo indice", () => {
  const { p, machineId } = fixture();
  // Il fixture ha rami [invalido (Ø null), valido Ø198]: il valido e' il n.2
  // e deve leggere sides[1], non la faccia frontale di default.
  const next = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === machineId
        ? {
            ...pl,
            portCount: 1,
            connectionPosition: "left" as const,
            connectionPositions: undefined,
          }
        : pl,
    ),
  };
  const plenum = next.plenums.find((pl) => pl.id === machineId)!;
  const ports = placedPlenumGeometry(next, plenum)!.ports;
  expect(ports).toHaveLength(1);
  expect(ports[0].face).toBe("left");
});

it("attachmentId vuoto come assente: sync scrive portCount e la geometria e' la stessa", () => {
  const { p, machineId } = fixture();
  const empty = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === machineId
        ? { ...pl, attachmentId: "", portCount: undefined }
        : pl,
    ),
  };
  const synced = syncAttachedPlenums(empty);
  const plenum = synced.plenums.find((pl) => pl.id === machineId)!;
  expect(plenum.portCount).toBe(2);
  expect(placedPlenumGeometry(synced, plenum)!.ports).toHaveLength(2);
});

/** Stacchi sintetici per provare la sola geometria. */
function branches(count: number, diameterMm: number): PlenumBranch[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `branch-${index}`,
    roomId: "room",
    roomName: "Ambiente",
    pointIndex: null,
    terminalIds: [],
    terminalModels: [],
    airflowM3h: 100,
    minimumDiameterMm: diameterMm,
    diameterMm,
    velocityMs: null,
    verified: true,
    geometryVerified: true,
  }));
}

const MACHINE = hvacCatalog.products[0];
const FOUR_160 = (face: "front" | "left") =>
  Array.from({ length: 4 }, () => face) as ("front" | "left")[];

it("quattro stacchi da 160 su faccia sinistra: colonna sulla profondità, non un mucchio", () => {
  const g = machinePlenumGeometry(
    branches(4, 160),
    MACHINE,
    undefined,
    undefined,
    "supply",
    undefined,
    false,
    FOUR_160("left"),
  );
  expect(g.ports).toHaveLength(4);
  expect(g.ports.every((port) => port.face === "left")).toBe(true);
  for (const port of g.ports) {
    expect(port.centerMm[0]).toBeCloseTo(-g.bodyWidthMm! / 2);
    expect(port.centerMm[1]).toBe(0);
  }
  // Quattro posizioni distinte, dal fronte della scatola verso il fondo.
  const z = g.ports.map((port) => port.centerMm[2]);
  expect(new Set(z.map((value) => value.toFixed(3))).size).toBe(4);
  for (let i = 1; i < z.length; i++) {
    expect(z[i]).toBeLessThan(z[i - 1]);
    expect(Math.abs(z[i] - z[i - 1])).toBeGreaterThanOrEqual(190 - 1e-6);
  }
  // edge*2 + 4*160 + 3*30, arrotondato al decimo.
  expect(g.boxDepthMm).toBeGreaterThanOrEqual(4 * 160 + 3 * 30 + 2 * 25);
  expect(g.boxDepthMm! % 10).toBe(0);
  // La transizione parte sempre dalla bocca della macchina.
  expect(g.transitionDepthMm).toBeGreaterThanOrEqual(0);
  expect(g.ports[0].centerMm[2]).toBeGreaterThan(g.transitionDepthMm!);
});

it("la colonna laterale usa tutta la profondità della scatola", () => {
  const g = machinePlenumGeometry(
    branches(2, 160),
    MACHINE,
    { minimumBoxDepthMm: 900 },
    undefined,
    "supply",
    undefined,
    false,
    ["left", "left"],
  );
  expect(g.boxDepthMm).toBe(900);
  const [front, back] = g.ports.map((port) => port.centerMm[2]);
  expect(g.transitionDepthMm! + g.boxDepthMm! - front).toBeCloseTo(25 + 80);
  expect(back - g.transitionDepthMm!).toBeCloseTo(25 + 80);
});

it("quattro stacchi da 160 chiesti frontali: gli eccedenti sui lati, corpo = attacco macchina", () => {
  // Bocca macchina 515: la fila di quattro non entra e non allarga il corpo.
  const narrow = hvacCatalog.products.find(
    (product) => product.indoorModel === "FBA35A9",
  )!;
  const g = machinePlenumGeometry(
    branches(4, 160),
    narrow,
    undefined,
    undefined,
    "supply",
    undefined,
    false,
    FOUR_160("front"),
  );
  expect(g.bodyWidthMm).toBe(g.inlet!.connectionWidthMm);
  expect(g.bodyWidthMm).toBeLessThanOrEqual(narrow.widthMm!);
  expect(g.ports.map((port) => port.face ?? "front")).toEqual([
    "front",
    "front",
    "right",
    "left",
  ]);
  for (const port of g.ports.filter((port) => !port.face))
    expect(
      Math.abs(port.centerMm[0]) + port.diameterMm / 2,
    ).toBeLessThanOrEqual(
      g.bodyWidthMm! / 2 - g.settings.edgeClearanceMm + 1e-6,
    );
  // Due stacchi per lato: la colonna allunga la profondità, a decine di mm.
  const six = machinePlenumGeometry(
    branches(6, 160),
    narrow,
    undefined,
    undefined,
    "supply",
    undefined,
    false,
    Array.from({ length: 6 }, () => "front") as "front"[],
  );
  expect(six.bodyWidthMm).toBe(g.bodyWidthMm);
  // Due stacchi per lato, a passo esterno del flessibile coibentato (160+2×25).
  expect(six.boxDepthMm).toBe(2 * 160 + 50 + 2 * 25);
  expect(six.boxDepthMm! % 10).toBe(0);
});

it("su un corpo largo 1200 i quattro stacchi arrivano ai bordi con passo uniforme", () => {
  const g = machinePlenumGeometry(
    branches(4, 160),
    MACHINE,
    { faceWidthMm: 1200 },
    undefined,
    "supply",
    undefined,
    false,
    FOUR_160("front"),
  );
  expect(g.bodyWidthMm).toBe(1200);
  const x = g.ports.map((port) => port.centerMm[0]);
  // Primo e ultimo centro a edge + raggio dal bordo del corpo.
  expect(600 - Math.abs(x[0])).toBeCloseTo(25 + 80, 0);
  expect(600 - Math.abs(x[3])).toBeCloseTo(25 + 80, 0);
  // Passo uniforme: (larghezza - 2*edge - 4*160) / 3 + 160.
  const step = (1200 - 2 * 25 - 4 * 160) / 3 + 160;
  expect(step).toBeGreaterThan(190);
  for (let i = 1; i < x.length; i++)
    expect(x[i] - x[i - 1]).toBeCloseTo(step, 5);
  for (const port of g.ports)
    expect(
      Math.abs(port.centerMm[0]) + port.diameterMm / 2,
    ).toBeLessThanOrEqual(600);
});

it("il plenum salvato prende il corpo comodo: 4 stacchi da 160 sul lato", () => {
  let p = guidedProjectFixture();
  const system = p.hvacSystems[0];
  const room = p.rooms.find((r) => r.id === system.roomIds[0])!;
  p = placeMachineOnPlan(p, system.id, room.id, room.centroid);
  p = placeSupplyPlenum(p, system.id);
  const machineId = p.plenums.find((pl) => !pl.attachmentId)!.id;
  const unitId = p.hvacSystems[0].indoorUnits[0].id;
  p = connectPlenum(p, machineId, unitId);
  // Macchina senza raccordo documentato: la scatola si quota sugli stacchi.
  delete p.hvacSystems[0].genericMachine!.dischargeConnection;
  const edited = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === machineId
        ? {
            ...pl,
            status: "manual" as const,
            portCount: 4,
            portDiameterMm: 160,
            connectionPositions: FOUR_160("left"),
          }
        : pl,
    ),
  };
  const synced = syncAttachedPlenums(edited, p);
  const saved = synced.plenums.find((pl) => pl.id === machineId)!;
  const geometry = placedPlenumGeometry(synced, saved)!;
  expect(geometry.boxDepthMm).toBeGreaterThanOrEqual(4 * 160 + 3 * 30 + 2 * 25);
  expect(geometry.boxDepthMm! % 10).toBe(0);
  // Stessa misura nel 3D, nei percorsi e nella distinta.
  expect(saved.depthMm).toBe(geometry.totalDepthMm);
  expect(saved.widthMm).toBe(geometry.bodyWidthMm);
  expect(saved.heightMm).toBe(geometry.bodyHeightMm);
  const ports = geometry.ports;
  expect(ports).toHaveLength(4);
  expect(ports.every((port) => port.face === "left")).toBe(true);
  expect(new Set(ports.map((port) => port.centerMm[2].toFixed(3))).size).toBe(
    4,
  );
  for (let i = 0; i < ports.length; i++)
    for (let j = i + 1; j < ports.length; j++)
      expect(
        Math.abs(ports[i].centerMm[2] - ports[j].centerMm[2]),
      ).toBeGreaterThanOrEqual(190 - 1e-6);
});

it("sulla faccia frontale la larghezza salvata resta l'attacco macchina e gli eccedenti vanno sui lati", () => {
  let p = guidedProjectFixture();
  const system = p.hvacSystems[0];
  const room = p.rooms.find((r) => r.id === system.roomIds[0])!;
  p = placeMachineOnPlan(p, system.id, room.id, room.centroid);
  p = placeSupplyPlenum(p, system.id);
  const machineId = p.plenums.find((pl) => !pl.attachmentId)!.id;
  p = connectPlenum(p, machineId, p.hvacSystems[0].indoorUnits[0].id);
  delete p.hvacSystems[0].genericMachine!.dischargeConnection;
  const edited = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === machineId
        ? {
            ...pl,
            status: "manual" as const,
            portCount: 4,
            portDiameterMm: 160,
            connectionPositions: Array.from(
              { length: 4 },
              () => "front",
            ) as "front"[],
          }
        : pl,
    ),
  };
  const synced = syncAttachedPlenums(edited, p);
  const saved = synced.plenums.find((pl) => pl.id === machineId)!;
  const geometry = placedPlenumGeometry(synced, saved)!;
  // Il corpo non si allarga per la fila: resta la bocca della macchina.
  expect(saved.widthMm).toBe(geometry.bodyWidthMm);
  expect(saved.widthMm).toBe(geometry.inlet!.connectionWidthMm);
  expect(saved.widthMm).toBeLessThanOrEqual(
    synced.hvacSystems[0].genericMachine!.widthMm!,
  );
  expect(geometry.ports).toHaveLength(4);
  const faces = geometry.ports.map((port) => port.face ?? "front");
  expect(faces.filter((face) => face === "front")).toHaveLength(3);
  expect(faces).toContain("right");
  for (const port of geometry.ports.filter((port) => !port.face))
    expect(
      Math.abs(port.centerMm[0]) + port.diameterMm / 2,
    ).toBeLessThanOrEqual(saved.widthMm / 2 - 25 + 1e-6);
});

it("un solo stacco senza raccordo macchina dichiarato ha ancora il corpo, non il solo filo", () => {
  let p = guidedProjectFixture();
  const system = p.hvacSystems[0];
  const room = p.rooms.find((r) => r.id === system.roomIds[0])!;
  p = placeMachineOnPlan(p, system.id, room.id, room.centroid);
  p = placeSupplyPlenum(p, system.id);
  const machineId = p.plenums.find((pl) => !pl.attachmentId)!.id;
  p = connectPlenum(p, machineId, p.hvacSystems[0].indoorUnits[0].id);
  delete p.hvacSystems[0].genericMachine!.dischargeConnection;
  // Macchina di ventilconvettore: il prodotto non quota la bocca di mandata.
  const edited = {
    ...p,
    hvacSystems: p.hvacSystems.map((s) =>
      s.id === system.id ? { ...s, productId: "aermec-fcz550po" } : s,
    ),
    plenums: p.plenums.map((pl) =>
      pl.id === machineId
        ? {
            ...pl,
            status: "manual" as const,
            portCount: 1,
            connectionPositions: ["front"] as "front"[],
          }
        : pl,
    ),
  };
  const synced = syncAttachedPlenums(edited, p);
  const saved = synced.plenums.find((pl) => pl.id === machineId)!;
  const geometry = placedPlenumGeometry(synced, saved);
  expect(geometry).not.toBeNull();
  expect(geometry!.bodyWidthMm).toBe(saved.widthMm);
  expect(geometry!.ports).toHaveLength(1);
});

it("ripresa bare: l'attacco è la faccia macchina, non il corpo salvato oversize", () => {
  let p = guidedProjectFixture();
  const system = p.hvacSystems[0];
  const room = p.rooms.find((r) => r.id === system.roomIds[0])!;
  p = placeMachineOnPlan(p, system.id, room.id, room.centroid);
  const unitId = p.hvacSystems[0].indoorUnits[0].id;
  p = addPlenumOnMachine(p, unitId);
  p = addPlenumOnMachine(p, unitId);
  const returnId = p.plenums.find((pl) => pl.use === "return")!.id;
  p = connectPlenum(p, returnId, unitId);
  // Macchina bare senza raccordo dichiarato (caso FCZ): niente dischargeConnection.
  delete p.hvacSystems[0].genericMachine!.dischargeConnection;
  const unit = p.hvacSystems[0].indoorUnits[0];
  // Corpo salvato più alto della macchina (come nel progetto S.P.: 300 vs 216).
  const edited = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === returnId
        ? {
            ...pl,
            status: "proposed" as const,
            heightMm: unit.heightMm + 84,
            depthMm: 360,
            portCount: 2,
            portDiameterMm: 248,
          }
        : pl,
    ),
  };
  const saved = edited.plenums.find((pl) => pl.id === returnId)!;
  const geometry = placedPlenumGeometry(edited, saved)!;
  // L'inlet resta la faccia della macchina: la scatola più alta nasce con una
  // transizione, non buttata contro la faccia.
  expect(geometry.inlet!.connectionHeightMm).toBe(unit.heightMm);
  expect(geometry.transitionDepthMm).toBeGreaterThan(0);
  // Posa coerente con la shell: stessa profondità totale, contatto sulla faccia.
  const rendered = machinePlenum(edited, system.id, "return")!;
  expect(rendered.depthMm).toBe(geometry.totalDepthMm);
  expect(rendered.heightMm).toBe(geometry.bodyHeightMm);
  const fwd = { x: Math.sin(unit.rotation), y: -Math.cos(unit.rotation) };
  const along =
    (rendered.position.x - unit.position.x) * fwd.x +
    (rendered.position.y - unit.position.y) * fwd.y;
  expect(along * 1000).toBeCloseTo((unit.depthMm + rendered.depthMm) / 2, 6);
});

const angleDiff = (a: number, b: number) =>
  Math.atan2(Math.sin(a - b), Math.cos(a - b));

it("plenum macchina manuale con rotazione stantia: sync la riallinea alla macchina", () => {
  const { p, machineId } = fixture();
  const unit = p.hvacSystems[0].indoorUnits[0];
  const edited = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === machineId
        ? {
            ...pl,
            status: "manual" as const,
            rotation: pl.rotation + Math.PI / 2,
          }
        : pl,
    ),
  };
  const saved = syncAttachedPlenums(edited).plenums.find(
    (pl) => pl.id === machineId,
  )!;
  expect(Math.abs(angleDiff(saved.rotation, unit.rotation))).toBeLessThan(
    1e-6,
  );
  // Asse del porto frontale allineato al forward della macchina.
  const machineFwd = {
    x: -Math.sin(unit.rotation),
    y: Math.cos(unit.rotation),
  };
  const portFwd = {
    x: -Math.sin(saved.rotation),
    y: Math.cos(saved.rotation),
  };
  expect(portFwd.x * machineFwd.x + portFwd.y * machineFwd.y).toBeGreaterThan(
    0,
  );
});

it("plenum macchina di ripresa con rotazione da mandata: sync la ruota di π", () => {
  let p = guidedProjectFixture();
  const system = p.hvacSystems[0];
  const room = p.rooms.find((r) => r.id === system.roomIds[0])!;
  p = placeMachineOnPlan(p, system.id, room.id, room.centroid);
  const unitId = p.hvacSystems[0].indoorUnits[0].id;
  p = addPlenumOnMachine(p, unitId);
  p = addPlenumOnMachine(p, unitId);
  const returnId = p.plenums.find((pl) => pl.use === "return")!.id;
  const unit = p.hvacSystems[0].indoorUnits[0];
  const edited = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === returnId
        ? { ...pl, status: "manual" as const, rotation: unit.rotation }
        : pl,
    ),
  };
  const saved = syncAttachedPlenums(edited).plenums.find(
    (pl) => pl.id === returnId,
  )!;
  expect(
    Math.abs(angleDiff(saved.rotation, unit.rotation + Math.PI)),
  ).toBeLessThan(1e-6);
});

it("plenum macchina manuale dal lato sbagliato: sync lo riposa sul forward", () => {
  const { p, machineId } = fixture();
  const unit = p.hvacSystems[0].indoorUnits[0];
  const mine = p.plenums.find((pl) => pl.id === machineId)!;
  const reflected = {
    x: 2 * unit.position.x - mine.position.x,
    y: 2 * unit.position.y - mine.position.y,
  };
  const edited = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === machineId
        ? { ...pl, status: "manual" as const, position: reflected }
        : pl,
    ),
  };
  const saved = syncAttachedPlenums(edited).plenums.find(
    (pl) => pl.id === machineId,
  )!;
  const fwd = { x: -Math.sin(unit.rotation), y: Math.cos(unit.rotation) };
  expect(
    (saved.position.x - unit.position.x) * fwd.x +
      (saved.position.y - unit.position.y) * fwd.y,
  ).toBeGreaterThan(0);
});

it("plenum macchina bloccato con rotazione stantia: sync non lo tocca", () => {
  const { p, machineId } = fixture();
  const before = p.plenums.find((pl) => pl.id === machineId)!;
  const edited = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === machineId
        ? {
            ...pl,
            status: "manual" as const,
            locked: true,
            rotation: pl.rotation + Math.PI / 2,
          }
        : pl,
    ),
  };
  const saved = syncAttachedPlenums(edited).plenums.find(
    (pl) => pl.id === machineId,
  )!;
  const stale = edited.plenums.find((pl) => pl.id === machineId)!;
  expect(saved.rotation).toBeCloseTo(before.rotation + Math.PI / 2);
  expect(saved.position).toEqual(stale.position);
});

/** EGA6 1000x300 a parete con plenum: stessa fixture di wall-cavity. */
function egaWallFixture() {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
    x: 3,
    y: 3,
  });
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EGA6")!
    .variants.find((v) => v.widthMm === 1000 && v.heightMm === 300)!;
  p = addOperatorTerminal(p, {
    familyCode: "EGA6",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "return"),
    ),
    roomId: p.rooms[0].id,
    systemId: p.hvacSystems[0].id,
    use: "return",
    mounting: "wall",
    lengthMm: 1000,
    position: p.rooms[0].centroid,
  } as Parameters<typeof addOperatorTerminal>[1]);
  return p;
}

it("plenum terminale a parete con rotazione stantia: sync la riallinea alla bocchetta", () => {
  let p = egaWallFixture();
  const terminalId = p.airTerminals.at(-1)!.id;
  p = addTerminalPlenum(p, terminalId);
  const plenum = p.plenums.find((pl) => pl.attachmentId === terminalId)!;
  const edited = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === plenum.id
        ? {
            ...pl,
            status: "manual" as const,
            rotation: pl.rotation + Math.PI / 2,
          }
        : pl,
    ),
  };
  const synced = syncAttachedPlenums(edited);
  const saved = synced.plenums.find((pl) => pl.id === plenum.id)!;
  const terminal = synced.airTerminals.find((t) => t.id === terminalId)!;
  const expected = terminal.rotation + (plenum.rotationOffset ?? 0);
  expect(Math.abs(angleDiff(saved.rotation, expected))).toBeLessThan(1e-6);
});

it("plenum terminale a parete dal lato sbagliato: sync lo riposa a parità di distanza", () => {
  let p = egaWallFixture();
  const terminalId = p.airTerminals.at(-1)!.id;
  p = addTerminalPlenum(p, terminalId);
  const plenum = p.plenums.find((pl) => pl.attachmentId === terminalId)!;
  const terminal = p.airTerminals.at(-1)!;
  const reflected = {
    x: 2 * terminal.position.x - plenum.position.x,
    y: 2 * terminal.position.y - plenum.position.y,
  };
  const distance = Math.hypot(
    reflected.x - terminal.position.x,
    reflected.y - terminal.position.y,
  );
  const edited = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.id === plenum.id
        ? { ...pl, status: "manual" as const, position: reflected }
        : pl,
    ),
  };
  const synced = syncAttachedPlenums(edited);
  const saved = synced.plenums.find((pl) => pl.id === plenum.id)!;
  const syncedTerminal = synced.airTerminals.find(
    (t) => t.id === terminalId,
  )!;
  const rotation = syncedTerminal.rotation + (plenum.rotationOffset ?? 0);
  const fwd = { x: Math.sin(rotation), y: -Math.cos(rotation) };
  expect(
    (saved.position.x - syncedTerminal.position.x) * fwd.x +
      (saved.position.y - syncedTerminal.position.y) * fwd.y,
  ).toBeGreaterThan(0);
  expect(
    Math.hypot(
      saved.position.x - syncedTerminal.position.x,
      saved.position.y - syncedTerminal.position.y,
    ),
  ).toBeCloseTo(distance, 1);
});

it("solo-sfilo su macchina generica senza raccordo: nessun porto provvisorio", () => {
  let p = guidedProjectFixture();
  const systemId = p.hvacSystems[0].id;
  p = placeMachineOnPlan(p, systemId, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = placeSupplyPlenum(p, systemId);
  delete p.hvacSystems[0].genericMachine!.dischargeConnection;
  const plenum = p.plenums.find(
    (item) => item.systemId === systemId && item.use === "supply",
  )!;
  p = attachDirectTerminal(p, plenum.id, p.airTerminals[0].id);
  const saved = p.plenums.find((item) => item.id === plenum.id)!;
  expect(placedPlenumGeometry(p, saved)?.ports).toHaveLength(0);
});
