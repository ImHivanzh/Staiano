import { resolve } from "node:path";
import { expect, it } from "vitest";
import {
  archivedDocument,
  reportUnarchived,
  sha256File,
} from "./archived-sources";
import {
  getRadiatorFinishFamily,
  getRadiatorFinishOptions,
  isRadiatorFinishSupported,
  radiatorFinishCatalog,
  resolveRadiatorFinish,
  resolveInstalledRadiatorFinish,
  radiatorFinishes,
  genericRadiatorAccessoryFinishes,
} from "./radiator-finishes";
import { radiatorProducts } from "./radiators";

it("has finite manufacturer palettes with archived source hashes", () => {
  expect(
    new Set(radiatorFinishCatalog.finishes.map((finish) => finish.manufacturer))
      .size,
  ).toBe(4);
  const unarchived: string[] = [];
  for (const source of radiatorFinishCatalog.sources) {
    const archived = archivedDocument(source.sha256, resolve(source.localPath));
    if (archived) expect(sha256File(archived), source.id).toBe(source.sha256);
    else unarchived.push(source.id);
  }
  reportUnarchived(unarchived);
});

it("offers generic white and chrome only for valves and lockshields, regardless of manufacturer", () => {
  expect(genericRadiatorAccessoryFinishes.map((finish) => finish.id)).toEqual([
    "generic-white",
    "generic-chrome",
  ]);
  for (const manufacturer of ["Lazzarini", "Unknown"]) {
    for (const finish of genericRadiatorAccessoryFinishes) {
      const item = {
        manufacturer,
        family: "Empoli antracite",
        finishes: {
          bodyColorId: finish.id,
          valveColorId: finish.id,
          lockshieldColorId: finish.id,
          pipeCoverColorId: finish.id,
        },
      };
      expect(resolveInstalledRadiatorFinish(item, "valve")).toBe(finish);
      expect(resolveInstalledRadiatorFinish(item, "lockshield")).toBe(finish);
      expect(resolveInstalledRadiatorFinish(item, "body")).toBeNull();
      expect(resolveInstalledRadiatorFinish(item, "pipeCover")).toBeNull();
      expect(
        isRadiatorFinishSupported(
          manufacturer,
          item.family,
          "valve",
          finish.id,
        ),
      ).toBe(false);
      expect(finish.sourceUrl).toBeUndefined();
    }
  }
});

it("matches automatic valves and lockshields to every non-metal body colour without changing catalog availability", () => {
  for (const family of radiatorFinishCatalog.families) {
    for (const body of getRadiatorFinishOptions(
      family.manufacturer,
      family.id,
      "body",
    )) {
      if (body.kind === "metal") continue;
      const item = {
        manufacturer: family.manufacturer,
        family: family.id,
        finishes: { bodyColorId: body.id },
      };
      for (const role of ["valve", "lockshield"] as const) {
        const finish = resolveInstalledRadiatorFinish(item, role)!;
        expect(finish.colorHex, `${family.id}/${body.id}/${role}`).toBe(
          body.colorHex,
        );
        expect(finish.kind).toBe(body.kind);
        expect(radiatorFinishes).toContain(finish);
      }
    }
  }
});

it("matches factory coloured radiators without saved finishes and preserves explicit accessory choices", () => {
  const item = { manufacturer: "Lazzarini", family: "Empoli antracite" };
  expect(resolveInstalledRadiatorFinish(item, "valve")?.id).toBe(
    "lazzarini-vov12",
  );
  expect(resolveInstalledRadiatorFinish(item, "lockshield")?.id).toBe(
    "lazzarini-vov12",
  );
  const chrome = getRadiatorFinishOptions(
    item.manufacturer,
    item.family,
    "valve",
  ).find((f) => f.kind === "metal")!;
  expect(
    resolveInstalledRadiatorFinish(
      { ...item, finishes: { valveColorId: chrome.id } },
      "valve",
    ),
  ).toBe(chrome);
  expect(
    resolveInstalledRadiatorFinish(
      { ...item, finishes: { valveColorId: "unknown" } },
      "valve",
    ),
  ).toBeNull();
  expect(
    isRadiatorFinishSupported(
      item.manufacturer,
      item.family,
      "valve",
      "lazzarini-vov12",
    ),
  ).toBe(false);
});

