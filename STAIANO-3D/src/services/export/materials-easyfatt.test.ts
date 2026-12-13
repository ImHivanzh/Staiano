import { expect, it } from "vitest";
import { unzipSync, strFromU8 } from "three/addons/libs/fflate.module.js";
import { dossierFixture } from "@/services/pdf/fixture";
import { buildDossier } from "@/services/pdf/dossier";
import {
  materialsEasyfattRows,
  materialsEasyfattXlsx,
  materialsEasyfattXml,
} from "./materials-easyfatt";
import { applyFanCoil } from "@/domain/fan-coils/apply";
import { easyfattArticleKey } from "@/domain/catalogs/easyfatt-mapping";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";
import { calculateEcoclimaBom } from "@/domain/air-terminals/commercial-bom";

it("porta in Danea i prezzi di listino Innova di macchina, accessori e scheda", () => {
  const base = dossierFixture();
  const room = base.rooms.find((item) => item.name === "Soggiorno")!;
  const project = applyFanCoil(base, room.id, "innova-airleaf-sli-400-2t", {
    mounting: "wall",
    panelType: "traditional",
    controllerId: "innova-eeb749ii",
  });
  const rows = materialsEasyfattRows(project);
  const rowFor = (text: string) =>
    rows.find((row) => String(row.cells[1] ?? "").includes(text));
  // Macchina SLI 400 e scheda M7: prezzo netto di listino, riga completa.
  expect(rowFor("SLI 400; 725")).toMatchObject({
    cells: expect.arrayContaining([435]),
  });
  expect(rowFor("SLI 400; 725")?.missingPrice).toBe(false);
  expect(rowFor("ESE745II")).toMatchObject({
    cells: expect.arrayContaining([170]),
  });
  expect(rowFor("ESE745II")?.missingPrice).toBe(false);
  // Accessorio con prezzo di listino noto: il codice sta in quinta colonna.
  expect(
    rows.find((row) => String(row.cells[4] ?? "") === "L00569II"),
  ).toMatchObject({ cells: expect.arrayContaining([150]) });
  // La quotazione a mano resta più forte del listino.
  const quoted = materialsEasyfattRows({
    ...project,
    quoteLines: [
      { key: `fan-coil:${project.fanCoils![0].id}`, unitPriceCents: 30000 },
    ],
  }).find((row) => String(row.cells[1] ?? "").includes("SLI 400; 725"));
  expect(quoted?.cells[3]).toBe(300);
  // Il prezzo di listino finisce anche nel file XML per Danea.
  const xml = materialsEasyfattXml(project, {}, "Rossi", "2026-12-02");
  expect(xml).toContain("<Price>435</Price>");
  expect(xml).toContain("<Price>170</Price>");
});

