import { expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import type { Project } from "@/schemas/project";
import { projectSchema } from "@/schemas/project";
import { hvacCatalog } from "@/domain/catalogs/hvac";
import { maximumAirflowOption } from "@/domain/catalogs/hvac-airflow";
import { applyDuctedSystem } from "./apply";
import { selectDuctedMachine } from "./calculate";
import {
  placeDuctedDraft,
  placeMachineOnPlan,
} from "./graphic-installation";
import { ensureInstallations } from "@/domain/installations";
import { applySplitSystem } from "@/domain/air-conditioning/apply";
import { sizeSplitSystems } from "@/domain/air-conditioning/size";
import { validateSplitSystem } from "@/domain/air-conditioning/validate";
import { applyVrvSystem } from "@/domain/air-conditioning/vrv-apply";
import { sizeVrvSystems } from "@/domain/air-conditioning/vrv-size";
import {
  splitCatalog,
  splitIndoorAtVersion,
} from "@/domain/catalogs/splits";
import { vrvCatalog, vrvIndoorAtVersion } from "@/domain/catalogs/vrv";
import { placeEquipmentDraft } from "@/domain/geometry/equipment-draft";
import { copyCategory, copyDeviceProperties } from "@/domain/copy-properties";

/**
 * Famiglia ducted Daikin con più taglie e sua variante minima: il modello
 * sorgente è fissato alla prima, i carichi destinazione sotto sono letti
 * dalle capacità reali della famiglia (nessun numero inventato).
 */
function ductedFamily() {
  const candidates = selectDuctedMachine(1000, "Daikin", hvacCatalog.products);
  const byFamily = new Map<string, typeof candidates>();
  for (const product of candidates) {
    const list = byFamily.get(product.family) ?? [];
    list.push(product);
    byFamily.set(product.family, list);
  }
  const family = [...byFamily.values()].sort((a, b) => b.length - a.length)[0];
  return { variants: family, smallest: family[0] };
}

/** Due sistemi canalizzati Daikin (stanza piccola/grande), modello sulla variante minima della famiglia. */
function ductedTwoSystemFixture(destLoadW: number, plannedMachines?: number) {
  const { smallest } = ductedFamily();
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, {
    width: 6,
    length: 5,
    height: 2.7,
    name: "Piccola",
  });
  p = addRectangle(p, p.floors[0].id, {
    width: 9,
    length: 7,
    height: 2.7,
    name: "Grande",
    origin: { x: 20, y: 0 },
  });
  const [roomA, roomB] = p.rooms;
  p = applyDuctedSystem(p, [roomA.id], "Daikin", null);
  p = applyDuctedSystem(p, [roomB.id], "Daikin", null);
  // Modello sorgente sulla variante minima; destinazione con carico dato e,
  // se richiesto, macchine previste dichiarate (il carico si divide).
  p = {
    ...p,
    rooms: p.rooms.map((r) =>
      r.id === roomA.id
        ? { ...r, designLoadW: 2000 }
        : r.id === roomB.id
          ? { ...r, designLoadW: destLoadW }
          : r,
    ),
    hvacSystems: p.hvacSystems.map((s) =>
      s.roomIds.includes(roomA.id)
        ? {
            ...s,
            manufacturer: smallest.manufacturer,
            productId: smallest.id,
            capacityW: smallest.coolingCapacityW,
            airflowM3h: maximumAirflowOption(smallest)!.airflowM3h,
            catalogVersion: hvacCatalog.version,
          }
        : plannedMachines !== undefined && s.roomIds.includes(roomB.id)
          ? { ...s, plannedMachines }
          : s,
    ),
  };
  const sourceSystem = p.hvacSystems.find((s) => s.roomIds.includes(roomA.id))!;
  const destSystem = p.hvacSystems.find((s) => s.roomIds.includes(roomB.id))!;
  p = placeMachineOnPlan(p, sourceSystem.id, roomA.id, roomA.centroid);
  p = placeMachineOnPlan(p, destSystem.id, roomB.id, roomB.centroid);
  return {
    p,
    roomA,
    roomB,
    source: p.hvacSystems.find((s) => s.id === sourceSystem.id)!,
    dest: p.hvacSystems.find((s) => s.id === destSystem.id)!,
  };
}

