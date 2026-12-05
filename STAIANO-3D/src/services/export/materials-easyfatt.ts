import type { Project } from "@/schemas/project";
import { buildDossier } from "@/services/pdf/dossier";
import { calculateEcoclimaBom } from "@/domain/air-terminals/commercial-bom";
import { easyfattWorkbook } from "./ecoclima-easyfatt";
import type { EasyfattMappings } from "@/domain/catalogs/easyfatt-mapping";
import { easyfattArticleKey } from "@/domain/catalogs/easyfatt-mapping";
import { quoteLineFor } from "@/domain/quote/lines";
import { flexibleDuctMeterLines } from "@/services/pdf/duct-lengths";

const categoryPrefixes = [
  "fan-coil",
  "fan-coil-pending",
  "fan-coil-accessory",
  "fan-coil-control",
  "air",
  "plenum",
  "ecoclima",
  "rad",
  "rad-accessorio",
];
/** Ordine delle categorie nel preventivo: macchine, accessori, terminali e plenum, Ecoclima, radiatori, resto. */
function categoryOrder(mappingKey: string) {
  const prefix = mappingKey.split(":")[0];
  const index = categoryPrefixes.indexOf(prefix);
  return index < 0 ? categoryPrefixes.length : index;
}

/** Danea vuole l'abbreviazione («pz»), non la parola estesa del dossier. */
const easyfattUnit = (unit: string) => (/^pezz/i.test(unit) ? "pz" : unit);

/** Numeri macchina per Danea: punto decimale, niente notazione scientifica.
 * Prezzo in euro con due decimali esatti; importi tondi senza «.00».
 * Quantità fino a tre decimali, senza zeri finali né rumore binario. */
const easyfattPrice = (euro: number) => euro.toFixed(2).replace(/\.00$/, "");
const easyfattQty = (value: number | string) =>
  String(Number(Number(value).toFixed(3)));
const roundedQty = (value: number) => Number(value.toFixed(3));

export type EasyfattRow = {
  cells: (string | number | null)[];
  reason: string;
  supplierCode?: string;
  supplier?: string;
  unit?: string;
  /** Chiave stabile della riga; le righe di separazione non ne hanno. */
  key?: string;
  /** Manca il codice articolo Easyfatt associato. */
  missingCode?: boolean;
  /** Manca il prezzo unitario: la riga finisce in «Da completare». */
  missingPrice?: boolean;
  /** Il prezzo arriva dalla scheda articolo Easyfatt, non dal file. */
  priceInEasyfatt?: boolean;
};