it("creates an Easyfatt XML quote with shared codes, adjusted quantities and escaped text", () => {
  const project = dossierFixture();
  const radiator = project.radiators[0];
  const row = buildDossier(project).materials.find(
    (item) => item.mappingKey === `rad:${radiator.productId}`,
  )!;
  const xml = materialsEasyfattXml(
    project,
    {
      [row.mappingKey]: {
        code: "00&12",
        supplierCode: "FOR<1",
        supplier: "Radiatori",
        multiplier: 2,
        quantity: "material",
      },
    },
    "Mario & Figli",
    "2026-10-27",
  );
  expect(xml).toContain("<DocumentType>Q</DocumentType>");
  expect(xml).toContain("<CustomerName>Mario &amp; Figli</CustomerName>");
  const exported = [...xml.matchAll(/<Row>(.*?)<\/Row>/g)].find((entry) =>
    entry[1].includes("00&amp;12"),
  )![1];
  expect(exported).toContain("<SupplierCode>FOR&lt;1</SupplierCode>");
  expect(exported).toContain(
    `<Qty>${row.roomQuantities[0].quantity * 2}</Qty>`,
  );
  expect(exported).not.toContain("<Price>");
  // Le righe vuote che separano stanze e categorie non portano il testo «null».
  expect(xml).not.toContain("<Description>null</Description>");
  expect(xml).toContain("<Row><Description></Description></Row>");
  // Unità di misura abbreviata; senza mappatura il codice fornitore non diventa il codice articolo.
  expect(xml).toContain("<Um>pz</Um>");
  expect(xml).not.toContain("<Um>pezzi</Um>");
  const unmapped = materialsEasyfattXml(project, {}, "Rossi", "2026-10-27");
  // Senza mappatura il codice fornitore diventa anche codice articolo: Danea
  // carica la riga del preventivo invece di lasciarla senza prodotto.
  expect(unmapped).toContain("<Code>");
  expect(unmapped).toContain("<SupplierCode>");
  for (const entry of unmapped.matchAll(
    /<SupplierCode>([^<]+)<\/SupplierCode>/g,
  ))
    expect(unmapped).toContain(`<Code>${entry[1]}</Code>`);
  // L'unità sta nella colonna Umb, non nella descrizione: in Danea non deve
  // comparire il vecchio refuso «; PEZZI» dentro la descrizione.
  expect(unmapped).not.toMatch(/;\s*PEZZI\b/i);
  expect(unmapped).not.toMatch(/<Description>[^<]*;\s*PEZZI/i);
  expect(() => materialsEasyfattXml(project, {}, " ", "2026-10-27")).toThrow();
  // Con il codice cliente il nome non serve e non viene scritto: Easyfatt usa l'anagrafica esistente.
  const coded = materialsEasyfattXml(project, {}, "", "2026-10-27", "125");
  expect(coded).toContain("<CustomerCode>125</CustomerCode>");
  expect(coded).not.toContain("<CustomerName>");
  expect(
    materialsEasyfattXml(project, {}, "Rossi", "2026-10-27", "125"),
  ).not.toContain("<CustomerName>");
});

it("writes the mapped Easyfatt article code in <Code> and keeps the supplier code separate", () => {
  const project = dossierFixture();
  const row = buildDossier(project).materials.find((item) => item.sku)!;
  const xml = materialsEasyfattXml(
    project,
    {
      [easyfattArticleKey(row)]: {
        code: "X",
        supplierCode: "FOR-X",
        multiplier: 1,
        quantity: "pieces",
      },
    },
    "Rossi",
    "2026-10-27",
  );
  // La riga dell'articolo è una sola e porta il codice gestionale, non quello fornitore.
  const exported = [...xml.matchAll(/<Row>(.*?)<\/Row>/g)]
    .map((entry) => entry[1])
    .filter((entry) => entry.includes("<SupplierCode>FOR-X</SupplierCode>"));
  expect(exported).toHaveLength(1);
  expect(exported[0]).toContain("<Code>X</Code>");
  expect(xml).not.toContain("<Code>FOR-X</Code>");
  // Le righe senza mappatura usano il codice fornitore come codice articolo.
  const unmapped = materialsEasyfattXml(project, {}, "Rossi", "2026-10-27");
  expect(unmapped).not.toContain("<Code>X</Code>");
});

it("usa il codice fornitore come codice articolo quando manca la mappatura", () => {
  const project = dossierFixture();
  const dossier = buildDossier(project);
  const coded = [...dossier.materials, ...dossier.accessories].filter(
    (row) => row.sku || row.supplierCode,
  );
  expect(coded.length).toBeGreaterThan(0);
  const xml = materialsEasyfattXml(project, {}, "Rossi", "2026-10-27");
  for (const row of coded) {
    const code = row.sku ?? row.supplierCode;
    expect(xml).toContain(`<Code>${code}</Code>`);
    expect(xml).toContain(`<SupplierCode>${code}</SupplierCode>`);
  }
});

