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
import { radiatorProducts } from "@/domain/catalogs/radiators";
import { sizeRadiators } from "@/domain/radiators/size";
import { applyRadiatorSolution } from "@/domain/radiators/apply";
import { placeEquipmentDraft } from "@/domain/geometry/equipment-draft";
import { createInstallation } from "@/domain/installations";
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
  expect(low.elevationM! - low.heightMm / 2000).toBeCloseTo(0.1, 5);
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
  expect(after.widthMm).toBe(source.widthMm);
  expect(after.productId).toBe(source.productId);
  expect(after.position).toEqual(target.position);
  // Categoria diversa: bocchetta → macchina canalizzata.
  expect(() =>
    copyDeviceProperties(project, source.id, project.hvacSystems[0].indoorUnits[0]?.id ?? "x"),
  ).toThrow();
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
  expect(added.widthMm).toBe(source.widthMm);
  expect(added.heightMm).toBe(source.heightMm);
  expect(added.depthMm).toBe(source.depthMm);
  expect(added.elements).toBe(source.elements);
  expect(added.outputW).toBe(source.outputW);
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

it("Copia proprietà: radiatore salvato → salvato copia i campi e conserva impianto e posa", () => {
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
  expect(after.widthMm).toBe(source.widthMm);
  expect(after.heightMm).toBe(source.heightMm);
  expect(after.depthMm).toBe(source.depthMm);
  expect(after.elements).toBe(source.elements);
  expect(after.outputW).toBe(source.outputW);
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

it("Copia proprietà: modello che entra solo in un'altra stanza → errore specifico, draft intatto", () => {
  const base = radiatorFixture();
  const source = base.radiators[0];
  // Modello largo 4,9 m: stanza draft 5×4 (pareti < 4,9+0,2), stanza
  // grande 8 m sullo stesso piano: lo snap aggancerebbe la stanza grande.
  const wideSource = { ...source, widthMm: 4900 };
  let p = {
    ...base,
    radiators: base.radiators.map((r) =>
      r.id === source.id ? wideSource : r,
    ),
  };
  p = addRectangle(p, p.floors[0].id, {
    width: 8,
    length: 6,
    height: 3,
    name: "Grande",
    origin: { x: 20, y: 0 },
  });
  const draftRoom = p.rooms.find((r) => r.id === base.rooms[0].id)!;
  const withDraft = placeEquipmentDraft(p, draftRoom.id, { x: 2.5, y: 2 }, "radiator");
  const draft = withDraft.equipmentDrafts!.at(-1)!;
  const radiatorsBefore = withDraft.radiators.length;
  expect(() => copyDeviceProperties(withDraft, source.id, draft.id)).toThrow(
    "Il radiatore del modello non entra nella stanza scelta.",
  );
  // Atomico lato funzione: input immutato (draft presente, nessun nuovo
  // radiatore né impianto).
  expect(withDraft.equipmentDrafts?.some((d) => d.id === draft.id)).toBe(true);
  expect(withDraft.radiators).toHaveLength(radiatorsBefore);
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