function expectedDuctedVariant(requiredW: number, family: string) {
  return selectDuctedMachine(requiredW, "Daikin", hvacCatalog.products).filter(
    (product) => product.family === family,
  )[0];
}

it("Copia proprietà: macchina canalizzata salvata → salvata ridimensiona entro la famiglia del modello", () => {
  // Destinazione: 2 macchine previste sul sistema → quota = carico/2.
  // Carico scelto perché la quota superi la variante minima del modello.
  const { variants, smallest } = ductedFamily();
  const secondCovering = variants[1];
  const destLoadW = 2 * Math.min(secondCovering.coolingCapacityW, secondCovering.heatingCapacityW!);
  const requiredW = destLoadW / 2;
  const expected = expectedDuctedVariant(requiredW, smallest.family);
  expect(expected).toBeDefined();
  expect(expected.id).not.toBe(smallest.id);

  const { p, source, dest, roomB } = ductedTwoSystemFixture(destLoadW, 2);
  const sourceUnit = source.indoorUnits[0];
  const destUnit = dest.indoorUnits[0];
  expect(copyCategory(p, sourceUnit.id)).toBe("ductedMachine");
  expect(copyCategory(p, destUnit.id)).toBe("ductedMachine");
  const outdoorBefore = dest.outdoorUnit;

  const result = copyDeviceProperties(p, sourceUnit.id, destUnit.id);
  const afterDest = result.hvacSystems.find((s) => s.id === dest.id)!;
  const afterUnit = afterDest.indoorUnits.find((u) => u.id === destUnit.id)!;
  expect(afterDest.productId).toBe(expected.id);
  expect(afterDest.manufacturer).toBe(smallest.manufacturer);
  expect(afterDest.capacityW).toBe(expected.coolingCapacityW);
  expect(afterDest.airflowM3h).toBe(maximumAirflowOption(expected)!.airflowM3h);
  expect(afterDest.catalogVersion).toBe(hvacCatalog.version);
  expect(afterUnit.productId).toBe(expected.id);
  expect(afterUnit.widthMm).toBe(expected.widthMm ?? destUnit.widthMm);
  expect(afterUnit.heightMm).toBe(expected.heightMm ?? destUnit.heightMm);
  expect(afterUnit.depthMm).toBe(expected.depthMm ?? destUnit.depthMm);
  // Stanze servite, posa ed esterna piazzata restano della destinazione.
  expect(afterDest.roomIds).toEqual(dest.roomIds);
  expect(afterDest.roomIds).toEqual([roomB.id]);
  expect(afterDest.outdoorUnit).toEqual(outdoorBefore);
  expect(afterUnit.position).toEqual(destUnit.position);
  expect(afterUnit.roomId).toBe(destUnit.roomId);
  // Il modello non si sposta.
  const afterSource = result.hvacSystems.find((s) => s.id === source.id)!;
  expect(afterSource.productId).toBe(smallest.id);
});

/** Progetto con sola macchina modello (Daikin minima) e bozza macchina in «Grande». */
function ductedDraftFixture(destLoadW: number) {
  const { smallest } = ductedFamily();
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, {
    width: 6,
    length: 5,
    height: 2.7,
    name: "Piccola",
  });
  p = addRectangle(p, p.floors[0].id, {
    width: 9,
    length: 7,
    height: 2.7,
    name: "Grande",
    origin: { x: 20, y: 0 },
  });
  const [roomA, roomB] = p.rooms;
  p = applyDuctedSystem(p, [roomA.id], "Daikin", null);
  p = {
    ...p,
    rooms: p.rooms.map((r) =>
      r.id === roomA.id
        ? { ...r, designLoadW: 2000 }
        : r.id === roomB.id
          ? { ...r, designLoadW: destLoadW }
          : r,
    ),
    hvacSystems: p.hvacSystems.map((s) => ({
      ...s,
      manufacturer: smallest.manufacturer,
      productId: smallest.id,
      capacityW: smallest.coolingCapacityW,
      airflowM3h: maximumAirflowOption(smallest)!.airflowM3h,
      catalogVersion: hvacCatalog.version,
    })),
  };
  const sourceSystem = p.hvacSystems[0];
  p = placeMachineOnPlan(p, sourceSystem.id, roomA.id, roomA.centroid);
  p = ensureInstallations(p);
  const installation = p.installations.find((i) => i.type === "ducted")!;
  p = placeDuctedDraft(
    p,
    installation.id,
    roomB.id,
    { x: roomB.centroid.x, y: roomB.centroid.y },
    "machine",
  );
  const draft = p.ductedDrafts!.at(-1)!;
  return {
    p,
    roomB,
    draft,
    sourceUnit: p.hvacSystems.find((s) => s.id === sourceSystem.id)!
      .indoorUnits[0],
    smallest,
  };
}

