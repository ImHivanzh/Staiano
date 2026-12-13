import { describe, expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { ecoclimaPriceCatalog } from "@/domain/catalogs/ecoclima-prices";
import { ecoclimaPriceCatalogSchema } from "@/domain/catalogs/ecoclima-price-schema";
import {
  calculateEcoclimaBom,
  cataloguePlenumFitIssue,
  commercialChoicesForTerminal,
  resolveTerminalAccessorySpecification,
  terminalPlenumBody,
  terminalSupplyConnections,
  terminalPlenumSpecification,
} from "./commercial-bom";
import { trapezoidalNeckForTerminal } from "@/domain/ducted/attached-plenums";

type Terminal = Project["airTerminals"][number];
it("resolves every standard EDLS module independently in a composed line", () => {
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === "EDLS",
  )!;
  for (const variant of family.variants) {
    for (const length of variant.commercialLengthsMm) {
      expect(
        terminalPlenumSpecification("EDLS", variant, length)?.lengthMm,
      ).toBe(length);
    }
    const modules = [2000, 2000].map((length) =>
      terminalPlenumSpecification("EDLS", variant, length)!,
    );
    expect(modules.map((item) => item.lengthMm)).toEqual([2000, 2000]);
    expect(modules.reduce((sum, item) => sum + item.portCount, 0)).toBe(4);
    expect(terminalPlenumSpecification("EDLS", variant, 4000)).toBeNull();
  }
});
it("EDLS: plenum laterale da scheda rev.03-2025 (diametri, conteggi, profondità P)", () => {
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === "EDLS",
  )!;
  for (const variant of family.variants) {
    // Tabella ufficiale: Ø145 per 1F e 2F20, Ø198 per 2F30 e 3F; P 240 per
    // 1F e 300 per 2F-3F; 1F ha uno stacco fino a L1000, due da L1200.
    const diameterMm =
      variant.slotCount === 1 ||
      (variant.slotCount === 2 && variant.slotWidthMm === 20)
        ? 145
        : 198;
    const depthMm = variant.slotCount === 1 ? 240 : 300;
    for (const length of variant.commercialLengthsMm) {
      const spec = terminalPlenumSpecification("EDLS", variant, length)!;
      expect(spec, `${variant.id} ${length}`).not.toBeNull();
      expect(spec.connectionPosition).toBe("lateral");
      expect(spec.portDiameterMm).toBe(diameterMm);
      expect(spec.portCount).toBe(
        variant.slotCount === 1 && length <= 1000 ? 1 : 2,
      );
      expect(spec.heightMm).toBe(depthMm);
      const body = terminalPlenumBody(terminal(length), {
        lengthMm: spec.lengthMm!,
        widthMm: spec.widthMm!,
        heightMm: spec.heightMm!,
      });
      expect(body.heightMm).toBe(depthMm);
    }
  }
});
function terminal(lengthMm = 1000, slots = 1, width = 20): Terminal {
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === "EDLS",
  )!;
  const variant = family.variants.find(
    (item) => item.slotCount === slots && item.slotWidthMm === width,
  )!;
  return {
    id: "edls-a",
    floorId: "floor",
    roomId: "room",
    wallId: null,
    position: { x: 0, y: 0 },
    rotation: 0,
    widthMm: lengthMm,
    heightMm: variant.faceHeightMm!,
    depthMm: variant.bodyDepthMm ?? null,
    productId: variant.id,
    catalogVersion: airTerminalCatalog.version,
    family: "EDLS",
    use: "supply",
    requiredAirflowM3h: 280,
    availableAirflowM3h: 280,
    noiseDbA: 32,
    noiseUpperBoundDbA: 32,
    noiseLabel: "32",
    theoreticalLengthM: 1,
    systemId: "system",
    mounting: "ceiling",
    shape: "rectangle",
    elevationM: 2.7,
    operatingPointIndex: 2,
    pressureDropPa: 26,
    throwM: 3.6,
    openingMm: null,
    pointIndex: 0,
    unitIndex: 0,
    legacyUnverified: false,
    locked: false,
    decisionOrigin: "calculated",
    style: "",
    color: "",
    finish: "",
    productCode: "",
    plenumId: null,
    commercialOptions: {
      profileCode: "EDLS20-FA",
      colorCode: "RAL9005",
      fixingBridges: true,
      continuityKit: true,
    },
  };
}
/** Corpo separato di catalogo: il plenum non è mai implicito nella bocchetta. */
function cataloguePlenumFor(item: Terminal): Project["plenums"][number] | null {
  const spec = resolveTerminalAccessorySpecification(item)?.plenum;
  if (!spec?.lengthMm || !spec.widthMm || !spec.heightMm) return null;
  return {
    id: `pl-${item.id}`,
    systemId: item.systemId,
    attachmentId: item.id,
    floorId: item.floorId,
    roomId: item.roomId,
    use: item.use,
    position: item.position,
    rotation: item.rotation,
    widthMm: spec.lengthMm!,
    heightMm: spec.heightMm!,
    depthMm: spec.widthMm!,
    portCount: spec.portCount,
    portDiameterMm: spec.portDiameterMm,
    model: spec.modelCode,
    material: "insulated",
    connectionPosition: spec.connectionPosition,
    status: "proposed",
    locked: false,
    designSettings: null,
  };
}
const quote = (
  terminals: Terminal[],
  plenums: Project["plenums"] = terminals.flatMap((item) => {
    const plenum = cataloguePlenumFor(item);
    return plenum ? [plenum] : [];
  }),
) =>
  calculateEcoclimaBom({
    airTerminals: terminals,
    hvacSystems: [],
    plenums,
  });