it("reuses catalogue supplier codes, writes uppercase articles and names the project for the operator", () => {
  const project = dossierFixture();
  const dossier = buildDossier(project);
  const coded = [...dossier.materials, ...dossier.accessories].filter(
    (row) => row.supplierCode && !row.sku,
  );
  // Radiatori, ventilconvettori e macchine portano il codice del produttore già caricato in Danea.
  expect(coded.length).toBeGreaterThan(0);
  const xml = materialsEasyfattXml(project, {}, "Rossi", "2026-10-27");
  for (const row of coded)
    expect(xml).toContain(`<SupplierCode>${row.supplierCode}</SupplierCode>`);
  const descriptions = [
    ...xml.matchAll(/<Description>([^<]*)<\/Description>/g),
  ].map((entry) => entry[1]);
  expect(descriptions.some(Boolean)).toBe(true);
  for (const text of descriptions)
    expect(text).toBe(text.toLocaleUpperCase("it-IT"));
  expect(xml).toContain(
    `<InternalComment>Progetto Auris: ${project.name}</InternalComment>`,
  );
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
  const row = buildDossier(project).materials.find(
    (item) => item.mappingKey === `rad:${radiator.productId}`,
  )!;
  const files = unzipSync(
    materialsEasyfattXlsx(project, {
      [row.mappingKey]: {
        code: "",
        supplierCode: "FOR-123",
        supplier: "Fornitore radiatori",
        multiplier: 2,
        quantity: "material",
      },
    }),
  );
  const workbook = strFromU8(files["xl/workbook.xml"]);
  const index = [
    ...workbook.matchAll(/<sheet name="([^"]+)" sheetId="(\d+)"/g),
  ].find((entry) => entry[1] === "Codici fornitori")![2];
  const sheet = strFromU8(files[`xl/worksheets/sheet${index}.xml`]);
  const exported = [
    ...sheet.matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g),
  ].find((entry) => entry[2].includes("FOR-123"))!;
  expect(exported[2]).toContain("Fornitore radiatori");
  expect(exported[2]).toContain(
    `<c r="B${exported[1]}"><v>${row.roomQuantities[0].quantity * 2}</v></c>`,
  );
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
  expect(sheet).toContain("**STANZA: SOGGIORNO");
  expect(sheet).not.toContain("**STANZA: SOGGIORNO**");
  expect(sheet).toContain("**STANZA: CAMERA MATRIMONIALE");
  expect(sheet).not.toContain("**STANZA: CAMERA MATRIMONIALE**");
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
    entry[2].includes("**STANZA: CAMERA MATRIMONIALE"),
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
  // Sotto l'intestazione stanza non c'è una riga vuota: la prima riga è
  // l'articolo. Il `**` apre il gruppo e non lo richiude.
  expect(xml).not.toMatch(
    /\*\*STANZA:[^<]*<\/Description>\n<Row><Description><\/Description><\/Row>/,
  );
  expect(xml).not.toContain("**STANZA: SOGGIORNO**");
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

const rowOf = (xml: string, needle: string) =>
  [...xml.matchAll(/<Row>(.*?)<\/Row>/g)]
    .map((entry) => entry[1])
    .filter((entry) => entry.includes(needle));

it("scrive il prezzo quotato in centesimi come euro a due decimali esatti", () => {
  const project = dossierFixture();
  const row = buildDossier(project).materials.find((item) => item.sku)!;
  const xml = materialsEasyfattXml(
    { ...project, quoteLines: [{ key: row.mappingKey, unitPriceCents: 1234 }] },
    {},
    "Rossi",
    "2026-10-27",
  );
  expect(xml).toContain("<Price>12.34</Price>");
  // Niente code binarie tipo 12.3399999999999998579.
  for (const [, value] of xml.matchAll(/<Price>([^<]*)<\/Price>/g))
    expect(value).toMatch(/^\d+(\.\d{1,2})?$/);
});

it("porta nel XML il prezzo di listino Ecoclima per SKU, in euro a due decimali", () => {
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
  const line = calculateEcoclimaBom(next).lines.find(
    (entry) =>
      entry.kind === "terminal" && entry.terminalIds.includes(terminal.id),
  )!;
  expect(line.sku).toBeTruthy();
  expect(line.unitPriceCents).not.toBeNull();
  const xml = materialsEasyfattXml(next, {}, "Rossi", "2026-10-27");
  const rows = rowOf(xml, `<SupplierCode>${line.sku}</SupplierCode>`);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows[0]).toContain(
    `<Price>${(line.unitPriceCents! / 100).toFixed(2)}</Price>`,
  );
  for (const [, value] of xml.matchAll(/<Price>([^<]*)<\/Price>/g))
    expect(value).toMatch(/^\d+(\.\d{1,2})?$/);
});