/** Righe del preventivo Danea, con i segnali usati anche dal controllo pre-export. */
export function materialsEasyfattRows(
  project: Project,
  mappings: EasyfattMappings = {},
  omitDucts = false,
): EasyfattRow[] {
  const dossier = buildDossier(project);
  const prices = new Map<string, number | null>();
  for (const line of calculateEcoclimaBom(dossier.project).lines) {
    if (!line.sku || line.unitPriceCents === null) continue;
    prices.set(
      line.sku,
      prices.has(line.sku) && prices.get(line.sku) !== line.unitPriceCents
        ? null
        : line.unitPriceCents,
    );
  }
  const materials = [...dossier.materials, ...dossier.accessories];
  // Le quotazioni si cercavano per riga e ambiente: un indice per chiave evita
  // la scansione di quoteLines a ogni allocazione.
  const quotedByKey = new Map<string, ReturnType<typeof quoteLineFor>>();
  for (const line of project.quoteLines ?? [])
    if (!quotedByKey.has(line.key)) quotedByKey.set(line.key, line);
  const rooms = new Map<string, Map<string, EasyfattRow & { unit: string }>>();
  for (const row of materials)
    for (const allocation of row.roomQuantities) {
      const mapping =
        mappings[easyfattArticleKey(row)] ?? mappings[row.mappingKey];
      const quoted = quotedByKey.get(row.mappingKey);
      const code = mapping?.code || undefined;
      // Codice prodotto fornitore già caricato nel gestionale: Ecoclima SKU o modello del produttore.
      const supplierCode = mapping?.supplierCode || row.sku || row.supplierCode;
      const supplier =
        mapping?.supplier ||
        (row.sku && !mapping?.supplierCode ? "Ecoclima" : "");
      // Il prezzo quotato a mano vince su listino e codice gestionale.
      const price =
        quoted?.unitPriceCents !== undefined
          ? quoted.unitPriceCents
          : mapping
            ? undefined
            : row.sku
              ? prices.get(row.sku)
              : row.listPriceEuro !== undefined
                ? Math.round(row.listPriceEuro * 100)
                : undefined;
      // Con un codice Easyfatt il prezzo arriva dalla scheda articolo, non dal file.
      const priceInEasyfatt = quoted?.unitPriceCents === undefined && !!mapping;
      const quantity = roundedQty(
        mapping
          ? (mapping.quantity === "pieces"
              ? allocation.pieces
              : allocation.quantity) * mapping.multiplier
          : allocation.quantity,
      );
      let group = rooms.get(allocation.room);
      if (!group) rooms.set(allocation.room, (group = new Map()));
      const push = row.details.includes("Chiusura PUSH");
      const identity = `${row.mappingKey}|${code ?? row.description}|${row.unit}|${row.dimensions ?? ""}|${price ?? ""}|${push}`;
      const existing = group.get(identity);
      if (existing)
        existing.cells[2] = roundedQty(Number(existing.cells[2]) + quantity);
      else
        group.set(identity, {
          key: `${allocation.room}|${identity}`,
          missingCode: !code,
          missingPrice: price == null && !priceInEasyfatt,
          priceInEasyfatt,
          cells: [
            code ?? null,
            // Articoli in maiuscolo, come nei PDF.
            (
              (quoted?.description
                ? quoted.description
                : code
                  ? (row.compactDescription ?? row.description)
                  : (row.compactDescription ??
                    `${row.description}${row.dimensions ? `; ${row.dimensions}` : ""}`)) +
              (push && !row.compactDescription
                ? "; Chiusura PUSH al posto della vite"
                : "")
            ).toLocaleUpperCase("it-IT"),
            quantity,
            price == null ? null : price / 100,
            supplierCode ?? null,
          ],
          reason: [
            !code ? "Codice gestionale da associare" : "",
            price == null
              ? mapping
                ? "Prezzo da recuperare in Easyfatt"
                : "Prezzo da quotare"
              : "",
          ]
            .filter(Boolean)
            .join("; "),
          supplierCode,
          supplier,
          unit: easyfattUnit(
            mapping?.quantity === "pieces" ? "pezzi" : row.unit,
          ),
        });
    }
  // Metri stimati dei flessibili: righe per ambiente, uso e diametro, così in
  // Danea si ordinano i metri senza ricostruirli dai percorsi.
  if (!omitDucts)
    for (const line of flexibleDuctMeterLines(project)) {
      let group = rooms.get(line.roomName);
      if (!group) rooms.set(line.roomName, (group = new Map()));
      group.set(
        `duct|${line.roomName}|${line.use}|${line.diameterMm}|${line.productId ?? ""}`,
        {
          key: `duct|${line.roomName}|${line.use}|${line.diameterMm}|${line.productId ?? ""}`,
          cells: [
            null,
            `${line.use === "return" ? "Tubo flessibile ripresa" : "Tubo flessibile mandata"} Ø${line.diameterMm} — ${line.roomName}`.toLocaleUpperCase(
              "it-IT",
            ),
            roundedQty(line.meters),
            null,
            null,
          ],
          reason:
            "Metri stimati dal percorso; sfridi, sostegni e raccordi da verificare",
          unit: "ml",
        },
      );
    }
  const rows: EasyfattRow[] = [];
  const blank = (): EasyfattRow => ({
    cells: [null, null, null, null, null],
    reason: "",
  });
  for (const [room, entries] of rooms) {
    if (rows.length) rows.push(blank());
    rows.push({
      cells: [null, `**STANZA: ${room.toUpperCase()}`, null, null],
      reason: "",
    });
    const groups = new Map<number, (typeof rows)[number][]>();
    for (const [identity, entry] of entries) {
      const group = categoryOrder(identity.split("|")[0]);
      const list = groups.get(group);
      if (list) list.push(entry);
      else groups.set(group, [entry]);
    }
    // Una riga vuota separa le categorie diverse, mai subito sotto la stanza.
    let first = true;
    for (const [, items] of [...groups].sort(([x], [y]) => x - y)) {
      if (!first) rows.push(blank());
      rows.push(...items);
      first = false;
    }
  }
  return rows;
}