function installedFamily(
  familyCode: string,
  predicate: (
    variant: (typeof airTerminalCatalog.families)[number]["variants"][number],
  ) => boolean,
): Terminal {
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === familyCode,
  )!;
  const variant = family.variants.find(predicate)!;
  const base = terminal();
  return {
    ...base,
    family: familyCode,
    productId: variant.id,
    widthMm:
      variant.faceWidthMm ?? variant.widthMm ?? variant.nominalDiameterMm!,
    heightMm:
      variant.faceHeightMm ?? variant.heightMm ?? variant.nominalDiameterMm!,
    depthMm: variant.bodyDepthMm ?? variant.depthMm ?? null,
    commercialOptions: {
      fixingBridges: true,
      continuityKit: true,
    },
  };
}

describe("official Ecoclima list-price BOM", () => {
  it("prices EGA6 PUSH like screw closure without an extra charge", () => {
    const item = installedFamily(
      "EGA6",
      (variant) => variant.widthMm === 600 && variant.heightMm === 600,
    );
    const screw = quote([{ ...item, style: "" }]);
    const push = quote([{ ...item, style: "Chiusura PUSH (a richiesta)" }]);
    const price = screw.lines.find((line) => line.kind === "terminal")!;
    expect(price.unitPriceCents).toBeGreaterThan(0);
    expect(push.lines.map((line) => line.unitPriceCents)).toEqual(
      screw.lines.map((line) => line.unitPriceCents),
    );
    expect(
      push.lines.find((line) => line.kind === "terminal")!.description,
    ).toContain("CHIUSURA PUSH");
    expect(
      screw.lines.find((line) => line.kind === "terminal")!.description,
    ).not.toContain("CHIUSURA PUSH");
    expect(push.knownSubtotalCents).toBe(screw.knownSubtotalCents);
    expect(push.missingLineCount).toBe(screw.missingLineCount);
  });
  it("never prices a relocated collar as the OEM plenum, including per-port side overrides", () => {
    const item = terminal();
    for (const change of [
      { connectionPosition: "left" as const },
      { connectionPositions: ["lower" as const] },
    ]) {
      const custom = { ...cataloguePlenumFor(item)!, ...change };
      expect(
        quote([item], [custom]).lines.find(
          (line) => line.kind === "insulated-plenum",
        )?.status,
      ).toBe("unknown");
    }
  });
  it("quotes the separate plenum only when its body is connected and catalogue-sized", () => {
    const item = terminal();
    const withoutBody = calculateEcoclimaBom({
      airTerminals: [item],
      hvacSystems: [],
    });
    expect(withoutBody.lines.map((line) => line.kind)).toEqual([
      "terminal",
      "fixing-bridge",
    ]);
    expect(
      withoutBody.lines.some((line) => line.kind === "insulated-plenum"),
    ).toBe(false);

    const catalogue = quote([item]);
    expect(
      catalogue.lines.map((line) => [line.kind, line.unitPriceCents]),
    ).toEqual([
      ["terminal", 6365],
      ["insulated-plenum", 8687],
      ["fixing-bridge", 1272],
    ]);

    const custom = cataloguePlenumFor(item)!;
    Object.assign(custom, {
      material: "galvanized",
      connectionPosition: "lower",
      model: "Plenum su misura",
    });
    const plenumLine = quote([item], [custom]).lines.find(
      (line) => line.kind === "insulated-plenum",
    )!;
    expect(plenumLine).toMatchObject({
      status: "unknown",
      unitPriceCents: null,
    });
    expect(plenumLine.reason).toContain("configurato separatamente");
    // Gli stacchi di progetto restano quelli di catalogo del terminale.
    const connections = terminalSupplyConnections(
      { airTerminals: [item] },
      "system",
    );
    expect(connections.issues).toEqual([]);
    expect(connections.connections.length).toBeGreaterThan(0);
  });
  it("includes the white paint supplement and does not quote other RAL colours at the anodized price", () => {
    const base = installedFamily("EGA6", () => true);
    const line = (color: string) =>
      quote([{ ...base, color }]).lines.find(
        (item) => item.kind === "terminal",
      )!;
    const anodized = line("Alluminio anodizzato naturale");
    expect(anodized.unitPriceCents).not.toBeNull();
    expect(line("RAL9016").unitPriceCents).toBe(
      Math.round(anodized.unitPriceCents! * 1.2),
    );
    expect(line("RAL7035").unitPriceCents).toBeNull();
    expect(line("RAL7035").reason).toContain("quotare");
  });
  it("calculates exact published diffuser, isolated plenum and required bridges in integer cents", () => {
    const result = quote([terminal()]);
    expect(result.complete).toBe(true);
    expect(
      result.lines.map((line) => [
        line.kind,
        line.quantity,
        line.unitPriceCents,
        line.extendedPriceCents,
      ]),
    ).toEqual([
      ["terminal", 1, 6365, 6365],
      ["insulated-plenum", 1, 8687, 8687],
      ["fixing-bridge", 2, 1272, 2544],
    ]);
    expect(result.totalCents).toBe(17596);
    expect(result.taxTreatment).toBe("not-specified-by-source");
    // La riga di listino porta le misure di catalogo, non solo il prezzo.
    expect(result.lines[0].dimensions).toBe("L 1000 mm; 1 feritoia da 20 mm");
    expect(
      result.lines.every((line) => line.sourceMetadata?.sha256.length === 64),
    ).toBe(true);
  });
  it("uses three bridges for a 2000 mm three-slot module from the montage table", () => {
    const item = terminal(2000, 3),
      specification = resolveTerminalAccessorySpecification(item)!;
    expect(specification.fixingBridgeQuantity).toBe(3);
    expect(specification.fixingBridgeSourceMetadata?.page).toBe(4);
    expect(specification.plenum).toMatchObject({
      lengthMm: 2000,
      widthMm: 145,
      heightMm: 300,
      portCount: 2,
      portDiameterMm: 198,
      material: "Acciaio zincato",
      insulation: "Isolamento esterno in polietilene espanso",
    });
    expect(quote([item]).totalCents).toBe(50107);
  });
  it("counts n-1 official continuity kits only for recorded, physically adjacent modules", () => {
    const a = terminal(),
      b = { ...terminal(), id: "edls-b", position: { x: 1, y: 0 } };
    a.commercialOptions = {
      ...a.commercialOptions!,
      linearRunId: "run",
      linearRunOrder: 0,
    };
    b.commercialOptions = {
      ...b.commercialOptions!,
      linearRunId: "run",
      linearRunOrder: 1,
    };
    const result = quote([a, b]);
    expect(
      result.lines.find((line) => line.kind === "continuity-kit"),
    ).toMatchObject({
      quantity: 1,
      unitPriceCents: 239,
      extendedPriceCents: 239,
    });
    expect(result.totalCents).toBe(35431);
    b.position.x = 1.1;
    expect(
      quote([a, b]).lines.find((line) => line.kind === "continuity-kit"),
    ).toMatchObject({ quantity: null, status: "unknown" });
    expect(quote([a, b]).totalCents).toBeNull();
  });
  it("leaves unrecorded old order choices unknown while resolving shared original plenum ports", () => {
    const item = terminal(1200);
    delete item.commercialOptions;
    const result = quote([item]);
    expect(result.complete).toBe(false);
    expect(result.totalCents).toBeNull();
    expect(result.lines[0]).toMatchObject({
      unitPriceCents: null,
      status: "unknown",
    });
    const ports = terminalSupplyConnections({ airTerminals: [item] }, "system");
    expect(ports.issues).toEqual([]);
    expect(
      ports.connections.map((port) => [
        port.terminalPortIndex,
        port.portDiameterMm,
        port.airflowM3h,
      ]),
    ).toEqual([
      [0, 145, 140],
      [1, 145, 140],
    ]);
    expect(ports.connections[0].sourceMetadata.page).toBe(5);
  });
  it("never interpolates lengths or repairs malformed manufacturer price cells", () => {
    const custom = terminal(1100);
    expect(commercialChoicesForTerminal(custom)).toEqual([]);
    expect(quote([custom], []).totalCents).toBeNull();
    const malformed = terminal(1200, 2);
    malformed.use = "return";
    malformed.commercialOptions!.profileCode = "EDLS30-FA";
    expect(quote([malformed]).lines[0].unitPriceCents).toBeNull();
    expect(
      ecoclimaPriceCatalog.prices.some(
        (price) => price.originalPrice === "150,00 0",
      ),
    ).toBe(false);
  });
  it("rejects retailer provenance and duplicate normalized SKU ids", () => {
    const bad = structuredClone(ecoclimaPriceCatalog);
    bad.prices[0].sourceMetadata.sourceUrl =
      "https://retailer.example/discounted-price";
    expect(ecoclimaPriceCatalogSchema.safeParse(bad).success).toBe(false);
    const duplicate = structuredClone(ecoclimaPriceCatalog);
    duplicate.prices.push(duplicate.prices[0]);
    expect(ecoclimaPriceCatalogSchema.safeParse(duplicate).success).toBe(false);
  });
  it("keeps mandatory bridges visible when a saved exclusion would make the BOM incomplete", () => {
    const item = terminal();
    item.commercialOptions!.fixingBridges = false;
    const result = quote([item]);
    expect(result.totalCents).toBeNull();
    expect(
      result.lines.find((line) => line.kind === "fixing-bridge"),
    ).toMatchObject({
      quantity: 2,
      unitPriceCents: 1272,
      status: "unknown",
      extendedPriceCents: null,
    });
  });
  it("distinguishes machine plenum fabrication from the Ecoclima terminal plenum list price", () => {
    const item = terminal();
    const result = calculateEcoclimaBom({
      airTerminals: [item],
      plenums: [cataloguePlenumFor(item)!],
      hvacSystems: [
        {
          id: "system",
          type: "ducted",
          manufacturer: "Mitsubishi Electric",
          productId: "machine",
          roomIds: ["room"],
          capacityW: 3500,
          airflowM3h: 840,
          catalogVersion: "machine-version",
          indoorUnits: [],
          outdoorUnit: null,
          compatibilityStatus: "verified",
          linearPlan: null,
        },
      ],
    });
    expect(result.knownSubtotalCents).toBe(17596);
    expect(
      result.lines.find((line) => line.kind === "machine-plenum"),
    ).toMatchObject({
      quantity: 1,
      unitPriceCents: null,
      sourceMetadata: null,
      status: "unknown",
    });
    expect(result.complete).toBe(false);
    expect(result.totalCents).toBeNull();
  });
  it("maps the EDSC circular model and its exact 125 mm original plenum connection", () => {
    const item = installedFamily(
      "EDSC-C",
      (variant) => variant.nominalDiameterMm === 125,
    );
    item.commercialOptions!.profileCode = "EDSC-C";
    const result = quote([item]);
    expect(result.totalCents).toBe(22138);
    expect(result.lines.map((line) => [line.sku, line.unitPriceCents])).toEqual(
      [
        ["DDS0006010", 13409],
        ["DD88001250", 8729],
      ],
    );
    expect(result.lines[0].label).toBe(
      "EDSC-C D.125 DIFFUSORE CIRCOLARE A SCOMPARSA PER CARTONGESSO",
    );
    expect(
      terminalSupplyConnections({ airTerminals: [item] }, "system").connections,
    ).toMatchObject([{ portDiameterMm: 125, portCount: 1 }]);
  });
  it("includes the required EBLF fixing kit of four brackets as one manufacturer kit", () => {
    const item = installedFamily(
      "EBLF",
      (variant) => variant.widthMm === 400 && variant.heightMm === 75,
    );
    item.commercialOptions!.profileCode = "EBLF-20/0°";
    const result = quote([item], []);
    expect(
      result.lines.find((line) => line.kind === "fixing-kit"),
    ).toMatchObject({
      quantity: 1,
      unitPriceCents: 3090,
      extendedPriceCents: 3090,
      quantitySourceMetadata: { page: 2, sourceType: "pdf" },
    });
    expect(result.totalCents).toBe(6455);
  });
  it("maps the PUSH grille outer face 595 mm to its official 560 mm insulated plenum", () => {
    const item = installedFamily(
      "EGQ-PUSH",
      (variant) => variant.widthMm === 595,
    );
    item.use = "return";
    item.commercialOptions!.profileCode = "EGQ-PUSH";
    const specification = resolveTerminalAccessorySpecification(item)!;
    expect(specification.plenum).toMatchObject({
      lengthMm: 560,
      widthMm: 560,
      portCount: 1,
      portDiameterMm: 250,
      connectionPosition: "lateral",
    });
    expect(quote([item]).lines.map((line) => line.unitPriceCents)).toEqual([
      17165, 12801,
    ]);
    expect(quote([item]).totalCents).toBe(29966);
  });
  it("offers published EBCV mounting diameters and stores the selected duct size rather than guessing it", () => {
    const family = airTerminalCatalog.families.find(
      (item) => item.familyCode === "EBCV",
    )!;
    const variant = family.variants[0];
    const item: Terminal = {
      ...terminal(),
      family: "EBCV",
      productId: variant.id,
      widthMm: variant.faceWidthMm!,
      heightMm: variant.faceHeightMm!,
      commercialOptions: {
        fixingBridges: false,
        continuityKit: false,
      },
    };
    const choices = commercialChoicesForTerminal(item);
    expect(choices.length).toBeGreaterThan(1);
    expect(
      new Set(
        choices.map((choice) => choice.dimensions.diameterMm).filter(Boolean),
      ).size,
    ).toBeGreaterThan(1);
    item.commercialOptions!.mountingDuctDiameterMm =
      choices[0].dimensions.diameterMm!;
    expect(
      commercialChoicesForTerminal(item).map((choice) => choice.modelCode),
    ).toContain(choices[0].modelCode);
  });
  it("keeps original terminal-plenum connections independent of every price amount", () => {
    const item = terminal(1200),
      changed = structuredClone(ecoclimaPriceCatalog);
    changed.prices = changed.prices.map((price) => ({
      ...price,
      unitPriceCents: 999999,
    }));
    expect(
      terminalSupplyConnections({ airTerminals: [item] }, "system", changed),
    ).toEqual(
      terminalSupplyConnections(
        { airTerminals: [item] },
        "system",
        ecoclimaPriceCatalog,
      ),
    );
  });
});