it("Copia proprietà: macchina canalizzata salvata → bozza crea il sistema nel suo impianto e rimuove la bozza", () => {
  const { variants } = ductedFamily();
  const destLoadW = Math.min(
    variants[1].coolingCapacityW,
    variants[1].heatingCapacityW!,
  );
  const expected = expectedDuctedVariant(destLoadW, variants[0].family);
  expect(expected).toBeDefined();
  expect(expected.id).not.toBe(variants[0].id);

  const { p, draft, sourceUnit, roomB } = ductedDraftFixture(destLoadW);
  expect(copyCategory(p, draft.id)).toBeNull();
  const systemsBefore = p.hvacSystems.length;

  const result = copyDeviceProperties(p, sourceUnit.id, draft.id);
  expect(result.ductedDrafts?.some((d) => d.id === draft.id)).toBe(false);
  expect(result.hvacSystems).toHaveLength(systemsBefore + 1);
  const created = result.hvacSystems.find((s) =>
    s.roomIds.includes(roomB.id),
  )!;
  expect(created).toBeDefined();
  expect(created.type).toBe("ducted");
  expect(created.productId).toBe(expected.id);
  expect(created.installationId).toBe(draft.installationId);
  const unit = created.indoorUnits[0];
  expect(unit).toBeDefined();
  expect(unit.roomId).toBe(roomB.id);
  expect(() =>
    projectSchema.parse(JSON.parse(JSON.stringify(result))),
  ).not.toThrow();
});

it("Copia proprietà: quota canalizzata oltre la massima taglia della famiglia → errore bloccante, bozza intatta", () => {
  const { p, draft, sourceUnit } = ductedDraftFixture(999_999);
  const snapshot = JSON.stringify(p);
  expect(() => copyDeviceProperties(p, sourceUnit.id, draft.id)).toThrow(
    /non copre il fabbisogno per macchina della destinazione \(quota 999999 W\)/,
  );
  expect(JSON.stringify(p)).toBe(snapshot);
  expect(p.ductedDrafts?.some((d) => d.id === draft.id)).toBe(true);
});

it("Copia proprietà: la bozza macchina non è un modello valido", () => {
  const { p, draft, sourceUnit } = ductedDraftFixture(3000);
  expect(copyCategory(p, draft.id)).toBeNull();
  const snapshot = JSON.stringify(p);
  expect(() => copyDeviceProperties(p, draft.id, sourceUnit.id)).toThrow(
    /già configurata/,
  );
  expect(JSON.stringify(p)).toBe(snapshot);
});

/** Due stanze con monosplit Daikin salvati; carichi forzati come da parametri. */
function splitTwoSystemFixture(sourceLoadW: number, destLoadW: number) {
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, {
    width: 4.2,
    length: 3.8,
    height: 2.7,
    name: "Camera1",
  });
  p = addRectangle(p, p.floors[0].id, {
    width: 5,
    length: 4.5,
    height: 2.7,
    name: "Camera2",
    origin: { x: 10, y: 0 },
  });
  const [roomA, roomB] = p.rooms;
  p = applySplitSystem(p, [roomA.id], "Daikin", null);
  p = applySplitSystem(p, [roomB.id], "Daikin", null);
  p = {
    ...p,
    rooms: p.rooms.map((r) =>
      r.id === roomA.id
        ? { ...r, designLoadW: sourceLoadW }
        : r.id === roomB.id
          ? { ...r, designLoadW: destLoadW }
          : r,
    ),
  };
  const source = p.hvacSystems.find((s) => s.roomIds.includes(roomA.id))!;
  const dest = p.hvacSystems.find((s) => s.roomIds.includes(roomB.id))!;
  return { p, roomA, roomB, source, dest };
}