/** Document rows for Easyfatt; absent order codes and prices stay empty. */
export function materialsEasyfattXlsx(
  project: Project,
  mappings: EasyfattMappings = {},
): Uint8Array<ArrayBuffer> {
  const rows = materialsEasyfattRows(project, mappings);
  const header = [
    "Cod.",
    "Descrizione",
    "Q.tà",
    "Prezzo",
    "Codice fornitore",
    "U.m.",
  ];
  const sheets = [
    {
      name: "Righe preventivo",
      rows: [
        header,
        ...rows.map((row) => [...row.cells.slice(0, 5), row.unit ?? null]),
      ],
    },
  ];
  const pending = rows.filter((row) => row.reason);
  if (pending.length)
    sheets.push({
      name: "Da completare",
      rows: [
        [...header, "Motivo"],
        ...pending.map((row) => [
          ...row.cells.slice(0, 5),
          row.unit ?? null,
          row.reason,
        ]),
      ],
    });
  const codedRows = rows.filter((row) =>
    row.reason.includes("Prezzo da recuperare in Easyfatt"),
  );
  if (codedRows.length)
    sheets.push({
      name: "Codici Easyfatt",
      rows: [
        ["Cod.", "Q.tà"],
        ...codedRows.map((row) => [row.cells[0], row.cells[2]]),
      ],
    });
  const supplierRows = rows.filter((row) => row.supplierCode);
  if (supplierRows.length)
    sheets.push({
      name: "Codici fornitori",
      rows: [
        ["Cod. prodotto fornitore", "Q.tà", "Fornitore", "Descrizione"],
        ...supplierRows.map((row) => [
          row.supplierCode!,
          row.cells[2],
          row.supplier || null,
          row.cells[1],
        ]),
      ],
    });
  return easyfattWorkbook(sheets);
}

const xmlText = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

/** Easyfatt-XML creates a new quote; missing prices must be checked in Easyfatt.
 * `<Code>` è il codice articolo Easyfatt (associazione al magazzino), `<SupplierCode>` il codice fornitore. */
export function materialsEasyfattXml(
  project: Project,
  mappings: EasyfattMappings,
  customer: string,
  date: string,
  customerCode = "",
  options: { omitDucts?: boolean } = {},
): string {
  if (
    (!customer.trim() && !customerCode.trim()) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  )
    throw new Error("Indica cliente (nome o codice) e data del preventivo.");
  const rows = materialsEasyfattRows(project, mappings, options.omitDucts)
    .map(({ cells, supplierCode, unit }) => {
      // Danea associa la riga al prodotto per <Code>, che è il codice articolo:
      // senza mappatura gestionale si usa lo stesso codice fornitore, altrimenti
      // l'import del preventivo non carica l'articolo. Il codice fornitore resta
      // anche in <SupplierCode>.
      const [code, description, quantity, price] = cells;
      const articleCode = code ?? supplierCode;
      return `<Row>${articleCode ? `<Code>${xmlText(String(articleCode))}</Code>` : ""}${supplierCode ? `<SupplierCode>${xmlText(supplierCode)}</SupplierCode>` : ""}<Description>${xmlText(String(description ?? ""))}</Description>${quantity === null ? "" : `<Qty>${easyfattQty(quantity)}</Qty>`}${unit ? `<Um>${xmlText(unit)}</Um>` : ""}${price === null ? "" : `<Price>${easyfattPrice(Number(price))}</Price>`}</Row>`;
    })
    .join("\n");
  // Total is required by Danea's XSD but explicitly ignored on import.
  return `<?xml version="1.0" encoding="UTF-8"?>\n<EasyfattDocuments AppVersion="2" Creator="Staiano Home Vision"><Documents><Document><DocumentType>Q</DocumentType><Date>${date}</Date>${customerCode.trim() ? `<CustomerCode>${xmlText(customerCode.trim())}</CustomerCode>` : `<CustomerName>${xmlText(customer.trim())}</CustomerName>`}<Total>0</Total>${project.name.trim() ? `<InternalComment>${xmlText(`Progetto Staiano Home Vision: ${project.name.trim()}`)}</InternalComment>` : ""}<Rows>\n${rows}\n</Rows></Document></Documents></EasyfattDocuments>`;
}