it("scrive la descrizione compatta del modello nella riga di preventivo", () => {
  const line = quote([terminal(2000, 1, 20)]).lines.find(
    (item) => item.kind === "terminal",
  )!;
  expect(line.description).toBe(
    "ECOCLIMA EDLS20-FA BOCCHETTA A SCOMPARSA DI MANDATA FER.1 20MM L.2000 NERO RAL9005",
  );
  const returned = terminal(1000, 1, 20);
  returned.use = "return";
  returned.commercialOptions = {
    ...returned.commercialOptions!,
    profileCode: "EDLS10-FA",
  };
  expect(
    quote([returned]).lines.find((item) => item.kind === "terminal")!
      .description,
  ).toBe("ECOCLIMA EDLS10-FA BOCCHETTA A SCOMPARSA DI RIPRESA FER.1 20MM L.1000 NERO RAL9005");
});

it("la bocca del trapezio è il collo H di scheda, non l'altezza di sezione", () => {
  // Schede EDLS: collo H 65 per la 1F-FA e 75 per la 1F-FB, mentre le altezze
  // di sezione E sono 80 e 90. Il disegno FMD.00097677 riporta collo 75, cioè H.
  const fa = terminal(1000, 1, 20);
  const fb = terminal(1000, 1, 30);
  expect([fa.heightMm, fb.heightMm]).toEqual([80, 90]);
  expect(trapezoidalNeckForTerminal(fa)).toBe(65);
  expect(trapezoidalNeckForTerminal(fb)).toBe(75);
});

