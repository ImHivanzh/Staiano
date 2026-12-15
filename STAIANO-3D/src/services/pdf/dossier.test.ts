import { describe, expect, it } from "vitest";
import { PDFDocument, PDFDict, PDFName, PDFRawStream } from "pdf-lib";
import { readFile } from "node:fs/promises";
import { addRectangle, createProject, updateRoom } from "@/domain/project";
import { upsertFloorHeatingSystem } from "@/domain/floor-heating/apply";
import { designRadiantFloor } from "@/domain/thermal/radiant-floor";
import { buildDossier, TECHNICAL_NOTE } from "./dossier";
import { renderDossierPdf } from "./render";
import { renderMaterialsPdf } from "./materials";
import { dossierFixture } from "./fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { sizeAirTerminal } from "@/domain/air-terminals/size";
import { applyAirTerminalSolution } from "@/domain/air-terminals/apply";
import { validateProject } from "@/domain/validation";
import { applyFanCoil } from "@/domain/fan-coils/apply";
import { fanCoilCatalog } from "@/domain/catalogs/fan-coils";
import { fanCoilInstallationAccessories } from "@/domain/catalogs/fan-coils";
import {
  radiatorProducts,
  radiatorCatalogs,
} from "@/domain/catalogs/radiators";

describe("Dossier tecnico locale", () => {
  it("keeps exact Ecoclima article descriptions and separates finishes in the materials list", () => {
    const project = dossierFixture();
    const terminal = project.airTerminals.find(
      (item) => item.family === "EDLS",
    )!;
    terminal.commercialOptions = {
      profileCode: "EDLS20-FA",
      colorCode: "RAL9005",
      fixingBridges: true,
      continuityKit: true,
    };
    terminal.color = "RAL9005";
    const variant = airTerminalCatalog.families
      .find((item) => item.familyCode === "EDLS")!
      .variants.find(
        (item) => item.slotCount === 1 && item.slotWidthMm === 20,
      )!;
    terminal.productId = variant.id;
    terminal.widthMm = 1000;
    const black = buildDossier(project);
    const row = black.materials.find((item) =>
      item.codes.includes(black.codes.get(terminal.id)!),
    )!;
    expect(row.sku).toMatch(/^DDS\d+$/);
    expect(row.description).toContain("RAL 9005");
    project.airTerminals.push({
      ...terminal,
      id: "white-terminal",
      color: "RAL9016",
      commercialOptions: {
        ...terminal.commercialOptions,
        profileCode: "EDLSB20-FA",
        colorCode: "RAL9016",
      },
    });
    const changed = buildDossier(project);
    const white = changed.materials.find((item) =>
      item.codes.includes(changed.codes.get("white-terminal")!),
    )!;
    expect(white.sku).not.toBe(row.sku);
    expect(white.description).toContain("RAL 9016");
    expect(
      changed.accessories.some(
        (item) => item.sku && item.description.includes("PONT"),
      ),
    ).toBe(true);
  });
  it("buildDossier rispetta l'override scenario esplicito", () => {
    const base = dossierFixture();
    const radiator = base.radiators[0];
    const project = {
      ...base,
      scenarios: [
        { id: "scen-a", label: "Scenario A" },
        { id: "scen-b", label: "Scenario B" },
      ],
      activeScenarioId: "scen-a",
      finalScenarioId: null,
      installations: [
        ...base.installations,
        {
          id: "inst-rad-a",
          scenarioId: "scen-a",
          name: "Radiatori A",
          type: "radiator" as const,
          roomIds: [radiator.roomId],
        },
        {
          id: "inst-rad-b",
          scenarioId: "scen-b",
          name: "Radiatori B",
          type: "radiator" as const,
          roomIds: [radiator.roomId],
        },
      ],
      radiators: [
        { ...radiator, id: "rad-a", installationId: "inst-rad-a" },
        { ...radiator, id: "rad-b", installationId: "inst-rad-b" },
      ],
    };
    const hasRadiator = (
      dossier: ReturnType<typeof buildDossier>,
      deviceId: string,
    ) => {
      const code = dossier.codes.get(deviceId);
      return dossier.materials.some((row) => row.codes.includes(code!));
    };
    const activeOnly = buildDossier(project);
    expect(hasRadiator(activeOnly, "rad-a")).toBe(true);
    expect(hasRadiator(activeOnly, "rad-b")).toBe(false);
    const onlyB = buildDossier(project, { scenarioId: "scen-b" });
    expect(hasRadiator(onlyB, "rad-b")).toBe(true);
    expect(hasRadiator(onlyB, "rad-a")).toBe(false);
    const complete = buildDossier(project, { scenarioId: null });
    expect(hasRadiator(complete, "rad-a")).toBe(true);
    expect(hasRadiator(complete, "rad-b")).toBe(true);
  });
  it("con override diverso dall'attivo i controlli seguono lo scenario scelto, plenum compresi", () => {
    const base = dossierFixture();
    const hvacBase = base.hvacSystems[0];
    // Sistemi senza installationId: agganciati via fallback
    // `installation-<id>`, filtrati come gli impianti veri di scenario.
    const cloneSystem = (id: string) => {
      const system = structuredClone(hvacBase);
      delete system.installationId;
      return {
        ...system,
        id,
        outdoorUnit: system.outdoorUnit
          ? { ...system.outdoorUnit, id: `${system.outdoorUnit.id}-${id}` }
          : null,
        indoorUnits: hvacBase.indoorUnits.map((unit) => ({
          ...unit,
          id: `${unit.id}-${id}`,
        })),
      };
    };
    const plenum = (id: string, systemId: string, widthMm: number) => ({
      id,
      systemId,
      use: "supply" as const,
      floorId: hvacBase.indoorUnits[0].floorId,
      roomId: hvacBase.roomIds[0],
      position: { x: 1, y: 1 },
      rotation: 0,
      widthMm,
      heightMm: 300,
      depthMm: 200,
      status: "confirmed" as const,
      locked: false,
      designSettings: null,
    });
    const controlRoom = base.rooms.find(
      (room) => room.id === hvacBase.roomIds[0],
    )!;
    // Il controllo punta al sistema dell'ALTRA variante: valido nel completo
    // (il sistema non dichiara installationId), assente nella vista filtrata.
    const control = (id: string, installationId: string, systemId: string) => ({
      id,
      installationId,
      systemIds: systemId ? [systemId] : [],
      roomId: controlRoom.id,
      floorId: controlRoom.floorId,
      wallId: null,
      position: { x: 1, y: 1 },
      rotation: 0,
      widthMm: 120,
      depthMm: 15,
      heightMm: 80,
      elevationM: 1.4,
      on: true,
      mode: "heat" as const,
      setpointC: 21,
      name: "",
      locked: false,
    });
    const project = {
      ...base,
      scenarios: [
        { id: "scen-a", label: "Scenario A" },
        { id: "scen-b", label: "Scenario B" },
      ],
      activeScenarioId: "scen-a",
      finalScenarioId: null,
      installations: [
        ...base.installations,
        {
          id: "inst-a",
          scenarioId: "scen-a",
          name: "Impianto A",
          type: "ducted" as const,
          roomIds: hvacBase.roomIds,
        },
        {
          id: "inst-b",
          scenarioId: "scen-b",
          name: "Impianto B",
          type: "ducted" as const,
          roomIds: hvacBase.roomIds,
        },
        {
          id: "installation-hvac-a",
          scenarioId: "scen-a",
          name: "Sistema A",
          type: "ducted" as const,
          roomIds: hvacBase.roomIds,
        },
        {
          id: "installation-hvac-b",
          scenarioId: "scen-b",
          name: "Sistema B",
          type: "ducted" as const,
          roomIds: hvacBase.roomIds,
        },
      ],
      hvacSystems: [cloneSystem("hvac-a"), cloneSystem("hvac-b")],
      airTerminals: base.airTerminals.map((terminal) => ({
        ...terminal,
        systemId: "hvac-a",
      })),
      plenums: [plenum("plenum-a", "hvac-a", 1111), plenum("plenum-b", "hvac-b", 2222)],
      wallControls: [
        control("wc-a", "inst-a", "hvac-b"),
        control("wc-b", "inst-b", "hvac-a"),
      ],
    };
    const plenumWidths = (dossier: ReturnType<typeof buildDossier>) =>
      dossier.materials
        .filter((row) => row.description.startsWith("Plenum di"))
        .map((row) => row.dimensions);

    const onlyA = buildDossier(project);
    expect(onlyA.checks.some((check) => check.entityId === "wc-a")).toBe(true);
    expect(onlyA.checks.some((check) => check.entityId === "wc-b")).toBe(false);
    expect(plenumWidths(onlyA).join(" ")).toContain("1111 x");
    expect(plenumWidths(onlyA).join(" ")).not.toContain("2222 x");

    const onlyB = buildDossier(project, { scenarioId: "scen-b" });
    expect(onlyB.project.activeScenarioId).toBe("scen-b");
    expect(onlyB.checks.some((check) => check.entityId === "wc-b")).toBe(true);
    expect(onlyB.checks.some((check) => check.entityId === "wc-a")).toBe(false);
    expect(plenumWidths(onlyB).join(" ")).toContain("2222 x");
    expect(plenumWidths(onlyB).join(" ")).not.toContain("1111 x");
  });
  it("stampa il codice progetto in copertina", async () => {
    const project = dossierFixture();
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: await renderDossierPdf(project) });
    const document = await task.promise;
    try {
      const content = await (await document.getPage(1)).getTextContent();
      const text = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ");
      expect(text).toContain(project.code);
    } finally {
      await task.destroy();
    }
  });
  it("creates a separate materials PDF with quantities allocated by room", async () => {
    const project = dossierFixture();
    const radiator = project.radiators[0];
    const living = project.rooms.find((room) => room.name === "Soggiorno")!;
    project.radiators.push({
      ...radiator,
      id: `${radiator.id}-living`,
      roomId: living.id,
    });

    const row = buildDossier(project).materials.find((item) =>
      item.description.includes(radiator.family),
    )!;
    expect(row.roomQuantities.map((item) => item.room)).toEqual(
      expect.arrayContaining(["Soggiorno", "Camera matrimoniale"]),
    );
    expect(
      row.roomQuantities.reduce((total, item) => total + item.quantity, 0),
    ).toBe(row.quantity);
    const pdf = await PDFDocument.load(await renderMaterialsPdf(project));
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it("lists generic accessory colours without calling them matching body or official finishes", () => {
    const project = dossierFixture();
    project.radiators[0].finishes = {
      bodyColorId: "cordivari-r01",
      valveColorId: "generic-white",
      lockshieldColorId: "generic-chrome",
    };
    const rows = buildDossier(project).accessories;
    for (const label of ["Bianco (generico)", "Cromo (generico)"]) {
      const row = rows.find((row) => row.details.includes(label));
      expect(row?.details).toContain("finitura generica");
      expect(row?.details).not.toContain("in tinta corpo");
    }
  });
  it("lists matching valve and lockshield finishes and flags undocumented accessory colours", () => {
    const project = dossierFixture();
    const product = radiatorProducts.find(
      (p) => p.family === "Empoli antracite",
    )!;
    project.radiators = [
      {
        ...project.radiators[0],
        productId: product.id,
        manufacturer: product.manufacturer,
        family: product.family,
        catalogVersion: radiatorCatalogs.find((c) =>
          c.products.some((p) => p.id === product.id),
        )!.version,
        finishes: undefined,
      },
    ];
    const rows = buildDossier(project).accessories.filter((row) =>
      /^(Valvola|Detentore) /.test(row.description),
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.details).toContain(
        "in tinta corpo, disponibilità della finitura accessorio da verificare",
      );
      expect(row.details).toContain("VOV12");
    }
  });
  it("riporta kit SLI RASOMURO e scheda richiesta dal comando separato", () => {
    const base = dossierFixture();
    const room = base.rooms.find((item) => item.name === "Soggiorno")!;
    const sli = fanCoilCatalog.products.find(
      (item) => item.family === "AirLeaf SLI" && item.model === "SLI 200",
    )!;
    const project = applyFanCoil(base, room.id, sli.id, {
      mounting: "wall",
      panelType: "rasomuro",
      controllerId: "innova-eeb749ii",
    });
    const dossier = buildDossier(project);
    const accessories = dossier.accessories;
    expect(
      dossier.materials.find((item) => item.description.includes("SLI 200"))
        ?.details,
    ).toContain("geometria 3D orientativa: corpo e griglie schematici");
    expect(accessories.map((item) => item.description)).toContain(
      "Cassaforma RASOMURO Innova AirLeaf SLI",
    );
    expect(accessories.map((item) => item.description)).toContain(
      "Pannello estetico RASOMURO Innova AirLeaf SLI verticale",
    );
    expect(
      accessories.find((item) => item.description.includes("ESE745II"))
        ?.quantity,
    ).toBe(1);
  });
  it("un accessorio tolto in scheda non entra nella distinta", () => {
    const base = dossierFixture();
    const room = base.rooms.find((item) => item.name === "Soggiorno")!;
    const sli = fanCoilCatalog.products.find(
      (item) => item.id === "innova-airleaf-sli-400-2t",
    )!;
    const panel = fanCoilInstallationAccessories(
      sli,
      "wall",
      "traditional",
    ).find((item) => item.role === "panel")!;
    const project = applyFanCoil(base, room.id, sli.id, {
      mounting: "wall",
      panelType: "traditional",
    });
    const complete = buildDossier(project).accessories;
    expect(complete.map((item) => item.supplierCode)).toContain(panel.code);
    const unit = project.fanCoils![0];
    const stripped = buildDossier({
      ...project,
      fanCoils: [{ ...unit, accessoriesOff: [panel.code] }],
    }).accessories;
    expect(stripped.map((item) => item.supplierCode)).not.toContain(panel.code);
    expect(stripped).toHaveLength(complete.length - 1);
  });
  it("riporta i kit RASOMURO RSI e tradizionale SLSI con le relative taglie", () => {
    const base = dossierFixture();
    const room = base.rooms.find((item) => item.name === "Soggiorno")!;
    const rsi = fanCoilCatalog.products.find(
      (item) => item.id === "innova-airleaf-rsi-400-2t",
    )!;
    const rsiAccessories = buildDossier(
      applyFanCoil(base, room.id, rsi.id, {
        mounting: "wall",
        panelType: "rasomuro",
        controllerId: "innova-eeb749ii",
      }),
    ).accessories;
    expect(rsiAccessories.map((item) => item.details)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("L01041II"),
        expect.stringContaining("LC1082II"),
        expect.stringContaining("ESE745II"),
      ]),
    );
    const slsi = fanCoilCatalog.products.find(
      (item) => item.id === "innova-airleaf-slsi-400-2t",
    )!;
    const slsiAccessories = buildDossier(
      applyFanCoil(base, room.id, slsi.id, {
        mounting: "wall",
        panelType: "traditional",
      }),
    ).accessories;
    expect(slsiAccessories.map((item) => item.details)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("L00701II"),
        expect.stringContaining("LC0693II"),
      ]),
    );
  });
  it("riporta in distinta cassaforma, pannello o kit a griglie del Bi2 Naked", () => {
    const base = dossierFixture();
    const room = base.rooms.find((item) => item.name === "Soggiorno")!;
    const product = fanCoilCatalog.products.find(
      (item) => item.id === "olimpia-01513",
    )!;
    const traditional = buildDossier(
      applyFanCoil(base, room.id, product.id, {
        mounting: "wall",
        panelType: "traditional",
      }),
    ).accessories;
    expect(traditional.map((item) => item.description)).toContain(
      "Cassaforma Olimpia Splendid Bi2 Naked",
    );
    expect(
      traditional.find((item) => item.description.startsWith("Cassaforma"))
        ?.details,
    ).toContain("B0568");
    expect(
      traditional.find((item) =>
        item.description.includes("Pannello metallico di chiusura"),
      ),
    ).toMatchObject({ quantity: 1, details: expect.stringContaining("B0955") });
    const grilles = buildDossier(
      applyFanCoil(base, room.id, product.id, {
        mounting: "wall",
        panelType: "grilles-90",
      }),
    ).accessories;
    expect(grilles.map((item) => item.description)).toContain(
      "Plenum di mandata 90° coibentato Olimpia Splendid Bi2 Naked",
    );
    expect(
      grilles.find((item) => item.description.startsWith("Kit di aspirazione"))
        ?.details,
    ).toContain("B0194");
    expect(
      grilles.find((item) => item.description.startsWith("Griglia di mandata"))
        ?.details,
    ).toContain("B0550");
    expect(grilles.map((item) => item.description)).toContain(
      "Pannello di copertura da realizzare in cantiere",
    );
  });
  it("riporta i mobili Aermec MZA/MZU scelti per FCZ P", () => {
    const base = dossierFixture();
    const room = base.rooms.find((item) => item.name === "Soggiorno")!;
    const product = fanCoilCatalog.products.find(
      (item) => item.id === "aermec-fcz400p",
    )!;
    const project = applyFanCoil(base, room.id, product.id, {
      mounting: "wall",
      coverType: "adjustable",
    });
    expect(buildDossier(project).accessories).toContainEqual(
      expect.objectContaining({
        description: "Mobile di copertura Aermec FCZ P · alette orientabili",
        quantity: 1,
        details: expect.stringContaining("MZU500"),
      }),
    );
  });

  it("esclude i problemi di porte e finestre solo dal dossier", async () => {
    const project = dossierFixture();
    const terminal = project.airTerminals[0];
    const wall = project.walls.find(
      (item) => item.id === project.rooms[0].wallIds[0],
    )!;
    terminal.mounting = "wall";
    terminal.wallId = wall.id;
    terminal.position = wall.start;
    terminal.rotation = Math.atan2(
      wall.end.y - wall.start.y,
      wall.end.x - wall.start.x,
    );
    terminal.elevationM = 1;
    project.openings = ["door", "window"].map((type) => ({
      id: `test-${type}`,
      type: type as "door" | "window",
      wallId: wall.id,
      floorId: wall.floorId,
      offsetM: 0,
      widthM: 100,
      heightM: 2,
      sillHeightM: 0,
    }));
    const editorChecks = validateProject(project);
    expect(
      editorChecks.some(
        (check) => check.entityId === "test-door" && check.status === "invalid",
      ),
    ).toBe(true);
    expect(
      editorChecks.some(
        (check) =>
          check.openingId === "test-door" && check.code === "terminalOpening",
      ),
    ).toBe(true);
    const dossier = buildDossier(project);
    expect(dossier.checks).toEqual(
      editorChecks.filter(
        (check) =>
          !project.openings.some(
            (opening) =>
              opening.id === check.entityId || opening.id === check.openingId,
          ),
      ),
    );
    expect(
      editorChecks.some(
        (check) =>
          check.entityId === "test-window" && check.status === "invalid",
      ),
    ).toBe(true);
    expect(
      editorChecks.some(
        (check) =>
          check.openingId === "test-window" && check.code === "terminalOpening",
      ),
    ).toBe(true);
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    for (const variant of ["complete", "summary"] as const) {
      const task = pdfjs.getDocument({
        data: await renderDossierPdf(project, { variant }),
      });
      const document = await task.promise;
      try {
        const texts: string[] = [];
        for (let page = 1; page <= document.numPages; page++) {
          const content = await (await document.getPage(page)).getTextContent();
          texts.push(
            content.items
              .map((item) => ("str" in item ? item.str : ""))
              .join(" "),
          );
        }
        const text = texts.join(" ");
        expect(text).not.toContain("Porta: apertura fuori");
        expect(text).not.toContain("sovrapposizione con porta");
        expect(text).not.toContain("Finestra: apertura fuori");
        expect(text).not.toContain("sovrapposizione con finestra");
      } finally {
        await task.destroy();
      }
    }
  });
  it("aggiunge una pagina panoramica con JPEG incorporato e mantiene il dossier completo", async () => {
    const p = dossierFixture();
    // Original local JPEG proves PDF image embedding; real GPU capture is browser-verified.
    const imageBytes = new Uint8Array(
      await readFile(
        new URL(
          "../../../public/materials3d/stone/basecolor.jpg",
          import.meta.url,
        ),
      ),
    );
    const baseline = await PDFDocument.load(await renderDossierPdf(p));
    const doc = await PDFDocument.load(
      await renderDossierPdf(p, {
        renderImages: [
          {
            title: "Piano - immagine di verifica",
            floorId: p.floors[0].id,
            bytes: imageBytes,
            mimeType: "image/jpeg",
            width: 1024,
            height: 1024,
          },
        ],
      }),
    );
    expect(doc.getPageCount()).toBe(baseline.getPageCount() + 1);
    const renderPage = doc.getPage(doc.getPageCount() - 1);
    expect(renderPage.getWidth()).toBeCloseTo(841.89, 2);
    expect(renderPage.getHeight()).toBeCloseTo(595.28, 2);
    const images = renderPage.node
      .Resources()!
      .lookup(PDFName.of("XObject"), PDFDict);
    expect(images.values()).toHaveLength(1);
    const image = doc.context.lookup(images.values()[0]);
    if (!(image instanceof PDFRawStream))
      throw new Error("JPEG stream mancante");
    expect(image.dict.get(PDFName.of("Subtype"))).toEqual(PDFName.of("Image"));
    expect(image.dict.get(PDFName.of("Filter"))).toEqual(
      PDFName.of("DCTDecode"),
    );
    expect(image.contents.byteLength).toBe(imageBytes.byteLength);
  });
  it("renderizza facce circolari reali e posa legacy ignota senza inventare profondità", async () => {
    let p = dossierFixture();
    const room = p.rooms.find((r) => r.systemType === "ducted")!;
    const family = airTerminalCatalog.families.find(
      (f) => f.familyCode === "EVVMC",
    )!;
    room.supplyPoints = 1;
    const solution = sizeAirTerminal(720, 1, family, "supply")[0];
    expect(solution).toBeDefined();
    p = applyAirTerminalSolution(
      p,
      room.id,
      p.hvacSystems[0].id,
      "supply",
      family.familyCode,
      solution,
      "ceiling",
    );
    expect(
      p.airTerminals
        .filter((t) => t.use === "supply")
        .every((t) => t.shape === "circle" && t.depthMm === null),
    ).toBe(true);
    const terminal = p.airTerminals[0];
    terminal.mounting = "unknown";
    terminal.shape = "unknown";
    terminal.elevationM = null;
    terminal.operatingPointIndex = null;
    terminal.legacyUnverified = true;
    const doc = await PDFDocument.load(await renderDossierPdf(p));
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(9);
    expect(
      buildDossier(p).checks.some((check) => check.code === "terminalLegacy"),
    ).toBe(true);
  });
  it("usa somme senza arrotondamento, fonti originali e codici univoci", () => {
    const p = dossierFixture(),
      d = buildDossier(p);
    expect(d.totals.loadW).toBe(
      p.rooms.reduce((sum, r) => sum + r.netAreaM2 * r.heightM * 35, 0),
    );
    expect(new Set([...d.codes.values()]).size).toBe(d.codes.size);
    expect(d.sources.length).toBeGreaterThanOrEqual(4);
    expect(d.unresolved).toEqual([]);
    expect(d.materials.reduce((sum, m) => sum + m.pieces, 0)).toBe(
      p.radiators.length +
        p.airTerminals.length +
        p.hvacSystems.length +
        p.hvacSystems.flatMap((system) => system.indoorUnits).length,
    );
    expect(TECHNICAL_NOTE).toContain("Non sostituisce");
    expect(TECHNICAL_NOTE).toContain(
      "tecnico qualificato prima dell’esecuzione",
    );
    expect(d.materials.every((row) => row.locales.length > 0)).toBe(true);
  });
  it("elenca staffe, valvola, detentore e kit copritubo di ogni radiatore nella distinta", () => {
    const p = dossierFixture(),
      d = buildDossier(p);
    expect(p.radiators.length).toBeGreaterThan(0);
    for (const noun of [
      "Staffe di sostegno",
      "Valvola",
      "Detentore",
      "Kit copritubo",
    ]) {
      const rows = d.accessories.filter((row) =>
        row.description.startsWith(`${noun} `),
      );
      expect(rows, `accessorio ${noun} una sola riga per modello`).toHaveLength(
        1,
      );
      expect(rows[0].quantity).toBe(p.radiators.length);
      expect(rows[0].codes).toEqual(
        p.radiators.map((_, index) => `RAD${index + 1}`),
      );
      expect(rows[0].locales.length).toBeGreaterThan(0);
    }
    expect(
      d.accessories
        .filter((row) => row.description.startsWith("Valvola "))
        .every((row) => row.details.includes("codice articolo")),
    ).toBe(true);
  });
  it("esprime la quantità dei radiatori in elementi con le dimensioni a colonna", () => {
    const p = dossierFixture(),
      d = buildDossier(p);
    const rows = d.materials.filter((row) =>
      row.codes.some((code) => code.startsWith("RAD")),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.reduce((sum, row) => sum + row.pieces, 0)).toBe(
      p.radiators.length,
    );
    for (const row of rows) {
      const elements = p.radiators
        .filter((_, index) => row.codes.includes(`RAD${index + 1}`))
        .map((radiator) => radiator.elements);
      expect(new Set(elements).size).toBe(1);
      expect(row.unit).toBe("elementi");
      expect(row.pieceUnit).toBe("batterie");
      expect(row.pieces).toBe(elements.length);
      expect(row.quantity).toBe(elements[0] * row.pieces);
      expect(row.details).toContain(`Batteria da ${elements[0]} elementi`);
      expect(row.dimensions).toMatch(/^\d+ x \d+ x \d+ mm$/);
    }
  });
  it("genera PDF reale con cover, A3 vettoriale e schede oltre la distinta", async () => {
    const p = dossierFixture(),
      bytes = await renderDossierPdf(p),
      doc = await PDFDocument.load(bytes);
    expect(new TextDecoder().decode(bytes.slice(0, 8))).toContain("%PDF");
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(9);
    expect(doc.getPages().some((page) => page.getWidth() > 1100)).toBe(true);
    expect(doc.getTitle()).toContain(p.name);
  });
  it("non attribuisce fonti correnti a revisioni radiatore sconosciute", () => {
    const p = dossierFixture();
    p.radiators[0].catalogVersion = "revision-unknown";
    expect(buildDossier(p).unresolved.join(" ")).toContain("revision-unknown");
  });
  it("esclude dai totali attuali i contorni aperti senza perdere gli apparecchi", async () => {
    const p = dossierFixture();
    p.rooms[0].geometryStatus = "unresolved";
    const d = buildDossier(p);
    expect(d.provisionalRooms).toHaveLength(1);
    expect(d.totals.loadW).toBe(p.rooms[1].designLoadW);
    expect(d.materials.length).toBeGreaterThan(0);
    expect(
      (await PDFDocument.load(await renderDossierPdf(p))).getPageCount(),
    ).toBeGreaterThan(8);
  });
  it("esporta anche progetto vuoto senza inventare dati", async () => {
    const bytes = await renderDossierPdf(createProject());
    expect(
      (await PDFDocument.load(bytes)).getPageCount(),
    ).toBeGreaterThanOrEqual(6);
  });
  it("pavimento radiante: righe circuiti e tubo con quantita da designRadiantFloor", () => {
    let project = createProject("Radiante");
    project = addRectangle(project, project.floors[0].id, {
      width: 5,
      length: 4,
      height: 2.7,
      name: "Soggiorno",
    });
    const room = project.rooms[0];
    project = upsertFloorHeatingSystem(project, { roomId: room.id });
    const row = project.floorHeatingSystems[0];
    const design = designRadiantFloor({
      areaM2: room.netAreaM2,
      requiredPowerW: room.designLoadW,
    });
    const dossier = buildDossier(project);
    expect(dossier.codes.get(row.id)).toBe("SF1");
    const circuits = dossier.materials.find(
      (item) => item.mappingKey === `floor-heating:${room.id}:circuits`,
    )!;
    expect(circuits.quantity).toBe(design.circuits);
    expect(circuits.description).toBe("Circuiti pavimento radiante");
    expect(circuits.codes).toContain("SF1");
    expect(circuits.locales).toContain("Soggiorno");
    const pipe = dossier.materials.find(
      (item) => item.mappingKey === `floor-heating:${room.id}:pipe`,
    )!;
    expect(pipe.quantity).toBe(design.totalPipeLengthM);
    expect(pipe.description).toBe("Tubo pavimento radiante");
    expect(pipe.codes).toContain("SF1");
  });

  it("pavimento radiante: stanza esclusa senza righe in distinta", () => {
    let project = createProject("Radiante escluso");
    project = addRectangle(project, project.floors[0].id, {
      width: 5,
      length: 4,
      height: 2.7,
      name: "Soggiorno",
    });
    const room = project.rooms[0];
    project = upsertFloorHeatingSystem(project, { roomId: room.id });
    project = updateRoom(project, room.id, {
      conditioningExclusion: { reason: "Ambiente non climatizzato" },
    });
    const dossier = buildDossier(project);
    expect(
      dossier.materials.filter((item) =>
        item.mappingKey.startsWith("floor-heating:"),
      ),
    ).toEqual([]);
  });

  it("nomi estesi e liste materiali lunghe attraversano più pagine", async () => {
    const p = dossierFixture();
    p.rooms[0].name = "Ambiente principale molto lungo ".repeat(3);
    const base = p.radiators[0];
    p.radiators = Array.from({ length: 300 }, (_, i) => ({
      ...base,
      id: `rad-qa-${i}`,
    }));
    const bytes = await renderDossierPdf(p),
      doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(20);
  });
});
