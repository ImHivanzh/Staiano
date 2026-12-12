import { expect, it } from "vitest";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import {
  wallLevelOf,
  wallTerminalElevationM,
} from "@/domain/air-terminals/wall-level";
import { copyCategory, copyDeviceProperties } from "./copy-properties";
import { addRectangle, createProject } from "@/domain/project";
import {
  radiatorCatalogs,
  radiatorProductAtVersion,
  radiatorProducts,
} from "@/domain/catalogs/radiators";
import {
  radiatorHeightUpperBoundMm,
  sizeRadiators,
} from "@/domain/radiators/size";
import { applyFanCoil } from "@/domain/fan-coils/apply";
import { applyRadiatorSolution } from "@/domain/radiators/apply";
import { placeEquipmentDraft } from "@/domain/geometry/equipment-draft";
import { createInstallation } from "@/domain/installations";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { projectSchema } from "@/schemas/project";

/** Due radiatori salvati veri (catalogo Global VIP) nella stessa stanza. */
function radiatorFixture() {
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, {
    width: 5,
    length: 4,
    height: 3,
    name: "Studio",
  });
  const room = p.rooms[0];
  const solution = sizeRadiators(
    room.designLoadW,
    radiatorProducts.filter(
      (v) => v.manufacturer === "Global" && v.family === "VIP",
    ),
    50,
    { manufacturer: "Global", family: "VIP", numberOfRadiators: 2 },
  )[0];
  p = applyRadiatorSolution(p, room.id, solution, null);
  const [source, target] = p.radiators;
  return {
    ...p,
    radiators: p.radiators.map((r) =>
      r.id === source.id
        ? { ...r, finishes: { bodyColorId: "rosso-copia" } }
        : r.id === target.id
          ? {
              ...r,
              widthMm: source.widthMm,
              depthMm: source.depthMm,
              heightMm: source.heightMm,
              elements: 1,
              outputW: 1,
              finishes: { bodyColorId: "blu-originale" },
            }
          : r,
    ),
  };
}

/**
 * Taglia attesa dalla quota della stanza destinazione: stessa variante e ΔT
 * del modello, elementi commerciali minimi che coprono
 * designLoadW/punti. Usata dove i punti si contano a mano nel commento.
 */
function expectedRadiatorSize(
  source: ReturnType<typeof radiatorFixture>["radiators"][number],
  destRoom: ReturnType<typeof radiatorFixture>["rooms"][number],
  pointCount: number,
) {
  const variant = radiatorProductAtVersion(
    source.productId,
    source.catalogVersion,
  )!;
  const quotaW = destRoom.designLoadW / pointCount;
  const [solution] = sizeRadiators(quotaW, [variant], source.deltaTK, {
    manufacturer: variant.manufacturer,
    family: variant.family,
    numberOfRadiators: 1,
    maxHeightMm: Math.min(
      variant.heightMm,
      radiatorHeightUpperBoundMm(destRoom),
    ),
  });
  return {
    variant,
    quotaW,
    elements: solution.elements[0],
    widthMm: solution.widthsMm[0],
    outputW: solution.totalPowerW,
  };
}

it("la bocchetta a parete si mette in alto o in basso e la quota segue la scelta", () => {
  const base = guidedProjectFixture();
  const system = base.hvacSystems[0];
  // Griglia di ripresa a parete: famiglia EGQ, primo punto valido di catalogo.
  const family = airTerminalCatalog.families.find((f) => f.familyCode === "EGQ")!;
  const variant = family.variants.find((v) =>
    v.operatingPoints.some((op) => op.quality === "valid"),
  )!;
  const operatingPointIndex = variant.operatingPoints.findIndex(
    (op) => op.quality === "valid",
  );
  const make = (wallLevel?: "high" | "low") =>
    addOperatorTerminal(base, {
      familyCode: "EGQ",
      variantId: variant.id,
      operatingPointIndex,
      roomId: system.roomIds[0],
      systemId: system.id,
      use: "return",
      mounting: "wall",
      lengthMm: variant.widthMm ?? 300,
      wallLevel,
    }).airTerminals.at(-1)!;
  const high = make("high"),
    low = make("low");
  expect(wallLevelOf(high.elevationM, high.heightMm)).toBe("high");
  expect(wallLevelOf(low.elevationM, low.heightMm)).toBe("low");
  expect(low.elevationM! - low.heightMm / 2000).toBeCloseTo(0.2, 5);
  expect(make().elevationM).toBe(low.elevationM);
  expect(
    wallTerminalElevationM({ heightM: 2.7, ceilingHeightM: 2.7 }, 200, "high"),
  ).toBeCloseTo(2.2);
});