it("segnala solo la 3F-FB, dove il collo di scheda è più stretto della faccia", () => {
  // La regola di serie è H = A + 5; la scheda 3F-FB pubblica H 165 contro A 170.
  const issue = cataloguePlenumFitIssue(terminal(1000, 3, 30));
  expect(issue).toContain("165");
  expect(issue).toContain("170");
  for (const [slots, width] of [
    [1, 20],
    [1, 30],
    [2, 20],
    [2, 30],
    [3, 20],
  ] as const)
    expect(cataloguePlenumFitIssue(terminal(1000, slots, width))).toBeNull();
});

it("non propone il plenum EPLS come se fosse la bocchetta EDLSV", () => {
  // Il listino EDLSV pubblica EPLS come plenum isolato; se resta classificato
  // «terminal» entra nelle scelte della bocchetta, perché le sue dimensioni
  // sono tutte nulle e quindi combaciano con qualunque misura.
  for (const [variantId, lengthMm] of [
    ["ecoclima-edlsv-500", 500],
    ["ecoclima-edlsv-800", 800],
  ] as const) {
    const item: Terminal = {
      ...terminal(1000, 1, 30),
      family: "EDLSV",
      productId: variantId,
      widthMm: lengthMm,
    };
    const models = commercialChoicesForTerminal(item).map(
      (price) => price.modelCode,
    );
    expect(models).not.toContain("EPLS");
    expect(models.length).toBeGreaterThan(0);
  }
});

