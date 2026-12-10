import { describe, expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { addRectangle, createProject } from "../project";
import { heatPumpCatalog } from "../catalogs/heat-pumps";
import { splitCatalog } from "../catalogs/splits";
import { vrvCatalog } from "../catalogs/vrv";
import { fanCoilCatalog } from "../catalogs/fan-coils";
import { splitCombinationAtVersion } from "../catalogs/splits";
import { hvacCatalog, hvacProductAtVersion } from "../catalogs/hvac";
import {
  CONTOTERMINO_INTENSITY,
  estimateContoTermico,
  estimateContoTermicoGenerator,
  gwpLess150FromTexts,
} from "./estimate";

describe("Conto Termico 3.0 — oracolo DM §4 (core)", () => {
  it("aria-acqua BT: Ia 2402,10 €/anno, Itot 4804,20, cap 11700 non vincolante, rata unica", () => {
    const r = estimateContoTermicoGenerator({
      pratedKw: 10,
      scop: 4.0,
      etaS: 157,
      technology: "aria-acqua",
      applicationClass: "BT",
      climateZone: "E",
      sumPratedSameTechKw: 10,
    });
    expect(r.eligible).toBe(true);
    expect(r.quKwh).toBeCloseTo(17000, 6);
    expect(r.kp).toBeCloseTo(157 / 125, 6);
    expect(r.eiKwh).toBeCloseTo(16014, 1);
    expect(r.ci).toBe(0.15);
    expect(r.iaEuroYear).toBeCloseTo(2402.1, 1);
    // Itot formula (2 anni, ΣPrated ≤ 35) e massimale 65% su 18.000 €
    const itotFormula = r.iaEuroYear * 2;
    expect(itotFormula).toBeCloseTo(4804.2, 1);
    const cap = CONTOTERMINO_INTENSITY.privato * 18000;
    expect(cap).toBeCloseTo(11700, 6);
    const total = Math.min(itotFormula, cap);
    expect(total).toBeCloseTo(4804.2, 1);
    expect(total).toBeLessThanOrEqual(15000); // rata unica
  });

  it("stessa macchina MT (radiatori): Ia 1808,18 €/anno, Itot 3616,36 €", () => {
    const r = estimateContoTermicoGenerator({
      pratedKw: 10,
      scop: 3.0,
      etaS: 117,
      technology: "aria-acqua",
      applicationClass: "MT",
      climateZone: "E",
      sumPratedSameTechKw: 10,
    });
    expect(r.eligible).toBe(true);
    expect(r.kp).toBeCloseTo(117 / 110, 6);
    expect(r.iaEuroYear).toBeCloseTo(1808.18, 1);
    expect(r.iaEuroYear * 2).toBeCloseTo(3616.36, 1);
  });
});

describe("Conto Termico 3.0 — core: soglie, derivazioni, Ci", () => {
  const base = {
    pratedKw: 10,
    technology: "aria-acqua" as const,
    applicationClass: "BT" as const,
    climateZone: "E" as const,
    sumPratedSameTechKw: 10,
  };

  it("SCOP sotto soglia resta non ammissibile anche con ηs sufficiente", () => {
    const r = estimateContoTermicoGenerator({
      ...base,
      scop: 3.0, // < 3,20 BT
      etaS: 130, // ≥ 125
    });
    expect(r.eligible).toBe(false);
    expect(r.reasons.join(" ")).toContain("SCOP");
    expect(r.reasons.join(" ")).toContain("sotto la soglia");
  });

  it("solo SCOP: ηs derivata con flag (ΣF=3)", () => {
    const r = estimateContoTermicoGenerator({ ...base, scop: 4.0 });
    expect(r.derivedEta).toBe(true);
    expect(r.derivedScop).toBe(false);
    expect(r.etaUsed).toBeCloseTo(157, 6);
    expect(r.eligible).toBe(true);
  });

  it("solo ηs: SCOP derivato con flag", () => {
    const r = estimateContoTermicoGenerator({ ...base, etaS: 157 });
    expect(r.derivedScop).toBe(true);
    expect(r.derivedEta).toBe(false);
    expect(r.scopUsed).toBeCloseTo(4.0, 6);
    expect(r.eligible).toBe(true);
  });

  it("entrambi assenti: non ammissibile con motivo dati stagionali assenti", () => {
    const r = estimateContoTermicoGenerator({ ...base });
    expect(r.eligible).toBe(false);
    expect(r.reasons.join(" ")).toContain("Dati stagionali assenti");
  });

  it("Ci aria-acqua oltre 35 kW di somma stessa tecnologia: 0,060", () => {
    const r = estimateContoTermicoGenerator({
      ...base,
      scop: 4.0,
      etaS: 157,
      sumPratedSameTechKw: 40,
    });
    expect(r.ci).toBe(0.06);
  });

  it("split: Ci unico 0,070", () => {
    const r = estimateContoTermicoGenerator({
      pratedKw: 3,
      scop: 4.0,
      technology: "split",
      climateZone: "E",
      sumPratedSameTechKw: 3,
    });
    expect(r.ci).toBe(0.07);
    expect(r.eligible).toBe(true);
  });

  it("split con GWP < 150: soglie ridotte 134 / 3,42", () => {
    const input = {
      pratedKw: 3,
      scop: 3.6, // < 3,80 standard, ≥ 3,42 con GWP ridotto
      technology: "split" as const,
      climateZone: "E" as const,
      sumPratedSameTechKw: 3,
    };
    expect(estimateContoTermicoGenerator(input).eligible).toBe(false);
    const reduced = estimateContoTermicoGenerator({
      ...input,
      gwpLess150: true,
    });
    expect(reduced.eligible).toBe(true);
    expect(reduced.etaMin).toBe(134);
    expect(reduced.scopMin).toBe(3.42);
  });
});

/* ------------------------- livello progetto ------------------------- */

function baseProject(): Project {
  let project = createProject("CT");
  project = addRectangle(project, project.floors[0].id, {
    width: 5,
    length: 4,
    height: 2.7,
    name: "Soggiorno",
  });
  project.projectSettings.contotermico = {
    climateZone: "E",
    subjectType: "privato",
    eligibleSpendEuro: null,
    replacesExistingGenerator: true,
    noOtherIncentives: true,
  };
  return project;
}

const DAIKIN_PDC = "daikin-altherma-3m-ebla04ev3";

function hydronicSystem(
  project: Project,
  overrides: Partial<NonNullable<Project["hydronicSystems"]>[number]> = {},
): NonNullable<Project["hydronicSystems"]>[number] {
  const product = heatPumpCatalog.products.find((p) => p.id === DAIKIN_PDC)!;
  return {
    id: "hydro-ct",
    name: "PdC",
    productId: product.id,
    catalogVersion: heatPumpCatalog.version,
    roomIds: [project.rooms[0].id],
    fanCoilIds: [],
    operatingPointIndex: 0,
    outdoorUnit: {
      id: "hydro-out",
      floorId: project.floors[0].id,
      position: { x: 0, y: 0 },
      rotation: 0,
      widthMm: product.widthMm,
      heightMm: product.heightMm,
      depthMm: product.depthMm,
      elevationM: 0,
      locked: false,
    },
    ...overrides,
  };
}

describe("Conto Termico 3.0 — progetto: classe applicativa dai terminali", () => {
  it("PdC con radiatori collegati → MT, usa scopMediumTempW55", () => {
    const project = baseProject();
    const room = project.rooms[0];
    const product = heatPumpCatalog.products.find((p) => p.id === DAIKIN_PDC)!;
    project.radiators = [
      {
        id: "rad-1",
        roomId: room.id,
        floorId: room.floorId,
        wallId: null,
        position: { x: 0, y: 0 },
        rotation: 0,
        widthMm: 600,
        heightMm: 600,
        depthMm: 100,
        productId: "rad-prod",
        catalogVersion: "v1",
        locked: false,
        elements: 5,
        outputW: 500,
        deltaTK: 30,
        family: "test",
        manufacturer: "test",
      },
    ];
    project.hydronicSystems = [
      hydronicSystem(project, { terminalIds: ["rad-1"] }),
    ];
    const estimate = estimateContoTermico(project);
    expect(estimate.generators).toHaveLength(1);
    const gen = estimate.generators[0];
    expect(gen.technology).toBe("aria-acqua");
    expect(gen.category).toContain("MT");
    expect(gen.scopUsed).toBe(product.seasonal?.scopMediumTempW55);
    expect(gen.eligible).toBe(true);
  });

  it("PdC con soli ventilconvettori collegati → BT, usa scopLowTempW35", () => {
    const project = baseProject();
    const room = project.rooms[0];
    const fcProduct = fanCoilCatalog.products[0];
    project.fanCoils = [
      {
        id: "fc-1",
        roomId: room.id,
        floorId: room.floorId,
        wallId: null,
        mounting: "wall",
        position: { x: 0, y: 0 },
        rotation: 0,
        widthMm: fcProduct.widthMm,
        heightMm: fcProduct.heightMm,
        depthMm: fcProduct.depthMm,
        elevationM: 1,
        productId: fcProduct.id,
        catalogVersion: fanCoilCatalog.version,
        operatingPointIndex: 0,
        locked: false,
        controllerId: null,
        controllerBoard: null,
        panelType: null,
        coverType: null,
      },
    ];
    project.hydronicSystems = [
      hydronicSystem(project, { fanCoilIds: ["fc-1"] }),
    ];
    const product = heatPumpCatalog.products.find((p) => p.id === DAIKIN_PDC)!;
    const estimate = estimateContoTermico(project);
    expect(estimate.generators).toHaveLength(1);
    const gen = estimate.generators[0];
    expect(gen.category).toContain("BT");
    expect(gen.scopUsed).toBe(product.seasonal?.scopLowTempW35);
    expect(gen.eligible).toBe(true);
  });
});

function hvacSystem(
  project: Project,
  overrides: Partial<Project["hvacSystems"][number]>,
): Project["hvacSystems"][number] {
  return {
    id: "sys-ct",
    type: "split",
    manufacturer: "Daikin",
    productId: "daikin-mono-20",
    roomIds: [project.rooms[0].id],
    capacityW: null,
    airflowM3h: null,
    catalogVersion: splitCatalog.version,
    indoorUnits: [],
    outdoorUnit: null,
    compatibilityStatus: "verified",
    linearPlan: null,
    ...overrides,
  };
}

describe("Conto Termico 3.0 — progetto: split/VRV e fan-coil senza PdC", () => {
  it("split con unità esterna ≤ 12 kW → categoria split, SCOP da combo", () => {
    const project = baseProject();
    const combo = splitCatalog.combinations.find((c) => c.id === "daikin-mono-20")!;
    expect(combo.heatingCapacityW).toBeLessThanOrEqual(12000);
    project.hvacSystems = [
      hvacSystem(project, {
        productId: combo.id,
        manufacturer: combo.manufacturer,
      }),
    ];
    const estimate = estimateContoTermico(project);
    expect(estimate.generators).toHaveLength(1);
    const gen = estimate.generators[0];
    expect(gen.technology).toBe("split");
    // Prated dichiarato dal blocco contoTermico (2,3) vince sul nominale combo (2,5)
    expect(gen.pratedKw).toBeCloseTo(combo.contoTermico!.pratedKw!, 6);
    expect(gen.scopUsed).toBe(combo.scop);
    expect(gen.preciseCtData).toBe(true);
    expect(gen.eligible).toBe(true);
  });

  it("unità esterna split oltre 12 kW → categoria VRF, SCOP outdoor di serie", () => {
    const project = baseProject();
    const combo = splitCatalog.combinations
      .filter((c) => c.outdoorModel === "MXZ-6F120VF2")
      .sort((a, b) => (b.heatingCapacityW ?? 0) - (a.heatingCapacityW ?? 0))[0];
    expect(combo.heatingCapacityW!).toBeGreaterThan(12000);
    const outdoor = splitCatalog.outdoorUnits.find(
      (u) => u.model === combo.outdoorModel,
    )!;
    expect(outdoor.scop).not.toBeNull();
    project.hvacSystems = [
      hvacSystem(project, {
        productId: combo.id,
        manufacturer: combo.manufacturer,
      }),
    ];
    const estimate = estimateContoTermico(project);
    const gen = estimate.generators[0];
    expect(gen.technology).toBe("vrf");
    // SCOP dichiarato outdoor (blocco GSE 4,0) vince sul campo scop di serie (4,06)
    expect(gen.scopUsed).toBe(outdoor.contoTermico!.scop);
    expect(gen.preciseCtData).toBe(true);
    expect(gen.reasons.join(" ")).toContain("outdoor di serie");
  });

  it("VRV: categoria vrf e Prated dal nominale riscaldamento outdoor", () => {
    const project = baseProject();
    const outdoor = vrvCatalog.outdoorUnits.find(
      (u) => u.id === "daikin-rxyscq4tv1",
    )!;
    project.hvacSystems = [
      hvacSystem(project, {
        id: "sys-vrv",
        type: "vrv",
        productId: outdoor.id,
        catalogVersion: vrvCatalog.version,
      }),
    ];
    const estimate = estimateContoTermico(project);
    const gen = estimate.generators[0];
    expect(gen.technology).toBe("vrf");
    expect(gen.pratedKw).toBeCloseTo(outdoor.heatingW / 1000, 6);
  });

  it("due VRV da 33,5 kW: ΣPrated > 35 → 5 anni e Ci 0,055", () => {
    const project = baseProject();
    const outdoor = vrvCatalog.outdoorUnits.reduce((a, u) =>
      u.heatingW > a.heatingW ? u : a,
    );
    expect(outdoor.heatingW / 1000).toBeGreaterThan(17.5);
    project.hvacSystems = [
      hvacSystem(project, {
        id: "sys-vrv-1",
        type: "vrv",
        productId: outdoor.id,
        catalogVersion: vrvCatalog.version,
      }),
      hvacSystem(project, {
        id: "sys-vrv-2",
        type: "vrv",
        productId: outdoor.id,
        catalogVersion: vrvCatalog.version,
      }),
    ];
    const estimate = estimateContoTermico(project);
    expect(estimate.totalPratedKw).toBeGreaterThan(35);
    expect(estimate.years).toBe(5);
    expect(estimate.generators[0].ci).toBe(0.055);
  });

  it("fan-coil senza pompa di calore: nessun generatore", () => {
    const project = baseProject();
    const room = project.rooms[0];
    const fcProduct = fanCoilCatalog.products[0];
    project.fanCoils = [
      {
        id: "fc-solo",
        roomId: room.id,
        floorId: room.floorId,
        wallId: null,
        mounting: "ceiling",
        position: { x: 0, y: 0 },
        rotation: 0,
        widthMm: fcProduct.widthMm,
        heightMm: fcProduct.heightMm,
        depthMm: fcProduct.depthMm,
        elevationM: 2,
        productId: fcProduct.id,
        catalogVersion: fanCoilCatalog.version,
        operatingPointIndex: 0,
        locked: false,
        controllerId: null,
        controllerBoard: null,
        panelType: null,
        coverType: null,
      },
    ];
    const estimate = estimateContoTermico(project);
    expect(estimate.generators).toEqual([]);
    expect(estimate.totalPratedKw).toBe(0);
    expect(estimate.totalEuro).toBe(0);
  });
});

describe("Conto Termico 3.0 — progetto: massimale, rata unica, avvisi", () => {
  it("spesa piccola: il massimale 65% vincola il totale", () => {
    const project = baseProject();
    project.projectSettings.contotermico = {
      ...project.projectSettings.contotermico,
      eligibleSpendEuro: 1000,
    };
    project.hydronicSystems = [hydronicSystem(project, { fanCoilIds: ["fc-x"] })];
    const estimate = estimateContoTermico(project);
    expect(estimate.capEuro).toBeCloseTo(650, 6);
    expect(estimate.formulaTotalEuro).toBeGreaterThan(650);
    expect(estimate.totalEuro).toBeCloseTo(650, 6);
    expect(estimate.singlePayment).toBe(true);
  });

  it("senza spesa impostata: nessun massimale, totale = formula", () => {
    const project = baseProject();
    project.hydronicSystems = [hydronicSystem(project, { fanCoilIds: ["fc-x"] })];
    const estimate = estimateContoTermico(project);
    expect(estimate.capEuro).toBeNull();
    expect(estimate.totalEuro).toBeCloseTo(estimate.formulaTotalEuro, 6);
    expect(estimate.years).toBe(2);
  });

  it("m5: rata unica oltre 15.000 € per PA, non per privato", () => {
    const build = (subjectType: "pa" | "privato") => {
      const project = baseProject();
      project.projectSettings.contotermico = {
        ...project.projectSettings.contotermico,
        subjectType,
      };
      const outdoor = vrvCatalog.outdoorUnits.find(
        (u) => u.id === "daikin-rxysq12ty1",
      )!;
      project.hvacSystems = [
        hvacSystem(project, {
          id: "sys-vrv-a",
          type: "vrv",
          productId: outdoor.id,
          catalogVersion: vrvCatalog.version,
        }),
        hvacSystem(project, {
          id: "sys-vrv-b",
          type: "vrv",
          productId: outdoor.id,
          catalogVersion: vrvCatalog.version,
        }),
      ];
      return estimateContoTermico(project);
    };
    const pa = build("pa");
    expect(pa.totalEuro).toBeGreaterThan(15000);
    expect(pa.singlePayment).toBe(true);
    const privato = build("privato");
    expect(privato.totalEuro).toBeGreaterThan(15000);
    expect(privato.singlePayment).toBe(false);
  });

  it("sostituzione e non-cumulo non dichiarati: avvisi strutturali", () => {
    const project = baseProject();
    project.projectSettings.contotermico = {
      ...project.projectSettings.contotermico,
      replacesExistingGenerator: false,
      noOtherIncentives: false,
    };
    const estimate = estimateContoTermico(project);
    expect(estimate.structuralWarnings.join(" ")).toContain(
      "Sostituzione di un generatore esistente non dichiarata",
    );
    expect(estimate.structuralWarnings.join(" ")).toContain("cumulo");
  });
});

/* ------------------------- F1: fallback energetico-only ------------------------- */

describe("Conto Termico 3.0 — F1: snapshot storici, efficienze dal catalogo corrente", () => {
  it("split combo storica senza SCOP: SCOP corrente ammesso e annotato, Prated storico", () => {
    const project = baseProject();
    const version = "split-53035a43d1e114cd"; // fixture realistic-home
    const hist = splitCombinationAtVersion("daikin-mono-20", version)!;
    const current = splitCatalog.combinations.find(
      (c) => c.id === "daikin-mono-20",
    )!;
    expect(hist.scop ?? null).toBeNull();
    project.hvacSystems = [
      hvacSystem(project, {
        productId: "daikin-mono-20",
        manufacturer: hist.manufacturer,
        catalogVersion: version,
        capacityW: 2000,
      }),
    ];
    const gen = estimateContoTermico(project).generators[0];
    expect(gen.scopUsed).toBe(current.scop); // 5,2 dal corrente
    expect(gen.pratedKw).toBeCloseTo(hist.heatingCapacityW! / 1000, 6);
    expect(gen.eligible).toBe(true);
    expect(gen.reasons.join(" ")).toContain("catalogo corrente");
    // Blocco contoTermico assente nello snapshot: dichiarati via fallback corrente
    expect(gen.preciseCtData).toBe(true);
    expect(gen.derivedEta).toBe(false);
    expect(gen.etaUsed).toBe(current.contoTermico!.etaSPercent);
  });

  it("canalizzato storico senza SCOP: SCOP corrente annotato, Prated storico", () => {
    const project = baseProject();
    const version = "2026-10-03-hvac-9505613a27bb"; // fixture realistic-home
    const id = "mitsubishi-pead-m35ja2-puz-zm35vka2";
    const hist = hvacProductAtVersion(id, version)!;
    const current = hvacCatalog.products.find((p) => p.id === id)!;
    expect(hist.scop ?? null).toBeNull();
    project.hvacSystems = [
      hvacSystem(project, {
        type: "ducted",
        productId: id,
        catalogVersion: version,
        capacityW: 3600,
      }),
    ];
    const gen = estimateContoTermico(project).generators[0];
    expect(gen.scopUsed).toBe(current.scop);
    expect(gen.pratedKw).toBeCloseTo(hist.heatingCapacityW! / 1000, 6);
    expect(gen.eligible).toBe(true);
    expect(gen.reasons.join(" ")).toContain("catalogo corrente");
    expect(gen.preciseCtData).toBe(true);
  });
});

/* ------------------------- F2: classe via roomIds (hydronicTargets) ------------------------- */

function radiatorInRoom(project: Project): Project["radiators"][number] {
  const room = project.rooms[0];
  return {
    id: "rad-room",
    roomId: room.id,
    floorId: room.floorId,
    wallId: null,
    position: { x: 0, y: 0 },
    rotation: 0,
    widthMm: 600,
    heightMm: 600,
    depthMm: 100,
    productId: "rad-prod",
    catalogVersion: "v1",
    locked: false,
    elements: 5,
    outputW: 500,
    deltaTK: 30,
    family: "test",
    manufacturer: "test",
  };
}

describe("Conto Termico 3.0 — F2: radiatori via roomIds senza installationId/terminalIds", () => {
  it("fanCoilIds=[fc] + radiatore nelle roomIds → MT (W55), nessuna nota terminali", () => {
    const project = baseProject();
    const room = project.rooms[0];
    const fcProduct = fanCoilCatalog.products[0];
    project.fanCoils = [
      {
        id: "fc-misto",
        roomId: room.id,
        floorId: room.floorId,
        wallId: null,
        mounting: "wall",
        position: { x: 0, y: 0 },
        rotation: 0,
        widthMm: fcProduct.widthMm,
        heightMm: fcProduct.heightMm,
        depthMm: fcProduct.depthMm,
        elevationM: 1,
        productId: fcProduct.id,
        catalogVersion: fanCoilCatalog.version,
        operatingPointIndex: 0,
        locked: false,
        controllerId: null,
        controllerBoard: null,
        panelType: null,
        coverType: null,
      },
    ];
    project.radiators = [radiatorInRoom(project)];
    project.hydronicSystems = [
      hydronicSystem(project, { fanCoilIds: ["fc-misto"] }),
    ];
    const product = heatPumpCatalog.products.find((p) => p.id === DAIKIN_PDC)!;
    const gen = estimateContoTermico(project).generators[0];
    expect(gen.category).toContain("MT");
    expect(gen.scopUsed).toBe(product.seasonal?.scopMediumTempW55);
    expect(gen.reasons.join(" ")).not.toContain("Nessun terminale");
  });

  it("puro radiatore via roomIds → MT senza nota 'nessun terminale'", () => {
    const project = baseProject();
    project.radiators = [radiatorInRoom(project)];
    project.hydronicSystems = [hydronicSystem(project)];
    const gen = estimateContoTermico(project).generators[0];
    expect(gen.category).toContain("MT");
    expect(gen.reasons.join(" ")).not.toContain("Nessun terminale");
  });
});

/* ------------------------- F3: ventilconvettore canalizzato ------------------------- */

describe("Conto Termico 3.0 — F3: ducted da fan-coil escluso dai generatori", () => {
  it("VRV 33,5 kW + fan-coil canalizzato 4 kW: 1 riga, ΣPrated 33,5, 2 anni", () => {
    const project = baseProject();
    const outdoor = vrvCatalog.outdoorUnits.find(
      (u) => u.id === "daikin-rxysq12ty1",
    )!;
    const ductedHvac = hvacCatalog.products.find(
      (p) => p.id === "daikin-fba35a9-rxm35a9",
    )!;
    project.hvacSystems = [
      hvacSystem(project, {
        id: "sys-vrv-f3",
        type: "vrv",
        productId: outdoor.id,
        catalogVersion: vrvCatalog.version,
      }),
      hvacSystem(project, {
        id: "sys-fc-canalizzato",
        type: "ducted",
        productId: ductedHvac.id,
        catalogVersion: hvacCatalog.version,
        fanCoilId: "fc-1",
        dataOrigin: "fanCoil",
      }),
    ];
    const estimate = estimateContoTermico(project);
    expect(estimate.generators).toHaveLength(1);
    expect(estimate.generators[0].systemId).toBe("sys-vrv-f3");
    expect(estimate.totalPratedKw).toBeCloseTo(outdoor.heatingW / 1000, 6);
    expect(estimate.years).toBe(2);
  });
});

/* ------------------------- m4: precedenza GWP ------------------------- */

/* ------------------------- dati dichiarati (blocco contoTermico) ------------------------- */

describe("Conto Termico 3.0 — dati dichiarati produttore/GSE", () => {
  it("Gree Versati V BT: Prated/SCOP/ηs dichiarati W35, nessuna derivazione", () => {
    const project = baseProject();
    const product = heatPumpCatalog.products.find(
      (p) => p.id === "gree-versati-v-6-monofase",
    )!;
    const ct = product.contoTermico!;
    expect(ct.source).toBe("gree");
    project.hydronicSystems = [
      hydronicSystem(project, {
        productId: product.id,
        fanCoilIds: ["fc-x"],
      }),
    ];
    const gen = estimateContoTermico(project).generators[0];
    expect(gen.category).toContain("BT");
    expect(gen.pratedKw).toBeCloseTo(ct.pratedKwW35!, 6);
    expect(gen.scopUsed).toBe(ct.scopW35);
    expect(gen.etaUsed).toBe(ct.etaSW35Percent);
    expect(gen.derivedScop).toBe(false);
    expect(gen.derivedEta).toBe(false);
    expect(gen.preciseCtData).toBe(true);
    expect(gen.eligible).toBe(true);
  });

  it("Chaffoteaux MT: ηs/SCOP da GSE (W55) senza flag derivedScop", () => {
    const project = baseProject();
    project.radiators = [radiatorInRoom(project)];
    const product = heatPumpCatalog.products.find(
      (p) => p.id === "chaffoteaux-arianext-plus-35-m-r32",
    )!;
    const ct = product.contoTermico!;
    expect(ct.source).toBe("gse");
    project.hydronicSystems = [
      hydronicSystem(project, { productId: product.id }),
    ];
    const gen = estimateContoTermico(project).generators[0];
    expect(gen.category).toContain("MT");
    expect(gen.pratedKw).toBeCloseTo(ct.pratedKwW55!, 6);
    expect(gen.scopUsed).toBe(ct.scopW55);
    expect(gen.etaUsed).toBe(ct.etaSW55Percent);
    expect(gen.derivedScop).toBe(false);
    expect(gen.derivedEta).toBe(false);
    expect(gen.preciseCtData).toBe(true);
    expect(gen.eligible).toBe(true);
  });

  it("Daikin HP BT: ηs dichiarata (non derivata) e kp su ηs dichiarato", () => {
    const project = baseProject();
    project.hydronicSystems = [
      hydronicSystem(project, { fanCoilIds: ["fc-x"] }),
    ];
    const product = heatPumpCatalog.products.find((p) => p.id === DAIKIN_PDC)!;
    const ct = product.contoTermico!;
    expect(ct.source).toBe("daikin");
    const gen = estimateContoTermico(project).generators[0];
    expect(gen.category).toContain("BT");
    expect(gen.pratedKw).toBeCloseTo(ct.pratedKwW35!, 6);
    expect(gen.etaUsed).toBe(ct.etaSW35Percent);
    expect(gen.derivedEta).toBe(false);
    expect(gen.kp).toBeCloseTo(ct.etaSW35Percent! / 125, 6);
    expect(gen.preciseCtData).toBe(true);
  });

  it("split combo con contoTermico GSE: SCOP/ηs/Prated dichiarati", () => {
    const project = baseProject();
    const combo = splitCatalog.combinations.find(
      (c) => c.contoTermico?.source === "gse" && c.mode === "mono",
    )!;
    const ct = combo.contoTermico!;
    project.hvacSystems = [
      hvacSystem(project, {
        productId: combo.id,
        manufacturer: combo.manufacturer,
      }),
    ];
    const gen = estimateContoTermico(project).generators[0];
    expect(gen.scopUsed).toBe(ct.scop);
    expect(gen.etaUsed).toBe(ct.etaSPercent);
    expect(gen.pratedKw).toBeCloseTo(ct.pratedKw!, 6);
    expect(gen.derivedEta).toBe(false);
    expect(gen.preciseCtData).toBe(true);
  });
});

describe("Conto Termico 3.0 — m4: gas ad alto GWP vincono su token a basso GWP", () => {
  it("testo con R290 e R32 → soglie standard (false)", () => {
    expect(gwpLess150FromTexts(["gas R290 e R32"])).toBe(false);
  });
  it("solo R290 → true; nessun token noto → undefined", () => {
    expect(gwpLess150FromTexts(["gas R290"])).toBe(true);
    expect(gwpLess150FromTexts(["gas ignoto"])).toBeUndefined();
  });
});