it("moltiplica la quantità per il multiplier senza toccare il prezzo quotato", () => {
  const project = dossierFixture();
  const row = buildDossier(project).materials.find((item) => item.sku)!;
  const xml = materialsEasyfattXml(
    {
      ...project,
      quoteLines: [{ key: row.mappingKey, unitPriceCents: 1234 }],
    },
    {
      [easyfattArticleKey(row)]: {
        code: "INT-1",
        supplierCode: "FOR-1",
        multiplier: 2,
        quantity: "material",
      },
    },
    "Rossi",
    "2026-10-27",
  );
  const exported = rowOf(xml, "<Code>INT-1</Code>");
  expect(exported).toHaveLength(1);
  const plain = rowOf(
    materialsEasyfattXml(project, {}, "Rossi", "2026-10-27"),
    `<SupplierCode>${row.sku}</SupplierCode>`,
  )[0];
  const plainQty = Number(/<Qty>([^<]+)<\/Qty>/.exec(plain)![1]);
  expect(plainQty).toBeGreaterThan(0);
  expect(exported[0]).toContain(`<Qty>${plainQty * 2}</Qty>`);
  expect(exported[0]).toContain("<Price>12.34</Price>");
  expect(exported[0]).toContain("<SupplierCode>FOR-1</SupplierCode>");
});

it("scrive <Price>0</Price> per un prezzo quotato a zero e omette <Price> se manca", () => {
  const project = dossierFixture();
  const row = buildDossier(project).materials.find((item) => item.sku)!;
  const zero = materialsEasyfattXml(
    { ...project, quoteLines: [{ key: row.mappingKey, unitPriceCents: 0 }] },
    {},
    "Rossi",
    "2026-10-27",
  );
  expect(zero).toContain("<Price>0</Price>");
  // Senza quotazione né listino il prezzo non si inventa: lo recupera EasyFatt.
  const plain = materialsEasyfattXml(project, {}, "Rossi", "2026-10-27");
  const radiatorRows = rowOf(plain, "CORDIVARI");
  expect(radiatorRows.length).toBeGreaterThan(0);
  for (const entry of radiatorRows) expect(entry).not.toContain("<Price>");
  // Le righe con listino Ecoclima restano invece prezzate.
  expect(plain).toContain("<Price>");
});

it("con una mappatura EasyFatt non esporta il prezzo ma tiene codice articolo e fornitore", () => {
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
  const line = calculateEcoclimaBom(next).lines.find(
    (entry) =>
      entry.kind === "terminal" && entry.terminalIds.includes(terminal.id),
  )!;
  expect(line.unitPriceCents).not.toBeNull();
  const xml = materialsEasyfattXml(
    next,
    {
      [`ecoclima:${line.sku}`]: {
        code: "INT-9",
        supplierCode: "SUP-9",
        multiplier: 1,
        quantity: "pieces",
      },
    },
    "Rossi",
    "2026-10-27",
  );
  const mapped = rowOf(xml, "<Code>INT-9</Code>");
  expect(mapped.length).toBeGreaterThan(0);
  expect(mapped[0]).toContain("<SupplierCode>SUP-9</SupplierCode>");
  expect(mapped[0]).not.toContain("<Price>");
});

