import { expect, it } from "vitest";
import { unzipSync, strFromU8 } from "three/addons/libs/fflate.module.js";
import { dossierFixture } from "@/services/pdf/fixture";
import { buildDossier } from "@/services/pdf/dossier";
import { materialsEasyfattXlsx, materialsEasyfattXml } from "./materials-easyfatt";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { calculateEcoclimaBom } from "@/domain/air-terminals/commercial-bom";

it("creates an Easyfatt XML quote with shared codes, adjusted quantities and escaped text", () => {
  const project = dossierFixture();
  const radiator = project.radiators[0];
  const row = buildDossier(project).materials.find((item) => item.mappingKey === `rad:${radiator.productId}`)!;
  const xml = materialsEasyfattXml(project, {
    [row.mappingKey]: { code: "00&12", supplierCode: "FOR<1", supplier: "Radiatori", multiplier: 2, quantity: "material" },
  }, "Mario & Figli", "2026-10-27");
  expect(xml).toContain("<DocumentType>Q</DocumentType>");
  expect(xml).toContain("<CustomerName>Mario &amp; Figli</CustomerName>");
  const exported = [...xml.matchAll(/<Row>(.*?)<\/Row>/g)].find((entry) => entry[1].includes("00&amp;12"))![1];
  expect(exported).toContain("<SupplierCode>FOR&lt;1</SupplierCode>");
  expect(exported).toContain(`<Qty>${row.roomQuantities[0].quantity * 2}</Qty>`);
  expect(exported).not.toContain("<Price>");
  // Le righe vuote che separano stanze e categorie non portano il testo «null».
  expect(xml).not.toContain("<Description>null</Description>");
  expect(xml).toContain("<Row><Description></Description></Row>");
  // Unità di misura abbreviata e, senza mappatura, codice fornitore al posto del codice vuoto.
  expect(xml).toContain("<Um>pz</Um>");
  expect(xml).not.toContain("<Um>pezzi</Um>");
  const unmapped = materialsEasyfattXml(project, {}, "Rossi", "2026-10-27");
  expect(unmapped).toMatch(/<Row><Code>[^<]+<\/Code><SupplierCode>/);
  expect(() => materialsEasyfattXml(project, {}, " ", "2026-10-27")).toThrow();
  // Con il codice cliente il nome non serve e non viene scritto: Easyfatt usa l'anagrafica esistente.
  const coded = materialsEasyfattXml(project, {}, "", "2026-10-27", "125");
  expect(coded).toContain("<CustomerCode>125</CustomerCode>");
  expect(coded).not.toContain("<CustomerName>");
  expect(materialsEasyfattXml(project, {}, "Rossi", "2026-10-27", "125")).not.toContain("<CustomerName>");
});

it("reuses catalogue supplier codes, writes uppercase articles and names the project for the operator", () => {
  const project = dossierFixture();
  const dossier = buildDossier(project);
  const coded = [...dossier.materials, ...dossier.accessories].filter((row) => row.supplierCode && !row.sku);
  // Radiatori, ventilconvettori e macchine portano il codice del produttore già caricato in Danea.
  expect(coded.length).toBeGreaterThan(0);
  const xml = materialsEasyfattXml(project, {}, "Rossi", "2026-10-27");
  for (const row of coded) expect(xml).toContain(`<SupplierCode>${row.supplierCode}</SupplierCode>`);
  const descriptions = [...xml.matchAll(/<Description>([^<]*)<\/Description>/g)].map((entry) => entry[1]);
  expect(descriptions.some(Boolean)).toBe(true);
  for (const text of descriptions) expect(text).toBe(text.toLocaleUpperCase("it-IT"));
  expect(xml).toContain(`<InternalComment>Progetto Staiano HVAC: ${project.name}</InternalComment>`);
});