it("plenum EPZ/EPI: la scheda EGA dà P, numero e diametro stacchi per fronte", () => {
  // Tabella Ecoclima EGA (tmp/preview/ecoclima-epz-epi-dati.md, righe 8-25):
  // fronte L1xH1 = griglia; colonne: sup P/n°/Ø, lat P/n°/Ø. Tutte le 18 taglie
  // hanno spec in catalogo (verificato: nessuna riga mancante).
  const rows = (
    [
      // L, H, sup P, sup n°, sup Ø, lat P, lat n°, lat Ø
      [200, 200, 200, 1, 198, 300, 1, 198],
      [300, 200, 200, 1, 198, 300, 1, 198],
      [400, 200, 200, 1, 198, 300, 1, 198],
      [500, 200, 200, 1, 198, 300, 1, 198],
      [600, 200, 200, 2, 198, 300, 2, 198],
      [800, 200, 200, 2, 198, 300, 2, 198],
      [1000, 200, 200, 2, 198, 300, 2, 198],
      [300, 300, 200, 1, 248, 350, 1, 248],
      [400, 300, 200, 1, 248, 350, 1, 248],
      [500, 300, 200, 1, 248, 350, 1, 248],
      [600, 300, 200, 2, 198, 350, 2, 248],
      [800, 300, 200, 2, 248, 350, 2, 248],
      [1000, 300, 200, 2, 248, 350, 2, 248],
      [400, 400, 200, 1, 298, 350, 1, 298],
      [500, 400, 200, 1, 298, 350, 1, 298],
      [600, 400, 200, 2, 198, 350, 2, 248],
      [800, 400, 200, 2, 298, 350, 2, 298],
      [1000, 400, 200, 2, 298, 400, 2, 298],
    ] as const
  ).flatMap(
    ([
      lengthMm,
      heightMm,
      upperDepthMm,
      upperPorts,
      upperDiameterMm,
      lateralDepthMm,
      lateralPorts,
      lateralDiameterMm,
    ]) =>
      [
        [lengthMm, heightMm, "upper", upperDepthMm, upperPorts, upperDiameterMm],
        [
          lengthMm,
          heightMm,
          "lateral",
          lateralDepthMm,
          lateralPorts,
          lateralDiameterMm,
        ],
      ] as const,
  );
  for (const [lengthMm, heightMm, position, depthMm, ports, diameterMm] of rows) {
    const plenum = ecoclimaPriceCatalog.accessorySpecifications.find(
      (item) =>
        item.familyCode === "EGA" &&
        item.dimensions.widthMm === lengthMm &&
        item.dimensions.heightMm === heightMm &&
        item.plenum?.connectionPosition === position,
    )?.plenum;
    expect(plenum, `${lengthMm}x${heightMm} ${position}`).toBeTruthy();
    expect(plenum).toMatchObject({
      lengthMm,
      widthMm: heightMm,
      heightMm: depthMm,
      portCount: ports,
      portDiameterMm: diameterMm,
    });
    // Corpo a parete: faccia = fronte griglia, profondità = P di scheda.
    // A soffitto: pianta = fronte, altezza = P, profondità = altezza fronte.
    const base = installedFamily(
      "EGA6",
      (variant) =>
        variant.widthMm === lengthMm && variant.heightMm === heightMm,
    );
    const sizes = {
      lengthMm: plenum!.lengthMm!,
      widthMm: plenum!.widthMm!,
      heightMm: plenum!.heightMm!,
    };
    expect(
      terminalPlenumBody(
        { ...base, mounting: "wall", widthMm: lengthMm, heightMm },
        sizes,
      ),
    ).toEqual({ widthMm: lengthMm, heightMm, depthMm });
    expect(
      terminalPlenumBody(
        { ...base, mounting: "ceiling", widthMm: lengthMm, heightMm },
        sizes,
      ),
    ).toEqual({ widthMm: lengthMm, heightMm: depthMm, depthMm: heightMm });
  }
});