it("Copia proprietà rende uguali gli apparecchi della stessa categoria e rifiuta le altre", () => {
  let project = addGuidedTerminal(guidedProjectFixture(), 500, "EDLS", "wall");
  project = addGuidedTerminal(project, 800, "EDLS", "wall");
  const [source, target] = project.airTerminals.slice(-2);
  expect(copyCategory(project, source.id)).toBe("airTerminal");
  const copied = copyDeviceProperties(project, source.id, target.id);
  const after = copied.airTerminals.find((t) => t.id === target.id)!;
  // Stessa variante e finiture, taglia ricalcolata sulla destinazione:
  // macchina 294 m³/h, installato esclusa la destinazione = modello
  // 0,5 m × 70 = 35 m³/h → residuo 259 m³/h, 1 punto da dimensionare.
  // EDLS stessa variante: punto 3 (175 m³/h·m, 37 dB(A)), teorici
  // 259/175 = 1,48 m → modulo 1500 mm (262,5 m³/h), non i 500 mm verbatim.
  expect(after.widthMm).toBe(1500);
  expect(after.widthMm).not.toBe(source.widthMm);
  expect(after.operatingPointIndex).toBe(3);
  expect(after.availableAirflowM3h).toBeCloseTo(262.5);
  expect(after.productId).toBe(source.productId);
  expect(after.position).toEqual(target.position);
  // La macchina canalizzata è ora una categoria copiabile (i casi di
  // ridimensionamento sono in ducted/copy-machine.test.ts): resta il
  // rifiuto fra categorie diverse, bocchetta → macchina.
  const withMachine = placeMachineOnPlan(
    project,
    project.hvacSystems[0].id,
    project.hvacSystems[0].roomIds[0],
    project.rooms.find((r) => r.id === project.hvacSystems[0].roomIds[0])!
      .centroid,
  );
  const machineUnit = withMachine.hvacSystems[0].indoorUnits[0];
  expect(machineUnit).toBeDefined();
  expect(copyCategory(withMachine, machineUnit.id)).toBe("ductedMachine");
  expect(() =>
    copyDeviceProperties(withMachine, source.id, machineUnit.id),
  ).toThrow(/stessa categoria/);
});