it("keeps metallic bodies, pipe covers and unknown families on their documented defaults", () => {
  const item = { manufacturer: "Lazzarini", family: "Empoli cromato" };
  expect(resolveInstalledRadiatorFinish(item, "valve")).toBe(
    resolveRadiatorFinish(item.manufacturer, item.family, "valve"),
  );
  expect(
    resolveInstalledRadiatorFinish(
      { ...item, family: "Empoli antracite" },
      "pipeCover",
    ),
  ).toBeNull();
  expect(
    resolveInstalledRadiatorFinish(
      { manufacturer: "Unknown", family: "Unknown" },
      "valve",
    ),
  ).toBeNull();
});

it("offers the full shared Ardesia palette (except F28) to Lisa 22", () => {
  const lisa = getRadiatorFinishOptions("Cordivari", "Lisa 22", "body");
  const ardesia = getRadiatorFinishOptions(
    "Cordivari",
    "Ardesia 3 colonne",
    "body",
  );
  expect(lisa.map((finish) => finish.code)).toEqual(
    ardesia
      .map((finish) => finish.code)
      .filter((code) => code !== "F28"),
  );
  expect(lisa).toHaveLength(75);
  expect(lisa.some((finish) => finish.id === "cordivari-f28")).toBe(false);
  for (const role of ["body", "valve", "lockshield"] as const) {
    expect(
      isRadiatorFinishSupported("Cordivari", "Lisa 22", role, "cordivari-f44"),
      role,
    ).toBe(true);
    expect(
      isRadiatorFinishSupported("Cordivari", "Lisa 22", role, "cordivari-f28"),
      role,
    ).toBe(false);
  }
});

it("offers the full shared palette to Belen and Roberta with R01 default", () => {
  const claudia = getRadiatorFinishOptions("Cordivari", "Claudia", "body");
  for (const family of ["Belen", "Roberta"]) {
    const options = getRadiatorFinishOptions("Cordivari", family, "body");
    expect(options.map((finish) => finish.code), family).toEqual(
      claudia.map((finish) => finish.code),
    );
    expect(options, family).toHaveLength(75);
    expect(options.some((finish) => finish.id === "cordivari-f28"), family).toBe(
      false,
    );
    expect(
      resolveRadiatorFinish("Cordivari", family, "body")?.id,
      family,
    ).toBe("cordivari-r01");
  }
});

it("gives a colour choice to every painted Cordivari product and only its metal finish to chrome, inox or metal ones", () => {
  const excluded = (family: string) =>
    /cromato|inox/i.test(family) ||
    family === "Laura ottone" ||
    family === "Laura rame antico";
  const cordivari = radiatorProducts.filter(
    (product) => product.manufacturer === "Cordivari",
  );
  expect(new Set(cordivari.map((product) => product.family)).size).toBeGreaterThan(0);
  expect(
    new Set(
      cordivari
        .filter((product) => /cromato|inox/i.test(product.family))
        .map((product) => product.family),
    ).size,
  ).toBe(18);
  for (const family of ["Belen", "Roberta", "Laura ottone", "Laura rame antico"]) {
    expect(
      cordivari.some((product) => product.family === family),
      family,
    ).toBe(true);
  }
  for (const product of cordivari) {
    const options = getRadiatorFinishOptions(
      product.manufacturer,
      product.family,
      "body",
    );
    if (excluded(product.family)) {
      // Nessuna tinta verniciata: l'unica opzione corpo è la finitura metallica di fabbrica.
      expect(
        options.filter((finish) => finish.kind === "paint"),
        `${product.family} ${product.id}`,
      ).toEqual([]);
      expect(options, `${product.family} ${product.id}`).toHaveLength(1);
      expect(options[0].kind, `${product.family} ${product.id}`).toBe("metal");
      expect(
        resolveRadiatorFinish(product.manufacturer, product.family, "body")?.id,
        `${product.family} ${product.id}`,
      ).toBe(options[0].id);
    } else {
      expect(options.length, `${product.family} ${product.id}`).toBeGreaterThan(0);
    }
  }
});