it("exports shared codes and radiator element quantities without carrying a manufacturer price", () => {
  const project = dossierFixture();
  const radiator = project.radiators[0];
  const row = buildDossier(project).materials.find(
    (item) => item.mappingKey === `rad:${radiator.productId}`,
  )!;
  const sheet = strFromU8(
    unzipSync(
      materialsEasyfattXlsx(project, {
        [row.mappingKey]: { code: "0012", multiplier: 2, quantity: "material" },
      }),
    )["xl/worksheets/sheet1.xml"],
  );
  const exported = [
    ...sheet.matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g),
  ].find((entry) => entry[2].includes(">0012<"))!;
  expect(exported[2]).toContain(
    `<c r="C${exported[1]}"><v>${row.roomQuantities.find((room) => room.codes.includes(buildDossier(project).codes.get(radiator.id)!))!.quantity * 2}</v></c>`,
  );
  expect(exported[2]).toContain(`<c r="D${exported[1]}"/>`);
  const workbook = unzipSync(
    materialsEasyfattXlsx(project, {
      [row.mappingKey]: { code: "0012", multiplier: 2, quantity: "material" },
    }),
  );
  const coded = strFromU8(workbook["xl/worksheets/sheet3.xml"]);
  expect(coded).toContain(">0012<");
  expect(coded).not.toContain("Descrizione");
  expect(coded).not.toContain("Prezzo");
});

it("exports a radiator supplier code separately from its internal code with the mapped quantity", () => {
  const project = dossierFixture();
  const radiator = project.radiators[0];
  const row = buildDossier(project).materials.find((item) => item.mappingKey === `rad:${radiator.productId}`)!;
  const files = unzipSync(materialsEasyfattXlsx(project, {
    [row.mappingKey]: { code: "", supplierCode: "FOR-123", supplier: "Fornitore radiatori", multiplier: 2, quantity: "material" },
  }));
  const workbook = strFromU8(files["xl/workbook.xml"]);
  const index = [...workbook.matchAll(/<sheet name="([^"]+)" sheetId="(\d+)"/g)].find((entry) => entry[1] === "Codici fornitori")![2];
  const sheet = strFromU8(files[`xl/worksheets/sheet${index}.xml`]);
  const exported = [...sheet.matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g)].find((entry) => entry[2].includes("FOR-123"))!;
  expect(exported[2]).toContain("Fornitore radiatori");
  expect(exported[2]).toContain(`<c r="B${exported[1]}"><v>${row.roomQuantities[0].quantity * 2}</v></c>`);
});

it("exports the selected PUSH closure at the standard EGA6 price", () => {
  const project = dossierFixture();
  const family = airTerminalCatalog.families.find(
    (item) => item.familyCode === "EGA6",
  )!;
  const variant = family.variants.find(
    (item) => item.widthMm === 600 && item.heightMm === 600,
  )!;
  const next = addOperatorTerminal(project, {
    roomId: project.rooms[0].id,
    systemId: project.hvacSystems[0].id,
    familyCode: family.familyCode,
    variantId: variant.id,
    operatingPointIndex: 0,
    use: "return",
    mounting: "ceiling",
    lengthMm: 600,
  });
  const terminal = next.airTerminals.at(-1)!;
  expect(terminal.style).toContain("PUSH");
  const price = calculateEcoclimaBom(next).lines.find(
    (line) =>
      line.kind === "terminal" && line.terminalIds.includes(terminal.id),
  )!;
  expect(price.unitPriceCents).toBeGreaterThan(0);
  const files = unzipSync(materialsEasyfattXlsx(next));
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  const row = [...sheet.matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g)].find(
    (entry) => entry[2].includes("CHIUSURA PUSH"),
  )!;
  expect(row).toBeDefined();
  expect(row[2]).toContain(
    `<c r="D${row[1]}" s="1"><v>${price.unitPriceCents! / 100}</v></c>`,
  );
  expect(price.sku).toBeTruthy();
  expect(row[2]).toContain(`<c r="A${row[1]}"/>`);
  expect(row[2]).toContain(price.sku!);
  const supplierSheet = strFromU8(files["xl/worksheets/sheet3.xml"]);
  expect(supplierSheet).toContain("Cod. prodotto fornitore");
  expect(supplierSheet).toContain(price.sku!);
  expect(supplierSheet).not.toContain("Prezzo");
  const mapped = strFromU8(
    unzipSync(
      materialsEasyfattXlsx(next, {
        [`ecoclima:${price.sku}`]: {
          code: "INTERNO-001",
          multiplier: 2,
          quantity: "material",
        },
      }),
    )["xl/worksheets/sheet1.xml"],
  );
  const mappedRow = [
    ...mapped.matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g),
  ].find((entry) => entry[2].includes("INTERNO-001"))!;
  expect(mappedRow[2]).toContain(price.sku!);
  expect(mappedRow[2]).toContain(`<c r="D${mappedRow[1]}"/>`);
  expect(mappedRow[2]).toContain(`<c r="C${mappedRow[1]}"><v>2</v></c>`);
});