it("Copia proprietà: radiatore salvato rende salvato un draft radiatore, agganciato a parete", () => {
  const base = radiatorFixture();
  const source = base.radiators[0];
  const withDraft = placeEquipmentDraft(
    base,
    base.rooms[0].id,
    { x: 2.5, y: 2 },
    "radiator",
  );
  const draft = withDraft.equipmentDrafts![0];
  // Radiatore preesistente senza impianto: la copia non deve toccarlo
  // (niente ensureInstallations di contorno sul progetto).
  const orphanId = crypto.randomUUID();
  const withOrphan = {
    ...withDraft,
    radiators: [
      ...withDraft.radiators,
      { ...source, id: orphanId, installationId: undefined },
    ],
  };
  const beforeIds = new Set(withOrphan.radiators.map((r) => r.id));
  const result = copyDeviceProperties(withOrphan, source.id, draft.id);
  expect(result.equipmentDrafts ?? []).toHaveLength(0);
  expect(result.radiators).toHaveLength(withOrphan.radiators.length + 1);
  const added = result.radiators.find((r) => !beforeIds.has(r.id))!;
  expect(added).toBeDefined();
  expect(added.productId).toBe(source.productId);
  expect(added.catalogVersion).toBe(source.catalogVersion);
  // Taglia ricalcolata: punti nella stanza destinazione = 3 salvati
  // (source, target, orfano) + il draft = 4; quota = carico/4, non la
  // taglia verbatim del modello (che copriva carico/2).
  const expected = expectedRadiatorSize(
    source,
    withOrphan.rooms.find((r) => r.id === draft.roomId)!,
    4,
  );
  expect(added.widthMm).toBe(expected.widthMm);
  expect(added.heightMm).toBe(expected.variant.heightMm);
  expect(added.depthMm).toBe(expected.variant.depthMm);
  expect(added.elements).toBe(expected.elements);
  expect(added.elements).not.toBe(source.elements);
  expect(added.outputW).toBe(expected.outputW);
  expect(added.deltaTK).toBe(source.deltaTK);
  expect(added.family).toBe(source.family);
  expect(added.manufacturer).toBe(source.manufacturer);
  expect(added.finishes).toEqual(source.finishes);
  expect(added.roomId).toBe(draft.roomId);
  expect(added.floorId).toBe(draft.floorId);
  expect(added.locked).toBe(false);
  // Aggancio alla parete più vicina, come nel salvataggio dal pannello.
  expect(added.wallId).not.toBeNull();
  const room = result.rooms.find((r) => r.id === draft.roomId)!;
  expect(room.wallIds).toContain(added.wallId);
  const wall = result.walls.find((w) => w.id === added.wallId)!;
  const wallAngle = Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x);
  expect(Math.abs(Math.sin(added.rotation - wallAngle))).toBeLessThan(1e-6);
  expect(added.position).not.toEqual(draft.position);
  // Impianto radiatori creato per il nuovo apparecchio.
  expect(added.installationId).toBeDefined();
  const installation = result.installations.find(
    (item) => item.id === added.installationId,
  )!;
  expect(installation).toBeDefined();
  expect(installation.type).toBe("radiator");
  expect(installation.roomIds).toContain(draft.roomId);
  const resultSource = result.radiators.find((r) => r.id === source.id)!;
  expect(added.installationId).not.toBe(resultSource.installationId);
  expect(resultSource.installationId).toBe(source.installationId);
  expect(result.installations).toHaveLength(withOrphan.installations.length + 1);
  expect(
    result.radiators.find((r) => r.id === orphanId)?.installationId,
  ).toBeUndefined();
  expect(() =>
    projectSchema.parse(JSON.parse(JSON.stringify(result))),
  ).not.toThrow();
});

it("Copia proprietà: radiatore salvato → salvato copia lo stile, ridimensiona sulla quota e conserva impianto e posa", () => {
  let p = radiatorFixture();
  const [source, target] = p.radiators;
  p = createInstallation(p, "radiator", target.roomId);
  const sourceInstallationId = p.installations.at(-1)!.id;
  p = createInstallation(p, "radiator", target.roomId);
  const targetInstallationId = p.installations.at(-1)!.id;
  p = {
    ...p,
    radiators: p.radiators.map((r) =>
      r.id === source.id
        ? { ...r, installationId: sourceInstallationId }
        : r.id === target.id
          ? { ...r, installationId: targetInstallationId }
          : r,
    ),
  };
  const result = copyDeviceProperties(p, source.id, target.id);
  const after = result.radiators.find((r) => r.id === target.id)!;
  expect(after.productId).toBe(source.productId);
  expect(after.catalogVersion).toBe(source.catalogVersion);
  // Due punti salvati nella stanza: quota = carico/2 = 1998/2 = 999 W.
  // Variante VIP 500 del modello: 123 W/elemento a ΔT 50 → servono
  // ceil(999/123) = 9 elementi (1107 W), larghezza 9×80 = 720 mm.
  // Non è la taglia verbatim del modello (6 elementi, 738 W).
  const expected = expectedRadiatorSize(source, p.rooms[0], 2);
  expect(expected.elements).toBe(9);
  expect(after.widthMm).toBe(expected.widthMm);
  expect(after.widthMm).toBe(720);
  expect(after.heightMm).toBe(expected.variant.heightMm);
  expect(after.depthMm).toBe(expected.variant.depthMm);
  expect(after.elements).toBe(9);
  expect(after.elements).not.toBe(source.elements);
  expect(after.outputW).toBe(1107);
  expect(after.deltaTK).toBe(source.deltaTK);
  expect(after.family).toBe(source.family);
  expect(after.manufacturer).toBe(source.manufacturer);
  expect(after.finishes).toEqual(source.finishes);
  expect(after.installationId).toBe(targetInstallationId);
  expect(after.roomId).toBe(target.roomId);
  expect(after.floorId).toBe(target.floorId);
  expect(after.position).toEqual(target.position);
  expect(after.rotation).toBe(target.rotation);
  expect(after.wallId).toBe(target.wallId);
});