it("scrive quantità frazionarie col punto, senza rumore binario né zeri inutili", () => {
  const project = dossierFixture();
  const radiator = project.radiators[0];
  const row = buildDossier(project).materials.find(
    (item) => item.mappingKey === `rad:${radiator.productId}`,
  )!;
  const mapping = {
    [row.mappingKey]: {
      code: "RAD-1",
      multiplier: 2.5,
      quantity: "pieces" as const,
    },
  };
  const half = rowOf(
    materialsEasyfattXml(project, mapping, "Rossi", "2026-10-27"),
    "<Code>RAD-1</Code>",
  )[0];
  expect(half).toContain("<Qty>2.5</Qty>");
  const thousandths = rowOf(
    materialsEasyfattXml(
      project,
      { [row.mappingKey]: { ...mapping[row.mappingKey], multiplier: 2.375 } },
      "Rossi",
      "2026-10-27",
    ),
    "<Code>RAD-1</Code>",
  )[0];
  expect(thousandths).toContain("<Qty>2.375</Qty>");
  // Tre pezzi × 1.1 in floating point fa 3.3000000000000003: Danea deve leggere 3.3.
  const three = {
    ...project,
    radiators: [
      ...project.radiators,
      { ...radiator, id: "rad-2" },
      { ...radiator, id: "rad-3" },
    ],
  };
  const noisy = rowOf(
    materialsEasyfattXml(
      three,
      { [row.mappingKey]: { ...mapping[row.mappingKey], multiplier: 1.1 } },
      "Rossi",
      "2026-10-27",
    ),
    "<Code>RAD-1</Code>",
  )[0];
  expect(noisy).toContain("<Qty>3.3</Qty>");
  expect(noisy).not.toMatch(/3\.3000000000000/);
  // Le stesse celle alimentano l'XLSX: anche lì niente rumore binario.
  const sheet = strFromU8(
    unzipSync(
      materialsEasyfattXlsx(three, {
        [row.mappingKey]: { ...mapping[row.mappingKey], multiplier: 1.1 },
      }),
    )["xl/worksheets/sheet1.xml"],
  );
  expect(sheet).toContain("<v>3.3</v>");
  expect(sheet).not.toContain("3.3000000000000003");
});

it("non scrive mai <Price> o <Qty> in notazione scientifica", () => {
  const project = dossierFixture();
  const row = buildDossier(project).materials.find((item) => item.sku)!;
  const xml = materialsEasyfattXml(
    { ...project, quoteLines: [{ key: row.mappingKey, unitPriceCents: 1234 }] },
    {},
    "Rossi",
    "2026-10-27",
  );
  for (const [, value] of xml.matchAll(/<Price>([^<]*)<\/Price>/g))
    expect(value).not.toMatch(/e[+-]/i);
  for (const [, value] of xml.matchAll(/<Qty>([^<]*)<\/Qty>/g)) {
    expect(value).not.toMatch(/e[+-]/i);
    expect(value).toMatch(/^\d+(\.\d{1,3})?$/);
  }
});
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { connectPlenum, insertPlenum } from "@/domain/ducted/attached-plenums";
import { placeSupplyPlenum } from "@/domain/ducted/placement";
import { createDuctFromEndpoints } from "@/domain/ducted/routes";

it("esporta in Danea i metri stimati dei flessibili per ambiente", () => {
  let project = guidedProjectFixture();
  const systemId = project.hvacSystems[0].id;
  project = placeMachineOnPlan(project, systemId, project.rooms[0].id, {
    x: 3,
    y: 3,
  });
  project = addGuidedTerminal(project, 1000);
  project = insertPlenum(
    project,
    project.rooms[0].id,
    project.airTerminals[0].position,
  );
  const plenumId = project.plenums.at(-1)!.id;
  project = connectPlenum(project, plenumId, project.airTerminals[0].id);
  project = placeSupplyPlenum(project, systemId);
  project = createDuctFromEndpoints(project, plenumId, systemId).project;

  const xml = materialsEasyfattXml(project, {}, "Rossi", "2026-10-27");
  expect(xml).toContain("TUBO FLESSIBILE MANDATA");
  expect(xml).toContain("<Um>ml</Um>");
  const withoutDucts = materialsEasyfattXml(
    project,
    {},
    "Rossi",
    "2026-10-27",
    "",
    { omitDucts: true },
  );
  expect(withoutDucts).not.toContain("TUBO FLESSIBILE");
  expect(withoutDucts).not.toContain("<Um>ml</Um>");
  const meters = [...xml.matchAll(/<Qty>([\d.]+)<\/Qty>/g)]
    .map((match) => Number(match[1]))
    .filter((value) => Number.isFinite(value));
  expect(meters.some((value) => value > 0)).toBe(true);
});