it("a parete in verticale il corpo rettangolare segue la faccia ruotata", () => {
  const base = installedFamily(
    "EGA6",
    (variant) => variant.widthMm === 1000 && variant.heightMm === 300,
  );
  const wall = { ...base, mounting: "wall" as const, widthMm: 1000, heightMm: 300 };
  const sizes = { lengthMm: 1000, widthMm: 300, heightMm: 350 };
  // Orizzontale: faccia 1000x300, profondità P laterale 350.
  expect(terminalPlenumBody(wall, sizes)).toEqual({
    widthMm: 1000,
    heightMm: 300,
    depthMm: 350,
  });
  // Verticale (`wallVertical`): la bocchetta ruota di 90°, il corpo la segue
  // (faccia 300x1000) invece di restare 1000x300 oltre la griglia.
  expect(terminalPlenumBody({ ...wall, wallVertical: true }, sizes)).toEqual({
    widthMm: 300,
    heightMm: 1000,
    depthMm: 350,
  });
  // Il trapezio EDLS resta fuori dallo scambio (shell dedicata).
  const edls = { ...terminal(), mounting: "wall" as const, wallVertical: true };
  expect(
    terminalPlenumBody(edls, { lengthMm: 2000, widthMm: 75, heightMm: 240 }),
  ).toEqual({ widthMm: edls.widthMm, heightMm: 149, depthMm: 240 });
});