it("Copia proprietà: draft radiatore su un altro piano viene rifiutato", () => {
  const base = radiatorFixture();
  const source = base.radiators[0];
  const upperFloor = {
    ...base.floors[0],
    id: crypto.randomUUID(),
    name: "Primo",
    elevationM: 3,
  };
  let p = addRectangle({ ...base, floors: [...base.floors, upperFloor] }, upperFloor.id, {
    width: 4,
    length: 3.5,
    height: 2.7,
    name: "Camera",
  });
  const upperRoom = p.rooms.find((r) => r.floorId === upperFloor.id)!;
  p = placeEquipmentDraft(p, upperRoom.id, { x: 2, y: 1.75 }, "radiator");
  const draft = p.equipmentDrafts!.at(-1)!;
  expect(draft.floorId).toBe(upperFloor.id);
  expect(() => copyDeviceProperties(p, source.id, draft.id)).toThrow(
    /stesso piano/,
  );
});

it("Copia proprietà: quota oltre il massimo commerciale → errore specifico (nessuna soluzione), draft intatto", () => {
  const base = radiatorFixture();
  const source = base.radiators[0];
  // Fabbisogno destinazione enorme: con la taglia ricalcolata non è più
  // questione di larghezza verbatim, la variante non ha soluzione che
  // copre la quota nemmeno al massimo commerciale.
  let p = {
    ...base,
    rooms: base.rooms.map((r) => ({ ...r, designLoadW: 100_000 })),
  };
  const draftRoom = p.rooms.find((r) => r.id === base.rooms[0].id)!;
  const withDraft = placeEquipmentDraft(p, draftRoom.id, { x: 2.5, y: 2 }, "radiator");
  const draft = withDraft.equipmentDrafts!.at(-1)!;
  const radiatorsBefore = withDraft.radiators.length;
  const installationsBefore = withDraft.installations.length;
  const snapshot = JSON.stringify(withDraft);
  expect(() => copyDeviceProperties(withDraft, source.id, draft.id)).toThrow(
    /non copre il fabbisogno della stanza di destinazione \(quota \d+ W\)/,
  );
  // Atomico lato funzione: input immutato (draft presente, nessun nuovo
  // radiatore né impianto).
  expect(JSON.stringify(withDraft)).toBe(snapshot);
  expect(withDraft.equipmentDrafts?.some((d) => d.id === draft.id)).toBe(true);
  expect(withDraft.radiators).toHaveLength(radiatorsBefore);
  expect(withDraft.installations).toHaveLength(installationsBefore);
});

it("Copia proprietà: nome del nuovo impianto usa il suffisso massimo esistente", () => {
  const base = radiatorFixture();
  const source = base.radiators[0];
  const roomId = base.rooms[0].id;
  const p = {
    ...base,
    installations: [
      ...base.installations,
      {
        id: crypto.randomUUID(),
        name: "Impianto 2",
        type: "radiator" as const,
        roomIds: [roomId],
      },
      {
        id: crypto.randomUUID(),
        name: "Impianto 5",
        type: "radiator" as const,
        roomIds: [roomId],
      },
    ],
  };
  const withDraft = placeEquipmentDraft(p, roomId, { x: 2.5, y: 2 }, "radiator");
  const draft = withDraft.equipmentDrafts!.at(-1)!;
  const result = copyDeviceProperties(withDraft, source.id, draft.id);
  const added = result.radiators.at(-1)!;
  const installation = result.installations.find(
    (item) => item.id === added.installationId,
  )!;
  // length+1 darebbe un duplicato (es. 4 con 1,2,5 presenti → 4 già usato
  // come numero libero sbagliato); il suffisso massimo+1 è 6.
  expect(installation.name).toBe("Impianto 6");
});