it("gives every Cordivari chrome/inox/brass/antique-copper family exactly its metal body finish", () => {
  const expected: [string, string, string][] = [
    ["Lisa 22 cromato", "cordivari-body-chrome", "#d9dee2"],
    ["Lisa 25 cromato", "cordivari-body-chrome", "#d9dee2"],
    ["Gloria 22 cromato", "cordivari-body-chrome", "#d9dee2"],
    ["Alessandra inox lucido", "cordivari-body-inox-polished", "#ccd0d3"],
    ["Elen 18 inox lucido", "cordivari-body-inox-polished", "#ccd0d3"],
    ["Elen 18 Wide inox lucido", "cordivari-body-inox-polished", "#ccd0d3"],
    ["Elen 22 inox lucido", "cordivari-body-inox-polished", "#ccd0d3"],
    ["Laura inox lucido", "cordivari-body-inox-polished", "#ccd0d3"],
    ["Leila inox lucido", "cordivari-body-inox-polished", "#ccd0d3"],
    ["Sandy inox lucido", "cordivari-body-inox-polished", "#ccd0d3"],
    ["Giada 18 inox lucido orizzontale", "cordivari-body-inox-polished", "#ccd0d3"],
    ["Giada 18 inox lucido verticale", "cordivari-body-inox-polished", "#ccd0d3"],
    ["Alessandra inox satinato", "cordivari-body-inox-satin", "#b4b8ba"],
    ["Elen 18 inox satinato", "cordivari-body-inox-satin", "#b4b8ba"],
    ["Elen 22 inox satinato", "cordivari-body-inox-satin", "#b4b8ba"],
    ["Laura inox satinato", "cordivari-body-inox-satin", "#b4b8ba"],
    ["Giada 18 inox satinato orizzontale", "cordivari-body-inox-satin", "#b4b8ba"],
    ["Giada 18 inox satinato verticale", "cordivari-body-inox-satin", "#b4b8ba"],
    ["Laura ottone", "cordivari-body-brass", "#b08d4f"],
    ["Laura rame antico", "cordivari-body-antique-copper", "#8a5a3c"],
  ];
  for (const [family, finishId, colorHex] of expected) {
    const options = getRadiatorFinishOptions("Cordivari", family, "body");
    expect(options.map((finish) => finish.id), family).toEqual([finishId]);
    expect(options[0].kind, family).toBe("metal");
    expect(options[0].colorHex.toLowerCase(), family).toBe(colorHex);
    expect(resolveRadiatorFinish("Cordivari", family, "body")?.id, family).toBe(
      finishId,
    );
    for (const role of ["valve", "lockshield", "pipeCover"] as const) {
      expect(
        resolveRadiatorFinish("Cordivari", family, role),
        `${family}/${role}`,
      ).not.toBeNull();
    }
  }
});

