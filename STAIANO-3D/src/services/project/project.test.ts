import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import {
  addRectangle,
  createProject,
  duplicateProject,
  projectCode,
  projectCodeConflict,
  uniqueProjectCode,
} from "@/domain/project";
import {
  decodeProject,
  decodeProjectBuffer,
  encodeProject,
  parseProject,
} from "./format";
import { IndexedDbProjectRepository } from "./repository";
import { useProjectStore } from "@/stores/project-store";
import { CURRENT_SCHEMA_VERSION } from "@/schemas/project";
import { decodeProjectBuffer as decodeWorkerBuffer } from "./parse";
import { readFileSync } from "node:fs";
const fixture = () => {
  const p = createProject("Casa Rossi");
  return addRectangle(p, p.floors[0].id, {
    width: 5,
    length: 4,
    height: 2.7,
    name: "Soggiorno",
  });
};
describe("formato e archivio", () => {
  it("keeps worker parsing plus main-thread refresh equivalent for current and historical projects", () => {
    const current = fixture();
    current.rooms[0].designLoadW = 1;
    const historical = readFileSync(
      "tests/fixtures/realistic-home.hvacproj",
      "utf8",
    );
    for (const text of [JSON.stringify(current), historical]) {
      const parsed = decodeWorkerBuffer(new TextEncoder().encode(text).buffer);
      expect(parseProject(parsed)).toEqual(decodeProject(text));
    }
    expect(() =>
      decodeWorkerBuffer(new TextEncoder().encode("invalid").buffer),
    ).toThrow("JSON");
  });
  it("decodifica il buffer UTF-8 senza ricodificarlo per il controllo dimensione", () => {
    const text = encodeProject(fixture());
    expect(decodeProjectBuffer(new TextEncoder().encode(text).buffer)).toEqual(
      decodeProject(text),
    );
  });
  it("conserva la finitura del pavimento per progetto e accetta i progetti precedenti", () => {
    const project = fixture();
    project.floorFinish = "stone";
    const saved = decodeProject(encodeProject(project));
    expect(saved.floorFinish).toBe("stone");
    useProjectStore.getState().load(saved);
    useProjectStore.getState().setView("3d");
    useProjectStore.getState().setView("2d");
    expect(useProjectStore.getState().project?.floorFinish).toBe("stone");
    expect(decodeProject(encodeProject(fixture())).floorFinish).toBeUndefined();
    expect(() =>
      parseProject({ ...project, floorFinish: "invalid" }),
    ).toThrow();
  });
  it("genera un codice progetto stabile nel formato ST-anno-XXXXXX", () => {
    const project = createProject();
    expect(project.code).toMatch(
      /^ST-\d{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/,
    );
    expect(projectCode("2024-05-01T10:00:00.000Z")).toMatch(/^ST-2024-/);
  });
  it("genera un codice univoco anche quando il primo tentativo collide", () => {
    const real = globalThis.crypto;
    let calls = 0;
    vi.stubGlobal("crypto", {
      ...real,
      getRandomValues<T extends ArrayBufferView>(array: T): T {
        (array as unknown as Uint8Array).fill(calls++ < 2 ? 0 : 1);
        return array;
      },
    });
    try {
      const first = projectCode();
      const second = uniqueProjectCode([first]);
      expect(first).toMatch(
        /^ST-\d{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/,
      );
      expect(second).not.toBe(first);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("rifiuta un codice già usato da un altro progetto e accetta il proprio", () => {
    const own = "ST-2026-ABC234";
    expect(projectCodeConflict("st-2026-abc234 ", [own], "ST-2026-ZZZ999")).toBe(
      true,
    );
    expect(projectCodeConflict(" ST-2026-ABC234 ", [own], own)).toBe(false);
    expect(projectCodeConflict("ST-2026-NEW234", [own], own)).toBe(false);
  });
  it("imposta indirizzo, comune e zona climatica solo se indicati", () => {
    const project = createProject("Casa", 37, [], {
      address: " Via Roma 1 ",
      comune: " Sant'Antonio Abate ",
      provincia: "NA",
      climateZone: "c",
    });
    expect(project.address).toBe("Via Roma 1");
    expect(project.comune).toBe("Sant'Antonio Abate");
    expect(project.provincia).toBe("NA");
    expect(project.projectSettings.contotermico.climateZone).toBe("C");
    const saved = decodeProject(encodeProject(project));
    expect(saved.comune).toBe("Sant'Antonio Abate");
    expect(saved.projectSettings.contotermico.climateZone).toBe("C");
    const plain = createProject("Senza indirizzo");
    expect(plain.address).toBeUndefined();
    expect(plain.comune).toBeUndefined();
    expect(decodeProject(encodeProject(plain)).address).toBeUndefined();
  });
  it("duplica il progetto con un codice diverso", () => {
    const project = fixture();
    const copy = duplicateProject(project, "Copia", [project.code]);
    expect(copy.code).not.toBe(project.code);
    expect(copy.code).toMatch(
      /^ST-\d{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/,
    );
  });
  it("migra i progetti v11 aggiungendo il codice", () => {
    const project = fixture();
    const legacy: Record<string, unknown> = { ...project };
    delete legacy.code;
    const restored = parseProject({ ...legacy, schemaVersion: 11 });
    expect(restored.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(restored.code).toMatch(
      /^ST-\d{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/,
    );
  });
  it("migra i progetti v12 nella v13 con default convenzionali", () => {
    const project = fixture();
    const legacy: Record<string, unknown> = { ...project };
    delete legacy.scenarios;
    delete legacy.activeScenarioId;
    const settings: Record<string, unknown> = {
      ...project.projectSettings,
    };
    delete settings.thermalMethod;
    delete settings.thermalBeta;
    delete settings.seasonalAssumptions;
    const restored = parseProject({
      ...legacy,
      schemaVersion: 12,
      projectSettings: settings,
    });
    expect(restored.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(restored.scenarios).toEqual([]);
    expect(restored.activeScenarioId).toBeNull();
    expect(restored.finalScenarioId).toBeNull();
    expect(restored.projectSettings.thermalMethod).toBe("conventional");
    expect(restored.projectSettings.thermalBeta).toMatchObject({
      uExternalWallWm2k: 0.35,
      uWindowWm2k: 1.4,
      indoorTempC: 20,
      outdoorDesignTempC: -5,
      airChangesPerHour: 0.5,
    });
    expect(restored.projectSettings.seasonalAssumptions).toMatchObject({
      energyPriceEuroPerKwh: 0.25,
      fallbackCop: 3.2,
      fallbackEer: 3.0,
    });
    // Comportamento convenzionale identico: fabbisogno da coefficiente.
    expect(restored.rooms[0].designLoadW).toBe(
      project.rooms[0].designLoadW,
    );
  });
  it("migra i progetti v13 nella v15 con finalScenarioId null e default Conto Termico", () => {
    const project = fixture();
    project.scenarios = [
      { id: "scen-a", label: "Scenario A" },
      { id: "scen-b", label: "Scenario B" },
    ];
    project.activeScenarioId = "scen-b";
    const legacy: Record<string, unknown> = { ...project };
    delete legacy.finalScenarioId;
    const restored = parseProject({ ...legacy, schemaVersion: 13 });
    expect(restored.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(restored.finalScenarioId).toBeNull();
    expect(restored.activeScenarioId).toBe("scen-b");
    expect(restored.scenarios).toEqual(project.scenarios);
    expect(restored.projectSettings.contotermico).toEqual({
      climateZone: "E",
      subjectType: "privato",
      eligibleSpendEuro: null,
      replacesExistingGenerator: false,
      noOtherIncentives: false,
    });
  });
  it("migra i progetti v14 nella v15 con i default Conto Termico espliciti", () => {
    const project = fixture();
    const legacy: Record<string, unknown> = { ...project };
    const settings: Record<string, unknown> = {
      ...project.projectSettings,
    };
    delete settings.contotermico;
    const restored = parseProject({
      ...legacy,
      schemaVersion: 14,
      projectSettings: settings,
    });
    expect(restored.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(restored.projectSettings.contotermico).toEqual({
      climateZone: "E",
      subjectType: "privato",
      eligibleSpendEuro: null,
      replacesExistingGenerator: false,
      noOtherIncentives: false,
    });
  });
  it("roundtrip ricalcola valori derivati", () => {
    const p = fixture();
    p.rooms[0].designLoadW = 1;
    const next = decodeProject(encodeProject(p));
    expect(next.rooms[0].designLoadW).toBeCloseTo(1998);
    expect(next.id).toBe(p.id);
  });
  it("rifiuta JSON, versioni future e riferimenti mancanti", () => {
    expect(() => decodeProject("<html>")).toThrow();
    expect(() =>
      parseProject({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 }),
    ).toThrow(/Versione/);
    const p = fixture();
    p.walls[0].floorId = "missing";
    expect(() => parseProject(p)).toThrow(/Piano/);
  });
  it("rifiuta negativi, duplicati e coefficienti termici non validi", () => {
    const p = fixture();
    for (const coefficientWm3 of [0, -1, NaN, Infinity])
      expect(() =>
        parseProject({
          ...p,
          projectSettings: { ...p.projectSettings, coefficientWm3 },
        }),
      ).toThrow();
    expect(() =>
      parseProject({ ...p, walls: [...p.walls, p.walls[0]] }),
    ).toThrow(/duplicati/);
    expect(() =>
      parseProject({
        ...p,
        walls: p.walls.map((w) => ({ ...w, thickness: -1 })),
      }),
    ).toThrow();
  });
  it("usa i nuovi default e conserva i default storici nei progetti precedenti", () => {
    const project = fixture();
    expect(project.projectSettings.coefficientWm3).toBe(37);
    expect(project.projectSettings.externalWallThicknessM).toBe(0.5);
    const old = {
      ...project,
      schemaVersion: 8,
      projectSettings: {
        ...project.projectSettings,
        externalWallThicknessM: 0.3,
        coefficientWm3: 35,
      },
    };
    const restored = parseProject(old);
    expect(restored.projectSettings.coefficientWm3).toBe(35);
    expect(restored.projectSettings.externalWallThicknessM).toBe(0.3);
    expect(restored.walls).toEqual(project.walls);
    expect(restored.rooms[0].designLoadW).toBe(restored.rooms[0].volumeM3 * 35);
    expect(restored.rooms[0].netAreaM2).toBe(project.rooms[0].netAreaM2);
    const custom = decodeProject(
      encodeProject({
        ...project,
        projectSettings: { ...project.projectSettings, coefficientWm3: 42.75 },
      }),
    );
    expect(custom.projectSettings.coefficientWm3).toBe(42.75);
    expect(custom.rooms[0].designLoadW).toBe(custom.rooms[0].volumeM3 * 42.75);
    expect(decodeProject(encodeProject(custom))).toEqual(custom);
    const { coefficientWm3: omitted, ...settings } = project.projectSettings;
    expect(omitted).toBe(37);
    expect(
      parseProject({ ...old, projectSettings: settings }).projectSettings
        .coefficientWm3,
    ).toBe(35);
    const legacySettings: Record<string, unknown> = { ...settings };
    delete legacySettings.externalWallThicknessM;
    expect(
      parseProject({ ...old, projectSettings: legacySettings }).projectSettings
        .externalWallThicknessM,
    ).toBe(0.3);
  });
  it("migra v0 senza cambiare geometria", () => {
    const p = fixture();
    const old = {
      ...p,
      schemaVersion: 0,
      rooms: p.rooms.map((r) => {
        const raw: Record<string, unknown> = { ...r };
        delete raw.supplyPoints;
        delete raw.returnPoints;
        return raw;
      }),
    };
    const next = parseProject(old);
    expect(next.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(next.rooms[0].supplyPoints).toBe(1);
  });
  it("migra v2 in modo additivo senza alterare i dati esistenti", () => {
    const p = fixture();
    const v2 = JSON.parse(JSON.stringify({ ...p, schemaVersion: 2 }));
    for (const w of v2.walls) delete w.locked;
    for (const r of v2.rooms) delete r.usage;
    delete v2.plenums;
    delete v2.floors[0].importAnalysis;
    delete v2.projectSettings.dimensionMode;
    const next = parseProject(v2);
    expect(next.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(next.projectSettings.dimensionMode).toBe("internal");
    expect(next.plenums).toEqual([]);
    expect(next.walls[0].locked).toBe(false);
    expect(next.rooms[0].usage).toBe("");
    // Preservation proof: removing v3-only keys restores the v2 payload.
    const rolledBack = JSON.parse(JSON.stringify(next));
    expect(rolledBack.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    for (const w of rolledBack.walls) delete w.locked;
    for (const r of rolledBack.rooms) delete r.usage;
    delete rolledBack.plenums;
    delete rolledBack.floors[0].importAnalysis;
    delete rolledBack.projectSettings.dimensionMode;
    rolledBack.schemaVersion = 2;
    expect(rolledBack.walls).toEqual(v2.walls);
    expect(rolledBack.rooms).toEqual(v2.rooms);
    expect(rolledBack.projectSettings).toEqual(v2.projectSettings);
  });
  it("salva, ricarica, recupera precedente, duplica ed elimina", async () => {
    const repo = new IndexedDbProjectRepository(`test-${crypto.randomUUID()}`),
      p = fixture();
    await repo.save(p);
    await repo.setActiveId(p.id);
    expect(await repo.lastActiveId()).toBe(p.id);
    const changed = {
      ...p,
      name: "Modificato",
      updatedAt: new Date(Date.now() + 1000).toISOString(),
    };
    await repo.save(changed);
    expect((await repo.get(p.id))?.name).toBe("Modificato");
    expect((await repo.previous(p.id))?.name).toBe("Casa Rossi");
    const copy = duplicateProject(changed);
    await repo.save(copy);
    expect(await repo.list()).toHaveLength(2);
    await repo.delete(p.id);
    expect(await repo.get(p.id)).toBeNull();
    expect(await repo.previous(p.id)).toBeNull();
    expect(await repo.lastActiveId()).toBeNull();
  });
  it("undo e redo recuperano geometria e formule", () => {
    const store = useProjectStore;
    const p = createProject();
    store.getState().load(p);
    store.getState().commit((p) =>
      addRectangle(p, p.floors[0].id, {
        width: 5,
        length: 4,
        height: 2.7,
        name: "Camera",
      }),
    );
    expect(store.getState().project?.rooms).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().project?.walls).toHaveLength(0);
    store.getState().redo();
    expect(store.getState().project?.rooms[0].designLoadW).toBeCloseTo(1998);
  });
});

it("upgrades v6 projects without stripping the declared drywall cavity", () => {
  const base = createProject();
  const project = addRectangle(base, base.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Stanza",
  });
  project.walls[0].drywall = { roomId: project.rooms[0].id, offsetM: -0.3 };
  const legacy = { ...project, schemaVersion: 6 };
  const restored = decodeProject(JSON.stringify(legacy));
  expect(restored.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  expect(restored.walls[0].drywall).toEqual(project.walls[0].drywall);
  expect(() =>
    parseProject({ ...restored, schemaVersion: CURRENT_SCHEMA_VERSION + 1 }),
  ).toThrow(/Aggiornare/);
});

it("upgrades v10 projects while preserving the coefficient and exterior thickness", () => {
  const project = createProject("Schema 10", 37);
  project.projectSettings.externalWallThicknessM = 0.5;
  const restored = parseProject({ ...project, schemaVersion: 10 });
  expect(restored.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  expect(restored.projectSettings.coefficientWm3).toBe(37);
  expect(restored.projectSettings.externalWallThicknessM).toBe(0.5);
});