/** Fixture a due stanze: il target è spostato nella seconda, con carico dato. */
function radiatorTwoRoomFixture(destLoadW: number, destName = "Grande") {
  const base = radiatorFixture();
  const [source, target] = base.radiators;
  let p = addRectangle(base, base.floors[0].id, {
    width: 6,
    length: 5,
    height: 2.7,
    name: destName,
    origin: { x: 20, y: 0 },
  });
  const destRoom = p.rooms.find((r) => r.name === destName)!;
  p = {
    ...p,
    rooms: p.rooms.map((r) =>
      r.id === destRoom.id ? { ...r, designLoadW: destLoadW } : r,
    ),
    radiators: p.radiators.map((r) =>
      r.id === target.id
        ? {
            ...r,
            roomId: destRoom.id,
            position: destRoom.centroid,
            rotation: 0,
          }
        : r,
    ),
  };
  return { p, source, target: p.radiators.find((r) => r.id === target.id)!, destRoom };
}

it("Copia proprietà: radiatore in stanza più grande cresce alla quota destinazione", () => {
  // Destinazione: 1 solo punto, carico 1500 W → quota 1500 W.
  // Variante del modello VIP 500: 123 W/elemento → ceil(1500/123) = 13
  // elementi (1599 W), larghezza 13×80 = 1040 mm (il modello ne aveva 6).
  const { p, source, target } = radiatorTwoRoomFixture(1500);
  const result = copyDeviceProperties(p, source.id, target.id);
  const after = result.radiators.find((r) => r.id === target.id)!;
  expect(after.productId).toBe(source.productId);
  expect(after.elements).toBe(13);
  expect(after.widthMm).toBe(1040);
  expect(after.outputW).toBe(1599);
  expect(after.elements).not.toBe(source.elements);
  expect(after.deltaTK).toBe(source.deltaTK);
  expect(after.finishes).toEqual(source.finishes);
  expect(after.roomId).toBe(target.roomId);
  expect(after.position).toEqual(target.position);
});

it("Copia proprietà: quota oltre il massimo commerciale del modello → errore bloccante, destinazione intatta", () => {
  // Quota 3600 W su un punto; VIP 500 massimo commerciale 14×123 = 1722 W.
  const { p, source, target } = radiatorTwoRoomFixture(3600);
  const snapshot = JSON.stringify(p);
  expect(() => copyDeviceProperties(p, source.id, target.id)).toThrow(
    /non copre il fabbisogno della stanza di destinazione \(quota 3600 W\)/,
  );
  expect(JSON.stringify(p)).toBe(snapshot);
});

it("Copia proprietà: variante fixed insufficiente → errore bloccante (niente cambio variante)", () => {
  const { p, source, target } = radiatorTwoRoomFixture(1000);
  const fixed = radiatorProducts.find(
    (v) => v.commercialElementCounts.length === 1 && v.elementOutputW === 257,
  )!;
  const version = radiatorCatalogs.find((c) =>
    c.products.some((v) => v.id === fixed.id),
  )!.version;
  const withFixedSource = {
    ...p,
    radiators: p.radiators.map((r) =>
      r.id === source.id
        ? {
            ...r,
            productId: fixed.id,
            catalogVersion: version,
            deltaTK: fixed.referenceDeltaTK,
          }
        : r,
    ),
  };
  const snapshot = JSON.stringify(withFixedSource);
  // Quota 1000 W, variante fixed a 1 elemento da 257 W: nessuna taglia.
  expect(() =>
    copyDeviceProperties(withFixedSource, source.id, target.id),
  ).toThrow(/non copre il fabbisogno della stanza di destinazione/);
  expect(JSON.stringify(withFixedSource)).toBe(snapshot);
});