it("Copia proprietà: unità split salvata → salvata ridimensiona il sistema destinazione entro la famiglia del modello", () => {
  const { p, source, dest, roomB } = splitTwoSystemFixture(1500, 2600);
  const sourceUnit = source.indoorUnits[0];
  const destUnit = dest.indoorUnits[0];
  const sourceIndoor = splitIndoorAtVersion(
    sourceUnit.productId,
    sourceUnit.catalogVersion,
  )!;
  expect(copyCategory(p, sourceUnit.id)).toBe("splitIndoor");
  // Atteso: prima soluzione di sizeSplitSystems (check esistenti su capacità
  // outdoor della combinazione e capacità collegata/copy in size.ts) la cui
  // assegnazione per la stanza destinazione è della famiglia del modello.
  const expected = sizeSplitSystems(p, [roomB.id], "Daikin", splitCatalog).filter(
    (s) =>
      s.assignments.some(
        (a) => a.roomId === roomB.id && a.indoor.family === sourceIndoor.family,
      ),
  )[0];
  expect(expected).toBeDefined();

  const result = copyDeviceProperties(p, sourceUnit.id, destUnit.id);
  const afterDest = result.hvacSystems.find((s) => s.id === dest.id)!;
  const afterUnit = afterDest.indoorUnits.find((u) => u.id === destUnit.id)!;
  const expectedIndoor = expected.assignments.find(
    (a) => a.roomId === roomB.id,
  )!.indoor;
  expect(afterUnit.productId).toBe(expectedIndoor.id);
  expect(afterUnit.widthMm).toBe(expectedIndoor.widthMm);
  expect(afterUnit.heightMm).toBe(expectedIndoor.heightMm);
  expect(afterUnit.depthMm).toBe(expectedIndoor.depthMm);
  expect(afterDest.productId).toBe(expected.combination.id);
  expect(afterDest.capacityW).toBe(expected.combination.coolingCapacityW);
  expect(afterDest.manufacturer).toBe(sourceIndoor.manufacturer);
  expect(afterDest.roomIds).toEqual([roomB.id]);
  expect(afterUnit.roomId).toBe(roomB.id);
  // Sistema ricostruito da combinazione approvata: nessuna incoerenza di validazione.
  expect(validateSplitSystem(result, afterDest).filter((c) => c.status === "invalid")).toEqual([]);
  expect(() =>
    projectSchema.parse(JSON.parse(JSON.stringify(result))),
  ).not.toThrow();
});

it("Copia proprietà: split, carico destinazione oltre ogni combinazione della famiglia → errore bloccante (pairing outdoor nei controlli di size)", () => {
  // Check esistente applicato: sizeSplitSystems scarta le combinazioni con
  // capacità outdoor (freddo/caldo) sotto il carico e con somma nominali
  // oltre maxConnectedCapacityW. Nessuna soluzione della famiglia → throw
  // specifico prima di qualsiasi scrittura, destinazione intatta.
  const { p, source, dest } = splitTwoSystemFixture(1500, 50_000);
  const snapshot = JSON.stringify(p);
  expect(() =>
    copyDeviceProperties(p, source.indoorUnits[0].id, dest.indoorUnits[0].id),
  ).toThrow(/non copre il fabbisogno della stanza di destinazione/);
  expect(JSON.stringify(p)).toBe(snapshot);
});