it("i metri flessibili Easyfatt seguono il dossier della variante attiva", async () => {
  const { flexibleDuctMeterLines } = await import("@/services/pdf/duct-lengths");
  let project = guidedProjectFixture();
  const systemId = project.hvacSystems[0].id;
  project = placeMachineOnPlan(project, systemId, project.rooms[0].id, {
    x: 3,
    y: 3,
  });
  project = addGuidedTerminal(project, 1000);
  project = insertPlenum(
    project,
    project.rooms[0].id,
    project.airTerminals[0].position,
  );
  const plenumId = project.plenums.at(-1)!.id;
  project = connectPlenum(project, plenumId, project.airTerminals[0].id);
  project = placeSupplyPlenum(project, systemId);
  project = createDuctFromEndpoints(project, plenumId, systemId).project;

  const roomIds = project.hvacSystems[0].roomIds;
  const clonedSystem = structuredClone(project.hvacSystems[0]);
  clonedSystem.id = "sistema-b";
  clonedSystem.installationId = "inst-b";
  clonedSystem.indoorUnits = clonedSystem.indoorUnits.map((unit) => ({
    ...unit,
    id: `${unit.id}-b`,
  }));
  const clonedPlenum = structuredClone(
    project.plenums.find((plenum) => plenum.id === plenumId)!,
  );
  clonedPlenum.id = "plenum-b";
  clonedPlenum.systemId = "sistema-b";
  clonedPlenum.attachmentId = "terminale-b";
  const clonedMachinePlenum = structuredClone(
    project.plenums.find(
      (plenum) => plenum.systemId === systemId && !plenum.attachmentId,
    )!,
  );
  clonedMachinePlenum.id = "plenum-macchina-b";
  clonedMachinePlenum.systemId = "sistema-b";
  const clonedTerminal = structuredClone(project.airTerminals[0]);
  clonedTerminal.id = "terminale-b";
  clonedTerminal.systemId = "sistema-b";
  clonedTerminal.plenumId = "plenum-b";
  clonedTerminal.installationId = "inst-b";
  const clonedDuct = structuredClone(project.ducts!.at(-1)!);
  clonedDuct.id = "flessibile-b";
  clonedDuct.systemId = "sistema-b";
  clonedDuct.plenumId = "plenum-b";
  clonedDuct.terminalId = "terminale-b";
  clonedDuct.diameterMm = 250;
  project = {
    ...project,
    scenarios: [
      { id: "scen-a", label: "Variante A" },
      { id: "scen-b", label: "Variante B" },
    ],
    activeScenarioId: "scen-a",
    finalScenarioId: null,
    installations: [
      {
        id: "inst-a",
        scenarioId: "scen-a",
        name: "Impianto A",
        type: "ducted" as const,
        roomIds,
      },
      {
        id: "inst-b",
        scenarioId: "scen-b",
        name: "Impianto B",
        type: "ducted" as const,
        roomIds,
      },
    ],
    hvacSystems: [
      { ...project.hvacSystems[0], installationId: "inst-a" },
      clonedSystem,
    ],
    plenums: [...project.plenums, clonedPlenum, clonedMachinePlenum],
    airTerminals: [...project.airTerminals, clonedTerminal],
    ducts: [...project.ducts!, clonedDuct],
  };

  // Il flessibile Ø250 esiste nel completo, ma è della variante B.
  expect(
    flexibleDuctMeterLines(project).some((line) => line.diameterMm === 250),
  ).toBe(true);
  const dossier = buildDossier(project);
  expect(
    flexibleDuctMeterLines(dossier.project).some(
      (line) => line.diameterMm === 250,
    ),
  ).toBe(false);

  const rows = materialsEasyfattRows(project);
  const descriptions = rows
    .map((row) => String(row.cells[1] ?? ""))
    .join("\n");
  expect(descriptions).toContain("TUBO FLESSIBILE");
  expect(descriptions).not.toContain("Ø250");
});