it("Copia proprietà: stanza destinazione senza fabbisogno → errore specifico, niente verbatim", () => {
  const { p, source, target } = radiatorTwoRoomFixture(0);
  const snapshot = JSON.stringify(p);
  expect(() => copyDeviceProperties(p, source.id, target.id)).toThrow(
    "La stanza di destinazione non ha un fabbisogno calcolato: impossibile ridimensionare la copia.",
  );
  expect(JSON.stringify(p)).toBe(snapshot);
});

it("Copia proprietà: taglia ricalcolata che non entra nella parete destinazione → errore footprint", () => {
  // Stanza stretta 1×5 m (interno 0,25–1,25 m): la quota 1500 W chiede
  // 13 elementi = 1040 mm, il footprint non entra nella stanza.
  const base = radiatorFixture();
  const [source, target] = base.radiators;
  let p = addRectangle(base, base.floors[0].id, {
    width: 1,
    length: 5,
    height: 2.7,
    name: "Stretta",
    origin: { x: 20, y: 0 },
  });
  const narrow = p.rooms.find((r) => r.name === "Stretta")!;
  p = {
    ...p,
    rooms: p.rooms.map((r) =>
      r.id === narrow.id ? { ...r, designLoadW: 1500 } : r,
    ),
    radiators: p.radiators.map((r) =>
      r.id === target.id
        ? { ...r, roomId: narrow.id, position: narrow.centroid, rotation: 0 }
        : r,
    ),
  };
  const snapshot = JSON.stringify(p);
  expect(() => copyDeviceProperties(p, source.id, target.id)).toThrow(
    "Il radiatore del modello non entra nella posizione scelta.",
  );
  expect(JSON.stringify(p)).toBe(snapshot);
});

/**
 * Ventilconvettore Olimpia Bi2 Air 600 (olimpia-01853): punti riscaldamento
 * [1460, 2140, 2600] W alle velocità bassa/media/alta. Parete, non canalizzato.
 */
function fanCoilTwoRoomFixture(destLoadW: number) {
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, {
    width: 8,
    length: 6,
    height: 2.7,
    name: "Salone",
  });
  p = addRectangle(p, p.floors[0].id, {
    width: 6,
    length: 5,
    height: 2.7,
    name: "Camera",
    origin: { x: 20, y: 0 },
  });
  const [roomA, roomB] = p.rooms;
  p = applyFanCoil(p, roomA.id, "olimpia-01853", { mounting: "wall" });
  p = applyFanCoil(p, roomB.id, "olimpia-01853", { mounting: "wall" });
  const [source, target] = p.fanCoils!;
  p = {
    ...p,
    rooms: p.rooms.map((r) =>
      r.id === roomA.id
        ? { ...r, designLoadW: 1000 }
        : r.id === roomB.id
          ? { ...r, designLoadW: destLoadW }
          : r,
    ),
    // Entrambi alla velocità bassa: la copia deve alzare solo la destinazione.
    fanCoils: p.fanCoils!.map((u) => ({ ...u, operatingPointIndex: 0 })),
  };
  return {
    p,
    source: p.fanCoils![0],
    target: p.fanCoils!.find((u) => u.id === target.id)!,
    roomB,
  };
}

it("Copia proprietà: ventilconvettore sale alla velocità minima che copre la quota", () => {
  // Destinazione: 1 solo apparecchio in stanza, nessun altro installato →
  // quota = 2200 W. Punti [1460, 2140, 2600]: copre solo l'alta (indice 2).
  const { p, source, target } = fanCoilTwoRoomFixture(2200);
  expect(source.operatingPointIndex).toBe(0);
  const result = copyDeviceProperties(p, source.id, target.id);
  const after = result.fanCoils!.find((u) => u.id === target.id)!;
  expect(after.productId).toBe(source.productId);
  expect(after.operatingPointIndex).toBe(2);
  expect(after.roomId).toBe(target.roomId);
  expect(after.position).toEqual(target.position);
  expect(after.controllerId).toBe(source.controllerId);
});