it("Copia proprietà: unità split salvata → bozza split crea il sistema e rimuove la bozza", () => {
  const { p, source, roomB } = splitTwoSystemFixture(1500, 2600);
  // Solo il modello in Camera1 e la bozza in Camera2.
  const withoutDest: Project = {
    ...p,
    hvacSystems: p.hvacSystems.filter((s) => s.roomIds.includes(source.roomIds[0])),
  };
  const withDraft = placeEquipmentDraft(
    withoutDest,
    roomB.id,
    { x: roomB.centroid.x, y: roomB.centroid.y },
    "split",
  );
  const draft = withDraft.equipmentDrafts!.at(-1)!;
  const sourceUnit = source.indoorUnits[0];
  const sourceIndoor = splitIndoorAtVersion(
    sourceUnit.productId,
    sourceUnit.catalogVersion,
  )!;
  expect(copyCategory(withDraft, draft.id)).toBeNull();
  const result = copyDeviceProperties(withDraft, sourceUnit.id, draft.id);
  expect(result.equipmentDrafts?.some((d) => d.id === draft.id)).toBe(false);
  const created = result.hvacSystems.find(
    (s) => s.type === "split" && s.roomIds.includes(roomB.id),
  )!;
  expect(created).toBeDefined();
  const unit = created.indoorUnits.find((u) => u.roomId === roomB.id)!;
  const indoor = splitIndoorAtVersion(unit.productId, unit.catalogVersion)!;
  expect(indoor.family).toBe(sourceIndoor.family);
  expect(indoor.manufacturer).toBe(sourceIndoor.manufacturer);
  const installation = result.installations.find(
    (item) => item.id === created.installationId,
  )!;
  expect(installation.type).toBe("split");
  expect(installation.roomIds).toContain(roomB.id);
  expect(() =>
    projectSchema.parse(JSON.parse(JSON.stringify(result))),
  ).not.toThrow();
});

it("Copia proprietà: la bozza split non è un modello valido", () => {
  const { p, source, dest, roomB } = splitTwoSystemFixture(1500, 2600);
  const withDraft = placeEquipmentDraft(
    p,
    roomB.id,
    { x: roomB.centroid.x, y: roomB.centroid.y },
    "split",
  );
  const draft = withDraft.equipmentDrafts!.at(-1)!;
  expect(copyCategory(withDraft, draft.id)).toBeNull();
  expect(() =>
    copyDeviceProperties(withDraft, draft.id, dest.indoorUnits[0].id),
  ).toThrow(/già configurata/);
  expect(source.indoorUnits[0].id).toBeTruthy();
});

it("Copia proprietà: unità VRV salvata → salvata ridimensiona entro la famiglia del modello", () => {
  let p = createProject();
  p = addRectangle(p, p.floors[0].id, {
    width: 4.2,
    length: 3.8,
    height: 2.7,
    name: "Camera1",
  });
  p = addRectangle(p, p.floors[0].id, {
    width: 5,
    length: 4.5,
    height: 2.7,
    name: "Camera2",
    origin: { x: 10, y: 0 },
  });
  const [roomA, roomB] = p.rooms;
  p = applyVrvSystem(p, [roomA.id], null);
  p = applyVrvSystem(p, [roomB.id], null);
  p = {
    ...p,
    rooms: p.rooms.map((r) =>
      r.id === roomA.id
        ? { ...r, designLoadW: 1500 }
        : r.id === roomB.id
          ? { ...r, designLoadW: 3600 }
          : r,
    ),
  };
  const source = p.hvacSystems.find((s) => s.roomIds.includes(roomA.id))!;
  const dest = p.hvacSystems.find((s) => s.roomIds.includes(roomB.id))!;
  const sourceUnit = source.indoorUnits[0];
  const destUnit = dest.indoorUnits[0];
  const sourceIndoor = vrvIndoorAtVersion(
    sourceUnit.productId,
    sourceUnit.catalogVersion,
  )!;
  const solution = sizeVrvSystems(p, [roomB.id], vrvCatalog).filter(
    (s) =>
      s.assignments.some(
        (a) => a.roomId === roomB.id && a.indoor.family === sourceIndoor.family,
      ),
  )[0];
  expect(solution).toBeDefined();
  const result = copyDeviceProperties(p, sourceUnit.id, destUnit.id);
  const afterDest = result.hvacSystems.find((s) => s.id === dest.id)!;
  const afterUnit = afterDest.indoorUnits.find((u) => u.id === destUnit.id)!;
  const expectedIndoor = solution.assignments.find(
    (a) => a.roomId === roomB.id,
  )!.indoor;
  expect(copyCategory(p, sourceUnit.id)).toBe("splitIndoor");
  expect(afterUnit.productId).toBe(expectedIndoor.id);
  expect(afterDest.productId).toBe(solution.outdoor.id);
  expect(afterDest.roomIds).toEqual([roomB.id]);
  expect(() =>
    projectSchema.parse(JSON.parse(JSON.stringify(result))),
  ).not.toThrow();
});