it("counts exactly 20 metal Cordivari product families and maps every alias of the 5 metal finish families", () => {
  const cordivari = radiatorProducts.filter(
    (product) => product.manufacturer === "Cordivari",
  );
  // Famiglie prodotto il cui unico corpo è una finitura metallica di fabbrica.
  const metalProductFamilies = new Set(
    cordivari
      .filter((product) => {
        const options = getRadiatorFinishOptions(
          product.manufacturer,
          product.family,
          "body",
        );
        return options.length === 1 && options[0].kind === "metal";
      })
      .map((product) => product.family),
  );
  expect(metalProductFamilies.size).toBe(20);
  // Le 5 famiglie finitura metalliche Cordivari (cromo, inox lucido/satinato,
  // ottone, rame antico) dai rispettivi manuali di disponibilità corpo.
  const metalFinishFamilyIds = new Set<string>();
  for (const finish of radiatorFinishes) {
    if (finish.manufacturer !== "Cordivari" || finish.kind !== "metal")
      continue;
    for (const familyId of finish.availability.body ?? [])
      metalFinishFamilyIds.add(familyId);
  }
  expect(metalFinishFamilyIds.size).toBe(5);
  const productFamilies = new Set(cordivari.map((product) => product.family));
  for (const familyId of metalFinishFamilyIds) {
    const family = radiatorFinishCatalog.families.find(
      (entry) => entry.id === familyId,
    )!;
    expect(family, familyId).toBeDefined();
    for (const alias of family.aliases) {
      expect(
        getRadiatorFinishFamily("Cordivari", alias)?.id,
        `${familyId}/${alias}`,
      ).toBe(familyId);
      expect(productFamilies.has(alias), `${familyId}/${alias}`).toBe(true);
      expect(metalProductFamilies.has(alias), `${familyId}/${alias}`).toBe(
        true,
      );
    }
  }
});

it("does not turn a painted Lazzarini model into a chrome thermal variant", () => {
  expect(
    getRadiatorFinishOptions("Lazzarini", "Sanremo cromato dritto", "body").map(
      (finish) => finish.id,
    ),
  ).toEqual(["lazzarini-chrome"]);
  expect(
    isRadiatorFinishSupported(
      "Lazzarini",
      "Sanremo bianco dritto",
      "body",
      "lazzarini-chrome",
    ),
  ).toBe(false);
  expect(
    getRadiatorFinishOptions("Lazzarini", "Empoli antracite", "body").map(
      (finish) => finish.id,
    ),
  ).toEqual(["lazzarini-vov12"]);
});

it("keeps pipe covers separate from radiator and valve colour palettes", () => {
  expect(
    getRadiatorFinishOptions(
      "Zehnder",
      "Nova Easy verticale ZNV",
      "pipeCover",
    ).map((finish) => finish.id),
  ).toEqual(["zehnder-chrome", "zehnder-brushed-inox"]);
  expect(
    getRadiatorFinishOptions("Lazzarini", "Garda bianco", "pipeCover"),
  ).toEqual([]);
  expect(isRadiatorFinishSupported("Global", "VIP", "body", "global-99")).toBe(
    false,
  );
  expect(
    isRadiatorFinishSupported("Global", "VIP", "pipeCover", "global-99"),
  ).toBe(true);
});

it("resolves missing values to official defaults but preserves unsupported selection as unresolved", () => {
  expect(
    resolveRadiatorFinish("Zehnder", "Charleston 3 colonne", "body")?.id,
  ).toBe("zehnder-9016");
  expect(
    resolveRadiatorFinish(
      "Zehnder",
      "Charleston 3 colonne",
      "body",
      "cordivari-r01",
    ),
  ).toBeNull();
  expect(resolveRadiatorFinish("Unknown", "Unknown", "body")).toBeNull();
  expect(
    resolveRadiatorFinish("Lazzarini", "Garda bianco", "pipeCover"),
  ).toBeNull();
});

it("keeps F28 transparent exclusive to Ardesia bodies", () => {
  expect(
    isRadiatorFinishSupported(
      "Cordivari",
      "Ardesia 3 colonne",
      "body",
      "cordivari-f28",
    ),
  ).toBe(true);
  expect(
    isRadiatorFinishSupported("Cordivari", "Claudia", "body", "cordivari-f28"),
  ).toBe(false);
  expect(
    isRadiatorFinishSupported(
      "Cordivari",
      "Ardesia 3 colonne",
      "valve",
      "cordivari-f28",
    ),
  ).toBe(false);
});