it("Copia proprietà: ventilconvettore, quota oltre la massima velocità → errore bloccante, destinazione intatta", () => {
  // Quota 3000 W > punto massimo 2600 W dello stesso prodotto.
  const { p, source, target } = fanCoilTwoRoomFixture(3000);
  const snapshot = JSON.stringify(p);
  expect(() => copyDeviceProperties(p, source.id, target.id)).toThrow(
    /non copre il fabbisogno della stanza di destinazione \(quota 3000 W\)/,
  );
  expect(JSON.stringify(p)).toBe(snapshot);
});

it("Copia proprietà: ventilconvettore sorgente sizePending → errore specifico", () => {
  const { p, source, target } = fanCoilTwoRoomFixture(2200);
  const withPending = {
    ...p,
    fanCoils: p.fanCoils!.map((u) =>
      u.id === source.id ? { ...u, sizePending: true } : u,
    ),
  };
  const snapshot = JSON.stringify(withPending);
  expect(() => copyDeviceProperties(withPending, source.id, target.id)).toThrow(
    /senza taglia definita/,
  );
  expect(JSON.stringify(withPending)).toBe(snapshot);
});

it("Copia proprietà: draft ventilconvettore diventa salvato, ridimensionato sulla sua stanza", () => {
  const { p, source, roomB } = fanCoilTwoRoomFixture(2000);
  // Solo il modello in Salone e la bozza in Camera: nessun salvato in Camera.
  const withoutTarget = {
    ...p,
    fanCoils: p.fanCoils!.filter((u) => u.roomId !== roomB.id),
  };
  const withDraft = placeEquipmentDraft(
    withoutTarget,
    roomB.id,
    { x: 23, y: 2.5 },
    "fanCoil",
  );
  const draft = withDraft.equipmentDrafts!.at(-1)!;
  const beforeIds = new Set(withDraft.fanCoils!.map((u) => u.id));
  const result = copyDeviceProperties(withDraft, source.id, draft.id);
  // Quota: nessun salvato in Camera → condivisi 1 (la bozza stessa),
  // installato altri 0 → 2000 W. Punti [1460, 2140, 2600] → media (indice 1).
  expect(result.equipmentDrafts ?? []).toHaveLength(0);
  expect(result.fanCoils).toHaveLength(withDraft.fanCoils!.length + 1);
  const added = result.fanCoils!.find((u) => !beforeIds.has(u.id))!;
  expect(added).toBeDefined();
  expect(added.productId).toBe(source.productId);
  expect(added.operatingPointIndex).toBe(1);
  expect(added.mounting).toBe(source.mounting);
  expect(added.roomId).toBe(draft.roomId);
  expect(added.floorId).toBe(draft.floorId);
  expect(added.installationId).toBeDefined();
  const installation = result.installations.find(
    (item) => item.id === added.installationId,
  )!;
  expect(installation.type).toBe("fanCoil");
  expect(installation.roomIds).toContain(draft.roomId);
  expect(() =>
    projectSchema.parse(JSON.parse(JSON.stringify(result))),
  ).not.toThrow();
});

it("Copia proprietà: draft canalizzato non supportato → errore specifico dichiarato", () => {
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, {
    width: 8,
    length: 6,
    height: 2.7,
    name: "Salone",
  });
  p = addRectangle(p, p.floors[0].id, {
    width: 6,
    length: 5,
    height: 2.7,
    name: "Camera",
    origin: { x: 20, y: 0 },
  });
  const [roomA, roomB] = p.rooms;
  // FCZ è canalizzato: da draft la quota non è calcolabile (niente stanze
  // servite), il pannello stesso lascia la taglia provvisoria finché le
  // bocchette non sono collegate.
  p = applyFanCoil(p, roomA.id, "aermec-fcz100", { mounting: "wall" });
  const source = p.fanCoils![0];
  const withDraft = placeEquipmentDraft(p, roomB.id, { x: 23, y: 2.5 }, "fanCoil");
  const draft = withDraft.equipmentDrafts!.at(-1)!;
  const snapshot = JSON.stringify(withDraft);
  expect(() => copyDeviceProperties(withDraft, source.id, draft.id)).toThrow(
    "Copia su bozza canalizzata non supportata: configura prima il punto.",
  );
  expect(JSON.stringify(withDraft)).toBe(snapshot);
});