it("exports all manufacturers with real quantities and preserves absent prices as empty cells", () => {
  const project = dossierFixture();
  const dossier = buildDossier(project);
  const files = unzipSync(materialsEasyfattXlsx(project));
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  expect(sheet.match(/<row /g)!.length).toBeGreaterThan(
    dossier.materials.length + dossier.accessories.length + 1,
  );
  expect(sheet).toContain("CORDIVARI");
  expect(sheet).toContain("**STANZA: SOGGIORNO**");
  expect(sheet).toContain("**STANZA: CAMERA MATRIMONIALE**");
  expect(sheet).toContain('<c r="D2"/>');
  expect(sheet).toMatch(/<c r="C\d+"><v>\d+(?:\.\d+)?<\/v><\/c>/);
  const pending = strFromU8(files["xl/worksheets/sheet2.xml"]);
  expect(pending).toContain("Prezzo da quotare");
  expect(sheet).not.toContain("<f>");
});

it("keeps descriptive room rows empty of quantity/price and includes items without order codes", () => {
  const project = dossierFixture();
  const radiator = project.radiators[0];
  project.radiators.push({ ...radiator, id: "second-radiator-same-room" });
  const dossier = buildDossier(project);
  const row = dossier.materials.find((item) =>
    item.codes.includes(dossier.codes.get(radiator.id)!),
  )!;
  const files = unzipSync(materialsEasyfattXlsx(project));
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  const rows = [...sheet.matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g)];
  const description = rows.find((entry) =>
    entry[2].includes("**STANZA: CAMERA MATRIMONIALE**"),
  )!;
  expect(description[2]).toContain(`<c r="C${description[1]}"/>`);
  expect(description[2]).toContain(`<c r="D${description[1]}"/>`);
  const material = rows.find(
    (entry) =>
      entry[2].includes("CORDIVARI") &&
      !entry[2].includes("STAFFE") &&
      !entry[2].includes("VALVOLA") &&
      !entry[2].includes("DETENTORE") &&
      !entry[2].includes("KIT"),
  )!;
  expect(material[2]).toContain(`<c r="A${material[1]}"/>`);
  expect(material[2]).toContain(
    `<c r="C${material[1]}"><v>${row.quantity}</v></c>`,
  );
});
it("descrive le bocchette in forma compatta per Danea, con modello e feritoie", () => {
  const xml = materialsEasyfattXml(dossierFixture(), {}, "Rossi", "2026-10-27");
  expect(xml).toMatch(
    /ECOCLIMA EDLSB20-F[AB] BOCCHETTA A SCOMPARSA DI MANDATA FER\.\d+ \d+MM L\.\d+ BIANCO RAL9016/,
  );
});



it("usa prezzi e descrizioni quotati a mano nell'export Danea", () => {
  const project = dossierFixture();
  const row = buildDossier(project).materials.find((item) => item.sku)!;
  const xml = materialsEasyfattXml(
    {
      ...project,
      quoteLines: [
        {
          key: row.mappingKey,
          description: "VOCE QUOTATA A MANO",
          unitPriceCents: 12345,
        },
      ],
    },
    {},
    "Rossi",
    "2026-10-27",
  );
  expect(xml).toContain("<Description>VOCE QUOTATA A MANO</Description>");
  expect(xml).toContain("<Price>123.45</Price>");
});
